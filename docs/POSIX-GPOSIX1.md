# GPOSIX-1 · Clean-Room C99 / WASI-Subset Systems Compiler & Content-Addressed Virtual File System (`GVFS-1`)

**Specification ID:** `GPOSIX-1`  
**Version:** `1.0`  
**Iteration:** `27` (`POSIX`)  
**Status:** `RATIFIED`  
**License:** `Apache-2.0`

---

## 1 · Purpose & Constitutional Alignment

Linux and RISC-V achieved global ubiquity because standard C programs and POSIX file/stream abstractions could compile and run unchanged. `GPOSIX-1` brings a clean-room C99-subset compiler (`Language #12`) and a content-addressed Virtual File System (`GVFS-1`) directly to the AISC-1 virtual die.

---

## 2 · Normative Clauses

### `GPOSIX-1/C1` — Clean-Room C99-Subset Systems Compiler (Language #12)
`compileC99ToAisc` compiles structured C99 programs (`int main()`, 32-bit integer arithmetic/bitwise expressions, `while` loops, `putchar`, `puts`, `vfs_write`, `return`) directly into deterministic AISC-1 GASM and 32-bit machine words.

### `GPOSIX-1/C2` — Content-Addressed Virtual File System (`GVFS-1`)
`GvfsFileSystem` implements deterministic file descriptors (`open`, `read`, `write`, `close`) and computes a Merkle `vfsRootHash` over all sorted file paths, SHA-256 file digests, and standard output streams.

### `GPOSIX-1/C3` — Frozen Error Catalog (`GPOSIX-E01..GPOSIX-E12`)
Malformed C99 syntax, undeclared identifiers, invalid file paths, missing files (`ENOENT`), and bad file descriptors (`EBADF`) fail deterministically with `GPOSIX-E01..GPOSIX-E12`.

### `GPOSIX-1/C4` — The POSIX Twin Proof
Every C99 program compiled by `GPOSIX-1` and executed on the golden AISC-1 `Machine` must match the clean-room C99 reference AST evaluator bit-for-bit on `exitCode`, `stdout`, and post-execution `vfsRootHash`.
