#!/usr/bin/env bash
# run-futures-keeper.sh — watchdog wrapper for futures-price-keeper.mjs.
#
# Why: on 2026-12-24 the keeper process died silently (no error in the
# log), on-chain prices went stale (> maxPriceAge 300s), and every
# futures open/close reverted StalePrice, shown to the user only as a
# generic "حدث خطأ". The keeper must therefore never be a bare
# background process: this wrapper restarts it forever with backoff,
# so a crash/kill self-heals within seconds and prices stay fresh.
#
# Usage (from anywhere; paths are resolved from this script):
#   ORACLE_KEY_FILE=~/workspace/lsaix-dex-keeper/oracle.key \
#   KEEPER_LOG_FILE=~/workspace/lsaix-dex-keeper/keeper.log \
#   KEEPER_PID_FILE=~/workspace/lsaix-dex-keeper/keeper.pid \
#   KEEPER_HEARTBEAT_FILE=~/workspace/lsaix-dex-keeper/heartbeat \
#     setsid nohup contracts/scripts/run-futures-keeper.sh >/dev/null 2>&1 &
#
# The oracle key is read from ORACLE_KEY_FILE (chmod 600, OUTSIDE the
# repo) or taken from ORACLE_PRIVATE_KEY if already set. It is never
# written to the repo or printed. Single instance via flock when
# available: a second wrapper exits instead of double-sending with
# the same key (nonce clashes).
set -u
cd "$(dirname "$0")/.." || exit 1   # contracts/ (ethers resolves here)

LOG_FILE="${KEEPER_LOG_FILE:-/tmp/lumina-futures-keeper.log}"
PID_FILE="${KEEPER_PID_FILE:-/tmp/lumina-futures-keeper.pid}"
export KEEPER_HEARTBEAT_FILE="${KEEPER_HEARTBEAT_FILE:-/tmp/lumina-futures-keeper.heartbeat}"

if [ -z "${ORACLE_PRIVATE_KEY:-}" ]; then
  if [ -n "${ORACLE_KEY_FILE:-}" ] && [ -r "$ORACLE_KEY_FILE" ]; then
    ORACLE_PRIVATE_KEY="$(tr -d '[:space:]' < "$ORACLE_KEY_FILE")"
    export ORACLE_PRIVATE_KEY
  else
    echo "[watchdog] ORACLE_PRIVATE_KEY unset and ORACLE_KEY_FILE unreadable — aborting" >> "$LOG_FILE"
    exit 1
  fi
fi

# Single instance: hold an flock for the wrapper's whole life.
if command -v flock >/dev/null 2>&1; then
  exec 9>"${PID_FILE}.lock"
  if ! flock -n 9; then
    echo "[watchdog] another keeper wrapper is already running — exiting" >> "$LOG_FILE"
    exit 0
  fi
fi

echo $$ > "$PID_FILE"
backoff=2
while true; do
  echo "[watchdog] $(date -u +%FT%TZ) starting keeper (pid $$)" >> "$LOG_FILE"
  started=$(date +%s)
  node scripts/futures-price-keeper.mjs >> "$LOG_FILE" 2>&1
  code=$?
  ran=$(( $(date +%s) - started ))
  # A healthy long run resets the backoff; only crash loops back off
  # (cap 60s, still well inside the 300s stale-price window).
  if [ "$ran" -ge 120 ]; then backoff=2; fi
  echo "[watchdog] $(date -u +%FT%TZ) keeper exited code=$code after ${ran}s — restarting in ${backoff}s" >> "$LOG_FILE"
  sleep "$backoff"
  if [ "$backoff" -lt 60 ]; then backoff=$((backoff * 2)); fi
done
