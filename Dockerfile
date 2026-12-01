FROM node:24-bookworm-slim AS build

WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.26.1 --activate

COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm exec tsc --build --force

# These public Clerk settings are compiled into the browser bundles.
ARG VITE_CLERK_PUBLISHABLE_KEY
ARG VITE_CLERK_PROXY_URL
RUN VITE_CLERK_PUBLISHABLE_KEY="${VITE_CLERK_PUBLISHABLE_KEY}" \
    VITE_CLERK_PROXY_URL="${VITE_CLERK_PROXY_URL}" \
    pnpm run build

FROM node:24-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV SERVE_FRONTENDS=true

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/artifacts/api-server/node_modules ./artifacts/api-server/node_modules
COPY --from=build /app/artifacts/api-server/dist ./artifacts/api-server/dist
COPY --from=build /app/artifacts/smartwash/dist/public ./artifacts/smartwash/dist/public
COPY --from=build /app/artifacts/washconnect/dist/public ./artifacts/washconnect/dist/public

USER node
CMD ["node", "--enable-source-maps", "artifacts/api-server/dist/index.mjs"]
