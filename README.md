# ISTA for iDrive 7

**中文** | [English](README.en.md)

BMW iDrive 7（MGU）中控屏上的诊断和工程应用，界面仿照原厂诊断软件的风格，全中文，可切换英文。通过 [MGU Store](https://github.com/robertnisipeanu/mgu-store) 安装。

> 非官方的个人项目，与 BMW 没有关系，也不是 BMW 的 ISTA 软件。BMW、ISTA 是其权利人的商标，这里只用来说明用途。改装车机和向控制单元发送指令的风险由你自己承担。

![控制单元总览](docs/screenshots/tree_bus.png)

| 测量值 | 排气阀门 |
|:---:|:---:|
| ![DME 测量值](docs/screenshots/dme_values.png) | ![排气阀门](docs/screenshots/service_flap.png) |
| **气缸分析** | **路试** |
| ![气缸分析](docs/screenshots/eng_cyl.png) | ![路试](docs/screenshots/eng_road.png) |

截图来自演示数据。

## 功能

- **控制单元**：识别全部有应答的控制单元，显示测量值、标识数据和各单元的故障。包括休眠电流、蓄电池更换记录、自动启停次数、驻车制动、前后制动片剩余百分比、分动箱油磨损、空调压力等，只对核对过的型号显示。
- **故障诊断**：读取和清除故障、检查控制信息、信号合理性检查、可用手机扫码的检测报告。
- **服务功能**：CBS 保养复位（机油、制动片、制动液、车辆检查）、部件测试（车外灯、氛围灯、大灯 LED、外后视镜加热、车内后视镜防眩目、发动机故障灯）、排气阀门（含 G 系 V8 双阀门和跟随驾驶模式）、xDrive 切换、蓄电池。只列出本车能用的功能。
- **工程功能**：气缸分析、混合气与增压、路试（0-100、80-120、制动距离、功率估算）、数据记录、高压 / 48 V。

**默认只读。** 会改变车辆的功能要先在“工程功能 > 设置”里开放，每次执行前还会检查条件。全部指令和条件见 [apps/yd_ista/README.md](apps/yd_ista/README.md)，使用前请先看一遍。

## 真车验证情况

2026-12-31 在一台 G 系 V8 上（固件 `P18_23w44.2`）：

- **已验证**：安装和启动，识别 35 个控制单元，读取全部故障，两侧排气阀门的打开、关闭和交还；氛围灯点亮指令被接受。
- **还没有在真车上验证**：通过商店安装，阀门自动控制，路试和信号合理性检查的结果，清除故障，保养复位，后视镜和故障灯测试，0.1.4 起新增的全部测量值，车外灯，xDrive 切换，大灯 LED 检测，`611E` 阀门指令，iDrive 8。

## 安装

需要已安装 MGU Store 的 iDrive 7 主机，并且主机能上网。

1. 在车机上打开 MGU Store，进入 **Sources → Add source**。
2. 输入 `PenguinDukeYDAuto/idrive7-ISTA`，选择 **Tags**（发布版本）或 **Branch → main**（最新代码）。
3. 在 **Store** 里打开 **ISTA 诊断**，点 **Install**。主机会从源码构建，需要几分钟。

所需的 GPU 渲染器和控制器门控来自商店自带的 idrive7-apps 来源，会一起安装。第一次使用请停车，先用只读功能确认数据正常。

不要和 Engine Config、Ambient config 的同类功能同时使用：它们之间没有互锁。

## 自己构建

需要 Python 3.6+、Node.js，以及从你自己的主机提取的 `oap-sdk`（`kit/tools/extract_sdk.js`）。本仓库不包含 BMW 的 SDK，构建出的安装包含有它，请不要公开。

```sh
python3 kit/tools/store_build.py yd_ista
for t in kit/tools/test_ista*.js; do node $t; done
```

## 来源和许可证

MIT，见 [LICENSE](LICENSE)。

- 框架（`kit/`）和 `apps/` 下除 `yd_ista` 外的模块来自 [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps)（MIT）。模块保持原样；框架改动了 `kit/runtime/display.js`、`kitpages.js`、`mgu.js` 和 `kit/tools/build.py`，并去掉了用不到的语言。
- 简体中文翻译来自 小白151（GitHub: JackieZ123430），见 [NOTICE.zh-CN.md](NOTICE.zh-CN.md)。
- 字形来自 Ubuntu 字体（[Ubuntu Font Licence 1.0](https://ubuntu.com/legal/font-licence)）、Noto Sans SC 和 Barlow（SIL OFL 1.1，许可证在 `kit/runtime/fonts/`）。
