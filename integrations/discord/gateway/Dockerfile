FROM node:26-bookworm-slim
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN git config --system --add safe.directory /repositories/openkore && git config --system --add safe.directory /repositories/rustkore && git config --system --add safe.directory /repositories/rustkore-dev
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
RUN mkdir -p /data && chown node:node /data
ENV DISCORD_SYNC_STATE_PATH=/data/gateway-state.sqlite
USER node
EXPOSE 8080
VOLUME ["/data"]
CMD ["node", "--env-file-if-exists=.env", "src/main.js"]
