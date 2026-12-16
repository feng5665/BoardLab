// SPDX-License-Identifier: MIT
export const avr328 = {
  id: 'atmega328p',
  name: 'ATmega328P',
  flash: 32768,
  sram: 2048,
  clocks: [1000000, 8000000, 16000000],
  programmers: ['arduino', 'stk500v1'],
  pins: 'RESET PD0 PD1 PD2 PD3 PD4 VCC GND PB6 PB7 PD5 PD6 PD7 PB0 PB1 PB2 PB3 PB4 PB5 AVCC AREF GND2 PC0 PC1 PC2 PC3 PC4 PC5'.split(
    ' ',
  ),
  mux: {
    PD0: 'RXD',
    PD1: 'TXD',
    PD2: 'INT0',
    PB6: 'XTAL1',
    PB7: 'XTAL2',
    PB3: 'MOSI',
    PB4: 'MISO',
    PB5: 'SCK',
    PC4: 'SDA',
    PC5: 'SCL',
  },
}
export const hex = (n) => '0x' + n.toString(16).toUpperCase().padStart(2, '0')
