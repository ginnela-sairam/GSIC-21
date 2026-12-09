/*
 * GSIC-21 64-Bit Primary SoC Linker Script (RV64GC-X ELF64)
 * Entry point: _start at 0x80200000 (S-mode kernel/payload) or 0x80000000 (M-mode)
 */
OUTPUT_ARCH("riscv")
ENTRY(_start)

MEMORY
{
  DRAM (rwx) : ORIGIN = 0x80200000, LENGTH = 64M
}

SECTIONS
{
  . = 0x80200000;

  .text : ALIGN(4096) {
    KEEP(*(.text.boot))
    *(.text .text.*)
  } > DRAM

  .rodata : ALIGN(4096) {
    *(.rodata .rodata.*)
  } > DRAM

  .data : ALIGN(4096) {
    *(.data .data.*)
  } > DRAM

  .bss : ALIGN(4096) {
    __bss_start = .;
    *(.bss .bss.*)
    *(COMMON)
    __bss_end = .;
  } > DRAM

  . = ALIGN(4096);
  __stack_bottom = .;
  . += 0x10000;
  __stack_top = .;
}
