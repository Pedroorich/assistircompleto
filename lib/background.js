"use strict";

let vercelWaitUntil = null;
try {
  vercelWaitUntil = require("@vercel/functions").waitUntil;
} catch (_) {
  vercelWaitUntil = null;
}

function runInBackground(task) {
  const promise = Promise.resolve()
    .then(task)
    .catch((err) => {
      console.error("[bg] tarefa falhou:", err && err.message ? err.message : err);
    });

  if (typeof vercelWaitUntil === "function") {
    try {
      vercelWaitUntil(promise);
    } catch (_) {}
  }
  return promise;
}

module.exports = { runInBackground };
