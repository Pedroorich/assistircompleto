/* =========================================================
   Servidor local de desenvolvimento.
   Em produção o site roda na Vercel (estático + api/).
   Rodar: node dev-server.js  →  http://localhost:3000
   ========================================================= */

"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

const CONFIG = require("./lib/config");
const { handleCreate, handleStatus } = require("./lib/pix");
const { handleLeztyWebhook } = require("./lib/webhook");
const { sendJson, readRawBody } = require("./lib/http");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

const BLOCKED_ROOT = new Set([
  ".env",
  ".env.example",
  ".git",
  ".gitignore",
  "dev-server.js",
  "server.js",
  "package.json",
  "package-lock.json",
  "vercel.json",
  "README.md",
  "lib",
  "api",
  "data",
  "node_modules",
]);

function serveStatic(req, res, urlPath) {
  let rel;
  try {
    rel = decodeURIComponent(urlPath);
  } catch (_) {
    return sendJson(res, 400, { ok: false, error: "BAD_PATH" });
  }

  if (rel === "/" || rel === "") rel = "/index.html";
  const clean = path.normalize(rel).replace(/^([/\\])+/, "");
  const segments = clean.split(/[\\/]/);

  if (segments.some((part) => part.startsWith(".")) || BLOCKED_ROOT.has(segments[0])) {
    return sendJson(res, 404, { ok: false, error: "NOT_FOUND" });
  }

  let file = path.resolve(CONFIG.root, clean);
  if (file !== CONFIG.root && !file.startsWith(CONFIG.root + path.sep)) {
    return sendJson(res, 404, { ok: false, error: "NOT_FOUND" });
  }

  let ext = path.extname(file).toLowerCase();
  if (!ext) {
    file += ".html";
    ext = ".html";
  }
  const type = MIME[ext];
  if (!type) return sendJson(res, 404, { ok: false, error: "NOT_FOUND" });

  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      return sendJson(res, 404, { ok: false, error: "NOT_FOUND" });
    }

    const range = req.headers.range;
    if (range && /^bytes=/.test(range)) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = Math.max(0, parseInt(parts[0], 10) || 0);
      const end = parts[1] ? Math.min(parseInt(parts[1], 10), stat.size - 1) : stat.size - 1;

      if (start >= stat.size || end < start) {
        res.writeHead(416, { "Content-Range": "bytes */" + stat.size });
        return res.end();
      }

      res.writeHead(206, {
        "Content-Type": type,
        "Content-Range": "bytes " + start + "-" + end + "/" + stat.size,
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
      });

      if (req.method === "HEAD") return res.end();
      return fs.createReadStream(file, { start, end }).pipe(res);
    }

    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": stat.size,
      "Accept-Ranges": "bytes",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
    });

    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://" + (req.headers.host || "localhost"));

  try {
    if (url.pathname === "/api/pix/create") return await handleCreate(req, res);
    if (url.pathname === "/api/pix/status") return await handleStatus(req, res);
    if (url.pathname === "/api/webhooks/lezty") {
      let rawBody = Buffer.alloc(0);
      if (req.method === "POST") {
        try {
          rawBody = await readRawBody(req, 256 * 1024);
        } catch (err) {
          if (err.message === "PAYLOAD_TOO_LARGE") {
            return sendJson(res, 413, { ok: false, error: "PAYLOAD_TOO_LARGE" });
          }
          throw err;
        }
      }
      const result = await handleLeztyWebhook({
        method: req.method,
        headers: req.headers,
        rawBody,
      });
      return sendJson(res, result.status, result.body);
    }

    if (url.pathname === "/api/health") {
      const key = CONFIG.leztyApiKey || "";
      const mode = key.startsWith("sk_test_") ? "test" : key.startsWith("sk_live_") ? "live" : "unconfigured";
      return sendJson(res, 200, {
        ok: true,
        gateway: "lezty",
        gatewayConfigured: Boolean(key),
        gatewayMode: mode,
        webhookSecret: Boolean(CONFIG.leztyWebhookSecret || CONFIG.leztyWebhookSecretPrevious),
        metaCapi: Boolean(CONFIG.metaCapiToken),
        pixel: CONFIG.metaPixelId,
      });
    }

    if (req.method === "GET" || req.method === "HEAD") {
      return serveStatic(req, res, url.pathname);
    }

    return sendJson(res, 405, { ok: false, error: "METHOD_NOT_ALLOWED" });
  } catch (err) {
    console.error("[erro]", err);
    return sendJson(res, 500, { ok: false, error: "INTERNAL" });
  }
});

server.listen(CONFIG.port, () => {
  const key = CONFIG.leztyApiKey || "";
  const gatewayStatus = key.startsWith("sk_test_")
    ? "modo teste"
    : key.startsWith("sk_live_")
      ? "modo produção"
      : key
        ? "chave configurada"
        : "LEZTY_API_KEY ausente";
  console.log("=================================================");
  console.log("  DOOMSDAY — dev server");
  console.log("  Site:   http://localhost:" + CONFIG.port);
  console.log("  Pixel:  " + CONFIG.metaPixelId);
  console.log("  Gateway: Lezty Pay (" + gatewayStatus + ")");
  console.log("  Webhook: " + (CONFIG.leztyWebhookSecret ? "segredo configurado" : "LEZTY_WEBHOOK_SECRET ausente"));
  console.log("  CAPI:   " + (CONFIG.metaCapiToken ? "token configurado" : "META_CAPI_TOKEN ausente"));
  console.log("  KV:     " + (CONFIG.kvUrl ? "configurado" : "memória local"));
  console.log("=================================================");
});
