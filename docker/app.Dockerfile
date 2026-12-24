# The web app and the API in one image. The API serves the built pages.
FROM node:24-alpine AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client ./
RUN npm run build

FROM node:24-alpine AS server
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server ./
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-alpine
# For backups. The version has to be at least that of the database.
RUN apk add --no-cache postgresql18-client
ENV NODE_ENV=production TZ=Asia/Kolkata HOST=0.0.0.0 PORT=4000 \
    WEB_DIR=/app/client/dist UPLOAD_DIR=/data/uploads CERT_DIR=/data/certs SECRET_FILE=/data/secret BACKUP_DIR=/backups
WORKDIR /app/server
COPY --from=server /app/server/package.json ./
COPY --from=server /app/server/node_modules ./node_modules
COPY --from=server /app/server/dist ./dist
COPY --from=client /app/client/dist /app/client/dist
RUN mkdir -p /data /backups && chown node:node /data /backups
USER node
VOLUME /data
EXPOSE 4000 4443
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/index.js"]
