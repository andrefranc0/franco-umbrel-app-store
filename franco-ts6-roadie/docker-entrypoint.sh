#!/bin/sh
set -e

DATA_DIR="${TSBOT_DATA:-/data}"
mkdir -p "$DATA_DIR/logs" "$DATA_DIR/cogs"

CONFIG_FILE="$DATA_DIR/config.json"

if [ ! -f "$CONFIG_FILE" ]; then
  echo "[entrypoint] Criando configuracao inicial em $CONFIG_FILE..."
  node -e '
    const fs = require("node:fs");
    const cfg = JSON.parse(fs.readFileSync("/app/config.example.json", "utf8"));

    cfg.server = cfg.server || {};
    if (process.env.TS_SERVER_ADDRESS) cfg.server.address = process.env.TS_SERVER_ADDRESS;
    if (process.env.TS_SERVER_PASSWORD) cfg.server.password = process.env.TS_SERVER_PASSWORD;
    if (process.env.TS_SERVER_NICKNAME) cfg.server.nickname = process.env.TS_SERVER_NICKNAME;
    if (process.env.TS_HOME_CHANNEL) cfg.server.homeChannel = process.env.TS_HOME_CHANNEL;
    if (process.env.TS_HOME_CHANNEL_PASSWORD) cfg.server.homeChannelPassword = process.env.TS_HOME_CHANNEL_PASSWORD;

    if (process.env.TS_PREFIX) cfg.prefix = process.env.TS_PREFIX;
    if (process.env.TS_LOG_LEVEL) cfg.logLevel = process.env.TS_LOG_LEVEL;
    if (process.env.TS_PRIVILEGE_KEY) cfg.privilegeKey = process.env.TS_PRIVILEGE_KEY;

    if (process.env.TS_ADMINS) {
      cfg.admins = process.env.TS_ADMINS.split(",").map(s => s.trim()).filter(Boolean);
    }

    cfg.cogs = Array.isArray(cfg.cogs) ? cfg.cogs : ["core", "audio", "avatar", "playlists", "voteskip"];
    if (!cfg.cogs.includes("web")) cfg.cogs.push("web");

    cfg.web = cfg.web || {};
    cfg.web.host = "0.0.0.0";
    if (process.env.TS_WEB_PORT) cfg.web.port = Number(process.env.TS_WEB_PORT);
    if (process.env.TS_WEB_PUBLIC_URL) cfg.web.publicUrl = process.env.TS_WEB_PUBLIC_URL;

    fs.writeFileSync(process.argv[1], JSON.stringify(cfg, null, 2) + "\n", "utf8");
  ' "$CONFIG_FILE"
fi

exec "$@"
