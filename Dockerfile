# syntax=docker/dockerfile:1.7
# PR and local builds use their own stripped output as a no-op history.
ARG HISTORY_1=stripped_build
ARG HISTORY_2=stripped_build
ARG HISTORY_3=stripped_build
FROM node:22.23.4-alpine@sha256:fe4f6d74e20370acb04ad889077d14d0f64a9c8ea6a42bc60cddf1e844699914 AS build

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

RUN corepack enable && corepack prepare pnpm@10.12.1 --activate

COPY package.json pnpm-lock.yaml ./
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc pnpm install --frozen-lockfile

COPY . .
ARG NEXT_PUBLIC_SENTRY_DSN=
ARG NEXT_PUBLIC_SENTRY_ENVIRONMENT=production
ARG NEXT_PUBLIC_SENTRY_RELEASE=
ARG NEXT_PUBLIC_HHC_RELEASE_ID=
ARG NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED=false
ARG NEXT_PUBLIC_SECURE_TRANSFER_SIGNER_JWK=
ARG NEXT_PUBLIC_WEEKLY_READER_ENABLED=false
ARG SENTRY_ORG=
ARG SENTRY_PROJECT=
ENV NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN
ENV NEXT_PUBLIC_SENTRY_ENVIRONMENT=$NEXT_PUBLIC_SENTRY_ENVIRONMENT
ENV NEXT_PUBLIC_SENTRY_RELEASE=$NEXT_PUBLIC_SENTRY_RELEASE
ENV NEXT_PUBLIC_HHC_RELEASE_ID=$NEXT_PUBLIC_HHC_RELEASE_ID
ENV NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED=$NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED
ENV NEXT_PUBLIC_SECURE_TRANSFER_SIGNER_JWK=$NEXT_PUBLIC_SECURE_TRANSFER_SIGNER_JWK
ENV NEXT_PUBLIC_WEEKLY_READER_ENABLED=$NEXT_PUBLIC_WEEKLY_READER_ENABLED
ENV SENTRY_ORG=$SENTRY_ORG
ENV SENTRY_PROJECT=$SENTRY_PROJECT
RUN --mount=type=secret,id=sentry_auth_token,required=false \
  set -eu; \
  export SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token 2>/dev/null || true)"; \
  pnpm build; \
  if [ -n "$SENTRY_AUTH_TOKEN" ] && [ -n "$SENTRY_ORG" ] && [ -n "$SENTRY_PROJECT" ]; then \
    pnpm exec sentry-cli sourcemaps inject .next/static; \
  fi

# Private retry artifact; never deployed as the website image.
FROM scratch AS source_maps
ARG NEXT_PUBLIC_SENTRY_RELEASE=
LABEL org.opencontainers.image.revision=$NEXT_PUBLIC_SENTRY_RELEASE
COPY --from=build /app/.next/static/ /

FROM build AS stripped_build
RUN find .next -type f -name '*.map' -delete

FROM ${HISTORY_1} AS previous_1
FROM ${HISTORY_2} AS previous_2
FROM ${HISTORY_3} AS previous_3
FROM stripped_build AS site
RUN --mount=from=previous_1,source=/app,target=/previous_1 \
    --mount=from=previous_2,source=/app,target=/previous_2 \
    --mount=from=previous_3,source=/app,target=/previous_3 \
    node scripts/retain-static.mjs /previous_1 /previous_2 /previous_3

FROM gcr.io/distroless/nodejs22-debian13@sha256:18cfb30cddc42315df630272b093422e18cc692168fc5c0d46b201a1735c250b AS runtime

ARG NEXT_PUBLIC_SENTRY_RELEASE=
ARG NEXT_PUBLIC_HHC_RELEASE_ID=
LABEL org.opencontainers.image.revision=$NEXT_PUBLIC_SENTRY_RELEASE \
      org.hhc.release.id=$NEXT_PUBLIC_HHC_RELEASE_ID
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=10000 \
    HOSTNAME=0.0.0.0

COPY --from=stripped_build --chown=nonroot:nonroot /app/.next/standalone ./
COPY --from=site --chown=nonroot:nonroot /app/.next/static ./.next/static
COPY --from=site --chown=nonroot:nonroot /app/retained-static.json ./
COPY --from=stripped_build --chown=nonroot:nonroot /app/public ./public

COPY --chown=nonroot:nonroot scripts/internal-ingress.mjs scripts/start-ingress.mjs ./

EXPOSE 10000 10001
USER nonroot:nonroot

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:10000/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]

CMD ["start-ingress.mjs", "server.js"]
