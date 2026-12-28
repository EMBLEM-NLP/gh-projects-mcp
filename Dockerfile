# Hosted Streamable HTTP MCP transport; expose only behind authenticated TLS proxy.
FROM node:24.24.0-bookworm-slim@sha256:1e2a191da7ef812346099744c3eabe9206ad21fdde53e9c2f5d2eaa76aeb60e0
RUN --mount=type=tmpfs,target=/tmp \
    --mount=type=tmpfs,target=/root/.npm \
    node -e "const a=require('node:assert/strict'); a.equal(process.version,'v24.24.0'); a.equal(process.platform,'linux'); a.equal(process.arch,'x64'); require('node:sqlite')" && test "$(npm --version)" = "11.21.3"
ENV NODE_ENV=production \
    GH_PROJECTS_HTTP_HOST=0.0.0.0 \
    GH_PROJECTS_HTTP_PORT=3000 \
    GH_PROJECTS_HTTP_REQUIRE_AUTH=true \
    GH_PROJECTS_DISABLE_BROWSER_UI=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=tmpfs,target=/tmp \
    --mount=type=tmpfs,target=/root/.npm \
    npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY server-http.mjs ./
COPY lib/ ./lib/
COPY contracts/tools.json ./contracts/tools.json
# Exact gate import closure only. No mobile launcher, credentials or registration.
COPY pilots/mobile-approval/audited-date-field-create.mjs \
     pilots/mobile-approval/audited-disposable-issue-lifecycle.mjs \
     pilots/mobile-approval/audited-draft-conversion-host.mjs \
     pilots/mobile-approval/audited-label-assignment.mjs \
     pilots/mobile-approval/audited-label-host.mjs \
     pilots/mobile-approval/audited-membership-host.mjs \
     pilots/mobile-approval/audited-subissue-link.mjs \
     pilots/mobile-approval/membership-conversion-plan.mjs \
     pilots/mobile-approval/membership-conversion-reader.mjs \
     pilots/mobile-approval/membership-conversion-writer.mjs \
     ./pilots/mobile-approval/
ARG GH_PROJECTS_BUILD_SHA
ARG GH_PROJECTS_BUILT_AT
ENV GH_PROJECTS_BUILD_SHA=$GH_PROJECTS_BUILD_SHA GH_PROJECTS_BUILT_AT=$GH_PROJECTS_BUILT_AT
USER node
EXPOSE 3000
CMD ["node", "server-http.mjs"]
