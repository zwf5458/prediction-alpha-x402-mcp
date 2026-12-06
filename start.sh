#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export NODE_OPTIONS="--max-old-space-size=96"
export X402_PAY_TO="${X402_PAY_TO:-0x2440C7EC6407439Bd123454bc12eDb84BE34EB0b}"
export X402_PUBLIC_URL="${X402_PUBLIC_URL:-https://x40.620440.xyz}"
export PORT="${PORT:-8100}"
export IP="${IP:-0.0.0.0}"
exec node ./server.mjs
