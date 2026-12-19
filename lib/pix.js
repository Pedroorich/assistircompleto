"use strict";

const crypto = require("crypto");
const CONFIG = require("./config");
const { sendJson, readBody, clientIp, baseUrl, parseUrl } = require("./http");
const { createPix, getTransaction, mapStatus, gatewayError } = require("./gateway");
const { getOrder, saveOrder } = require("./store");
const { applyTransactionState, sendPurchaseForTransaction } = require("./reconcile");
const { runInBackground } = require("./background");
const {
  digitsOnly,
  normalizeName,
  isValidName,
  isValidEmail,
  isValidPhone,
  resolveDocument,
  sanitizeUtms,
  safeString,
  isHttpUrl,
} = require("./validate");

const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  if (list.length >= 8) {
    hits.set(ip, list);
    return true;
  }
  list.push(now);
  hits.set(ip, list);
  return false;
}

function generateIdentifier() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const bytes = crypto.randomBytes(13);
  let rand = "";
  for (let i = 0; i < 13; i++) rand += alphabet[bytes[i] % alphabet.length];
  return String(Date.now()) + rand;
}

function resolveEventSourceUrl(req, value) {
  if (isHttpUrl(value)) return value;
  const base = baseUrl(req);
  return base ? base + "/" : "";
}

function resolvePostbackUrl(base) {
  if (!base) return "";
  try {
    const url = new URL(base);
    if (url.protocol !== "https:") return "";
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") return "";
    return url.origin + "/api/webhooks/lezty";
  } catch (_) {
    return "";
  }
}

function expirationSeconds() {
  const raw = Math.round(Number(CONFIG.pixExpirationMinutes) * 60);
  if (!Number.isFinite(raw)) return 1800;
  return Math.min(2592000, Math.max(300, raw));
}

function buildMetadata({ identifier, purchaseEventId, withBump, fbp, fbc, fbclid, ip, userAgent, phone, eventSourceUrl, utms }) {
  const metadata = {
    orderId: identifier,
    purchaseEventId: purchaseEventId.slice(0, 500),
    orderBump: withBump ? "true" : "false",
    bumpPrice: (withBump ? CONFIG.bumpPrice : 0).toFixed(2),
  };

  const optionalEntries = [];
  if (phone) optionalEntries.push(["phone", phone.slice(0, 40)]);
  if (fbp) optionalEntries.push(["fbp", fbp.slice(0, 500)]);
  if (fbc) optionalEntries.push(["fbc", fbc.slice(0, 500)]);
  if (fbclid) optionalEntries.push(["fbclid", fbclid.slice(0, 500)]);
  if (ip) optionalEntries.push(["clientIp", ip.slice(0, 128)]);
  if (userAgent) optionalEntries.push(["userAgent", userAgent.slice(0, 500)]);
  if (eventSourceUrl && eventSourceUrl.length <= 500) {
    optionalEntries.push(["eventSourceUrl", eventSourceUrl]);
  }
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
    if (utms && utms[key]) optionalEntries.push([key, String(utms[key]).slice(0, 255)]);
  }

  // Lezty Pay limits metadata to 20 keys and 4 KB total.
  const MAX_METADATA_BYTES = 3800;
  for (const [key, value] of optionalEntries) {
    if (Object.keys(metadata).length >= 20) break;
    metadata[key] = value;
    if (Buffer.byteLength(JSON.stringify(metadata), "utf8") > MAX_METADATA_BYTES) {
      delete metadata[key];
    }
  }
  return metadata;
}

function mapGatewayCreateError(gateway) {
  const info = gatewayError(gateway);
  const code = info.code || info.type || "";

  if (info.status === 429 || code === "rate_limited") {
    return {
      http: 429,
      error: "MUITAS_TENTATIVAS",
      message: "Muitas tentativas de pagamento. Aguarde um minuto e tente novamente.",
    };
  }
  if (code === "idempotency_in_progress") {
    return {
      http: 409,
      error: "PIX_EM_ANDAMENTO",
      message: "Sua cobrança ainda está sendo processada. Aguarde alguns segundos e tente novamente.",
    };
  }
  if (code === "acquirer_timeout") {
    return {
      http: 503,
      error: "PIX_TIMEOUT",
      message: "O banco demorou para responder. Aguarde cerca de 1 minuto e tente novamente.",
    };
  }
  if (code === "acquirer_rejected" || code === "acquirer_unavailable") {
    return {
      http: 503,
      error: "PIX_INDISPONIVEL",
      message: "O Pix foi recusado pelo banco agora. Tente novamente em instantes.",
    };
  }
  return {
    http: 502,
    error: "GATEWAY_ERROR",
    message: "Não foi possível gerar o Pix agora. Tente novamente em instantes.",
  };
}

async function handleCreate(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { ok: false, error: "METHOD_NOT_ALLOWED" });
  }

  if (rateLimited(clientIp(req))) {
    return sendJson(res, 429, {
      ok: false,
      error: "MUITAS_TENTATIVAS",
      message: "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
    });
  }

  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    const message = err.message === "PAYLOAD_TOO_LARGE" ? "Requisição muito grande." : "Dados inválidos.";
    return sendJson(res, 400, { ok: false, error: "BAD_REQUEST", message });
  }

  const name = normalizeName(body.name);
  const email = String(body.email || "").trim().toLowerCase();
  const phone = digitsOnly(body.phone);

  if (!isValidName(name)) {
    return sendJson(res, 400, { ok: false, error: "INVALID_NAME", message: "Informe seu nome completo." });
  }
  if (!isValidEmail(email)) {
    return sendJson(res, 400, { ok: false, error: "INVALID_EMAIL", message: "Informe um e-mail válido." });
  }
  if (!isValidPhone(phone)) {
    return sendJson(res, 400, { ok: false, error: "INVALID_PHONE", message: "Informe um celular válido com DDD." });
  }

  const document = resolveDocument(body.document, phone);
  const withBump = body.withBump === true || body.orderBump === true;
  const amount = withBump ? CONFIG.bumpTotal : CONFIG.price;
  const amountCents = Math.round(amount * 100);
  const baseAmountCents = Math.round(CONFIG.price * 100);
  const bumpAmountCents = Math.round(CONFIG.bumpPrice * 100);

  const eventSourceUrl = resolveEventSourceUrl(req, body.eventSourceUrl);
  const purchaseEventId = safeString(body.purchaseEventId, 128) || crypto.randomUUID();
  const fbclid = safeString(body.fbclid, 500);
  const fbp = safeString(body.fbp, 500);
  const fbc = safeString(body.fbc, 500);
  const utms = sanitizeUtms(body.utms);
  const ip = clientIp(req);
  const userAgent = String(req.headers["user-agent"] || "").slice(0, 500);

  const identifier = generateIdentifier();
  const idempotencyKey = "doom-" + identifier;
  const base = baseUrl(req);

  const items = [
    {
      name: CONFIG.productName,
      quantity: 1,
      unit_amount: baseAmountCents,
    },
  ];
  if (withBump) {
    items.push({
      name: CONFIG.bumpProductName,
      quantity: 1,
      unit_amount: bumpAmountCents,
    });
  }

  const customer = { name, email, document };
  if (phone) customer.phone = "+55" + phone;

  const description =
    CONFIG.productName + (withBump ? " + " + CONFIG.bumpProductName : "");

  const payload = {
    amount: amountCents,
    payment_method: "pix",
    customer,
    items,
    pix: { expires_in_seconds: expirationSeconds() },
    metadata: buildMetadata({
      identifier,
      purchaseEventId,
      withBump,
      fbp,
      fbc,
      fbclid,
      ip,
      userAgent,
      phone,
      eventSourceUrl,
      utms,
    }),
    description: description.slice(0, 140),
  };

  if (Object.keys(utms).length > 0) payload.tracking = utms;

  const postbackUrl = resolvePostbackUrl(base);
  if (postbackUrl) payload.postback_url = postbackUrl;

  let gateway;
  try {
    gateway = await createPix(payload, idempotencyKey);
  } catch (err) {
    console.error("[pix] falha de rede na Lezty:", err.message);
    return sendJson(res, 502, {
      ok: false,
      error: "GATEWAY_OFFLINE",
      message: "O sistema de pagamento está indisponível agora. Tente em instantes.",
    });
  }

  if (!gateway.ok) {
    const info = gatewayError(gateway);
    console.error(
      "[pix] Lezty recusou:",
      info.status,
      info.code || info.type || "unknown",
      info.requestId ? "req=" + info.requestId : ""
    );
    const mapped = mapGatewayCreateError(gateway);
    return sendJson(res, mapped.http, {
      ok: false,
      error: mapped.error,
      message: mapped.message,
    });
  }

  const transaction = gateway.body;
  const pix = transaction && transaction.pix;
  const hasQr =
    transaction &&
    typeof transaction.id === "string" &&
    transaction.id &&
    pix &&
    typeof pix.payload === "string" &&
    pix.payload &&
    typeof pix.qr_base64 === "string" &&
    pix.qr_base64;
  const expiresAt = pix && typeof pix.expires_at === "string" ? pix.expires_at : "";

  if (!hasQr || !expiresAt || transaction.status === "failed") {
    console.error(
      "[pix] Lezty sem QR:",
      "http=" + gateway.status,
      "status=" + (transaction && transaction.status),
      "hasId=" + Boolean(transaction && transaction.id),
      "hasPayload=" + Boolean(pix && pix.payload),
      "hasBase64=" + Boolean(pix && pix.qr_base64)
    );
    return sendJson(res, 502, {
      ok: false,
      error: "PIX_INDISPONIVEL",
      message: "Não foi possível gerar o Pix agora. Tente novamente em instantes.",
    });
  }

  const order = {
    identifier,
    transactionId: transaction.id,
    status: mapStatus(transaction.status),
    amount,
    withBump,
    bumpPrice: withBump ? CONFIG.bumpPrice : 0,
    buyer: { name, email, phone, document },
    purchaseEventId,
    tracking: { fbp, fbc, fbclid, clientIp: ip, userAgent, eventSourceUrl, phone },
    gateway: "lezty",
    mode: transaction.mode || "",
    idempotencyKey,
    pixCode: pix.payload,
    metaPurchaseSent: false,
    metaPurchaseSentAt: null,
    metaPurchaseError: null,
    createdAt: new Date().toISOString(),
    dueDate: expiresAt,
    paidAt: transaction.paid_at || null,
  };

  await saveOrder(order);

  return sendJson(res, 200, {
    ok: true,
    transactionId: order.transactionId,
    identifier,
    amount,
    withBump,
    bumpPrice: order.bumpPrice,
    expiresAt,
    purchaseEventId,
    pix: {
      code: pix.payload,
      base64: pix.qr_base64,
      image: null,
    },
  });
}

async function handleStatus(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { ok: false, error: "METHOD_NOT_ALLOWED" });
  }

  const url = parseUrl(req);
  const id = url.searchParams.get("id") || "";
  const identifier = url.searchParams.get("identifier") || "";

  if (!id && !identifier) {
    return sendJson(res, 400, { ok: false, error: "MISSING_ID", message: "Informe id ou identifier." });
  }

  const order = (identifier && (await getOrder(identifier))) || (id && (await getOrder(id))) || null;

  if (!order && !id) {
    return sendJson(res, 404, { ok: false, error: "NOT_FOUND", message: "Pedido não encontrado." });
  }

  const transactionId = (order && order.transactionId) || id;

  let gateway = null;
  try {
    gateway = await getTransaction(transactionId);
  } catch (err) {
    console.error("[status] consulta Lezty falhou:", err.message);
  }

  const transaction = gateway && gateway.ok && gateway.body && gateway.body.id ? gateway.body : null;

  if (!transaction) {
    if (order) {
      return sendJson(res, 200, {
        ok: true,
        status: order.status || "PENDING",
        amount: order.amount,
        withBump: Boolean(order.withBump),
        purchaseEventId: order.purchaseEventId || null,
        redirectUrl: order.status === "COMPLETED" ? CONFIG.whatsappRedirectUrl : null,
      });
    }
    if (gateway && gateway.status === 404) {
      return sendJson(res, 404, { ok: false, error: "NOT_FOUND", message: "Pagamento não encontrado." });
    }
    return sendJson(res, 502, {
      ok: false,
      error: "GATEWAY_UNAVAILABLE",
      message: "Não foi possível consultar o pagamento agora.",
    });
  }

  let updated = null;
  try {
    updated = await applyTransactionState(transaction);
  } catch (err) {
    console.error("[status] falha ao reconciliar pedido:", err.message);
  }

  const status = updated ? updated.status : mapStatus(transaction.status);

  if (
    updated &&
    status === "COMPLETED" &&
    String(transaction.status || "").toLowerCase() === "paid"
  ) {
    runInBackground(() => sendPurchaseForTransaction(updated, transaction));
  }

  return sendJson(res, 200, {
    ok: true,
    status,
    amount: updated ? updated.amount : Number(transaction.amount || 0) / 100,
    withBump: updated ? Boolean(updated.withBump) : false,
    purchaseEventId: updated ? updated.purchaseEventId || null : null,
    redirectUrl: status === "COMPLETED" ? CONFIG.whatsappRedirectUrl : null,
  });
}

module.exports = { handleCreate, handleStatus };
