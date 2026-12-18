"use strict";

const crypto = require("crypto");
const CONFIG = require("./config");

function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function hashNormalized(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) return undefined;
  return sha256(normalized);
}

function normalizePhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  return "55" + digits;
}

function splitName(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { fn: "", ln: "" };
  return { fn: parts[0], ln: parts.slice(1).join(" ") };
}

function buildUserData({ email, phone, name, externalId, fbp, fbc, clientIp, userAgent }) {
  const { fn, ln } = splitName(name);

  const userData = {
    em: hashNormalized(email),
    ph: hashNormalized(normalizePhone(phone)),
    fn: hashNormalized(fn),
    ln: hashNormalized(ln),
    external_id: hashNormalized(externalId || email || phone),
    country: "br",
  };

  if (fbp) userData.fbp = String(fbp);
  if (fbc) userData.fbc = String(fbc);
  if (clientIp) userData.client_ip_address = String(clientIp);
  if (userAgent) userData.client_user_agent = String(userAgent);

  for (const key of Object.keys(userData)) {
    if (userData[key] === undefined || userData[key] === "") delete userData[key];
  }

  return userData;
}

async function sendPurchaseEvent({ purchaseEventId, eventSourceUrl, amount, orderId, userData }) {
  if (!CONFIG.metaCapiToken) {
    console.warn("[meta] META_CAPI_TOKEN ausente — Purchase não enviado pela CAPI");
    return { ok: false, skipped: true, reason: "NO_CAPI_TOKEN" };
  }

  const endpoint =
    "https://graph.facebook.com/" +
    CONFIG.metaApiVersion +
    "/" +
    CONFIG.metaPixelId +
    "/events?access_token=" +
    encodeURIComponent(CONFIG.metaCapiToken);

  const payload = {
    data: [
      {
        event_name: "Purchase",
        event_time: Math.floor(Date.now() / 1000),
        event_id: purchaseEventId,
        action_source: "website",
        event_source_url: eventSourceUrl,
        user_data: userData,
        custom_data: {
          currency: "BRL",
          value: Number(amount),
          order_id: orderId,
          content_type: "product",
          content_ids: [CONFIG.productId],
          content_name: "Vingadores: Doomsday",
        },
      },
    ],
  };

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      console.error("[meta] CAPI recusou:", res.status, JSON.stringify(body).slice(0, 400));
      return { ok: false, status: res.status, body };
    }
    return { ok: true, status: res.status, body };
  } catch (err) {
    console.error("[meta] CAPI falhou:", err.message);
    return { ok: false, error: err.message };
  }
}

module.exports = { sha256, buildUserData, sendPurchaseEvent, normalizePhone };
