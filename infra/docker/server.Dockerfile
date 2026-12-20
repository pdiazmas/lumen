# Imagen del servidor de LUMEN. Construcción en dos etapas, usuario sin privilegios y sistema de archivos de solo lectura.
FROM node:24-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile --filter "@lumen/server..." \
 && pnpm --filter "@lumen/server..." build \
 && pnpm --filter @lumen/server --prod deploy --legacy /out

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:3000/v1/health || exit 1
CMD ["node", "dist/main.js"]
