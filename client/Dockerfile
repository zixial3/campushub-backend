# syntax=docker/dockerfile:1
# CampusHub client: build the React app, serve it with unprivileged Nginx.
# The build context must be the repository root, because the client imports
# the shared API types from ../shared:
#   docker build -f client/Dockerfile -t campushub-client .

# ---- Stage 1: build the static bundle ----
FROM node:22-alpine AS build
WORKDIR /app
COPY shared ./shared
COPY client/package.json client/package-lock.json ./client/
RUN cd client && npm ci
COPY client ./client
# Baked into the bundle at build time. The default, /api/v1, is same-origin:
# Nginx below proxies it to the API (Docker Compose). For a separately hosted
# API, pass its full URL, e.g. https://api.example.com/api/v1.
ARG VITE_API_BASE_URL=/api/v1
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
RUN cd client && npm run build

# ---- Stage 2: static file server (non-root, listens on 8080) ----
FROM nginxinc/nginx-unprivileged:1.29-alpine AS runtime
# Where /api is proxied; the template is rendered by the image's entrypoint.
ENV API_UPSTREAM=http://backend:5000
COPY client/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/client/dist /usr/share/nginx/html
EXPOSE 8080
