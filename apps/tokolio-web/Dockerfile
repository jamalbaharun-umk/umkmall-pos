# Build from repo ROOT: docker build -f apps/tokolio-web/Dockerfile --build-arg PUBLIC_APP_URL=https://app.tokolio.com -t <registry>/umkmall-tokolio-web:latest .
# Static Astro site (tokolio.com): build to dist/ and serve with nginx.
FROM node:22-bookworm-slim AS build
WORKDIR /repo
COPY package.json package-lock.json turbo.json ./
COPY apps/tokolio-web/package.json apps/tokolio-web/package.json
RUN npm ci --workspace tokolio-web --include-workspace-root
COPY apps/tokolio-web apps/tokolio-web
# PUBLIC_APP_URL is where "Coba gratis" leads; PUBLIC_HELP_WHATSAPP the support number (either may be empty).
ARG PUBLIC_APP_URL=https://app.tokolio.com
ARG PUBLIC_HELP_WHATSAPP=
ENV PUBLIC_APP_URL=${PUBLIC_APP_URL} PUBLIC_HELP_WHATSAPP=${PUBLIC_HELP_WHATSAPP}
RUN npm run build -w tokolio-web

FROM nginx:alpine
COPY apps/tokolio-web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/tokolio-web/dist /usr/share/nginx/html
EXPOSE 80
