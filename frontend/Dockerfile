ARG NODE_IMAGE=node:24-bookworm-slim@sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c
ARG NGINX_IMAGE=ghcr.io/nginx/nginx-unprivileged:stable-alpine@sha256:44e74ca483234093081138b6d7b6f561d55557756a2deefc3a5056148defeb99

FROM ${NODE_IMAGE} AS build

WORKDIR /app

RUN npm install --global npm@11.19.0

COPY package.json package-lock.json angular.json ./
COPY tsconfig.json tsconfig.app.json tsconfig.spec.json ./

RUN npm ci --include=dev

COPY src ./src
COPY public ./public

RUN npm run build -- --configuration production \
    && test -s dist/NetguardFramework.Client/browser/index.html

FROM ${NGINX_IMAGE} AS runtime

USER root

# Eliminar módulos dinámicos no utilizados para resolver dependencias y actualizar paquetes según Trivy.
RUN apk del --no-cache nginx-module-geoip nginx-module-image-filter nginx-module-njs nginx-module-xslt \
    && apk upgrade --no-cache \
    && apk add --no-cache --upgrade \
        'nginx>=1.30.7-r0' \
        'libexpat>=2.10.0-r0' \
        'libxslt>=1.1.43-r4'

COPY --from=build /app/dist/NetguardFramework.Client/browser/ /usr/share/nginx/html/
COPY nginx.conf /etc/nginx/nginx.conf

USER 101:101

RUN nginx -t

EXPOSE 8080

ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
