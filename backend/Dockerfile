ARG NODE_IMAGE=node:24-trixie-slim@sha256:54f84b4cf8432b21aaffd5d3ce8d41e12cea0d10d33c09d2f3c9879d49d6b446
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs24-debian13:nonroot@sha256:6abfcb367ebc291572c774c1592a986be2ab26a2486f73093401327495a5962a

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
    && test -s dist/generated/prisma/client.js \
    && mkdir -p /app/storage/pcap \
    && chmod 700 /app/storage /app/storage/pcap

FROM build AS bootstrap-tools

COPY scripts/seed-admin.cjs ./scripts/seed-admin.cjs

FROM build AS production-dependencies

# El cliente ya está generado y compilado.
RUN npm prune --omit=dev --omit=optional --ignore-scripts

FROM ${RUNTIME_IMAGE} AS runtime

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    PCAP_STORAGE_DIR=/app/storage/pcap \
    PATH="/nodejs/bin:${PATH}"

COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json
COPY --from=build --chown=65532:65532 /app/storage ./storage

USER 65532:65532

# Verificar el usuario final y la carga del cliente Prisma.
RUN ["/nodejs/bin/node", "-e", "if (process.getuid() === 0) throw new Error('Root user'); require('reflect-metadata'); require('./dist/generated/prisma/client.js'); require('@prisma/adapter-pg'); console.log('Runtime OK', process.version, process.getuid());"]

EXPOSE 3000

ENTRYPOINT ["/nodejs/bin/node"]
CMD ["dist/main.js"]