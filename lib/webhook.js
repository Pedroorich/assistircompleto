"use strict";

const crypto = require("crypto");
const CONFIG = require("./config");
const { getTransaction, gatewayError } = require("./gateway");
const { claimEvent, releaseEvent } = require("./store");
const { reconcileTransaction } = require("./reconcile");
const { runInBackground } = require("./background");

const MAX_WEBHOOK_BYTES = 256 * 1024;
const SIGNATURE_TOLERANCE_SECONDS = 300;
const TRANSACTION_EVENTS = new Set([
  "transaction.paid",
  "transaction.expired",
  "transaction.failed",
  "transaction.refunded",
  "transaction.chargeback",
]);

function headerValue(headers, name) {
  if (!headers) return "";
  if (typeof headers.get === "function") return String(headers.get(name) || "");
  const target = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) {
      const value = headers[key];
      return Array.isArray(value) ? String(value[0] || "") : String(value || "");
    }
  }
  return "";
}

function parseSignatureHeader(header) {
  if (typeof header !== "string" || !header.trim()) return null;
  const parts = header.split(",").map((part) => part.trim()).filter(Boolean);
  let timestamp = null;
  const signatures = [];

  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t") {
      if (!/^\d+$/.test(value)) return null;
      timestamp = Number(value);
    } else if (key === "v1" && value) {
      signatures.push(value);
    }
  }

  if (timestamp === null || !Number.isFinite(timestamp) || signatures.length === 0) return null;
  return { timestamp, signatures };
}

function constantTimeHexEqual(expectedHex, receivedHex) {
  if (typeof receivedHex !== "string" || !/^[0-9a-fA-F]+$/.test(receivedHex)) return false;
  const expected = Buffer.from(expectedHex, "utf8");
  const received = Buffer.from(receivedHex.toLowerCase(), "utf8");
  if (expected.length !== received.length) return false;
  return crypto.timingSafeEqual(expected, received);
}

function verifyLeztySignature(signatureHeader, rawBody, secrets, options) {
  const parsed = parseSignatureHeader(signatureHeader);
  if (!parsed) return { ok: false, reason: "malformed_signature" };

  const nowSeconds =
    options && Number.isFinite(options.now)
      ? options.now
      : Math.floor(Date.now() / 1000);
  const tolerance =
    options && Number.isFinite(options.tolerance)
      ? options.tolerance
      : SIGNATURE_TOLERANCE_SECONDS;

  if (Math.abs(nowSeconds - parsed.timestamp) > tolerance) {
    return { ok: false, reason: "timestamp_out_of_window" };
  }

  const bodyBuffer = Buffer.isBuffer(rawBody)
    ? rawBody
    : Buffer.from(rawBody === undefined || rawBody === null ? "" : String(rawBody), "utf8");

  const secretList = (Array.isArray(secrets) ? secrets : [secrets]).filter(
    (secret) => typeof secret === "string" && secret.length > 0
  );
  if (secretList.length === 0) return { ok: false, reason: "missing_secret" };

  const prefix = Buffer.from(String(parsed.timestamp) + ".", "utf8");
  let matched = false;

  for (const secret of secretList) {
    const expected = crypto
      .createHmac("sha256", secret)
      .update(prefix)
      .update(bodyBuffer)
      .digest("hex");

    for (const candidate of parsed.signatures) {
      if (constantTimeHexEqual(expected, candidate)) matched = true;
    }
  }

  return matched ? { ok: true } : { ok: false, reason: "signature_mismatch" };
}

function configuredSecrets() {
  const secrets = [];
  if (CONFIG.leztyWebhookSecret) secrets.push(CONFIG.leztyWebhookSecret);
  if (CONFIG.leztyWebhookSecretPrevious) secrets.push(CONFIG.leztyWebhookSecretPrevious);
  return secrets;
}

async function handleLeztyWebhook({ method, headers, rawBody }) {
  if (String(method || "").toUpperCase() !== "POST") {
    return { status: 405, body: { ok: false, error: "METHOD_NOT_ALLOWED" } };
  }

  const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody || "");
  if (raw.length > MAX_WEBHOOK_BYTES) {
    return { status: 413, body: { ok: false, error: "PAYLOAD_TOO_LARGE" } };
  }

  const secrets = configuredSecrets();
  if (secrets.length === 0) {
    console.error("[webhook] LEZTY_WEBHOOK_SECRET ausente — entrega recusada");
    return { status: 500, body: { ok: false, error: "WEBHOOK_SECRET_MISSING" } };
  }

  const signatureHeader = headerValue(headers, "x-signature");
  const verification = verifyLeztySignature(signatureHeader, raw, secrets);
  if (!verification.ok) {
    console.warn("[webhook] assinatura rejeitada:", verification.reason);
    return { status: 401, body: { ok: false, error: "INVALID_SIGNATURE" } };
  }

  let event;
  try {
    event = JSON.parse(raw.toString("utf8"));
  } catch (_) {
    return { status: 400, body: { ok: false, error: "INVALID_JSON" } };
  }

  if (!event || typeof event !== "object" || Array.isArray(event)) {
    return { status: 400, body: { ok: false, error: "INVALID_EVENT" } };
  }

  const eventType = typeof event.type === "string" ? event.type : "";
  const eventId =
    headerValue(headers, "x-event-id").trim() ||
    (typeof event.id === "string" ? event.id.trim() : "");

  if (!eventId) {
    return { status: 400, body: { ok: false, error: "MISSING_EVENT_ID" } };
  }

  if (!TRANSACTION_EVENTS.has(eventType)) {
    return { status: 200, body: { ok: true, ignored: "event_type" } };
  }

  const dataObject = event.data && event.data.object && typeof event.data.object === "object"
    ? event.data.object
    : null;
  const transactionId =
    dataObject &&
    (!dataObject.object || dataObject.object === "transaction") &&
    typeof dataObject.id === "string"
      ? dataObject.id
      : "";

  if (!transactionId) {
    return { status: 200, body: { ok: true, ignored: "missing_transaction" } };
  }

  const firstTime = await claimEvent(eventId);
  if (!firstTime) {
    return { status: 200, body: { ok: true, duplicate: true } };
  }

  runInBackground(async () => {
    try {
      const gateway = await getTransaction(transactionId);
      if (!gateway.ok || !gateway.body || !gateway.body.id) {
        const info = gatewayError(gateway);
        console.error(
          "[webhook] falha ao reconciliar transação:",
          transactionId,
          info.status || gateway.status,
          info.code || info.type || "unknown"
        );
        await releaseEvent(eventId);
        return;
      }
      await reconcileTransaction(gateway.body, { createdAt: event.created_at });
    } catch (err) {
      console.error("[webhook] erro no processamento:", err && err.message ? err.message : err);
      await releaseEvent(eventId);
    }
  });

  return { status: 200, body: { ok: true, received: true } };
}

module.exports = {
  handleLeztyWebhook,
  verifyLeztySignature,
  parseSignatureHeader,
};
