# ---------- build ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
RUN npm ci -w @s7/worker --include-workspace-root=false
COPY apps/worker apps/worker
RUN npm -w @s7/worker run build && npm prune -w @s7/worker --omit=dev && mkdir -p apps/worker/node_modules

# ---------- runtime: LibreOffice (pptx/docx → pdf), poppler (pdf → png), ffmpeg (video → HLS) ----------
FROM node:22-bookworm-slim
ENV NODE_ENV=production TZ=Asia/Almaty
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libreoffice-impress libreoffice-writer libreoffice-calc \
      poppler-utils ffmpeg \
      fonts-dejavu fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea fonts-noto-core \
      ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/worker/node_modules ./apps/worker/node_modules
COPY --from=build /app/apps/worker/dist ./apps/worker/dist
COPY --from=build /app/apps/worker/package.json ./apps/worker/package.json
RUN chown -R node:node /app
USER node
ENV HOME=/tmp
WORKDIR /app/apps/worker
CMD ["node", "dist/main.js"]
