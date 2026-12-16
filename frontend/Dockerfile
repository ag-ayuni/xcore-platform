# No "# syntax=" line on purpose: it makes BuildKit download an extra frontend image from Docker Hub.
# BASE_REGISTRY lets you pull the official base images from a mirror when Docker Hub is unreachable,
# e.g. BASE_REGISTRY=public.ecr.aws/docker/library/  (set it in .env; keep the trailing slash).
ARG BASE_REGISTRY=

# ---------- build the SPA
FROM ${BASE_REGISTRY}node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---------- serve with the official nginx image, hardened to run without root (uid 101, port 8080)
FROM ${BASE_REGISTRY}nginx:1.27-alpine AS runtime
RUN rm -f /etc/nginx/conf.d/default.conf \
 && sed -i -e '/^user /d' -e 's|^pid .*|pid /tmp/nginx.pid;|' /etc/nginx/nginx.conf \
 && chown -R nginx:nginx /var/cache/nginx /usr/share/nginx/html
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY nginx/proxy_params.inc /etc/nginx/conf.d/proxy_params.inc
COPY --from=build --chown=nginx:nginx /app/dist /usr/share/nginx/html
USER nginx
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
