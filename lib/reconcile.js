"use strict";

const CONFIG = require("./config");
const { mapStatus } = require("./gateway");
const { getOrder, saveOrder, claimPurchase, releasePurchase } = require("./store");
const { buildUserData, sendPurchaseEvent } = require("./meta");
const { safeString } = require("./validate");

function metadataOf(transaction) {
  const md = transaction && transaction.metadata;
  return md && typeof md === "object" ? md : {};
}

function centsToReais(cents, fallback) {
  const value = Number(cents);
  if (Number.isFinite(value) && value > 0) return Math.round(value) / 100;
  const fb = Number(fallback);
  return Number.isFinite(fb) ? fb : 0;
}

function trackingFromTransaction(transaction, order) {
  const md = metadataOf(transaction);
  const stored = (order && order.tracking) || {};

  return {
    purchaseEventId:
      safeString((order && order.purchaseEventId) || "", 128) ||
      safeString(md.purchaseEventId, 128) ||
      "",
    fbp: safeString(stored.fbp, 512) || safeString(md.fbp, 512) || "",
    fbc: safeString(stored.fbc, 512) || safeString(md.fbc, 512) || "",
    fbclid: safeString(stored.fbclid, 512) || safeString(md.fbclid, 512) || "",
    clientIp: safeString(stored.clientIp, 128) || safeString(md.clientIp, 128) || "",
    userAgent: safeString(stored.userAgent, 512) || safeString(md.userAgent, 512) || "",
    eventSourceUrl:
      safeString(stored.eventSourceUrl, 2048) || safeString(md.eventSourceUrl, 2048) || "",
    phone: safeString(stored.phone, 32) || safeString(md.phone, 32) || "",
  };
}

function inferWithBump(transaction) {
  const md = metadataOf(transaction);
  if (md.orderBump === "true") return true;
  if (md.orderBump === "false") return false;
  const amountCents = Number(transaction && transaction.amount);
  return Number.isFinite(amountCents) && amountCents >= Math.round(CONFIG.bumpTotal * 100);
}

async function resolveOrder(transaction) {
  const md = metadataOf(transaction);
  const orderId = safeString(md.orderId, 128);
  let order =
    (transaction.id && (await getOrder(transaction.id))) ||
    (orderId && (await getOrder(orderId))) ||
    null;

  const tracking = trackingFromTransaction(transaction, order);
  const customer = (transaction && transaction.customer) || {};

  if (!order) {
    const withBump = inferWithBump(transaction);
    order = {
      identifier: orderId || transaction.id,
      transactionId: transaction.id,
      status: "PENDING",
      amount: centsToReais(transaction.amount, withBump ? CONFIG.bumpTotal : CONFIG.price),
      withBump,
      bumpPrice: withBump ? CONFIG.bumpPrice : 0,
      buyer: {
        name: customer.name || "",
        email: customer.email || "",
        phone: tracking.phone,
        document: customer.document || "",
      },
      purchaseEventId: tracking.purchaseEventId || transaction.id,
      tracking,
      gateway: "lezty",
      mode: transaction.mode || "",
      pixCode: "",
      createdAt: transaction.created_at || new Date().toISOString(),
      dueDate: (transaction.pix && transaction.pix.expires_at) || null,
      paidAt: transaction.paid_at || null,
      metaPurchaseSent: false,
      metaPurchaseSentAt: null,
      metaPurchaseError: null,
      updatedAt: new Date().toISOString(),
    };
    return order;
  }

  if (!order.transactionId) order.transactionId = transaction.id;
  if (!order.purchaseEventId) order.purchaseEventId = tracking.purchaseEventId || transaction.id;
  if (!order.buyer) order.buyer = {};
  if (!order.buyer.name && customer.name) order.buyer.name = customer.name;
  if (!order.buyer.email && customer.email) order.buyer.email = customer.email;
  if (!order.buyer.document && customer.document) order.buyer.document = customer.document;
  if (!order.buyer.phone && tracking.phone) order.buyer.phone = tracking.phone;

  const storedTracking =
    order.tracking && typeof order.tracking === "object" ? order.tracking : {};
  order.tracking = { ...tracking, ...storedTracking };
  for (const key of Object.keys(tracking)) {
    if (order.tracking[key] === undefined || order.tracking[key] === null || order.tracking[key] === "") {
      order.tracking[key] = tracking[key];
    }
  }
  order.tracking.purchaseEventId = order.purchaseEventId;

  return order;
}

const TERMINAL_STATUSES = new Set(["FAILED", "REFUNDED", "CHARGED_BACK"]);

function nextStatus(current, incoming) {
  const cur = current || "PENDING";
  if (TERMINAL_STATUSES.has(cur)) return cur;
  if (cur === "COMPLETED") {
    return incoming === "REFUNDED" || incoming === "CHARGED_BACK" ? incoming : cur;
  }
  if (cur === "EXPIRED") {
    return incoming === "COMPLETED" || incoming === "REFUNDED" || incoming === "CHARGED_BACK"
      ? incoming
      : cur;
  }
  return incoming || cur;
}

async function applyTransactionState(transaction, options) {
  if (!transaction || !transaction.id) return null;

  const order = await resolveOrder(transaction);

  const incoming = mapStatus(transaction.status);
  const resolved = nextStatus(order.status, incoming);

  const eventCreatedAt = options && options.createdAt ? String(options.createdAt) : "";
  if (eventCreatedAt) {
    const eventMs = Date.parse(eventCreatedAt);
    const lastMs = order.lastEventAt ? Date.parse(order.lastEventAt) : NaN;
    if (Number.isFinite(eventMs) && Number.isFinite(lastMs) && eventMs < lastMs) {
      if (resolved === order.status) {
        return order;
      }
    } else if (Number.isFinite(eventMs)) {
      order.lastEventAt = new Date(eventMs).toISOString();
    }
  }

  order.transactionId = transaction.id;
  order.amount = centsToReais(transaction.amount, order.amount);
  order.status = resolved;
  if (resolved === "COMPLETED" && !order.paidAt) {
    order.paidAt = transaction.paid_at || new Date().toISOString();
  }
  if (transaction.mode) order.mode = transaction.mode;
  if (transaction.pix && transaction.pix.expires_at) {
    order.dueDate = transaction.pix.expires_at;
  }
  order.gateway = "lezty";
  order.updatedAt = new Date().toISOString();

  await saveOrder(order);
  return order;
}

async function sendPurchaseForTransaction(order, transaction) {
  if (!order || !transaction) return { ok: false, skipped: true, reason: "MISSING_DATA" };

  const tracking = trackingFromTransaction(transaction, order);
  const purchaseEventId =
    safeString(order.purchaseEventId, 128) || tracking.purchaseEventId || transaction.id;
  order.purchaseEventId = purchaseEventId;

  const orderKey = order.identifier || metadataOf(transaction).orderId || transaction.id;
  const firstTime = await claimPurchase(orderKey);
  if (!firstTime) return { ok: true, skipped: true, reason: "DUPLICATE" };

  const customer = transaction.customer || {};
  const buyer = order.buyer || {};

  const userData = buildUserData({
    email: customer.email || buyer.email || "",
    phone: tracking.phone || buyer.phone || customer.phone || "",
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
    amount: centsToReais(transaction.amount, order.amount || CONFIG.price),
    orderId: transaction.id || order.transactionId || order.identifier,
    userData,
  });

  if (!result.ok) {
    await releasePurchase(orderKey);
  }

  order.metaPurchaseSent = Boolean(result.ok);
  order.metaPurchaseSentAt = result.ok ? new Date().toISOString() : null;
  order.metaPurchaseError = result.ok
    ? null
    : result.reason || result.error || "send_failed";
  order.updatedAt = new Date().toISOString();
  await saveOrder(order);

  return result;
}

async function reconcileTransaction(transaction, options) {
  const order = await applyTransactionState(transaction, options);
  if (!order) return null;

  const isPaid =
    mapStatus(transaction.status) === "COMPLETED" &&
    String(transaction.status || "").toLowerCase() === "paid";

  if (isPaid) {
    await sendPurchaseForTransaction(order, transaction);
  }

  return order;
}

module.exports = {
  applyTransactionState,
  reconcileTransaction,
  sendPurchaseForTransaction,
  trackingFromTransaction,
  metadataOf,
  centsToReais,
};
