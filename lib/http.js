"use strict";

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", Buffer.byteLength(body));
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(body);
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === "object") return resolve(req.body);
      try {
        return resolve(req.body ? JSON.parse(req.body) : {});
      } catch (_) {
        return reject(new Error("INVALID_JSON"));
      }
    }

    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("PAYLOAD_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (_) {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", reject);
  });
}

function readRawBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("PAYLOAD_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function clientIp(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "")
    .split(",")[0]
    .trim();
  return forwarded || (req.socket && req.socket.remoteAddress) || "unknown";
}

function baseUrl(req) {
  const configured = process.env.PUBLIC_URL || "";
  if (configured) return configured.replace(/\/$/, "");
  const origin = req.headers.origin;
  if (origin && /^https?:\/\/[^\s]+$/i.test(origin)) return origin.replace(/\/$/, "");
  const host = req.headers.host;
  return host ? "http://" + host : "";
}

function parseUrl(req) {
  const host = req.headers.host || "localhost";
  try {
    return new URL(req.url, "http://" + host);
  } catch (_) {
    return new URL("/", "http://" + host);
  }
}

module.exports = { sendJson, readBody, readRawBody, clientIp, baseUrl, parseUrl };
