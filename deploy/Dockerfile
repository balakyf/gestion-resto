# Au Village · one image with the API and the screens (nothing loaded from the internet: fonts and icons are bundled).
# Build from the repository root:  docker compose -f deploy/docker-compose.yml build
FROM node:22-bookworm-slim AS server
WORKDIR /app
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci
COPY server server
RUN cd server && npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS client
WORKDIR /app
COPY client/package.json client/package-lock.json client/
RUN cd client && npm ci
COPY client client
RUN cd client && npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 COOKIE_SECURE=1 TZ=Africa/Lome
WORKDIR /app
COPY --from=server /app/server/package.json server/package.json
COPY --from=server /app/server/node_modules server/node_modules
COPY --from=server /app/server/dist server/dist
COPY --from=server /app/server/migrations server/migrations
COPY --from=client /app/client/dist client/dist
WORKDIR /app/server
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/src/index.js"]
