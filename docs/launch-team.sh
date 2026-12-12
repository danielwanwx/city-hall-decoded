#!/usr/bin/env bash
# Launch the 3 workers as Claude agents in a new herdr workspace.
# Run this FROM A PANE INSIDE HERDR:   bash /Users/danielwan/city-hall-decoded/docs/launch-team.sh
# Workers mirror the coordinator's permission mode (bypassPermissions). Override: PERM=acceptEdits bash docs/launch-team.sh
set -euo pipefail
ROOT=/Users/danielwan/city-hall-decoded
PERM="${PERM:-bypassPermissions}"
[ "${HERDR_ENV:-}" = 1 ] || { echo "Run this inside a herdr pane (HERDR_ENV!=1)."; exit 1; }

ws=$(herdr workspace create --cwd "$ROOT" --label city-hall-decoded --no-focus)
p1=$(jq -r '.result.root_pane.pane_id' <<<"$ws")
p2=$(herdr pane split "$p1" --direction right --cwd "$ROOT" --no-focus | jq -r '.result.pane.pane_id')
p3=$(herdr pane split "$p2" --direction down  --cwd "$ROOT" --no-focus | jq -r '.result.pane.pane_id')
echo "workspace panes: pipeline=$p1 deck=$p2 feed=$p3"

start() { # name pane promptfile
  herdr agent start "$1" --kind claude --pane "$2" --timeout 60000 -- --permission-mode "$PERM"
  herdr agent prompt "$1" "Read $ROOT/docs/prompts/$3 (and the files it tells you to read) and execute it now. Work autonomously until done; keep your status file updated." 
}
start pipeline-worker      "$p1" pipeline-worker.md
start deck-worker          "$p2" deck-worker.md
start feed-verifier-worker "$p3" feed-verifier-worker.md
herdr agent list
