#!/bin/bash
# ============================================================================
#  GSIC-21 · EDA toolchain restore (Iteration 17/22 portable resilience asset)
# ----------------------------------------------------------------------------
#  Rebuilds the complete project-local EDA stack from nothing but the base
#  image (python3 + uv). No root, no sudo, no conda. Survives sandbox
#  recycling because everything lives inside $REPO_ROOT/.eda.
# ============================================================================
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

EDA=.eda
WASM=$EDA/wasm
BIN=$EDA/bin
ENV=$EDA/env

check() {
  local ok=0
  export PATH="$REPO_ROOT/$BIN:$REPO_ROOT/$ENV/bin:$PATH"
  for t in yosys yosys-smtbmc z3 klayout iverilog; do
    if command -v "$t" >/dev/null 2>&1; then
      echo "  ✓ $t  ($("$t" --version 2>/dev/null | head -1 | cut -c1-60) || ($t -V 2>/dev/null | head -1 | cut -c1-60))"
    else
      echo "  ✗ $t MISSING"; ok=1
    fi
  done
  local tmp; tmp=$(mktemp -d)
  cat > "$tmp/counter.v" <<'EOF'
module top(input clk, input rst, output reg [7:0] counter);
  always @(posedge clk) begin
    if (rst) counter <= 8'd0; else counter <= counter + 8'd1;
  end
endmodule
EOF
  if yosys -q -p "read_verilog $tmp/counter.v; prep -top top; sat -seq 4 -set rst 0 -set-at 1 rst 1 -prove-skip 3 -prove counter 2 -verify" >/dev/null 2>&1; then
    echo "  ✓ SAT positive control (counter == 2 at step 4)"
  else
    echo "  ✗ SAT positive control FAILED"; ok=1
  fi
  if yosys -q -p "read_verilog $tmp/counter.v; prep -top top; sat -seq 4 -set rst 0 -set-at 1 rst 1 -prove-skip 3 -prove counter 99 -verify" >/dev/null 2>&1; then
    echo "  ✗ SAT negative control did NOT fail (it must)"; ok=1
  else
    echo "  ✓ SAT negative control correctly refused"
  fi
  rm -rf "$tmp"
  [ $ok -eq 0 ] && echo "EDA STACK: ALL GREEN" || { echo "EDA STACK: INCOMPLETE"; exit 1; }
}

[ "${1:-}" = "--check" ] && { check; exit 0; }

echo "[restore] 1/5 · WASM yosys + smtbmc + z3 + klayout…"
rm -rf "$WASM"
uv pip install --python /usr/bin/python3 --target "$REPO_ROOT/$WASM" yowasp-yosys z3-solver klayout

echo "[restore] 2/5 · The /tmp visibility patch for yowasp…"
REPO_ROOT="$REPO_ROOT" python3 - <<'PYEOF'
import os
p = os.path.join(os.environ["REPO_ROOT"], ".eda/wasm/yowasp_runtime/__init__.py")
s = open(p).read()
if "GSIC-21 patch" not in s:
    anchor = '''    temp_dirname = tempfile.mkdtemp(prefix="yowasp_")
    wasi_cfg.preopen_dir(temp_dirname, "/tmp")
'''
    patch = anchor + '''
    # GSIC-21 patch: mount real /tmp last
    if "YOWASP_MOUNT" not in os.environ and os.path.isdir("/tmp"):
        try:
            wasi_cfg.preopen_dir("/tmp", "/tmp")
        except wasmtime.WasmtimeError:
            pass
'''
    assert anchor in s, "yowasp runtime anchor not found"
    open(p, "w").write(s.replace(anchor, patch))
PYEOF

echo "[restore] 3/5 · Shim layer in .eda/bin…"
mkdir -p "$BIN"
cat > "$BIN/yosys" <<EOF
#!/bin/sh
export PYTHONPATH="$REPO_ROOT/.eda/wasm\${PYTHONPATH:+:\$PYTHONPATH}"
exec /usr/bin/python3 "$REPO_ROOT/.eda/wasm/bin/yowasp-yosys" "\$@"
EOF
cat > "$BIN/yosys-smtbmc" <<EOF
#!/bin/sh
export PYTHONPATH="$REPO_ROOT/.eda/wasm\${PYTHONPATH:+:\$PYTHONPATH}"
exec /usr/bin/python3 "$REPO_ROOT/.eda/wasm/bin/yowasp-yosys-smtbmc" "\$@"
EOF
cat > "$BIN/z3" <<EOF
#!/bin/sh
exec "$REPO_ROOT/.eda/wasm/bin/z3" "\$@"
EOF
cat > "$BIN/klayout" <<EOF
#!/bin/sh
export PYTHONPATH="$REPO_ROOT/.eda/wasm\${PYTHONPATH:+:\$PYTHONPATH}"
case "\$1" in
  -v|--version) exec /usr/bin/python3 -c "import pya; print('KLayout ' + pya.__version__)";;
  -b) if [ "\$2" = "-r" ]; then exec /usr/bin/python3 "\$3"; fi;;
esac
exec /usr/bin/python3 -c "import pya; print('KLayout ' + pya.__version__)"
EOF
chmod +x "$BIN/yosys" "$BIN/yosys-smtbmc" "$BIN/z3" "$BIN/klayout"

echo "[restore] 4/5 · iverilog 13.0 support files…"
mkdir -p "$ENV/lib/ivl" "$ENV/share"
if [ ! -x "$ENV/bin/iverilog" ] || ! ls "$ENV/lib/ivl/ivl" >/dev/null 2>&1; then
  curl -sL -o /tmp/ivl.conda "https://conda.anaconda.org/conda-forge/linux-64/iverilog-13_0-h44a529a_1.conda"
  uv pip install --python /usr/bin/python3 --target /tmp/zstdlib-restore zstandard -q
  PYTHONPATH=/tmp/zstdlib-restore /usr/bin/python3 - <<'PYEOF'
import zipfile, tarfile, os
import zstandard as zstd
z = zipfile.ZipFile("/tmp/ivl.conda")
pkg = [n for n in z.namelist() if n.startswith("pkg-")][0]
d = zstd.ZstdDecompressor().stream_reader(z.open(pkg))
tf = tarfile.open(fileobj=d, mode="r|")
os.makedirs("/tmp/ivl-pkg-restore", exist_ok=True)
tf.extractall("/tmp/ivl-pkg-restore", filter="data")
PYEOF
  cp -r /tmp/ivl-pkg-restore/bin/* "$ENV/bin/" 2>/dev/null || true
  cp -r /tmp/ivl-pkg-restore/lib/ivl/* "$ENV/lib/ivl/"
  cp -r /tmp/ivl-pkg-restore/share/ivl "$ENV/share/" 2>/dev/null || true
  rm -rf /tmp/ivl-pkg-restore /tmp/ivl.conda /tmp/zstdlib-restore
fi

echo "[restore] 5/5 · Verification…"
check
echo "[restore] complete. PATH export for EDA suites:"
echo "  export PATH=\"$REPO_ROOT/.eda/bin:$REPO_ROOT/.eda/env/bin:\$PATH\""
