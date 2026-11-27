FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update \
 && apt-get install -y --no-install-recommends imagemagick ghostscript \
 && rm -rf /var/lib/apt/lists/*

FROM base AS deps
COPY package.json ./
RUN npm install --legacy-peer-deps --no-audit --no-fund

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM base AS runner
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY server.ts ./
COPY server ./server
COPY src ./src
COPY public ./public
COPY --from=build /app/dist ./dist

RUN mkdir -p /app/.data /app/public/clipped-papers/qp /app/public/clipped-papers/ms
EXPOSE 3000
CMD ["npx", "tsx", "server.ts"]
