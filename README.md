![BoardLab 3.2.0](assets/boardlab.svg)

**简体中文** · [English](README.en.md)　 [![Windows CI](https://github.com/feng5665/BoardLab/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/feng5665/BoardLab/actions/workflows/ci.yml)

**BoardLab** 是面向电子工程师、嵌入式开发者与电子爱好者的开源三维 PCB 可视化与交互式电路仿真平台。导入嘉立创 EDA 专业版工程后，可以直接在板上选取焊盘、测量电压、排查断路，并观察固件怎样驱动外设。

**[下载 BoardLab 3.2.0 Windows x64 便携包](https://github.com/feng5665/BoardLab/releases/download/v3.2.0/BoardLab-3.2.0-Windows-x64.zip)**　·　[源码](https://github.com/feng5665/BoardLab/releases/download/v3.2.0/BoardLab-3.2.0-Source.zip)　·　[SHA256](https://github.com/feng5665/BoardLab/releases/download/v3.2.0/SHA256SUMS.txt)　·　[发布说明](https://github.com/feng5665/BoardLab/releases/tag/v3.2.0)　·　[反馈](https://github.com/feng5665/BoardLab/issues)

![三维板视图、万用表和示波器](assets/meter.png)

两个 1 kΩ 电阻串联接入 5 V，万用表读到中点电压 **2.499 V**。右侧示波器同时显示地和电源电位。截图使用临时生成的测试板，首次启动时工作区为空。

**3.2.0 新增功能**　导入空板后可以直接摆放元件、编辑引脚网络。文件和文件夹选择窗口会显示在 BoardLab 前面，连续点击只打开一个窗口。

## 3.2.0 便携版快速开始

把 **BoardLab-3.2.0-Windows-x64.zip** 完整解压到可写目录，双击 **BoardLab.exe**。保留同目录的 node.exe、ui 和 tools。升级时请先退出旧版，再从新目录启动。

可离线导入工程、放置元件、编辑引脚网络、保存布局并运行基础仿真。随包提供 22,848 条 KiCad 器件资料、15,038 种封装、755 个预转换三维模型及参数化外形。无需先安装 Python、Node.js、KiCad 或 Proteus。封装和外形不代表对应芯片具备固件执行能力。

## 从空白工作区开始

1. 使用 Windows 10/11 x64、.NET Framework 4.x 和现代浏览器。优先使用 Edge 或 Chrome，未找到时尝试系统默认浏览器。三维视图需要 WebGL 2，无法初始化时会自动切换二维俯视。
2. 用「打开工程」选择嘉立创 EDA 专业版 .eprj3 或 ZIP，用「打开文件夹」读取完整工程，或用「导入 PCB」选择单板。每个工程请放入单独目录。只提供 .epcb2 时可能缺少封装和原理图。
3. 查看导入报告。在「器件与模型」核对参数、脚序和外形。可以保存映射、导入导出映射库，或导入不超过 1 MB 的自包含静态 GLB。
4. 「设置接线」会优先从接线端子识别正负端，并按电源网络名或附近的直流输入丝印预填仿真电压。标注为范围时默认取上限。请核对建议，补全留空项，选择设计网络或按铜层连接，点「应用接线」再点「上电」。数字键 1–9 按位号顺序操作开关。需要声音时手动启用，蜂鸣器按线圈电流生成波形。
5. 「测量」中先选表笔再点焊盘，断电后检查通断。双通道示波器可冻结、读游标和导出 CSV。「故障实验」可断脚、连锡、反接二极管、修改阻值、容值、电感量或稳压值，也可撤销或全部恢复。
6. 在「固件与调试」中导入 ELF、Intel HEX 或 BIN，明确点击「虚拟烧录」后运行。可查看寄存器、逻辑分析、串口与总线记录。更换工程后重新载入镜像。

![首次启动的空白工作区](assets/workspace.png)

## 在嘉立创空板上摆放元件（3.2.0）

1. 导入有闭合板框的嘉立创 EDA 专业版 PCB。首次打开空板会自动进入布局编辑器。已有布局的板可在断电后点「编辑布局」。Gerber 和仅推算出外包框的板只供查看。
2. 从「常用元件」或「本地库」拖入器件，也可以先选器件再点击板面。网格以板框外包框左下角为原点，向右、向上为正。右侧可输入元件中心的毫米坐标、位号和标称值。底层在顶视图中镜像显示，切换到对应面即可选取。
3. 拖动或用方向键移动，R 旋转，Ctrl+D 复制，Delete 删除，Esc 取消。Ctrl+Z 和 Ctrl+Y 撤销、重做。复制的元件需重新接线。编辑器按外包框近似检查板边、孔位和重叠，未检查所有挖槽、天线净空或制造规则。
4. 在「引脚网络」给需要连接的引脚填写相同名称。点击「应用到三维」会重置仿真，在「设置接线」中选设计网络进行仿真。同名网络不生成实际铜线。
5. 应用后布局保存在当前浏览器本机存储中。用「导出布局」备份新增元件，之后打开同一原板并「载入布局」。使用本地库的布局需要相应封装索引。原板元件和布线锁定，编辑器不写回嘉立创工程。

内置 29 种常用器件和规格。使用旧版器件库时，运行 **install-catalog.cmd --lands** 补装焊盘数据后重启。便携包可直接搜索 STM32F103C8T6、ESP32-WROOM-32 等器件。标记「仅封装」的条目提供焊盘几何，电气模型需另行核对。

## 视图、输入与器件

左键拖动旋转，右键或 Shift 拖动平移，滚轮缩放。点器件查看脚位，点引脚追踪网络。元件面、焊接面、裸板和透视用于检查铜层、阻焊、丝印、焊盘、焊锡和参数化装配。裸板只切换显示，模拟插拔前须断电。

| 对象 | 覆盖范围 |
|---|---|
| 专业版 | 文件夹式 .eprj3 与配套文件、工程目录、完整 ZIP 和单独 .epcb2 |
| Gerber | 部分 RS-274X 与公制钻孔。使用标准层后缀的专用目录或 ZIP，仅显示几何 |
| 分立器件 | 电阻、0 Ω 跳线、线性电位器、电容、电感、普通与肖特基二极管、稳压管、LED、NPN、PNP、增强型 NMOS 和 PMOS |
| 逻辑与外设 | 74HC00 / 02 / 04 / 08 / 14 / 32 / 86、74HC125 三态缓冲器、74HC138 译码器、4511、555、开关、蜂鸣器、端子和七段显示 |
| ATmega328P | PDIP28、TQFP32、Arduino Nano v3 和 UNO R3。32 KiB Flash，1、8、16 MHz，部分 GPIO、定时器、ADC、UART、EEPROM 和 TWI。开发板仅映射 328P 及部分排针连线，未模拟 USB、稳压器和 AVR SPI |
| STM32F103 | C8、CB、R8、RB、V8、VB 裸片与 C8 Blue Pill。可选 Cortex-M3 Thumb 后端，64 或 128 KiB Flash、20 KiB SRAM、8 MHz 时钟模型、SysTick、GPIO A 至 E 输出、PB 低电平输入、USART1 发送与 SPI1。可接八针 ILI9341 |
| ESP32 / ESP32-S3 / ESP32-C3 | 独立 Flash 启动与 UART0 终端，无板上引脚联动、Wi-Fi 或蓝牙仿真 |

STM32 模型使用 3.0–3.6 V。裸片按 [ST 的 LQFP 脚位表](https://www.st.com/resource/en/datasheet/stm32f103rb.pdf)核对 48、64 或 100 脚，接齐 VDD、VDDA、VSS、VSSA，检查 NRST、BOOT0。Blue Pill 需核对两排 20 针排母及列距。DIN 和 CLK 使用 SPI1 的 PA7、PA5，CS、DC、RST、BL 从实际连接的不同 GPIO A 引脚推导。STM32 BIN 基址为 0x08000000，AVR 通常为 0。一个工作区一次驱动一个 MCU，含 STM32 执行目标时优先使用 ARM 面板。

### 器件与三维库（3.2.0）

1. 首页可按型号、封装或模块检索。需要外部 STEP 转换或更多模型时，在「组件管理」安装完整 STEP 库并重启。加 --lite 安装引脚资料、焊盘几何和 STEP 转换器。完整安装从 KiCad 10.0.8 生成离线索引。搜索结果中的脚位、外形、仿真能力分别显示，其他 MCU 可以查看引脚和外形，不能自动执行固件。
2. 「器件与模型 → 查找模型」可为当前位号绑定资料或单独替换静态外形。脚号不同但数量相同时，按资料页顺序输入实际脚号。以 [DevKitC V4](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html) 的 J2、J3 和 [S3 DevKitC-1](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp-dev-kits-en-master-esp32s3.pdf) 的 J1、J3 为例，先核对两排的起始脚和方向。绑定将重新载入电路，原始工程保持只读。
3. BoardLab 尝试按同号焊盘对齐 KiCad 模型，无法可靠拟合时按包围盒居中。展开器件下的模型名可调整三轴角度和毫米偏移。动态显示、开关和指示灯保留内置外形。
4. 本机 Proteus 的 DATA 目录可通过环境变量 BOARDLAB_PROTEUS_DATA 指定，也可在 tools/catalog/proteus.json 中设置 data 字段。程序扫描 MCAD 和 LIBRARY 下的 STEP、STP 与 3DS 几何，不读取专有 LIB、IDX 或 VSM 仿真内核。3DS 忽略贴图，需核对单位和朝向。自有模型可放入 tools/models，重启后从「三维外形」选择。

可在 tools/catalog/local.json 添加本机模块，model 填模型列表悬停显示的编号。保存后重启，按名称搜索。以下示例只添加引脚和外形。

    {"MyBoard":{"pins":{"1":"3V3","2":"GND","3":"TX","4":"RX"},"model":"Local:MyBoard.step"}}

### 新增器件的用法（3.2.0）

在「器件与模型」核对每个焊盘旁的角色和网络。引脚顺序按模型角色填写实际脚号。例如 MMBT3906 的 1、2、3 脚若为 B、E、C，在 E、B、C 顺序下填 `2,1,3`。数字脚号的二极管请对照实物色环确认 K 端。手动映射优先于自动识别，特殊接线建议勾选「仅此板此位号」。

- **POT** 按起点、滑动端、终点接线，总阻值可填 `10k`。两端分别接地和 5 V，上电拖动滑块至 25%，空载滑动端约为 1.25 V。保存映射可记住位置。
- **L** 可填 `4u7H`、`10µH` 或 `2mH`。模型按 0.1 Ω 串联绕组计算，修改参数时保留电流。0 Ω 跳线和电位器端点的最小接触阻值按 0.04 Ω 近似。
- **ZENER** 可填 `5.1V` 或 `5V1`，也能从 BZT52C5V1 等标记和 [1N4728A 至 1N4761A 的标称值](https://www.vishay.com/docs/85816/1n4728a.pdf)推导。稳压管和肖特基管使用分段线性模型。三极管与 MOS 管只模拟开关行为，MOS 管采用固定 2 V 门限并含体二极管。
- **74HC** 默认按标准双排脚号映射，`/` 表示低有效。74HC14 采用 35% 和 65% 电源电压的近似翻转点。74HC125 禁用时输出高阻，74HC138 选中的一路输出低电平。每级逻辑延迟一个仿真步长，适合检查连线和真值表，无法验证芯片的纳秒级时序。

## 固件与可选组件

使用预编译 AVR 镜像可以跳过工具链安装。OLED 使用 SSD1306 模型，字符 LCD 可通过 PCF8574 驱动 HD44780，AVR 的 TWI 用于 I²C 通信。STM32 的 SPI1 可驱动 ILI9341 TFT。逻辑分析仪和总线记录只覆盖已建模的信号。

AVR「接线与外设」可修改 7 位地址和传感器输入。四线模块默认顺序为 VCC、GND、SCL、SDA，PC5、PC4 分别接 SCL、SDA 并外接上拉。GY-521 使用前四脚，GY-30 五针版默认 1、5、2、3。请按实际板子核对脚序。

| 外设 | 默认地址 | 模拟范围 |
|---|---|---|
| MPU6050 / GY-521 | 0x68 | 姿态数据与部分寄存器，支持 24 脚裸片 |
| LM75B | 0x48 | 温度、配置和阈值寄存器，未模拟报警引脚 |
| BH1750 / GY-30 | 0x23 | 照度输入、测量命令与两字节读数，省略转换延时 |
| 24C02 / 24LC02B | 0x50 | 会话内 256 字节，8 字节页写、顺序读和 WP，省略写入延时。地址由面板设置 |

运行 **install-esp.cmd** 后，在「ESP 固件」选择目标和 2、4、8 或 16 MiB 的整片 Flash BIN。请按[乐鑫模拟器说明](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/tools/qemu.html)合并引导程序、分区表和应用，填充到目标容量。仅打开可信镜像。每次使用临时副本，关闭窗口即停止，不写实体设备。

## 从源码构建

在可写目录使用 Windows x64、Python 3.10 以上版本、curl.exe 和 .NET Framework 4.x 自带的 C# 编译器。打开命令提示符，进入源码根目录，运行以下命令。依赖初次下载使用 HTTPS，并按固定 SHA256 校验。

```bat
build.cmd
start.cmd
```

### 可选安装

使用便携包时，点击「组件管理」选择所需功能，确认后自动下载并校验。也可双击相应脚本。安装使用 Windows 自带 curl.exe 和临时专用 Python，不改系统环境变量，首次需要联网和程序目录写入权限。完整 STEP 库较大，请预留数 GB 空间。已安装组件可离线使用。

- 执行 STM32 固件前运行 **install-arm.cmd**。它在本地缓存中解开 Unicorn 和 Zig 并编译原生后端，无需全局安装 Python 包。
- 编译源代码前运行 **install-compilers.cmd**，或用 BOARDLAB_ARM_BIN、BOARDLAB_AVR_BIN 指向已有工具链的 bin 目录。AVR 支持平铺的 C/C++ 文件。ARM 支持单个无标准库 C 文件，可包含 boardlab.h，提供 main 和可选的 SysTick_Handler。
- AVR 实体操作默认关闭。另装带 bin 和 etc 的 AVRDUDE，并设置 BOARDLAB_AVRDUDE 和 BOARDLAB_HARDWARE=1 才能启用通信。实体写入未经本版验证。STM32 仅提供离线命令预览。

### 源码测试与打包

```bat
node.exe --test tests/core.test.mjs
node.exe --test tests/toolchains.test.mjs
python scripts/release.py --package
```

第二组测试依赖可选后端和两个编译器。打包命令从源码生成 dist 下的源码 ZIP、Windows ZIP 和 SHA256SUMS.txt。打包会复用逐项校验的公开库文件，缺失时从固定上游包独立构建并转换模型，需联网及数 GB 临时空间。系统编译器和 PE 时间戳可能导致重建哈希不同。

## 架构与边界

Launcher.cs 启动本机 Node.js 服务。server.mjs 分派导入、固件和音频请求。board.mjs 与 gerber.mjs 解析几何。ui 包含 Three.js 三维场景、器件映射、节点求解器、仪器和 AVR 运行时。arm.mjs 通过标准流与 native/core.c 通信。BoardAudio.cs 通过 NAudio 调用 WASAPI。

模拟电路采用 2 µs 步长。双面铜层检查属于几何近似，焊盘与线段合计超过 8,000 时跳过。多层板、圆弧、负片、功耗、机械公差和 MCU 时序均有局限。SPI 仅保留最近 4,096 字节，示波器可能漏掉短突发。结果不能替代实测或制造审查。

## 隐私与本地数据

默认仅监听 127.0.0.1 的 17831 端口，可通过 BOARDLAB_PORT 调整。默认端口被占用时桌面版尝试后续端口。Edge / Chrome 桌面窗口使用独立浏览器配置，不恢复历史板卡和固件。工程传给本机服务处理。模型映射、总线地址、音频偏好保存在浏览器中，启动页设置可清除。布局保存在当前浏览器与服务端口下，跨电脑或端口使用请导出布局 JSON 并保留原板。镜像与编译文件可能留在系统临时目录。导出文件可能包含设计数据。仅打开可信输入，详见[安全说明](SECURITY.md)。


## 路线图与反馈

接下来的工作包括补充圆弧与多层几何回归用例、扩大 MCU 外设测试覆盖，以及隔离编译进程。欢迎在 [Issues](https://github.com/feng5665/BoardLab/issues) 讨论导入兼容性或提出器件需求。请按[贡献指南](CONTRIBUTING.md)提供最小合成复现，安全问题按[安全说明](SECURITY.md)私下报告。

## 许可证

自有主程序、前端、解析器、通用仿真、自有工具及 `native/runtime/` 使用 [MIT](LICENSE)。仅 `native/core.c` 与 `native/unicorn.def` 使用 [GPL-2.0-only](licenses/GPL-2.0-only.txt)。本项目不为用户编写的固件指定许可证。第三方代码沿用各自条款，详见[文件范围与第三方声明](THIRD_PARTY_NOTICES.md)。
