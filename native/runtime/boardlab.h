// SPDX-License-Identifier: MIT
#pragma once
#include <stdint.h>
#define MMIO32(addr) (*(volatile uint32_t *)(addr))
#define GPIOA_BASE 0x40010800u
#define GPIOB_BASE 0x40010C00u
#define GPIOC_BASE 0x40011000u
#define GPIOD_BASE 0x40011400u
#define GPIOE_BASE 0x40011800u
#define SPI1_BASE 0x40013000u
#define USART1_BASE 0x40013800u
#define RCC_BASE 0x40021000u
