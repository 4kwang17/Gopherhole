# UNTESTED: Docker was not available on the machine this file was written on, so this
# image has never been built. The steps mirror what was run by hand there (`npm ci`,
# `npm run build`, `node packages/server/dist/main.js`).
#
# One container serves Gopher on GOPHER_PORT (7070) and HTTP on PORT (8080). It runs as
# the unprivileged `node` user, so it cannot bind port 70 itself: map external port 70
# to 7070 on the host or platform (fly.toml does this).
#
#   docker build -t gopherhole .
#   docker run --rm -p 70:7070 -p 8080:8080 -e GOPHER_PUBLIC_HOST=localhost -e GOPHER_PUBLIC_PORT=70 gopherhole

# --- build: install everything, build the web client and the server bundle ----------
FROM node:26-slim AS build
WORKDIR /app
COPY . .
RUN npm ci --no-audit --no-fund
RUN npm run build
# The runtime stage copies bench/results; make sure it exists even when no runs are recorded.
RUN mkdir -p bench/results

# --- runtime: Node.js and the built files only ---------------------------------------
# The server bundle (packages/server/dist/main.js) includes all its dependencies, so no
# node_modules is needed. Paths are resolved from the bundle's location, so the layout
# below must match the repository's.
FROM node:26-slim AS runtime
ENV NODE_ENV=production \
    GOPHER_PORT=7070 \
    PORT=8080
WORKDIR /app
COPY --from=build /app/packages/server/dist ./packages/server/dist
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/bench/results ./bench/results
# Files stay owned by root: the server only reads them.
USER node
EXPOSE 7070 8080
CMD ["node", "--enable-source-maps", "packages/server/dist/main.js"]
