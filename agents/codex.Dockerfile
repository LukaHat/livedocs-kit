FROM node:22-bookworm-slim
RUN npm install --global @agentclientprotocol/codex-acp@2.15.0 \
    && mkdir /workspace
ENV NO_BROWSER=1 INITIAL_AGENT_MODE=read-only
ENTRYPOINT ["codex-acp"]
