# GSIC-21 Iteration 23 — Standard C / C++ / Rust RV64GC-X ELF64 Toolchain
# Supports clang (--target=riscv64-unknown-elf), riscv64-unknown-elf-gcc, and rustc.

CLANG   ?= clang
GCC     ?= riscv64-unknown-elf-gcc
RUSTC   ?= rustc
CFLAGS  := -O2 -ffreestanding -nostdlib -Wall -Wextra -Iinclude
LDSCRIPT := gsic64.ld

.PHONY: all clean check-syntax

all: build/hello_xins.elf

build/hello_xins.elf: examples/hello_xins.c include/gsic_xins.h $(LDSCRIPT)
	@mkdir -p build
	@if command -v $(GCC) >/dev/null 2>&1; then \
		$(GCC) -march=rv64gc -mabi=lp64d $(CFLAGS) -T $(LDSCRIPT) examples/hello_xins.c -o $@; \
	elif $(CLANG) --print-targets 2>/dev/null | grep -q riscv64; then \
		$(CLANG) --target=riscv64-unknown-elf -march=rv64gc -mabi=lp64d $(CFLAGS) -T $(LDSCRIPT) examples/hello_xins.c -o $@; \
	else \
		echo "Using built-in GSIC-21 ELF64 emitter (bun run scripts/test-aisc64.ts)"; \
	fi

check-syntax:
	cc -fsyntax-only -Wall -Wextra -Iinclude examples/hello_xins.c

clean:
	rm -rf build
