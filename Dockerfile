# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
ARG SOURCE=https://github.com/Nuggets75/faf-scoreboard
LABEL org.opencontainers.image.title="FAF Scoreboard" \
      org.opencontainers.image.description="Remote controlled OBS scoreboard server" \
      org.opencontainers.image.source=$SOURCE
ENV NODE_ENV=production PORT=8097 DATA_DIR=/data
WORKDIR /app
COPY package.json ./
COPY server/ ./server/
COPY shared/ ./shared/
COPY --from=build /app/dist/ ./dist/
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8097
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --start-interval=2s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:${PORT}/healthz || exit 1
CMD ["node", "server/index.js"]
