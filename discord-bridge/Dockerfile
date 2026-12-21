FROM node:24-bookworm-slim

WORKDIR /app

# Build-Werkzeuge nur für den Installationsschritt
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
RUN npm install --omit=dev

COPY server.js ./

ENV NODE_ENV=production
EXPOSE 8787

CMD ["node", "server.js"]
