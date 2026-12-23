# 🏗️ Stage 1️⃣: Build
# --platform=$BUILDPLATFORM: this stage emits only static files (Vite SPA +
# Astro landing), nothing arch-specific — so multi-arch builds run the heavy
# JS build once natively instead of emulating it under QEMU per target arch.
# The production nginx stage stays flag-less so it builds per target arch.
FROM --platform=$BUILDPLATFORM node:24.22.1 AS build-stage

WORKDIR /app

# Deployment configuration (API origin, analytics keys, CSP hosts) enters at
# container start via the entrypoint's runtime env — it is NOT baked here.
# Build args carry only build-identity values, build-time feature flags and the
# Sentry source-map upload credentials (compose interpolates them from the user's
# self-hosting/.env; that file itself is NEVER copied into the image — it contains DB passwords +
# auth secrets that must not leak into pushed image layers).
ARG VITE_SENTRY_RELEASE=
ARG VITE_APP_COMMIT_HASH=
ARG VITE_PREMIUM_ON_SALE=
ARG SENTRY_AUTH_TOKEN=
ARG SENTRY_ORG=
ARG SENTRY_PROJECT=

# Copy root-level package files and post-install script
COPY package*.json ./
COPY post-install.sh ./
COPY patches ./patches
RUN chmod +x ./post-install.sh

# Copy package files for workspaces
COPY packages/frontend/package*.json ./packages/frontend/
COPY packages/landing/package*.json ./packages/landing/

# Install dependencies
RUN npm ci

# Materialize a minimal .env.production from build args. vite.config.js does
# loadEnv from /app, so it picks these up at build time. Only VITE_* values
# end up inlined into the bundle (Vite's prefix filter for client-side env).
# Deployment values are absent on purpose: the SPA reads them at runtime from
# window.__APP_CONFIG__ (written by the container entrypoint).
RUN printf '%s\n' \
    "VITE_SENTRY_RELEASE=$VITE_SENTRY_RELEASE" \
    "VITE_APP_COMMIT_HASH=$VITE_APP_COMMIT_HASH" \
    "VITE_PREMIUM_ON_SALE=$VITE_PREMIUM_ON_SALE" \
    "SENTRY_AUTH_TOKEN=$SENTRY_AUTH_TOKEN" \
    "SENTRY_ORG=$SENTRY_ORG" \
    "SENTRY_PROJECT=$SENTRY_PROJECT" \
    > /app/.env.production

# Copy the rest of the code
COPY tsconfig.json ./
COPY packages/shared ./packages/shared
COPY packages/frontend ./packages/frontend
COPY packages/landing ./packages/landing

# vue-tsc + vite exceed Node's default heap on hosts with less than ~16 GB RAM
# (the default scales with system memory), so the heap is set explicitly.
ARG NODE_BUILD_HEAP_MB=6144

# Build frontend SPA
WORKDIR /app/packages/frontend
RUN NODE_OPTIONS="--max-old-space-size=$NODE_BUILD_HEAP_MB" npm run build

# Build Astro landing
WORKDIR /app/packages/landing
RUN NODE_OPTIONS="--max-old-space-size=$NODE_BUILD_HEAP_MB" npm run build

# 🚀 Stage 2️⃣: Production
FROM nginx:1.27-alpine AS production-stage

LABEL org.opencontainers.image.source="https://github.com/letehaha/moneymatter"

# The Sentry release is the only baked runtime fallback: it must match the
# source maps CI uploaded while building this exact image, so it ships inside
# the image instead of being supplied per deployment. Everything else the
# entrypoint reads comes purely from the container's runtime env.
ARG VITE_SENTRY_RELEASE=
ENV DEFAULT_SENTRY_RELEASE=$VITE_SENTRY_RELEASE

# envsubst (gettext) renders CSP placeholders into nginx.conf at container start.
RUN apk add --no-cache gettext

# Create app directories with proper permissions
RUN mkdir -p /app /landing /etc/nginx/includes /etc/nginx/templates \
    && touch /etc/nginx/nginx.conf \
    && chown nginx:nginx /app /landing /etc/nginx/includes /etc/nginx/nginx.conf

# Copy built assets
COPY --from=build-stage --chown=nginx:nginx /app/packages/frontend/dist /app
COPY --from=build-stage --chown=nginx:nginx /app/packages/landing/dist /landing

# nginx.conf is a template here: the entrypoint envsubst's the CSP placeholders
# with the effective runtime values before nginx reads it.
COPY --chown=nginx:nginx packages/frontend/nginx.conf /etc/nginx/templates/nginx.conf.template

COPY self-hosting/frontend/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# Use non-root user
USER nginx

EXPOSE 80

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]
