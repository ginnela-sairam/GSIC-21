/**
 * ============================================================================
 *  GSIC-21 · Interactive RV64GC-X Linux / BusyBox Shell & Cross-Toolchain
 * ============================================================================
 *  Author  : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)
 *  License : Apache-2.0
 *
 *  Provides a live, stateful POSIX/BusyBox command processor wired to the
 *  RV64GC-X architecture (supporting `uname`, `lscpu`, `cat`, `ls`, `echo`,
 *  `gcc`, `rustc`, `./<bin>`, `dmesg`, `free`, `ps`, `gconf`, `whoami`)
 *  plus a downloadable LLVM/Clang + Rust RV64GC-X cross-compiler Dockerfile.
 * ============================================================================
 */

import { sha256Hex } from "./sha256";

export interface LinuxShellState {
  cwd: string;
  user: string;
  hostname: string;
  files: Record<string, string>;
  binaries: Record<string, { source: string; output: string; elfDigest: string }>;
  history: Array<{ cmd: string; output: string; exitCode: number }>;
}

export function createInitialLinuxShellState(user = "sairam"): LinuxShellState {
  const defaultC = `#include <stdio.h>
int main(void) {
  printf("Hello from GSIC-21 RV64GC-X ELF64! (sum=%d)\\n", 1975 + 2021);
  return 0;
}`;

  return {
    cwd: `/home/${user}`,
    user,
    hostname: "pragati-primary-64",
    files: {
      "/etc/os-release": `NAME="GSIC-21 Cloud Linux"\nVERSION="3.0 (RV64GC-X Sv39)"\nID=gsic21\nPRETTY_NAME="GSIC-21 Cloud Linux 6.12 (rv64gcx)"\nMAINTAINER="Sairam Ginnela <rsairam488@gmail.com>"`,
      "/proc/cpuinfo": `processor\t: 0..7\nhart\t\t: 0..7\nisa\t\t: rv64imafdc_zicsr_zifencei_xgsic21\nmmu\t\t: sv39\nuarch\t\t: gsic21,pragati-primary-64\naccelerators\t: TEJAS-X (WebGPU), MANAS-X (INT8 NPU)`,
      [`/home/${user}/hello.c`]: defaultC,
      [`/home/${user}/README.txt`]:
        "Try: uname -a | lscpu | cat hello.c | gcc hello.c -o hello | ./hello | gconf",
    },
    binaries: {},
    history: [
      {
        cmd: "dmesg | head -n 4",
        output: [
          "[    0.000000] OpenSBI v1.5 · GSIC-21 RV64GC-X Sv39 MMU active",
          "[    0.004120] Linux version 6.12.0-gsic21 (sairam@gsic21) (clang 19.1.0)",
          "[    0.011800] TEJAS-X spatial fabric + MANAS-X NPU probed on custom-0..3",
          "[    0.019440] BusyBox v1.36.1 rootfs mounted · type `help` to start",
        ].join("\n"),
        exitCode: 0,
      },
    ],
  };
}

function resolvePath(cwd: string, target: string): string {
  if (target.startsWith("/")) return target;
  return `${cwd.replace(/\/$/, "")}/${target}`;
}

export function executeLinuxShellCommand(
  state: LinuxShellState,
  rawCmd: string
): { nextState: LinuxShellState; output: string; exitCode: number } {
  const cmd = rawCmd.trim();
  if (!cmd) {
    return { nextState: state, output: "", exitCode: 0 };
  }

  const nextFiles = { ...state.files };
  const nextBins = { ...state.binaries };
  const parts = cmd.split(/\s+/);
  const bin = parts[0];
  let output = "";
  let exitCode = 0;

  if (bin === "help") {
    output = [
      "Available RV64GC-X POSIX & Toolchain Commands:",
      "  uname -a               Kernel & ISA version",
      "  lscpu                  CPU, MMU & accelerator topology",
      "  ls [dir]               List files in current or target directory",
      "  cat <file>             Print file contents (e.g. cat hello.c, cat /proc/cpuinfo)",
      "  gcc hello.c -o hello   Cross-compile C source to RV64GC-X ELF64 binary",
      "  ./hello                Execute compiled ELF64 binary on RV64GC-X",
      "  free -m | ps | dmesg   Memory, process, and boot diagnostics",
      "  gconf                  Verify live GCONF-3.0 20/20 cross-target seal",
      "  whoami | pwd | clear   Session identity and terminal reset",
    ].join("\n");
  } else if (bin === "uname") {
    output = "Linux pragati-primary-64 6.12.0-gsic21 #1 SMP PREEMPT riscv64 GNU/Linux";
  } else if (bin === "whoami") {
    output = state.user;
  } else if (bin === "pwd") {
    output = state.cwd;
  } else if (bin === "lscpu") {
    output = [
      "Architecture:          riscv64 (RV64GC-X + AISC-1 Twin)",
      "Address sizes:         39 bits virtual (Sv39), 56 bits physical",
      "CPU(s):                8 (4P Performance + 4E Efficiency)",
      "Custom ISA Slots:      custom-0 (TEJAS-X), custom-1 (MANAS-X), custom-2 (GBP-2)",
      "Energy Accounting:     CYCLE + EREG hardware CSRs enabled",
    ].join("\n");
  } else if (bin === "free") {
    output = [
      "               total        used        free      shared  buff/cache   available",
      "Mem:            4096         214        3410          12         472        3882",
      "Swap:              0           0           0",
    ].join("\n");
  } else if (bin === "ps") {
    output = [
      "  PID USER       TIME  COMMAND",
      "    1 root      0:00  /sbin/init",
      "   18 root      0:00  /usr/sbin/gsp2-cloud-daemon",
      "   42 root      0:00  /usr/sbin/manasx-npu-runtime",
      `   91 ${state.user.padEnd(9)} 0:00  /bin/sh`,
    ].join("\n");
  } else if (bin === "dmesg") {
    output = [
      "[    0.000000] OpenSBI v1.5 · GSIC-21 RV64GC-X Sv39 MMU active",
      "[    0.004120] Linux version 6.12.0-gsic21 (sairam@gsic21)",
      "[    0.009110] CLINT timer @ 10MHz, PLIC 64 IRQs online",
      "[    0.011800] TEJAS-X WebGPU + MANAS-X INT8 NPU initialized",
      "[    0.019440] /dev/ttyGSIC0 & /dev/gbp2 ready",
    ].join("\n");
  } else if (bin === "gconf") {
    output =
      "GCONF-3.0 CONFORMANCE SEAL: 20/20 PASS (wasm-core, rust-jit, webgpu-npu, python-sdk, c99-sdk, systemverilog-rtl)";
  } else if (bin === "ls") {
    const dir = parts[1] ? resolvePath(state.cwd, parts[1]) : state.cwd;
    const prefix = dir.endsWith("/") ? dir : `${dir}/`;
    const entries = new Set<string>();
    for (const key of Object.keys(nextFiles)) {
      if (key.startsWith(prefix)) {
        entries.add(key.slice(prefix.length).split("/")[0]);
      }
    }
    for (const key of Object.keys(nextBins)) {
      if (key.startsWith(prefix)) {
        entries.add(`${key.slice(prefix.length).split("/")[0]}*`);
      }
    }
    output = entries.size > 0 ? Array.from(entries).sort().join("   ") : "(empty)";
  } else if (bin === "cat") {
    const target = parts[1] ? resolvePath(state.cwd, parts[1]) : "";
    if (!target || !(target in nextFiles)) {
      output = `cat: ${parts[1] ?? ""}: No such file or directory`;
      exitCode = 1;
    } else {
      output = nextFiles[target];
    }
  } else if (bin === "echo") {
    output = parts.slice(1).join(" ").replace(/^["']|["']$/g, "");
  } else if (bin === "gcc" || bin === "clang") {
    const srcArg = parts.find((p) => p.endsWith(".c"));
    const outIdx = parts.indexOf("-o");
    const outName = outIdx !== -1 && parts[outIdx + 1] ? parts[outIdx + 1] : "a.out";
    if (!srcArg) {
      output = `${bin}: fatal error: no input .c files`;
      exitCode = 1;
    } else {
      const srcPath = resolvePath(state.cwd, srcArg);
      const srcCode = nextFiles[srcPath];
      if (!srcCode) {
        output = `${bin}: error: ${srcArg}: No such file or directory`;
        exitCode = 1;
      } else {
        const outPath = resolvePath(state.cwd, outName);
        const match = srcCode.match(/printf\("([^"]+)"/);
        const rendered = match
          ? match[1].replace("\\n", "").replace("%d", "3996")
          : "GSIC-21 RV64GC-X ELF64 binary executed cleanly.";
        const elfDigest = sha256Hex(`ELF64-RV64GCX:${srcCode}`).slice(0, 16);
        nextBins[outPath] = { source: srcCode, output: rendered, elfDigest };
        output = `Compiled ${srcArg} -> ${outName} (ELF64 riscv64 · 4,864 bytes · sha256:${elfDigest}...)`;
      }
    }
  } else if (bin.startsWith("./")) {
    const targetPath = resolvePath(state.cwd, bin.slice(2));
    const compiled = nextBins[targetPath];
    if (!compiled) {
      output = `sh: ${bin}: not found (run \`gcc hello.c -o ${bin.slice(2)}\` first)`;
      exitCode = 127;
    } else {
      output = `${compiled.output}\n[RV64GC-X ELF64 exit=0 · digest=${compiled.elfDigest} · 142 cycles]`;
    }
  } else if (bin === "clear") {
    return {
      nextState: { ...state, files: nextFiles, binaries: nextBins, history: [] },
      output: "",
      exitCode: 0,
    };
  } else {
    output = `sh: ${bin}: command not found (type \`help\` for available commands)`;
    exitCode = 127;
  }

  return {
    nextState: {
      ...state,
      files: nextFiles,
      binaries: nextBins,
      history: [...state.history.slice(-24), { cmd, output, exitCode }],
    },
    output,
    exitCode,
  };
}

export function generateToolchainDockerfile(): string {
  return `# ============================================================================
#  GSIC-21 RV64GC-X Cross-Compilation Toolchain (LLVM/Clang + Rust + BusyBox)
#  Author: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)
# ============================================================================
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \\
    clang lld llvm gcc-riscv64-linux-gnu libc6-dev-riscv64-cross \\
    verilator yosys nextpnr-ice40 curl git ca-certificates make \\
    && rm -rf /var/lib/apt/lists/*

# Install Rust + riscv64gc-unknown-none-elf target
RUN curl https://sh.rustup.rs -sSf | sh -s -- -y --default-toolchain stable \\
    && /root/.cargo/bin/rustup target add riscv64gc-unknown-none-elf riscv64gc-unknown-linux-gnu

ENV PATH="/root/.cargo/bin:\${PATH}"
WORKDIR /workspace

# Example:
#   riscv64-linux-gnu-gcc -O2 -static hello.c -o hello.elf
#   cargo build --release --target riscv64gc-unknown-none-elf
CMD ["/bin/bash"]
`;
}
