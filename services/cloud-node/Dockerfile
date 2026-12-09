# syntax=docker/dockerfile:1.7
# ==============================================================================
#  GSIC-21 · Multi-Arch Cloud-Chip Runtime Daemon (`linux/amd64`, `linux/arm64`)
# ==============================================================================
FROM --platform=$BUILDPLATFORM rust:1.83-slim-bookworm AS builder
WORKDIR /workspace

RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config libssl-dev ca-certificates && \
    rm -rf /var/lib/apt/lists/*

COPY crates/gsic-engine ./crates/gsic-engine
COPY services/cloud-node ./services/cloud-node

WORKDIR /workspace/services/cloud-node
RUN cargo build --release --locked

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates libseccomp2 curl && \
    rm -rf /var/lib/apt/lists/* && \
    useradd -m -u 10001 gsic

WORKDIR /app
COPY --from=builder /workspace/services/cloud-node/target/release/gsic-cloud-node /usr/local/bin/gsic-cloud-node
RUN mkdir -p /app/db /app/s3-store && chown -R gsic:gsic /app

USER gsic
EXPOSE 8080 4433/udp
ENV RUST_LOG=info \
    DATABASE_URL=sqlite:///app/db/gsic-cloud-os.sqlite?mode=rwc \
    S3_BUCKET=gsic-cloud-artifacts

HEALTHCHECK --interval=10s --timeout=3s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8080/healthz || exit 1

ENTRYPOINT ["/usr/local/bin/gsic-cloud-node"]
