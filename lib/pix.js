"use strict";

const crypto = require("crypto");
const CONFIG = require("./config");
const { sendJson, readBody, clientIp, baseUrl, parseUrl } = require("./http");
const { createPix, getTransaction, mapStatus } = require("./gateway");
const { getOrder, saveOrder } = require("./store");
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
  const eventSourceUrl = resolveEventSourceUrl(req, body.eventSourceUrl);
  const purchaseEventId = safeString(body.purchaseEventId, 128) || crypto.randomUUID();
  const fbclid = safeString(body.fbclid, 512);
  const fbp = safeString(body.fbp, 512);
  const fbc = safeString(body.fbc, 512);
  const utms = sanitizeUtms(body.utms);
  const ip = clientIp(req);
  const userAgent = String(req.headers["user-agent"] || "").slice(0, 512);

  const identifier = generateIdentifier();
  const dueDate = new Date(Date.now() + CONFIG.pixExpirationMinutes * 60 * 1000).toISOString();
  const base = baseUrl(req);

  const payload = {
    identifier,
    amount,
    client: { name, email, phone, document },
    products: [
      withBump
        ? {
            id: CONFIG.bumpProductId,
            name: CONFIG.bumpProductName + " + Vingadores: Doomsday",
            quantity: 1,
            price: amount,
          }
        : {
            id: CONFIG.productId,
            name: CONFIG.productName,
            quantity: 1,
            price: amount,
          },
    ],
    dueDate,
    metadata: {
      orderId: identifier,
      orderBump: withBump,
      bumpPrice: withBump ? CONFIG.bumpPrice : 0,
      utms,
      tracking: {
        purchaseEventId,
        fbp,
        fbc,
        fbclid,
        clientIp: ip,
        userAgent,
        eventSourceUrl,
        phone,
      },
    },
  };

  if (eventSourceUrl) payload.originUrl = eventSourceUrl;
  if (base) payload.callbackUrl = base + "/api/webhooks/duck";

  if (CONFIG.splitWorkspaceId && CONFIG.splitPercentage > 0) {
    payload.splits = [
      {
        workspaceId: CONFIG.splitWorkspaceId,
        type: "PERCENTAGE",
        value: Math.min(CONFIG.splitPercentage, 100),
        metadata: { description: "Split Vingadores Doomsday" },
      },
    ];
  }

  let gateway;
  try {
    gateway = await createPix(payload);
  } catch (err) {
    console.error("[pix] falha de rede:", err.message);
    return sendJson(res, 502, {
      ok: false,
      error: "GATEWAY_OFFLINE",
      message: "O sistema de pagamento está indisponível agora. Tente em instantes.",
    });
  }

  if (!gateway.ok || !gateway.body || !gateway.body.pix || !gateway.body.transactionId) {
    console.error("[pix] gateway recusou:", gateway.status, JSON.stringify(gateway.body).slice(0, 600));
    const message =
      (gateway.body && (gateway.body.message || gateway.body.error)) ||
      "Não foi possível gerar o Pix. Tente novamente.";
    return sendJson(res, gateway.status >= 400 ? gateway.status : 502, {
      ok: false,
      error: (gateway.body && (gateway.body.errorCode || gateway.body.error)) || "GATEWAY_ERROR",
      message,
      details: gateway.body && gateway.body.details ? gateway.body.details : undefined,
    });
  }

  const webhookToken =
    safeString(gateway.body.token, 128) ||
    safeString(gateway.body.webhookToken, 128) ||
    safeString(gateway.body.webhook && gateway.body.webhook.token, 128);

  const order = {
    identifier,
    transactionId: gateway.body.transactionId,
    status: "PENDING",
    amount,
    withBump,
    bumpPrice: withBump ? CONFIG.bumpPrice : 0,
    buyer: { name, email, phone, document },
    purchaseEventId,
    tracking: { fbp, fbc, fbclid, clientIp: ip, userAgent, eventSourceUrl, phone },
    webhookToken,
    metaPurchaseSent: false,
    pixCode: (gateway.body.pix && gateway.body.pix.code) || "",
    createdAt: new Date().toISOString(),
    dueDate,
    paidAt: null,
  };

  await saveOrder(order);

  return sendJson(res, 200, {
    ok: true,
    transactionId: order.transactionId,
    identifier,
    amount,
    withBump,
    bumpPrice: order.bumpPrice,
    expiresAt: dueDate,
    purchaseEventId,
    pix: {
      code: (gateway.body.pix && gateway.body.pix.code) || "",
      base64: (gateway.body.pix && gateway.body.pix.base64) || null,
      image: (gateway.body.pix && gateway.body.pix.image) || null,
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

  let transaction = null;
  try {
    const gateway = await getTransaction({ id: transactionId });
    if (gateway.ok && gateway.body && gateway.body.data) transaction = gateway.body.data;
  } catch (err) {
    console.error("[status] consulta falhou:", err.message);
  }

  if (!transaction) {
    if (order) {
      return sendJson(res, 200, {
        ok: true,
        status: order.status || "PENDING",
        amount: order.amount,
        withBump: Boolean(order.withBump),
        purchaseEventId: order.purchaseEventId || null,
        redirectUrl: null,
      });
    }
    return sendJson(res, 502, {
      ok: false,
      error: "GATEWAY_UNAVAILABLE",
      message: "Não foi possível consultar o pagamento agora.",
    });
  }

  const status = mapStatus(transaction.status);
  const amount = Number(transaction.amount || (order && order.amount) || CONFIG.price);

  if (order) {
    order.status = status;
    if (status === "COMPLETED" && !order.paidAt) order.paidAt = transaction.payedAt || new Date().toISOString();
    order.updatedAt = new Date().toISOString();
    await saveOrder(order);
  }

  return sendJson(res, 200, {
    ok: true,
    status,
    amount,
    withBump: order ? Boolean(order.withBump) : false,
    purchaseEventId: order ? order.purchaseEventId || null : null,
    redirectUrl: status === "COMPLETED" ? CONFIG.whatsappRedirectUrl : null,
  });
}

module.exports = { handleCreate, handleStatus };
