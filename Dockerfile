# The PrintOnto website in a small web server. It needs no internet connection and sends nothing anywhere.
#   docker run --rm -p 8080:8080 ghcr.io/lsudoko/printonto      then open http://localhost:8080
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:alpine
LABEL org.opencontainers.image.title="PrintOnto" \
      org.opencontainers.image.description="Find a real object on the Snapmaker U1 bed by touch, then print a four-colour design lined up with it. Simulation-tested, not yet printed on hardware." \
      org.opencontainers.image.source="https://github.com/LSUDOKO/printonto" \
      org.opencontainers.image.licenses="GPL-3.0-only"
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
