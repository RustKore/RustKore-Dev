FROM node:26-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
USER node
EXPOSE 8080
VOLUME ["/data"]
CMD ["node", "--env-file-if-exists=.env", "src/main.js"]
