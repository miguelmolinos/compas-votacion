FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
COPY server ./server

# Build production frontend bundle
RUN npm install --no-save vite @vitejs/plugin-react && npm run build && npm prune --omit=dev

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV COMPAS_DB_PATH=/data/compas.sqlite

VOLUME ["/data"]
EXPOSE 3000

CMD ["node", "server/index.js"]
