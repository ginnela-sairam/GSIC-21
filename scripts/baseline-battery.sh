#!/usr/bin/env bash
# GSIC-21 v3.0 Full Verification Battery (--strict Zero-Skip Gate)
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

STRICT_MODE=0
if [ "${1:-}" = "--strict" ] || [ "${GSIC_STRICT_CI:-0}" = "1" ]; then
  STRICT_MODE=1
  echo "[baseline] STRICT ZERO-SKIP MODE ENABLED"
fi

# Start dev server if /api/gsp/v1 is not already responding with HTTP 200
if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://localhost:3000/api/gsp/v1)" != "200" ]; then
  echo "[baseline] starting dev server..."
  nohup bun run dev >/tmp/devserver.log 2>&1 &
  for i in $(seq 1 60); do
    sleep 2
    if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://localhost:3000/api/gsp/v1)" = "200" ]; then break; fi
  done
fi
[ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://localhost:3000/api/gsp/v1)" = "200" ] && echo "[baseline] dev server UP (HTTP 200)" || echo "[baseline] dev server DOWN"

SUITES=(
  test-p0-regressions test-aisc64 test-hyper-fabric test-cloud-chip-os test-device-bridge
  test-industrial-scale test-iter27-silicon-dx test-iter28-global-launch check-docs-sync gconf
  test-gscript test-gtest test-gpower test-cluster test-tejas test-bridge
  test-gsec test-rpi-gateway test-registry test-gsic
  test-synth test-fab test-tensor test-net test-gquery test-academy
  test-gspec test-sdk-python test-sdk-c test-sdk-rust test-ci
  test-standards test-omkar
)

total_pass=0
failed=0
skipped=0
for suite in "${SUITES[@]}"; do
  echo ""
  echo "===== bun scripts/${suite}.ts ====="
  out=$(bun "scripts/${suite}.ts" 2>&1)
  code=$?
  echo "$out" | tail -4
  if [ $code -ne 0 ]; then
    echo "!! ${suite} FAILED (exit $code)"
    failed=1
  fi
  if [ $STRICT_MODE -eq 1 ]; then
    if echo "$out" | grep -E "SKIPPED|\[SKIP\]|skipping HTTP e2e|skipped — dev server|skipped \(compile-gated\)" >/dev/null; then
      echo "!! ${suite} VIOLATED STRICT ZERO-SKIP POLICY"
      skipped=1
      failed=1
    fi
  fi
done
# Clean temporary build artifacts from SDK verification runs
make -C sdks/c clean >/dev/null 2>&1 || true
find sdks/python -name "__pycache__" -type d -exec rm -rf {} + 2>/dev/null || true

echo ""
if [ $failed -ne 0 ] || [ $skipped -ne 0 ]; then
  echo "[baseline] BATTERY INCOMPLETE — see failures/skips above."
  exit 1
fi
echo "[baseline] battery complete — all suites green (zero skips)."

