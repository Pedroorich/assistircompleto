"use strict";

const { handleDuckWebhook } = require("../../lib/webhook");

module.exports = function handler(req, res) {
  return handleDuckWebhook(req, res);
};
