"use strict";

const CONFIG = require("./config");
const { sendJson, readBody, parseUrl } = require("./http");
const { getTransaction, mapStatus } = require("./gateway");
const { getOrder, saveOrder, claimPurchase, releasePurchase } = require("./store");
const { buildUserData, sendPurchaseEvent } = require("./meta");

function trackingFrom(body, order) {
  const props = body && body.trackProps && typeof body.trackProps === "object" ? body.trackProps : {};
  const tracking = props.tracking && typeof props.tracking === "object" ? props.tracking : {};
  const orderTracking = (order && order.tracking) || {};

  return {
    purchaseEventId:
      tracking.purchaseEventId || (order && order.purchaseEventId) || "",
    fbp: tracking.fbp || orderTracking.fbp || "",
    fbc: tracking.fbc || orderTracking.fbc || "",
    clientIp: tracking.clientIp || orderTracking.clientIp || "",
    userAgent: tracking.userAgent || orderTracking.userAgent || "",
    eventSourceUrl: tracking.eventSourceUrl || orderTracking.eventSourceUrl || "",
    phone: tracking.phone || orderTracking.phone || "",
  };
}

async function handleDuckWebhook(req, res) {
  let body = {};

  try {
    body = await readBody(req, 256 * 1024);
  } catch (_) {
    return sendJson(res, 200, { ok: true, ignored: "invalid_body" });
  }

  try {
    const event = String(body.event || "").toUpperCase();
    const incoming = body.transaction && typeof body.transaction === "object" ? body.transaction : null;

    if (event !== "TRANSACTION_PAID" || !incoming || String(incoming.status).toUpperCase() !== "COMPLETED") {
      return sendJson(res, 200, { ok: true, ignored: "not_paid" });
    }

    const externalRef = incoming.externalRef || incoming.externalId || "";
    const order =
      (externalRef && (await getOrder(externalRef))) ||
      (incoming.id && (await getOrder(incoming.id))) ||
      null;

    const expectedToken = CONFIG.duckWebhookToken || (order && order.webhookToken) || "";
    if (expectedToken && String(body.token || "") !== expectedToken) {
      console.warn("[webhook] token inválido — evento ignorado");
      return sendJson(res, 200, { ok: true, ignored: "invalid_token" });
    }

    const verification = await getTransaction({ id: incoming.id });
    const verified = verification.ok && verification.body && verification.body.data ? verification.body.data : null;

    if (!verified || mapStatus(verified.status) !== "COMPLETED") {
      return sendJson(res, 200, { ok: true, ignored: "not_verified" });
    }

    const tracking = trackingFrom(body, order);
    const purchaseEventId = tracking.purchaseEventId || externalRef || verified.id;
    const orderKey = (order && order.identifier) || externalRef || verified.id;

    const firstTime = await claimPurchase(orderKey);
    if (!firstTime) {
      return sendJson(res, 200, { ok: true, ignored: "duplicate" });
    }

    const customer = incoming.customer || {};
    const buyer = (order && order.buyer) || {};

    const userData = buildUserData({
      email: customer.email || buyer.email || "",
      phone: tracking.phone || buyer.phone || "",
      name: customer.name || buyer.name || "",
      externalId: customer.email || buyer.email || orderKey,
      fbp: tracking.fbp,
      fbc: tracking.fbc,
      clientIp: tracking.clientIp,
      userAgent: tracking.userAgent,
    });

    const eventSourceUrl =
      tracking.eventSourceUrl ||
      (CONFIG.publicUrl ? CONFIG.publicUrl + "/" : "") ||
      "https://assistircompleto.vercel.app/";

    const result = await sendPurchaseEvent({
      purchaseEventId,
      eventSourceUrl,
      amount: Number(verified.amount || incoming.amount || CONFIG.price),
      orderId: verified.id || incoming.id,
      userData,
    });

    if (!result.ok && !result.skipped) {
      await releasePurchase(orderKey);
    }

    if (order) {
      order.status = "COMPLETED";
      order.paidAt = verified.payedAt || new Date().toISOString();
      order.metaPurchaseSent = Boolean(result.ok);
      order.metaPurchaseSentAt = result.ok ? new Date().toISOString() : null;
      order.metaPurchaseError = result.ok ? null : result.error || result.reason || "send_failed";
      await saveOrder(order);
    }

    return sendJson(res, 200, { ok: true });
  } catch (err) {
    console.error("[webhook] erro:", err);
    return sendJson(res, 200, { ok: true });
  }
}

module.exports = { handleDuckWebhook };
