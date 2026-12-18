"use strict";

const fs = require("fs");
const path = require("path");

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

const root = path.resolve(__dirname, "..");
loadEnv(path.join(root, ".env"));

const CONFIG = {
  root,
  port: Number(process.env.PORT || 3000),
  publicUrl: (process.env.PUBLIC_URL || "").replace(/\/$/, ""),

  duckPublicKey: process.env.DUCK_PUBLIC_KEY || "",
  duckSecretKey: process.env.DUCK_SECRET_KEY || "",
  duckApiBase: (process.env.DUCK_API_BASE || "https://api.duckoficial.com").replace(/\/$/, ""),
  duckWebhookToken: process.env.DUCK_WEBHOOK_TOKEN || "",
  duckDefaultDocument: process.env.DUCK_DEFAULT_DOCUMENT || "",

  splitWorkspaceId: process.env.SPLIT_WORKSPACE_ID || "",
  splitPercentage: Number(process.env.SPLIT_PERCENTAGE || 0),

  price: 10.0,
  productId: "doomsday-acesso",
  productName: "Vingadores: Doomsday - Acesso Completo Dublado",
  bumpPrice: Number(process.env.BUMP_PRICE || 17.9),
  bumpTotal: Number((Number(process.env.BUMP_PRICE || 17.9) + 10).toFixed(2)),
  bumpProductId: "watcha-acesso",
  bumpProductName: "Watcha - Filmes, Series, Animes e Doramas em 4K sem anuncios",
  watchaUrl: process.env.WATCHA_URL || "https://watcha.one/",
  pixExpirationMinutes: Number(process.env.PIX_EXPIRATION_MINUTES || 30),

  metaPixelId: process.env.META_PIXEL_ID || "1158749013797767",
  metaCapiToken: process.env.META_CAPI_TOKEN || "",
  metaApiVersion: process.env.META_API_VERSION || "v21.0",

  whatsappRedirectUrl:
    process.env.WHATSAPP_REDIRECT_URL ||
    "https://wa.me/5511950215035?text=Oi%20acabei%20de%20comprar%20o%20acesso%20do%20filme%2C%20me%20passa%20o%20link%20para%20eu%20assistir",

  kvUrl: (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/$/, ""),
  kvToken: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "",
};

module.exports = CONFIG;
