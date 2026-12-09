#!/usr/bin/env bash
# Iteration 21/23 verification: full battery captured to download/RELEASE-EVIDENCE-v1.0.txt
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"
mkdir -p download
OUT=download/RELEASE-EVIDENCE-v1.0.txt
: > "$OUT"
if ! curl -s -o /dev/null --max-time 2 http://localhost:3000/; then
  echo "[battery] starting dev server..." | tee -a "$OUT"
  nohup bun run dev >/tmp/devserver.log 2>&1 &
  for i in $(seq 1 60); do sleep 2; curl -s -o /dev/null --max-time 2 http://localhost:3000/ && break; done
fi
curl -s -o /dev/null --max-time 2 http://localhost:3000/ && echo "[battery] dev server UP" | tee -a "$OUT" || echo "[battery] dev server DOWN" | tee -a "$OUT"
SUITES=(
  test-p0-regressions test-aisc64
  test-gscript test-gtest test-gpower test-cluster test-tejas test-bridge
  test-gsec test-rpi-gateway test-registry test-gsic
  test-synth test-fab test-tensor test-net test-gquery test-academy
  test-gspec test-sdk-python test-sdk-c test-sdk-rust test-ci
  test-standards test-omkar
)
total_pass=0; failed=0
for suite in "${SUITES[@]}"; do
  out=$(bun "scripts/${suite}.ts" 2>&1); code=$?
  summary=$(echo "$out" | grep -E "passed|PASS|OK|✓ [0-9]+" | tail -1)
  echo "$suite | exit=$code | $summary" | tee -a "$OUT"
  n=$(echo "$summary" | grep -oE "[0-9]+ passed" | grep -oE "[0-9]+" | head -1)
  [ -n "$n" ] && total_pass=$((total_pass+n))
  [ $code -ne 0 ] && { failed=$((failed+1)); echo "$out" | grep -E "✗|FAIL|Error" | head -5 | tee -a "$OUT"; }
done
echo "TOTAL passed=$total_pass failed_suites=$failed" | tee -a "$OUT"
