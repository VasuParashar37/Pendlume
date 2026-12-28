FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@10.12.1
COPY . .
RUN pnpm install --frozen-lockfile && pnpm exec prisma generate && pnpm build
ENV NODE_ENV=production HOST=0.0.0.0
USER node
EXPOSE 3000
CMD ["node","apps/api/dist/index.js"]
