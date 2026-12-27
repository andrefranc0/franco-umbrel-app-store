# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS builder
WORKDIR /app

ARG TS6_ROADIE_REF=v0.27.0

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    git \
  && rm -rf /var/lib/apt/lists/*

RUN git clone --depth 1 --branch "${TS6_ROADIE_REF}" \
    https://github.com/knkwebservices/ts6-roadie.git .

# Aplica o patch minimo para o painel web funcionar atras do app_proxy do UmbrelOS
RUN node -e '
  const fs = require("node:fs");

  // 1. Permite web.host 0.0.0.0 / :: na validacao de config.json
  const cfgPath = "src/config.ts";
  let cfg = fs.readFileSync(cfgPath, "utf8");
  const cfgTarget = "need([\x27127.0.0.1\x27, \x27::1\x27, \x27localhost\x27].includes(c.web.host), \x27web.host must be 127.0.0.1, ::1 or localhost (the dashboard is local-only for now)\x27);";
  const cfgReplace = "need([\x27127.0.0.1\x27, \x27::1\x27, \x27localhost\x27, \x270.0.0.0\x27, \x27::\x27].includes(c.web.host), \x27web.host must be 127.0.0.1, ::1, localhost, 0.0.0.0 or ::\x27);";
  if (!cfg.includes(cfgTarget)) throw new Error("Patch src/config.ts: trecho esperado nao encontrado");
  fs.writeFileSync(cfgPath, cfg.replace(cfgTarget, cfgReplace), "utf8");

  // 2. Libera Host headers via TSBOT_WEB_ALLOW_ANY_HOST=1 (para app_proxy do UmbrelOS)
  const srvPath = "src/cogs/web/server.ts";
  let srv = fs.readFileSync(srvPath, "utf8");
  const srvTarget = "if (!allowedHosts().has(host)) return json(res, 403, { error: \x27Not allowed.\x27 });";
  const srvReplace = "const allowAnyHost = process.env.TSBOT_WEB_ALLOW_ANY_HOST === \x271\x27 || process.env.TSBOT_WEB_ALLOW_ANY_HOST === \x27true\x27;\n    if (!allowAnyHost && !allowedHosts().has(host)) return json(res, 403, { error: \x27Not allowed.\x27 });";
  if (!srv.includes(srvTarget)) throw new Error("Patch src/cogs/web/server.ts: trecho esperado nao encontrado");
  fs.writeFileSync(srvPath, srv.replace(srvTarget, srvReplace), "utf8");
'

RUN npm ci && npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    ffmpeg \
    python3 \
  && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
  && chmod a+rx /usr/local/bin/yt-dlp \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    TSBOT_DATA=/data \
    TSBOT_WEB_ALLOW_ANY_HOST=1

COPY --from=builder /app/package.json /app/package-lock.json /app/config.example.json ./
COPY --from=builder /app/vendor ./vendor
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/assets ./assets
COPY docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh \
  && mkdir -p /data/logs /data/cogs

VOLUME ["/data"]
EXPOSE 8787

ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["node", "dist/index.js"]
