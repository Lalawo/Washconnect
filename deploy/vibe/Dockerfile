# Runtime-only image for small hosts (e.g. Nhân Hòa Vibe Hosting Starter:
# 1 vCPU / 2 GB RAM / 3 GB disk). Nothing is compiled here: the frontends and
# the API bundle were already built by GitHub Actions
# (.github/workflows/vibe-release.yml) and committed to the `vibe-deploy`
# branch together with this file.
FROM node:24-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production \
    SERVE_FRONTENDS=true \
    PORT=3000

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund \
    && npm cache clean --force

COPY . .

EXPOSE 3000
STOPSIGNAL SIGTERM
USER node
CMD ["node", "start.mjs"]
