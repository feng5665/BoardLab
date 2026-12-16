// SPDX-License-Identifier: MIT
extern unsigned data_load, data_begin, data_end, bss_begin, bss_end, stack_top;
extern int main(void);
static void halt(void) { for (;;) {} }
__attribute__((weak)) void SysTick_Handler(void) { halt(); }
void reset(void) {
    unsigned *src = &data_load;
    for (unsigned *p = &data_begin; p < &data_end; ++p) *p = *src++;
    for (unsigned *p = &bss_begin; p < &bss_end; ++p) *p = 0;
    main();
    halt();
}
__attribute__((section(".vectors"))) void (*const table[16])(void) = {
    (void *)&stack_top, reset, [2 ... 14] = halt, SysTick_Handler
};
