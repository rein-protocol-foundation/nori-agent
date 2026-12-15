#!/usr/bin/env bash
# One operator-attended SSH session. Both endpoints must be private Unix sockets.
set -euo pipefail
umask 077
remote=${1:?Pass an SSH host alias}
socket=${2:?Pass the configured absolute remote socket path}
[[ $remote =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ && $socket =~ ^/[a-zA-Z0-9/._-]+$ && $socket == *.sock ]] || exit 2
dir=$(mktemp -d)
worker=
tunnel=
cleanup() {
  for pid in "$tunnel" "$worker"; do
    if [[ -n "$pid" ]]; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" || true
    fi
  done
  rm -rf "$dir"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
node "$(dirname "$0")/cmo-codex-images.mjs" "$dir/art.sock" &
worker=$!
for ((i=0; i<100; i++)); do
  [[ ! -S "$dir/art.sock" ]] || break
  sleep 0.1
done
[[ -S "$dir/art.sock" ]]
# ExitOnForwardFailure preserves another operator's live socket. The remote
# trap removes this connection's socket on terminal close, including SSH HUP.
ssh -F "${NORI_SSH_CONFIG:-$HOME/.ssh/config}" -o BatchMode=yes -o ConnectTimeout=15 \
  -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes \
  -n -tt -R "$socket:$dir/art.sock" "$remote" \
  "set -e; test -S '$socket'; trap 'rm -f -- $socket' EXIT; echo 'CMO image connection ready'; sleep 1800" &
tunnel=$!
while kill -0 "$worker" 2>/dev/null && kill -0 "$tunnel" 2>/dev/null; do sleep 1; done
