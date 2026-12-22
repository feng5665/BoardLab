# 许可证范围与第三方声明

| 文件或组件 | 适用范围 |
|---|---|
| [MIT](LICENSE) | BoardLab 自有代码与文档，包括启动器、音频桥、前端、解析器、仿真、测试、工具、品牌图与截图。自有固件头文件、启动代码和链接脚本 `native/runtime/` 也适用 MIT。 |
| [GPL-2.0-only](licenses/GPL-2.0-only.txt) | 自有原生执行器 `native/core.c` 和导入定义 `native/unicorn.def`。执行器链接 Unicorn，经标准流与主程序通信。两个发行包均只含这部分的源码。 |
| 上游条款 | 下列第三方文件及声明保留原许可。Three.js 对应 `ui/three.*.min.js` 与下列三个附加模块，fflate 对应 `zip.mjs`，AVR8js 对应 `ui/avr.mjs`。 |

Windows 包另含原厂 node.exe、NAudio.dll 和许可文件。Node.js 的完整声明位于便携包的 `licenses/node.txt`。不附带 Unicorn、Zig、GNU 工具链、AVRDUDE 或已链接的执行器。可选安装脚本从上游校验下载并在本机部署。再发布链接产物前须核查各组件的适用条款及完整对应源码义务。项目未对用户另行编写的固件指定许可。

## 第三方组件明细 · Third-party notices

### Included KiCad data in the 3.2 Windows package

The data collection in tools/catalog is separate from the MIT application. © 2018–2026 KiCad Community and the individual contributors listed in the accompanying symbols-copyright.txt, footprints-copyright.txt and packages-copyright.txt. The original attribution and license texts are retained there. The collection and its adaptations are distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) with the [KiCad library exception](https://www.kicad.org/libraries/license/). Keep these notices and the same terms with redistributed collections. No endorsement or warranty is implied.

The input packages are Debian KiCad 10.0.8-1 [symbols](https://deb.debian.org/debian/pool/main/k/kicad-symbols/), [footprints](https://deb.debian.org/debian/pool/main/k/kicad-footprints/) and [3D packages](https://deb.debian.org/debian/pool/main/k/kicad-packages3d/). BoardLab extracts names, pin labels, pad geometry and model associations, converts coordinates, tessellates selected STEP models to rounded vertex data, then indexes and compresses the results. Only model entries marked CC-BY-SA-4.0-with-exception in the upstream notices are included. The separate full STEP installation retains the original upstream terms for each file.

### Optional local libraries and emulators

- The component manager and optional installation scripts fetch the [Python 3.14.4 Windows embeddable distribution](https://www.python.org/downloads/release/python-3144/) when needed. It is used privately for installation and is excluded from both release archives.
- The optional STEP converter uses occt-import-js 0.0.23 and Open CASCADE Technology. The installer extracts their license files alongside the converter. Proteus model files remain in the user's installation and are subject to the user's license. No Proteus library, texture or VSM runtime is distributed.
- The ESP console runs separate Espressif QEMU 9.0.0 executables with their ROM images. See the [QEMU licensing notes](https://www.qemu.org/docs/master/about/license.html) and the applicable upstream terms for individual files. Optional packages, private models and emulator binaries are excluded from the BoardLab archives.

## Included JavaScript and assets

| Component and upstream | Version and use | Distribution conditions |
|---|---|---|
| [Three.js](https://www.npmjs.com/package/three/v/0.180.0) | 0.180.0, core, renderer, RoundedBoxGeometry, BufferGeometryUtils and GLTFLoader. Relative add-on imports adjusted. | MIT. Keep [copyright and permission](licenses/three.txt) with copies and modifications. |
| [fflate](https://www.npmjs.com/package/fflate/v/0.8.4) | 0.8.4, browser ESM used as zip.mjs | MIT. Keep [notice](licenses/fflate.txt). |
| [AVR8js](https://www.npmjs.com/package/avr8js/v/0.21.1) | 0.21.1, bundled ES module with local errors for SLEEP and unsupported instructions | MIT. Keep [notice](licenses/avr8js.txt). |

These three upstream package manifests declare no runtime npm dependencies. The listed MIT terms do not require a separate source offer. The app combines procedural component graphics with the KiCad data described above. No font binaries or user models are supplied. System fonts are referenced by family. The icon is an inline-shape SVG asset.

## Windows core

- [Node.js 24.18.0, Windows x64](https://nodejs.org/dist/v24.18.0/) is copied unchanged from the official ZIP. The build includes the entire upstream LICENSE as licenses/node.txt in the Windows package, including third-party notices. Retain this file. Node core uses MIT terms. Its constituent licenses remain in effect, including Apache, BSD, Unicode, ISC, zlib and other notices. The ZIP excludes the npm CLI, Corepack and build tools.
- Version data from the packaged runtime includes V8 13.6.233.17-node.50, libuv 1.52.1, OpenSSL 3.5.7, ICU 78.3, CLDR 48.0, Unicode 17.0, tz 2026b, zlib 1.3.1-e00f703, zstd 1.5.7, Brotli 1.2.0, c-ares 1.34.6, llhttp 9.4.2, nghttp2 1.69.0, undici 7.28.0, ada 3.4.4, acorn 8.16.0, amaro 1.1.9, merve 1.2.2, nbytes 0.1.4, ncrypto 0.0.1, simdjson 4.6.4, simdutf 6.4.0, SQLite 3.53.1 and uvwasi 0.0.23. This list records the version fields exposed by the runtime. It is not a complete per-file SBOM.
- [NAudio 1.10.0](https://www.nuget.org/packages/NAudio/1.10.0) supplies the unchanged net35 DLL with no additional NuGet dependencies for that target. MIT, retain [notice](licenses/NAudio.txt). No source offer required under MIT.
- Windows, .NET Framework, PowerShell, curl, Edge or Chrome and system fonts are host facilities. Python is a build prerequisite. None is redistributed.

## Optional tools obtained separately

| Tool | Use and license implications |
|---|---|
| [Unicorn 2.1.4](https://pypi.org/project/unicorn/2.1.4/) | The optional C worker links Unicorn. Treat linked distribution under GPL version 2, with the applicable QEMU and component notices. The archives exclude the linked worker, Unicorn DLL and headers. Before distributing a linked build, verify compatible grants and supply the complete corresponding source and build scripts under applicable terms. |
| [Zig 0.13.0](https://pypi.org/project/ziglang/0.13.0/) | Local compiler and import-library generator. Zig uses MIT terms. Toolchain components have separate terms, including LLVM. No compiler bundle supplied. |
| [Arm GNU Toolchain 13.3.Rel1](https://developer.arm.com/downloads/-/arm-gnu-toolchain-downloads) | GCC 13.3.1, GNU ld 2.42.0.20240614. Freestanding link without standard libraries. GCC and binutils are GPL tools. The archive includes additional runtime and library licenses. |
| [Arduino AVR tools](https://downloads.arduino.cc/packages/package_index.json) | AVR-GCC 7.3.0-atmel3.6.1-arduino7, GNU ld 2.26.20160125, avr-libc 2.0.0. GPL compiler and binutils. Retain individual permissive notices for applicable avr-libc code. |
| [AVRDUDE](https://avrdudes.github.io/avrdude/) | Optional external tool, bin/ and etc/ layout, version not pinned. No executable or configuration supplied. Verify GPLv2 terms and complete corresponding source before any redistribution. |

The [GCC Runtime Library Exception](https://www.gnu.org/licenses/gcc-exception-3.1.html) applies only to eligible target code and covered runtime files. It does not authorize redistribution of the compiler without complying with its license. No embedded application firmware is bundled. Reassess every optional binary and its dependencies before changing the distribution boundary.

Build downloads and SHA256 pins are in scripts/build.py. Bundled JavaScript checksums are in scripts/vendor.json.
