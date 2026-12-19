"use strict";

const crypto = require("crypto");

function digitsOnly(value) {
  return String(value || "").replace(/\D/g, "");
}

function normalizeName(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function isValidName(name) {
  return name.length >= 3 && name.length <= 120 && name.split(" ").length >= 2;
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;
}

function isValidPhone(phone) {
  return /^\d{10,11}$/.test(phone) && Number(phone.slice(0, 2)) >= 11;
}

function isValidCPF(cpf) {
  if (!/^\d{11}$/.test(cpf)) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(cpf[i]) * (10 - i);
  let d1 = (sum * 10) % 11;
  if (d1 === 10) d1 = 0;
  if (d1 !== Number(cpf[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(cpf[i]) * (11 - i);
  let d2 = (sum * 10) % 11;
  if (d2 === 10) d2 = 0;
  return d2 === Number(cpf[10]);
}

function cpfCheckDigits(base9) {
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(base9[i]) * (10 - i);
  let d1 = (sum * 10) % 11;
  if (d1 === 10) d1 = 0;
  sum = 0;
  const withD1 = base9 + String(d1);
  for (let i = 0; i < 10; i++) sum += Number(withD1[i]) * (11 - i);
  let d2 = (sum * 10) % 11;
  if (d2 === 10) d2 = 0;
  return String(d1) + String(d2);
}

function deriveDocument(seed) {
  const hash = crypto.createHash("sha256").update("doomsday:" + String(seed)).digest();
  let base = "";
  for (let i = 0; i < 9; i++) base += String(hash[i] % 10);
  if (/^(\d)\1{8}$/.test(base)) base = "12345678" + String(hash[9] % 10);
  return base + cpfCheckDigits(base);
}

function resolveDocument(candidate, phone) {
  const provided = digitsOnly(candidate);
  if (isValidCPF(provided)) return provided;

  const fallback = digitsOnly(process.env.LEZTY_DEFAULT_DOCUMENT || "");
  if (isValidCPF(fallback)) return fallback;

  return deriveDocument(phone);
}

function sanitizeUtms(raw) {
  const allowed = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const key of allowed) {
    const value = raw[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim().slice(0, 200);
  }
  return out;
}

function safeString(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max || 512) : "";
}

function isHttpUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch (_) {
    return false;
  }
}

module.exports = {
  digitsOnly,
  normalizeName,
  isValidName,
  isValidEmail,
  isValidPhone,
  isValidCPF,
  deriveDocument,
  resolveDocument,
  sanitizeUtms,
  safeString,
  isHttpUrl,
};
