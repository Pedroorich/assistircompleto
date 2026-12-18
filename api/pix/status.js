"use strict";

const { handleStatus } = require("../../lib/pix");

module.exports = function handler(req, res) {
  return handleStatus(req, res);
};
