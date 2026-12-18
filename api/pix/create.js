"use strict";

const { handleCreate } = require("../../lib/pix");

module.exports = function handler(req, res) {
  return handleCreate(req, res);
};
