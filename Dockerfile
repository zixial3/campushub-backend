# syntax=docker/dockerfile:1
# CampusHub API: multi-stage production image.
#   docker build -t campushub-backend .
#   docker run -p 5000:5000 -e MONGODB_URI=... -e JWT_SECRET=... campushub-backend
#
# Node 22 rather than 20: Node 20 reached end-of-life in April 2026, and 22 is
# what the project is developed and tested on.

ARG NODE_IMAGE=node:22-alpine

# ---- Stage 1: compile TypeScript to dist/ ----
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: mongodb-memory-server's postinstall downloads a ~100 MB
# mongod binary that only the tests use. Nothing the build needs runs scripts.
RUN npm ci --ignore-scripts
COPY tsconfig.json tsconfig.build.json ./
COPY shared ./shared
COPY src ./src
RUN npm run build

# ---- Stage 2: minimal runtime with production dependencies only ----
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=5000
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
# The official image ships a non-root "node" user; never run the API as root.
USER node
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/v1/health" > /dev/null || exit 1
CMD ["node", "dist/src/server.js"]
