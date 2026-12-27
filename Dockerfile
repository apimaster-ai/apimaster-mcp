FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json npm-shrinkwrap.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY bin/ bin/
COPY src/ src/
USER node
ENTRYPOINT ["node", "/app/bin/apimaster-mcp.mjs"]
