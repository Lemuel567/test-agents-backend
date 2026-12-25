# SENTINEL for a server: the engine and the web pages in one container. The README explains it under "Put it online".
# Accounts and reports are kept in the database at DATABASE_URL, or else in /data. Attach a disk there, or they are gone after the next update.

FROM node:24-bookworm-slim AS pages
WORKDIR /pages
ADD https://github.com/Lemuel567/test-agent-frontend/archive/refs/heads/main.tar.gz pages.tar.gz
RUN tar -xzf pages.tar.gz --strip-components=1 && npm ci --no-audit --no-fund && npm run build

FROM node:24-bookworm-slim AS app
WORKDIR /app
COPY package.json package-lock.json ./
# Without the browser part: a browser needs much more memory, and cannot protect itself well inside a container.
RUN npm ci --omit=dev --omit=optional --no-audit --no-fund
COPY src src
COPY container/warm-up.js container/
# What Node compiles on the way is kept in "cache". With it, a check on a slow server takes about a third less time.
# It is handed over to root afterwards: what runs in the container later on may read it, but not change it.
RUN install -d -o node cache && setpriv --reuid=node --regid=node --clear-groups env NODE_COMPILE_CACHE=/app/cache node container/warm-up.js && chown -R root:root cache && chmod -R a+rX cache

FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 FRONTEND_DIR=/app/pages LOCK_CHECKS=1 NODE_COMPILE_CACHE=/app/cache
WORKDIR /app
COPY --from=app /app/node_modules node_modules
COPY --from=app /app/cache cache
COPY --from=pages /pages/dist pages
COPY package.json ./
COPY src src
COPY --chmod=755 container/start.sh /usr/local/bin/start-sentinel
EXPOSE 4000
ENTRYPOINT ["start-sentinel"]
CMD ["node", "--disable-warning=ExperimentalWarning", "src/index.js"]
