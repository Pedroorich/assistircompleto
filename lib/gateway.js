"use strict";

const CONFIG = require("./config");

const STATUS_MAP = {
  pending: "PENDING",
  paid: "COMPLETED",
  expired: "EXPIRED",
  failed: "FAILED",
  refunded: "REFUNDED",
  chargeback: "CHARGED_BACK",
};

function mapStatus(status) {
  return STATUS_MAP[String(status || "").toLowerCase()] || "PENDING";
}

function gatewayError(gateway) {
  const err = gateway && gateway.body && gateway.body.error;
  return {
    status: gateway ? gateway.status : 0,
    type: err && err.type ? String(err.type) : "",
    code: err && err.code ? String(err.code) : "",
    message: err && err.message ? String(err.message) : "",
    param: err && err.param ? String(err.param) : "",
    requestId: err && err.request_id ? String(err.request_id) : "",
    details: err && err.details ? err.details : undefined,
  };
}

async function leztyFetch(pathname, options) {
  const opts = options || {};
  const headers = {
    Accept: "application/json",
    ...(opts.headers || {}),
  };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(CONFIG.leztyApiBase + pathname, {
    method: opts.method || "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(opts.timeoutMs || 20000),
  });

  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (_) {
    body = { raw: text.slice(0, 500) };
  }

  return { ok: res.ok, status: res.status, headers: res.headers, body };
}

function createPix(payload, idempotencyKey) {
  if (!CONFIG.leztyApiKey) {
    return Promise.resolve({
      ok: false,
      status: 503,
      body: { error: { type: "configuration_error", code: "missing_api_key", message: "LEZTY_API_KEY ausente" } },
    });
  }
  return leztyFetch("/v1/transactions", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + CONFIG.leztyApiKey,
      "Idempotency-Key": idempotencyKey,
    },
    body: payload,
  });
}

function getTransaction(id) {
  if (!CONFIG.leztyApiKey) {
    return Promise.resolve({
      ok: false,
      status: 503,
      body: { error: { type: "configuration_error", code: "missing_api_key", message: "LEZTY_API_KEY ausente" } },
    });
  }
  return leztyFetch("/v1/transactions/" + encodeURIComponent(id), {
    method: "GET",
    headers: { Authorization: "Bearer " + CONFIG.leztyApiKey },
  });
}

module.exports = { createPix, getTransaction, mapStatus, gatewayError };
