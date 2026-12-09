# GARCH-2 · Privileged Architecture, 16-Region MPU & Preemptive Cloud OS Microkernel (`GOS-1`)

**Specification ID:** `GARCH-2`  
**Version:** `1.0`  
**Iteration:** `23` (`KERNEL`)  
**Status:** `RATIFIED`  
**License:** `Apache-2.0`

---

## 1 · Purpose & Constitutional Alignment

To run real multi-tenant operating systems, industrial control loops, and isolated edge services on a single virtual die, GSIC-21 requires hardware privilege rings, memory protection, and deterministic timer preemption.

`GARCH-2` defines the privileged supervisor architecture and the `GOS-1` preemptive microkernel while strictly honoring **INV-3** (the 60 base opcodes of AISC-1 are frozen forever) and **INV-2** (determinism is architectural).

---

## 2 · Normative Clauses

### `GARCH-2/C1` — Dual Privilege Rings & Architectural CSRs
The processor operates in either **Ring 0 (`S-Mode`, Supervisor)** or **Ring 1 (`U-Mode`, User)**. Control & Status Words (`MSTATUS`, `MTVEC`, `MEPC`, `MCAUSE`, `MTIMER`, `MPUCFG0..15`) reside at word addresses `0x3FE0..0x3FFF`. Any Ring-1 attempt to read or write the CSR block raises `GARCH-E08`.

### `GARCH-2/C2` — 16-Region Hardware Memory Protection Unit (MPU)
The 16,384-word (64 KiB) die is partitioned into 16 regions of 1,024 words (`4 KiB`) each. Every instruction fetch (`X`), data load (`R`), and data store (`W`) in Ring 1 is checked against the region's `(ownerPid, userRead, userWrite, userExec, shared)` descriptor before architectural state is mutated. Violations trap immediately to Ring 0 with `GARCH-E05` (read), `GARCH-E06` (write), or `GARCH-E07` (execute).

### `GARCH-2/C3` — Cycle-Exact Timer Preemption & Syscall Traps
Preemption is driven strictly by architectural `CYCLE` quanta (`MIN_QUANTUM_CYCLES = 8` .. `MAX_QUANTUM_CYCLES = 65536`), never by host wall-clock timers. The AISC-1 `TRAP imm` (`0x4C`) instruction vectors deterministically into `GOS-1` for `SYS_YIELD (0)`, `SYS_PUTC (1)`, `SYS_GETPID (2)`, `SYS_IPC_SEND (3)`, `SYS_IPC_RECV (4)`, and `SYS_EXIT (5)`.

### `GARCH-2/C4` — The Kernel Isolation Twin Proof & Exact Energy Ledger
Concurrent user tasks scheduled under `GOS-1` must produce the exact same final register file (`R0..R13`), UART output, exit code, and task cycle count as when executed standalone on bare-metal AISC-1, even when co-scheduled alongside a rogue faulting task. Furthermore, the sum of all per-PID `cyclesConsumed` plus `kernelOverheadCycles` equals the die's total `CYCLE`, and the sum of per-PID `deciNJConsumed` plus `kernelOverheadDeciNJ` equals total `EREG`.
