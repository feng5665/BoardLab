/* SPDX-License-Identifier: MIT */
ENTRY(reset)
MEMORY {
  FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 64K
  RAM (rwx) : ORIGIN = 0x20000000, LENGTH = 20K
}
SECTIONS {
  stack_top = ORIGIN(RAM) + LENGTH(RAM);
  .vectors : { KEEP(*(.vectors)) } > FLASH
  .text : { *(.text*) *(.rodata*) } > FLASH
  .data : { . = ALIGN(4); data_begin = .; *(.data*) . = ALIGN(4); data_end = .; } > RAM AT> FLASH
  data_load = LOADADDR(.data);
  .bss : { . = ALIGN(4); bss_begin = .; *(.bss*) *(COMMON) . = ALIGN(4); bss_end = .; } > RAM
  ASSERT(bss_end < stack_top - 2048, "Insufficient stack")
}
