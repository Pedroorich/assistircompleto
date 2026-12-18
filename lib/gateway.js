"use strict";

const CONFIG = require("./config");

async function duckFetch(pathname, options) {
  const res = await fetch(CONFIG.duckApiBase + pathname, {
    ...options,
    signal: AbortSignal.timeout(20000),
    headers: {
      "Content-Type": "application/json",
      "x-public-key": CONFIG.duckPublicKey,
      "x-secret-key": CONFIG.duckSecretKey,
      ...(options && options.headers ? options.headers : {}),
    },
  });

  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (_) {
    body = { raw: text };
  }

  return { ok: res.ok, status: res.status, body };
}

function createPix(payload) {
  return duckFetch("/api/v1/gateway/pix/receive", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

function getTransaction({ id, externalId }) {
  const query = id
    ? "id=" + encodeURIComponent(id)
    : "externalId=" + encodeURIComponent(externalId);
  return duckFetch("/api/v1/transactions?" + query, { method: "GET" });
}

function mapStatus(status) {
  switch (String(status || "").toUpperCase()) {
    case "COMPLETED":
      return "COMPLETED";
    case "FAILED":
      return "FAILED";
    case "REFUNDED":
      return "REFUNDED";
    case "CHARGED_BACK":
      return "CHARGED_BACK";
    default:
      return "PENDING";
  }
}

module.exports = { createPix, getTransaction, mapStatus };
