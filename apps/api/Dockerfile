# ---------- build ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
RUN npm ci -w @s7/api --include-workspace-root=false
COPY apps/api apps/api
RUN npm -w @s7/api run build && npm prune -w @s7/api --omit=dev && mkdir -p apps/api/node_modules

# ---------- runtime ----------
FROM node:22-bookworm-slim
# DejaVu: Cyrillic font for contract PDFs
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production TZ=Asia/Almaty
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY apps/api/docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh && chown -R node:node /app
USER node
WORKDIR /app/apps/api
EXPOSE 3000
ENTRYPOINT ["/docker-entrypoint.sh"]
