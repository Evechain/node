FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    GIT_OPTIONAL_LOCKS=0 \
    HOME=/var/lib/evechain-node-console \
    EVECHAIN_NODE_DATA_DIR=/var/lib/evechain-node-console \
    EVECHAIN_CORE_PATH=/opt/evechain/core \
    EVECHAIN_NODE_DASHBOARD_HOST=127.0.0.1 \
    EVECHAIN_NODE_DASHBOARD_PORT=8787

RUN apt-get update \
    && apt-get install -y --no-install-recommends bash ca-certificates git python3 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 evechain \
    && useradd --system --uid 10001 --gid evechain --home-dir /var/lib/evechain --create-home --shell /usr/sbin/nologin evechain

WORKDIR /opt/evechain/node
COPY --chown=root:root . /opt/evechain/node
RUN chmod -R a=rX /opt/evechain/node \
    && git config --system --add safe.directory /opt/evechain/core \
    && install -d -o evechain -g evechain -m 0700 /var/lib/evechain-node-console

USER evechain
EXPOSE 8787 8080 9000
CMD ["node", "server.mjs"]
