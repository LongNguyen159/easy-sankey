FROM node:24.23.0-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build:web && npm prune --omit=dev

FROM node:24.23.0-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 WRITER_STATE_DIR=/writer-state
RUN mkdir /writer-state && chown node:node /writer-state
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.web-dist ./.web-dist
COPY --from=build /app/dist/easy-sankey/browser ./dist/easy-sankey/browser
COPY --from=build /app/prisma/migrations ./prisma/migrations
USER node
EXPOSE 8080
CMD ["node", ".web-dist/server.cjs"]
