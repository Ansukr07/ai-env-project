FROM node:22-alpine

WORKDIR /workspace
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json ./server/package.json
RUN pnpm install --frozen-lockfile --filter campus-green-quiz-api...
COPY server/src ./server/src
WORKDIR /workspace/server
ENV NODE_ENV=production
EXPOSE 4000
CMD ["node", "src/index.js"]
