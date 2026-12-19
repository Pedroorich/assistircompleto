"use strict";

const CONFIG = require("./config");

/*
  Pedidos e trava de idempotência do Purchase.

  Em produção (Vercel) o filesystem é efêmero: configure Vercel KV / Upstash
  (KV_REST_API_URL + KV_REST_API_TOKEN) para persistência real. Sem KV, o
  armazenamento cai para memória do processo — suficiente para dev e para
  desduplicação por event_id da Meta, mas não sobrevive a cold starts.
*/

const memory = new Map();
const memoryClaims = new Set();
const memoryEvents = new Map();
const kvEnabled = Boolean(CONFIG.kvUrl && CONFIG.kvToken);

async function kvPipeline(commands) {
  const res = await fetch(CONFIG.kvUrl, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + CONFIG.kvToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error("KV_HTTP_" + res.status);
  return res.json();
}

async function getOrder(key) {
  if (!key) return null;

  if (kvEnabled) {
    try {
      const out = await kvPipeline([["GET", "doom:order:" + key]]);
      const raw = out && out[0] ? out[0].result : null;
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (err) {
      console.error("[store] KV get falhou:", err.message);
    }
  }

  return memory.get(key) || null;
}

async function saveOrder(order) {
  if (!order || !order.identifier) return;

  const payload = JSON.stringify(order);
  memory.set(order.identifier, order);
  if (order.transactionId) memory.set(order.transactionId, order);

  if (!kvEnabled) return;

  const commands = [["SET", "doom:order:" + order.identifier, payload, "EX", 2592000]];
  if (order.transactionId) {
    commands.push(["SET", "doom:order:" + order.transactionId, payload, "EX", 2592000]);
  }

  try {
    await kvPipeline(commands);
  } catch (err) {
    console.error("[store] KV set falhou:", err.message);
  }
}

async function claimPurchase(orderKey) {
  const key = "doom:purchase:" + orderKey;

  if (kvEnabled) {
    try {
      const out = await kvPipeline([["SET", key, "1", "NX", "EX", 604800]]);
      const result = out && out[0] ? out[0].result : null;
      if (result === "OK") return true;
      if (result === null) return false;
    } catch (err) {
      console.error("[store] KV claim falhou:", err.message);
    }
  }

  if (memoryClaims.has(key)) return false;
  memoryClaims.add(key);
  return true;
}

async function releasePurchase(orderKey) {
  const key = "doom:purchase:" + orderKey;
  memoryClaims.delete(key);
  if (!kvEnabled) return;
  try {
    await kvPipeline([["DEL", key]]);
  } catch (err) {
    console.error("[store] KV release falhou:", err.message);
  }
}

const EVENT_TTL_SECONDS = 7 * 24 * 60 * 60;

function memoryEventAlive(eventId, now) {
  const expiresAt = memoryEvents.get(eventId);
  if (!expiresAt) return false;
  if (expiresAt <= now) {
    memoryEvents.delete(eventId);
    return false;
  }
  return true;
}

async function claimEvent(eventId) {
  if (!eventId) return true;
  const key = "doom:event:" + eventId;

  if (kvEnabled) {
    try {
      const out = await kvPipeline([["SET", key, "1", "NX", "EX", EVENT_TTL_SECONDS]]);
      const result = out && out[0] ? out[0].result : null;
      if (result === "OK") return true;
      if (result === null) return false;
    } catch (err) {
      console.error("[store] KV claim evento falhou:", err.message);
    }
  }

  const now = Date.now();
  if (memoryEventAlive(eventId, now)) return false;
  if (memoryEvents.size > 5000) {
    for (const [id, exp] of memoryEvents) if (exp <= now) memoryEvents.delete(id);
  }
  memoryEvents.set(eventId, now + EVENT_TTL_SECONDS * 1000);
  return true;
}

async function releaseEvent(eventId) {
  if (!eventId) return;
  memoryEvents.delete(eventId);
  if (!kvEnabled) return;
  try {
    await kvPipeline([["DEL", "doom:event:" + eventId]]);
  } catch (err) {
    console.error("[store] KV release evento falhou:", err.message);
  }
}

module.exports = {
  getOrder,
  saveOrder,
  claimPurchase,
  releasePurchase,
  claimEvent,
  releaseEvent,
  kvEnabled,
};
