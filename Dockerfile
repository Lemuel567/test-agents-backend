# syntax=docker/dockerfile:1
# SENTINEL for a server: the engine and the web pages in one container. The README explains it under "Put it online".
# Accounts and reports are kept in /data. Attach a disk there, or they are gone after the next update.

FROM node:24-bookworm-slim AS pages
WORKDIR /pages
ADD https://github.com/Lemuel567/test-agent-frontend.git#main .
RUN npm ci --no-audit --no-fund && npm run build

FROM node:24-bookworm-slim AS packages
WORKDIR /app
COPY package.json package-lock.json ./
# Without the browser part: a browser needs much more memory, and cannot protect itself well inside a container.
RUN npm ci --omit=dev --omit=optional --no-audit --no-fund

FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 FRONTEND_DIR=/app/pages LOCK_CHECKS=1
WORKDIR /app
COPY --from=packages /app/node_modules node_modules
COPY --from=pages /pages/dist pages
COPY package.json ./
COPY src src
COPY --chmod=755 container/start.sh /usr/local/bin/start-sentinel
EXPOSE 4000
ENTRYPOINT ["start-sentinel"]
CMD ["node", "--disable-warning=ExperimentalWarning", "src/index.js"]
