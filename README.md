![BoardLab 3.1.1](assets/boardlab.svg)

**简体中文** · [English](README.en.md)　 [![Windows CI](https://github.com/feng5665/BoardLab/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/feng5665/BoardLab/actions/workflows/ci.yml)

**BoardLab** 是面向电子工程师、嵌入式开发者与电子爱好者的开源三维 PCB 可视化与交互式电路仿真平台。导入嘉立创 EDA 专业版工程后，可以直接在板上选取焊盘、测量电压、排查断路，并观察固件怎样驱动外设。

**[下载 Windows x64 便携包](https://github.com/feng5665/BoardLab/releases/download/v3.1.1/BoardLab-3.1.1-Windows-x64.zip)**　·　[源码](https://github.com/feng5665/BoardLab/releases/download/v3.1.1/BoardLab-3.1.1-Source.zip)　·　[SHA256](https://github.com/feng5665/BoardLab/releases/download/v3.1.1/SHA256SUMS.txt)　·　[发布说明](https://github.com/feng5665/BoardLab/releases/tag/v3.1.1)　·　[反馈](https://github.com/feng5665/BoardLab/issues)

![三维板视图、万用表和示波器](assets/meter.png)

两个 1 kΩ 电阻串联接入 5 V，万用表读到中点电压 **2.499 V**。右侧示波器同时显示地和电源电位。截图使用临时生成的测试板，首次启动时工作区为空。

**3.1.1 音频修复**　设备列表短暂刷新失败时会自动重试，保留当前播放连接。打开工程后点「试音」即可检查输出，无需给电路上电。若设备断开或跟随的系统输出改变，请重新选择设备并试音。

## 从空白工作区开始

1. Windows x64 需要 .NET Framework 4.x、Windows PowerShell，以及支持 WebGL 2 的 Edge 或 Chrome。完整解压 Windows 包，双击 **BoardLab.exe** 或 **start.cmd**。基础功能可离线运行。
2. 用「打开工程」选择嘉立创 EDA 专业版 .eprj3 或 ZIP，用「打开文件夹」读取完整工程，或用「导入 PCB」选择单板。每个工程请放入单独目录。只提供 .epcb2 时可能缺少封装和原理图。
3. 查看导入报告。在「器件与模型」核对参数、脚序和外形。可以保存映射、导入导出映射库，或导入不超过 1 MB 的自包含静态 GLB。
4. 在「设置接线」指定正负端和电压，选择设计网络或按铜层连接，再点「上电」。数字键 1–9 按位号顺序操作开关。需要声音时手动启用，蜂鸣器按线圈电流生成波形。
5. 「测量」中先选表笔再点焊盘，断电后检查通断。双通道示波器可冻结、读游标和导出 CSV。「故障实验」可断脚、连锡、反接二极管、改阻容值，也可撤销或全部恢复。
6. 在「固件与调试」中导入 ELF、Intel HEX 或 BIN，明确点击「虚拟烧录」后运行。可查看寄存器、逻辑分析、串口与总线记录。更换工程后重新载入镜像。

![首次启动的空白工作区](assets/workspace.png)

## 视图、输入与器件

左键拖动旋转，右键或 Shift 拖动平移，滚轮缩放。点器件查看脚位，点引脚追踪网络。元件面、焊接面、裸板和透视用于检查铜层、阻焊、丝印、焊盘、焊锡和参数化装配。裸板只切换显示，模拟插拔前须断电。

| 对象 | 覆盖范围 |
|---|---|
| 专业版 | 文件夹式 .eprj3 与配套文件、工程目录、完整 ZIP 和单独 .epcb2 |
| Gerber | 部分 RS-274X 与公制钻孔。使用标准层后缀的专用目录或 ZIP，仅显示几何 |
| 电路 | 电阻、电容、二极管、LED、NPN、开关、蜂鸣器、端子、七段显示、4511 和 555 的近似模型 |
| ATmega328P | PDIP28，32 KiB Flash，1、8、16 MHz，部分 GPIO、定时器、ADC、UART、EEPROM 和 TWI。支持 SSD1306、PCF8574 与 HD44780、MPU6050 的子集，未接入 AVR SPI |
| STM32F103C8 | 可选 Cortex-M3 Thumb 后端，64 KiB Flash、20 KiB SRAM、8 MHz 时钟模型、SysTick、GPIO A/B、USART1 发送与 SPI1。可接八针 ILI9341，240 × 320 RGB565 |

STM32 请按映射面板核对两排 20 针 Blue Pill 排母、列距和电源地，使用 3.0–3.6 V。DIN 和 CLK 使用 SPI1 的 PA7、PA5，CS、DC、RST、BL 从实际连接的不同 GPIO A 引脚推导。STM32 BIN 基址为 0x08000000，AVR 通常为 0。

## 固件与可选组件

使用预编译 AVR 镜像可以跳过工具链安装。OLED 使用 SSD1306 模型，字符 LCD 可通过 PCF8574 驱动 HD44780，AVR 的 TWI 用于 I²C 通信。STM32 的 SPI1 可驱动 ILI9341 TFT。逻辑分析仪和总线记录只覆盖已建模的信号。

## 从源码构建

在可写目录使用 Windows x64、Python 3.10 以上版本、curl.exe 和 .NET Framework 4.x 自带的 C# 编译器。打开命令提示符，进入源码根目录，运行以下命令。依赖初次下载使用 HTTPS，并按固定 SHA256 校验。

```bat
build.cmd
start.cmd
```

### 可选安装

便携包和源码构建均可在程序目录执行以下脚本。两者都需要 Python 3.10+ 和 curl.exe，首次安装需要联网。安装完成后重新打开程序。

- 执行 STM32 固件前运行 **install-arm.cmd**。它在本地缓存中解开 Unicorn 和 Zig 并编译原生后端，无需全局安装 Python 包。
- 编译源代码前运行 **install-compilers.cmd**，或用 BOARDLAB_ARM_BIN、BOARDLAB_AVR_BIN 指向已有工具链的 bin 目录。AVR 支持平铺的 C/C++ 文件。ARM 支持单个无标准库 C 文件，可包含 boardlab.h，提供 main 和可选的 SysTick_Handler。
- AVR 实体操作默认关闭。另装带 bin 和 etc 的 AVRDUDE，并设置 BOARDLAB_AVRDUDE 和 BOARDLAB_HARDWARE=1 才能启用通信。实体写入未经本版验证。STM32 仅提供离线命令预览。

### 源码测试与打包

```bat
node.exe --test tests/core.test.mjs
node.exe --test tests/toolchains.test.mjs
python scripts/release.py --package
```

第二组测试依赖可选后端和两个编译器。打包命令从源码生成 dist 下的源码 ZIP、Windows ZIP 和 SHA256SUMS.txt。系统编译器和 PE 时间戳可能导致重建哈希不同。

## 架构与边界

Launcher.cs 启动本机 Node.js 服务。server.mjs 分派导入、固件和音频请求。board.mjs 与 gerber.mjs 解析几何。ui 包含 Three.js 三维场景、器件映射、节点求解器、仪器和 AVR 运行时。arm.mjs 通过标准流与 native/core.c 通信。BoardAudio.cs 通过 NAudio 调用 WASAPI。

模拟电路采用 2 µs 步长。双面铜层检查属于几何近似，焊盘与线段合计超过 8,000 时跳过。多层板、圆弧、负片、功耗、机械公差和 MCU 时序均有局限。SPI 仅保留最近 4,096 字节，示波器可能漏掉短突发。结果不能替代实测或制造审查。

## 隐私与本地数据

默认仅监听 127.0.0.1 的 17831 端口，可通过 BOARDLAB_PORT 调整。桌面窗口使用独立浏览器配置，不恢复历史板卡和固件。工程传给本机服务处理。模型映射、总线地址、音频偏好保存在浏览器中，启动页设置可清除。镜像与编译文件可能留在系统临时目录。导出文件可能包含设计数据。仅打开可信输入，详见[安全说明](SECURITY.md)。


## 路线图与反馈

接下来的工作包括补充圆弧与多层几何回归用例、扩大 MCU 外设测试覆盖，以及隔离编译进程。欢迎在 [Issues](https://github.com/feng5665/BoardLab/issues) 讨论导入兼容性或提出器件需求。请按[贡献指南](CONTRIBUTING.md)提供最小合成复现，安全问题按[安全说明](SECURITY.md)私下报告。

## 许可证

自有主程序、前端、解析器、通用仿真、自有工具及 `native/runtime/` 使用 [MIT](LICENSE)。仅 `native/core.c` 与 `native/unicorn.def` 使用 [GPL-2.0-only](licenses/GPL-2.0-only.txt)。本项目不为用户编写的固件指定许可证。第三方代码沿用各自条款，详见[文件范围与第三方声明](THIRD_PARTY_NOTICES.md)。
