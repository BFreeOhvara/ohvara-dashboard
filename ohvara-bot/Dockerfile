FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src
ENV NODE_ENV=production WA_AUTH_DIR=/data/wa-auth PORT=8080
# /data must be a persistent volume: it holds the WhatsApp login
VOLUME ["/data"]
EXPOSE 8080
CMD ["node", "src/index.js"]
