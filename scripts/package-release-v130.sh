#!/bin/bash
# GSIC-21 · Build the Iteration 12 release zip (v1.3.0 REGISTRY)
# Mirrors the v1.2.0 SHIELD structure: full repo + standalone stack
# (incl. the Python mirror) + release evidence.
set -euo pipefail

cd "$(cd "$(dirname "$0")/.." && pwd)"
STAGE=/tmp/GISC21_v1.3.0_REGISTRY
ZIP=download/GISC21_v1.3.0_REGISTRY_complete_stack.zip

rm -rf "$STAGE" "$ZIP"
mkdir -p "$STAGE"

# 1 · the repo (source of truth), excluding runtime/generated dirs
rsync -a --quiet \
  --exclude node_modules --exclude .next --exclude .git \
  --exclude tsconfig.tsbuildinfo --exclude dev.log --exclude tool-results \
  --exclude '.env' --exclude '.zscripts' --exclude 'download' \
  ./ "$STAGE"/

# 2 · the standalone stack = the Python mirror + edge/verify (already in repo
#     under standalone-stack? no — python mirror lives in download/gisc21)
mkdir -p "$STAGE/standalone-stack/gisc21"
cp -r download/gisc21/gisc21/. "$STAGE/standalone-stack/gisc21/"

# 3 · release evidence: iteration-12 screenshots + notes
mkdir -p "$STAGE/release-evidence"
cp download/gsic21-iteration12-*.png "$STAGE/release-evidence/"
cp download/gsic21-iteration12-release-notes.md "$STAGE/release-evidence/ITERATION-12-RELEASE-NOTES.md"

# 4 · zip it
cd /tmp
zip -r -q "$OLDPWD/$ZIP" GISC21_v1.3.0_REGISTRY
cd "$OLDPWD"

echo "── $ZIP"
unzip -l "$ZIP" | tail -2
unzip -l "$ZIP" | grep -cE "\.(ts|tsx|py|gsa|gsb|json|md|gsr)" | xargs -I{} echo "  source files: {}"
