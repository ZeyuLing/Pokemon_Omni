.syntax unified
.cpu arm7tdmi
.section .rodata,"a"
.align 2
.global corpus
corpus:
.incbin "build/battle-ai/cases.bin"
.ascii "SRAM_V113"
.align 2

/* Clang EABI shims for the freestanding byte operations. */
.text
.arm
.global __aeabi_memcpy
.global __aeabi_memcpy4
__aeabi_memcpy:
__aeabi_memcpy4:
    b memcpy
.global __aeabi_memclr
.global __aeabi_memclr4
__aeabi_memclr:
__aeabi_memclr4:
    mov r2, r1
    mov r1, #0
    b memset
