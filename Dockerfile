# syntax=docker/dockerfile:1
# Multi-stage: build com TypeScript + compilação nativa do better-sqlite3,
# runtime mínimo, usuário não-root.
# better-sqlite3 não tem prebuilt para todo alvo: o build stage instala as
# ferramentas de compilação (python3/make/g++) e compila o módulo nativo;
# o runtime só copia o node_modules já compilado e podado (sem dev deps).
# Base Node 24.24.0 LTS (A32, 10/12/2026): Node 25 está EOL sem correção
# (baseline v2.7) — migrado para a linha LTS 24, mesma versão do engines/CI.
FROM node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS runtime
ENV NODE_ENV=production
WORKDIR /app
# Atualiza os pacotes Debian (a imagem base traz versões com CVEs corrigidas
# no bookworm-security) e remove o npm/npx do runtime: o npm embarcado na
# imagem base traz dependências com HIGH/CRITICAL (tar, cross-spawn,
# pacote, sigstore...) e não é necessário em runtime — o app roda só com `node`.
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
RUN groupadd -r pixmock && useradd -r -g pixmock pixmock \
  && mkdir -p /app/data && chown pixmock:pixmock /app/data
COPY package.json package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER pixmock
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>{process.exit(r.ok?0:1)}).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
