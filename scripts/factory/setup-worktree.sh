#!/usr/bin/env bash
# Creates the dedicated, persistent factory worktree used by the scheduled worker.
#
#   bash scripts/factory/setup-worktree.sh <source-branch> [target-dir] [factory-branch]
#
# - target-dir defaults to a sibling of the main checkout: ../weekly-meal-planner-factory
# - factory-branch defaults to factory/v2 (created from <source-branch>)
# Local only: no fetch, no push. Refuses to touch an existing directory or branch.
set -euo pipefail

SRC="${1:?usage: setup-worktree.sh <source-branch> [target-dir] [factory-branch]}"
COMMON="$(git rev-parse --path-format=absolute --git-common-dir)"
MAIN_ROOT="$(dirname "$COMMON")"
TARGET="${2:-$(dirname "$MAIN_ROOT")/weekly-meal-planner-factory}"
BRANCH="${3:-factory/v2}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

case "$BRANCH" in main|master) echo "refusing to use $BRANCH as factory branch" >&2; exit 1;; esac
[ -e "$TARGET" ] && { echo "target $TARGET already exists — refusing" >&2; exit 1; }
git rev-parse --verify --quiet "refs/heads/$BRANCH" >/dev/null && { echo "branch $BRANCH already exists — refusing" >&2; exit 1; }
git rev-parse --verify --quiet "$SRC^{commit}" >/dev/null || { echo "unknown source branch $SRC" >&2; exit 1; }

git worktree add -q -b "$BRANCH" "$TARGET" "$SRC"

# Reuse the main checkout's dependencies (no network install).
if [ -d "$MAIN_ROOT/node_modules" ] && [ ! -e "$TARGET/node_modules" ]; then
  ln -s "$MAIN_ROOT/node_modules" "$TARGET/node_modules"
  # .gitignore's "node_modules/" only matches directories, not this symlink.
  EXCLUDE="$COMMON/info/exclude"
  mkdir -p "$(dirname "$EXCLUDE")"
  grep -qx '/node_modules' "$EXCLUDE" 2>/dev/null || echo '/node_modules' >> "$EXCLUDE"
fi

# Harness-level guardrails for unattended runs (deny push/merge/deploy/secrets).
mkdir -p "$TARGET/.claude"
cp "$HERE/factory-settings.local.json" "$TARGET/.claude/settings.local.json"

cd "$TARGET"
node scripts/factory/factory.mjs bind --branch "$BRANCH"
git add docs/autonomous/AUTONOMOUS_STATE.json
git commit -q -m "factory: bind to $BRANCH" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
node scripts/factory/factory.mjs validate
npm test --silent >/dev/null && echo "npm test: green"

echo
echo "Factory worktree ready: $TARGET (branch $BRANCH)"
echo "Next: point the scheduled task's working folder at it (docs/autonomous/AGENT_WORKFLOW.md §8)."
