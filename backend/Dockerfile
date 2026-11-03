ARG NODE_IMAGE=node:24-bookworm-slim@sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c

FROM ${NODE_IMAGE} AS base

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS build

RUN npm install --global npm@11.19.0

COPY package.json package-lock.json prisma.config.ts ./
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY prisma ./prisma

# Prisma utiliza tsconfig.json durante la generación del cliente.
RUN npm ci --include=dev

COPY src ./src

RUN npm run build \
    && test -s dist/main.js \
    && test -s dist/generated/prisma/client.js

FROM build AS production-dependencies

# El cliente ya está generado y compilado.
RUN npm prune --omit=dev --omit=optional --ignore-scripts

FROM base AS runtime

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000

COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json

USER node

# Comprueba que el usuario final puede cargar el cliente y su adaptador.
RUN node -e "require('reflect-metadata'); require('./dist/generated/prisma/client.js'); require('@prisma/adapter-pg');"

EXPOSE 3000

CMD ["node", "dist/main.js"]