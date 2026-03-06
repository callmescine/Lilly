# NanoClaw Agent Container
# Runs Claude Agent SDK in isolated Linux VM with browser automation

# Stage 1: Build Go tools (gifgrep, gogcli)
FROM golang:1.24-alpine AS go-builder

ENV GOTOOLCHAIN=auto
RUN apk add --no-cache git curl tar

# Build gifgrep from source (requires Go 1.25+, GOTOOLCHAIN=auto fetches it)
RUN git clone https://github.com/steipete/gifgrep.git /tmp/gifgrep \
    && cd /tmp/gifgrep \
    && go build -o /usr/local/bin/gifgrep ./cmd/gifgrep

# Build gogcli from source
RUN git clone https://github.com/steipete/gogcli.git /tmp/gogcli \
    && cd /tmp/gogcli \
    && go build -o /usr/local/bin/gog ./cmd/gog

# Stage 2: Final image
FROM node:22-slim

# Install system dependencies for Chromium
RUN apt-get update && apt-get install -y \
    chromium \
    fonts-liberation \
    fonts-noto-color-emoji \
    libgbm1 \
    libnss3 \
    libatk-bridge2.0-0 \
    libgtk-3-0 \
    libx11-xcb1 \
    libxcomposite1 \
    libxdamage1 \
    libxrandr2 \
    libasound2 \
    libpangocairo-1.0-0 \
    libcups2 \
    libdrm2 \
    libxshmfence1 \
    curl \
    git \
    && rm -rf /var/lib/apt/lists/*

# Copy Go tools from builder stage
COPY --from=go-builder /usr/local/bin/gifgrep /usr/local/bin/gifgrep
COPY --from=go-builder /usr/local/bin/gog /usr/local/bin/gog

# Install Python 3.12 and uv (for blinkit-mcp)
RUN apt-get update && apt-get install -y python3 python3-venv python3-pip \
    && rm -rf /var/lib/apt/lists/* \
    && curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin sh

# Install blinkit-mcp
ENV UV_PYTHON_INSTALL_DIR=/usr/local/share/uv/python
RUN git clone https://github.com/hereisSwapnil/blinkit-mcp.git /opt/blinkit-mcp \
    && cd /opt/blinkit-mcp \
    && uv sync \
    && uv run playwright install --with-deps firefox \
    && chmod -R a+rX /opt/blinkit-mcp /usr/local/share/uv

# Set Chromium path and stealth args for agent-browser
ENV AGENT_BROWSER_EXECUTABLE_PATH=/usr/bin/chromium
ENV PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium
ENV AGENT_BROWSER_ARGS="--disable-blink-features=AutomationControlled,--disable-features=IsolateOrigins,--disable-site-isolation-trials,--disable-web-security=false"

# Install agent-browser and claude-code globally
RUN npm install -g agent-browser @anthropic-ai/claude-code

# Apply stealth patch to agent-browser (defeats bot detection)
COPY stealth-patch.js /tmp/stealth-patch.js
RUN node /tmp/stealth-patch.js && rm /tmp/stealth-patch.js

# Create app directory
WORKDIR /app

# Copy package files first for better caching
COPY agent-runner/package*.json ./

# Install dependencies
RUN npm install

# Copy source code
COPY agent-runner/ ./

# Build TypeScript
RUN npm run build

# Create workspace directories
RUN mkdir -p /workspace/group /workspace/global /workspace/extra /workspace/ipc/messages /workspace/ipc/tasks /workspace/ipc/input

# Create entrypoint script
# Secrets are passed via stdin JSON — temp file is deleted immediately after Node reads it
# Follow-up messages arrive via IPC files in /workspace/ipc/input/
RUN printf '#!/bin/bash\nset -e\ncd /app && npx tsc --outDir /tmp/dist 2>&1 >&2\nln -s /app/node_modules /tmp/dist/node_modules\nchmod -R a-w /tmp/dist\ncat > /tmp/input.json\nnode /tmp/dist/index.js < /tmp/input.json\n' > /app/entrypoint.sh && chmod +x /app/entrypoint.sh

# Set ownership to node user (non-root) for writable directories
RUN chown -R node:node /workspace && chmod 777 /home/node

# Switch to non-root user (required for --dangerously-skip-permissions)
USER node

# Set working directory to group workspace
WORKDIR /workspace/group

# Entry point reads JSON from stdin, outputs JSON to stdout
ENTRYPOINT ["/app/entrypoint.sh"]
