#!/bin/bash
# Syncs the Claude OAuth token from macOS Keychain to NanoClaw's .env file.
# No restart needed — NanoClaw re-reads .env on every container spawn.

set -euo pipefail

NANOCLAW_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$NANOCLAW_DIR/.env"

# Read token from Keychain
keychain_json=$(security find-generic-password -s "Claude Code-credentials" -w 2>/dev/null) || {
    echo "No Claude Code credentials found in Keychain"
    exit 0
}

keychain_token=$(echo "$keychain_json" | python3 -c "import sys,json; print(json.load(sys.stdin).get('claudeAiOauth',{}).get('accessToken',''))" 2>/dev/null)

if [ -z "$keychain_token" ]; then
    echo "No accessToken found in Keychain credentials"
    exit 0
fi

# Read current token from .env
current_token=$(grep '^CLAUDE_CODE_OAUTH_TOKEN=' "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2-)

if [ "$keychain_token" = "$current_token" ]; then
    exit 0
fi

# Update .env in place
if grep -q '^CLAUDE_CODE_OAUTH_TOKEN=' "$ENV_FILE" 2>/dev/null; then
    sed -i '' "s|^CLAUDE_CODE_OAUTH_TOKEN=.*|CLAUDE_CODE_OAUTH_TOKEN=$keychain_token|" "$ENV_FILE"
else
    echo "CLAUDE_CODE_OAUTH_TOKEN=$keychain_token" >> "$ENV_FILE"
fi

# Stop running nanoclaw containers so they respawn with the new token
stale=$(docker ps --filter "name=nanoclaw-" --format "{{.Names}}" 2>/dev/null)
if [ -n "$stale" ]; then
    echo "$stale" | xargs docker stop 2>/dev/null
    echo "$(date '+%Y-%m-%d %H:%M:%S') Stopped stale containers: $stale"
fi

echo "$(date '+%Y-%m-%d %H:%M:%S') OAuth token refreshed from Keychain"
