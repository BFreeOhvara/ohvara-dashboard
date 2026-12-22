FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src
COPY assets ./assets
ENV NODE_ENV=production WA_AUTH_DIR=/data/wa-auth PORT=8080
# /data must be a persistent volume (on Railway: a volume mounted at /data; Railway rejects the VOLUME keyword)
EXPOSE 8080
CMD ["node", "src/index.js"]
