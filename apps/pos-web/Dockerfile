# Build from repo ROOT: docker build -f apps/pos-web/Dockerfile -t <registry>/umkmall-pos-web:latest .
# The POS web app is TanStack Start + nitro (node-server): the build emits .output/server/index.mjs.
FROM node:22-bookworm-slim AS build
WORKDIR /repo
COPY package.json package-lock.json turbo.json ./
COPY apps/pos-web/package.json apps/pos-web/package.json
COPY apps/pos-api/package.json apps/pos-api/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/lapak-ui/package.json packages/lapak-ui/package.json
RUN npm ci --workspace pos-web --include-workspace-root
# @umkmall/ui and @lapak/ui are consumed as source (main = ./src/index.ts), so copy them whole.
COPY packages packages
COPY apps/pos-web apps/pos-web
RUN npm run build -w pos-web

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
WORKDIR /app
COPY --from=build /repo/apps/pos-web/.output ./.output
COPY --from=build /repo/apps/pos-web/package.json ./package.json
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
