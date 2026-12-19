![BoardLab 3.1.1](assets/boardlab.svg)

[简体中文](README.md) · **English**　 [![Windows CI](https://github.com/feng5665/BoardLab/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/feng5665/BoardLab/actions/workflows/ci.yml)

**BoardLab** is an open-source 3D PCB visualization and interactive electronics simulation platform. Import a local EasyEDA Pro project, probe pads, trace faults and inspect peripheral activity. The desktop interface is in Simplified Chinese.

**[Download Windows x64](https://github.com/feng5665/BoardLab/releases/download/v3.1.1/BoardLab-3.1.1-Windows-x64.zip)**　·　[Source](https://github.com/feng5665/BoardLab/releases/download/v3.1.1/BoardLab-3.1.1-Source.zip)　·　[SHA256](https://github.com/feng5665/BoardLab/releases/download/v3.1.1/SHA256SUMS.txt)　·　[Release notes](https://github.com/feng5665/BoardLab/releases/tag/v3.1.1)　·　[Issues](https://github.com/feng5665/BoardLab/issues)

![3D viewer, multimeter and scope](assets/meter.png)

Two 1 kΩ resistors divide a 5 V supply. The meter reads **2.499 V** at the midpoint while the scope displays ground and supply. This synthetic board is only used for the screenshot. The app starts empty.

**3.1.1 audio fix**　Temporary device list failures now retry without muting playback. Open a project and click **试音** to test output even with circuit power off. Recheck the output and test again after a disconnect or a change of the default device in system mode.

## What you can do

- Inspect copper, solder mask, legend, pads and solder joints. Rotate by dragging, pan with the right button and zoom with the wheel. Switch between component, solder, bare-board and transparent views.
- Pick parts, trace nets, compare intended connectivity with estimated copper islands and bind pin roles. Use procedural parts or self-contained static GLB models up to 1 MB.
- Connect a DC supply, compare two points with a virtual meter, freeze a two-channel scope and export CSV. Open a pin, bridge pads, reverse a diode or change a passive value. Undo one change or restore the circuit.
- Import firmware and inspect registers, GPIO and bus activity. Optional tools compile local source. Virtual flash requires an explicit action. Buzzer current can drive a Windows audio output after you enable sound.

## Get started on Windows x64

1. Extract the entire Windows archive. Use Windows with .NET Framework 4.x, Windows PowerShell and WebGL 2 in Edge or Chrome. Run **BoardLab.exe** or **start.cmd**. The portable core works offline.
2. Choose **打开工程** for a Pro project or ZIP, **打开文件夹** for a complete directory, or **导入 PCB** for board geometry. The workspace opens empty. Use a dedicated folder with only the intended files.
3. Read the import report. In **器件与模型**, check type, footprint, value and actual pad numbers. In **设置接线**, select different positive and negative pads, voltage and topology. Confirm before **上电**.
4. In **测量**, select a probe, then click a pad. Disconnect power before continuity checks or removing modules. **故障实验** changes the simulation copy. Number keys 1–9 operate switches sorted by designator.
5. For a mapped MCU, open **固件与调试**, import ELF, Intel HEX or BIN, choose **虚拟烧录** and run. Use the correct BIN base address. Installing optional components is described below.

![Empty workspace](assets/workspace.png)

## Formats and models

| Input or device | Support and boundaries |
|---|---|
| EasyEDA / JLCEDA Pro | Folder-style .eprj3 with companion PCB and schematic files, directory or ZIP. A standalone .epcb2 can lack library data. No conversion of unrelated formats. |
| Gerber | Subset of RS-274X and metric drill data, geometry only. Use conventional layer suffixes in a dedicated directory or ZIP. |
| Discrete models | Resistor, zero-ohm link, linear potentiometer, capacitor, inductor, ordinary, Schottky and Zener diodes, LED, NPN, PNP, enhancement NMOS and PMOS. |
| Logic and peripherals | 74HC00 / 02 / 04 / 08 / 14 / 32 / 86, 74HC125 tri-state buffer, 74HC138 decoder, switches, buzzer, terminals, seven-segment display, 4511 and 555. |
| ATmega328P | PDIP28, TQFP32, Nano v3 and UNO R3 mappings, 32 KiB flash, 1/8/16 MHz, GPIO, timers, ADC, UART, EEPROM and TWI subsets. No USB, regulators or AVR SPI integration. |
| STM32F103 | LQFP C8, CB, R8, RB, V8 and VB or the C8 Blue Pill. Optional Cortex-M3 Thumb backend, 64/128 KiB flash, 20 KiB SRAM, 8 MHz model, SysTick, GPIO A–E output, PB low inputs, USART1 TX and SPI1. Optional eight-pin ILI9341. |
| ESP32, ESP32-S3 and ESP32-C3 | Standalone flash boot and UART0. No PCB GPIO coupling, Wi-Fi or Bluetooth. |

### Local parts and models in the source tree

- Run **install-catalog.cmd** for the KiCad 10.0.8 pin, footprint and STEP indexes. Use --lite for pins and the STEP converter alone. Restart BoardLab and open **器件与三维库**. In a project, choose **器件与模型 → 查找模型**. Bind a profile to a single reference or replace a static model. When header numbers differ, enter the actual pads in profile order. Confirm both header directions. A pin profile alone provides no internal circuit or firmware execution.
- BoardLab aligns matching numbered pads when possible. Expand the model name to adjust rotation and translation. Set BOARDLAB_PROTEUS_DATA to your Proteus DATA directory to scan MCAD and LIBRARY for STEP, STP and 3DS geometry. Textures and proprietary libraries and VSM runtimes are excluded. Put your own models in tools/models. Optional tools/catalog/local.json entries can supply custom pins and the model ID shown on hover. See the Chinese README for an example.
- Rebuild the ARM worker with **install-arm.cmd** after upgrading. Connect every VDD, VDDA, VSS and VSSA and verify NRST and BOOT0 on the bare chip. A workspace drives one MCU at a time, giving the ARM panel priority.
- Run **install-esp.cmd** and select **ESP 固件** to boot a trusted 2, 4, 8 or 16 MiB merged flash BIN containing bootloader, partitions and app. The emulator uses a temporary copy. Closing the console stops it.
- The AVR wiring panel configures I²C addresses, temperature and light. Pull up PC5/SCL and PC4/SDA. In addition to SSD1306 and PCF8574/HD44780, the bus supports MPU6050/GY-521 (0x68), LM75B (0x48), BH1750/GY-30 (0x23) and session-only 24C02 (0x50, 256 bytes, eight-byte page writes, WP). Sensor conversion and EEPROM write delays are omitted.

### Using the additional models in the source tree

Check pad roles in **器件与模型**. Enter pad numbers in model order. For a B, E, C transistor footprint use `2,1,3` for E, B, C. Verify the cathode stripe against K on numbered diode pads. Saved mappings take precedence over automatic detection.

- **POT** uses start, wiper, end. Enter the total resistance, such as `10k`. With ground and 5 V at the ends, the unloaded wiper reads about 1.25 V at 25%. Drag the slider while powered. Save the mapping to remember its position.
- **L** accepts `4u7H`, `10µH` and `2mH`. The model includes 0.1 Ω winding resistance and retains current across value changes. Zero-ohm links use 0.04 Ω, also the minimum resistance of each potentiometer section.
- **ZENER** takes `5.1V` or `5V1` and recognizes markings such as BZT52C5V1 and [1N4728A through 1N4761A](https://www.vishay.com/docs/85816/1n4728a.pdf). Diodes use piecewise linear approximations. Transistors act as switches. MOS models include a body diode and a fixed 2 V threshold.
- **74HC** assumes standard two-row pin numbering. A leading slash marks active-low pins. The 74HC14 uses 35% and 65% switching thresholds. Disabled 74HC125 outputs are high impedance. The selected 74HC138 output goes low. Each stage takes one simulation step, so use these models for connectivity and truth tables only.

## Build and optional components

Use a writable checkout on Windows x64 with Python 3.10+ on PATH, curl.exe and the .NET Framework 4.x C# compiler. Run commands at the project root. Initial downloads use HTTPS and pinned SHA256 values. The browser modules are already included.

```bat
build.cmd
start.cmd
```

- **install-arm.cmd** downloads the Windows Unicorn and Zig wheels into the local cache and builds the optional native worker. Required for STM32 execution. No Python package is installed globally.
- **install-compilers.cmd** downloads both GNU toolchains. Alternatively set BOARDLAB_AVR_BIN and BOARDLAB_ARM_BIN to existing compiler bin directories. AVR accepts flat C/C++ units. ARM accepts one freestanding C file with the optional boardlab.h header, main and an optional SysTick_Handler. No standard library is linked.
- For ARM, use 0x08000000 for BIN, 3.0–3.6 V and the pad order shown in the mapping screen. SPI1 expects PA7 for DIN and PA5 for CLK. CS, DC, RST and BL are inferred from distinct connected GPIO A pins. Check socket spacing and ground connections. AVR BIN normally starts at zero.
- The optional AVR hardware path requires a separately installed AVRDUDE directory with bin and etc subfolders, BOARDLAB_AVRDUDE and explicit BOARDLAB_HARDWARE=1. Hardware writing is unverified. STM32 offers only an offline preview. No physical device is needed.

```bat
node.exe --test tests/core.test.mjs
node.exe --test tests/toolchains.test.mjs
python scripts/release.py --package
```

The installers also work in the portable directory with Python 3.10+ and curl.exe. Run tests from a source build. The second suite needs the optional worker and compilers. It checks the catalog and ESP targets when installed. Packaging from source produces two ZIPs and SHA256SUMS.txt in dist. The native worker, toolchains, local libraries, emulators and AVRDUDE are excluded. Rebuilds use pinned inputs, but system compilers and PE timestamps can change output hashes.

## Architecture and limits

Launcher.cs starts a Node.js loopback service. server.mjs routes imports, audio and firmware operations. board.mjs and gerber.mjs normalize geometry. The ui modules handle Three.js rendering, mappings, the nodal solver, instruments and AVR execution. arm.mjs communicates with native/core.c over standard streams. BoardAudio.cs uses WASAPI through NAudio.

The analog solver uses a 2 µs step and simplified component models. Copper checks approximate two layers and skip large geometries above 8,000 pads and segments. Curves, negative artwork, multilayer routing, power draw and mechanical tolerances are incomplete. MCU timing is approximate. SPI history retains up to 4,096 bytes. Scope samples may miss short bursts. Do not use results for manufacturing sign-off.

## Local data and privacy

The service listens on 127.0.0.1, port 17831 by default. Set BOARDLAB_PORT to override it. The app uses an isolated desktop browser profile and opens no previous board or firmware. Project data goes to the local process. Browser storage retains mappings, bus addresses and audio choice. Clear these from startup settings. Compilers and imports can leave files in the system temporary directory. Exports may contain design data. Only open trusted projects, firmware, source and models. See [security notes](SECURITY.md).

## Roadmap and contributions

Planned work includes broader geometry tests, additional peripheral coverage and isolated compilation. See [CONTRIBUTING.md](CONTRIBUTING.md) in the source distribution. Submit minimal synthetic reproductions.

## License

Original BoardLab code including the firmware startup and linker files in `native/runtime/` uses [MIT](LICENSE), except for `native/core.c` and `native/unicorn.def` under [GPL-2.0-only](licenses/GPL-2.0-only.txt). BoardLab does not assign a license to user firmware. See [third-party terms and scope](THIRD_PARTY_NOTICES.md).
