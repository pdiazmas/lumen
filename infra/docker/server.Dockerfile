# Imagen del servidor de LUMEN, que también sirve la app para el navegador. Construcción por etapas, usuario sin privilegios y sistema de archivos de solo lectura.
# El núcleo de cifrado de los chats para el navegador (packages/crypto/rust): aparte, porque solo aquí hace falta Rust.
FROM rust:1.97.0-alpine AS crypto
RUN apk add --no-cache musl-dev nodejs
ARG WASM_BINDGEN=wasm-bindgen-0.2.130-x86_64-unknown-linux-musl
RUN wget -qO /tmp/wasm-bindgen.tar.gz "https://github.com/wasm-bindgen/wasm-bindgen/releases/download/0.2.130/$WASM_BINDGEN.tar.gz" \
 && echo "9687f3bb551b9f66f37ed32a40d7913a00f7962db653054e56857bc306c3227f  /tmp/wasm-bindgen.tar.gz" | sha256sum -c - \
 && tar -xzf /tmp/wasm-bindgen.tar.gz -C /tmp \
 && install "/tmp/$WASM_BINDGEN/wasm-bindgen" /usr/local/bin/
WORKDIR /crypto
COPY packages/crypto/rust rust
COPY packages/crypto/scripts scripts
RUN node scripts/build-wasm.mjs web

FROM node:24-alpine AS build
WORKDIR /repo
RUN corepack enable
# En esta etapa no hay Rust: el núcleo llega ya compilado.
ENV LUMEN_CRYPTO_WASM=skip
COPY . .
COPY --from=crypto /crypto/wasm packages/crypto/wasm
RUN pnpm install --frozen-lockfile --filter "@lumen/server..." --filter "@lumen/mobile..." \
 && pnpm --filter "@lumen/server..." --filter "@lumen/mobile^..." build \
 && pnpm --filter @lumen/server --prod deploy --legacy /out
# Sin dirección, la web llama al mismo sitio que la sirve.
# Dos procesos: Metro abre uno por núcleo, y en Render se comen los 8 GB que hay para compilar.
RUN EXPO_PUBLIC_API_URL= CI=1 EXPO_NO_TELEMETRY=1 pnpm --filter @lumen/mobile export:web \
    --max-workers 2 --output-dir /web

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
# Parches del sistema, ffmpeg para recodificar los vídeos de Social sin metadatos (SEC-31), y fuera
# npm, corepack y yarn: el servidor no los necesita en ejecución.
RUN apk upgrade --no-cache \
 && apk add --no-cache ffmpeg \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY --from=build --chown=node:node /out /app
COPY --from=build --chown=node:node /web /app/web
ENV WEB_DIR=/app/web
# El código ya compilado va en la imagen: al despertar, el servidor tarda unos segundos menos.
ENV NODE_COMPILE_CACHE=/app/.cache
RUN install -d -o node -g node .cache
USER node
RUN node -e "require('./dist/app.module.js'); require('node:module').flushCompileCache()" && ls .cache/*
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD ["node", "-e", "fetch('http://127.0.0.1:3000/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]

# Copias de seguridad (NFR-16): la misma imagen con las herramientas de PostgreSQL, que el servidor no necesita.
FROM runtime AS backup
USER root
RUN apk add --no-cache postgresql18-client
USER node
HEALTHCHECK NONE
ENTRYPOINT ["node", "dist/ops/backup.js"]
CMD ["copia"]

# La etapa por defecto es el servidor.
FROM runtime AS server
