# ISTA for iDrive 7

[中文](README.md) | **English**

A diagnosis and engineering app for the centre screen of BMW iDrive 7 (MGU), in the style of the workshop software. The interface is in Chinese and can be switched to English. Installed through the [MGU Store](https://github.com/robertnisipeanu/mgu-store).

> An unofficial personal project, not affiliated with BMW, and not BMW's ISTA software. BMW and ISTA are trademarks of their owners and only say here what the app is about. Modifying a head unit and sending commands to control units is at your own risk.

![Control units](docs/screenshots/en/tree_bus.png)

| Measured values | Exhaust flap |
|:---:|:---:|
| ![Engine unit values](docs/screenshots/en/dme_values.png) | ![Exhaust flap](docs/screenshots/en/service_flap.png) |
| **Cylinders** | **Road test** |
| ![Cylinders](docs/screenshots/en/eng_cyl.png) | ![Road test](docs/screenshots/en/eng_road.png) |

The pictures show demo data.

## What it does

- **Control units:** finds every unit that answers and shows its measured values, identification and faults. Also rest current, battery replacements, automatic start/stop counters, parking brake, brake pads left in per cent, transfer case oil wear, refrigerant pressure and more, only for the unit types that were checked.
- **Fault diagnosis:** reads and clears faults, Check Control messages, plausibility checks between signals, and a report as QR codes for a phone.
- **Service functions:** CBS service resets (engine oil, brake pads, brake fluid, vehicle check), component tests (exterior and ambient lights, headlight LEDs, mirror heating, interior mirror dimming, engine warning lamp), exhaust flap (also both flaps of a G-series V8, and following the driving mode), xDrive off / on, 12 V battery. Only what the car can do is listed.
- **Engineering:** cylinder comparison, mixture and boost, road test (0-100, 80-120, braking distance, estimated power), data log, high voltage / 48 V.

**Read-only by default.** Whatever changes the car has to be enabled first in *Engineering > Settings*, and checks its conditions each time. All commands and conditions are listed in [apps/yd_ista/README.md](apps/yd_ista/README.md) (Chinese).

## Tried on a real car

On a G-series V8 (firmware `P18_23w44.2`), 2026-12-31:

- **Works:** installing and starting, 35 control units identified, all faults read, both exhaust flaps opened, closed and handed back; the ambient light commands were accepted.
- **Not tried on a car yet:** installing through the Store, the automatic exhaust flap, the results of the road test and the plausibility checks, clearing faults, service resets, the mirror and warning lamp tests, all values new since 0.1.4, exterior lamps, xDrive, the headlight LED test, the `611E` flap command, iDrive 8.

## Install

You need an iDrive 7 head unit with the MGU Store and internet access.

1. Open the MGU Store on the car's screen: **Sources → Add source**.
2. Enter `PenguinDukeYDAuto/idrive7-ISTA` and choose **Tags** (released versions) or **Branch → main** (newest code).
3. Open **ISTA** in the **Store** and press **Install**. The head unit builds the app from source, which takes a few minutes.

The GPU renderer and controller gate it needs come from idrive7-apps, a source the Store already has. For the first try, park the car and check the readings before you enable anything.

Do not use it together with the same functions of Engine Config or Ambient config: nothing keeps the two apps apart.

## Build it yourself

You need Python 3.6+, Node.js and the `oap-sdk` extracted from your own head unit (`kit/tools/extract_sdk.js`). BMW's SDK is not in this repository; packages you build contain it, so do not publish them.

```sh
python3 kit/tools/store_build.py yd_ista
for t in kit/tools/test_ista*.js; do node $t; done
```

## Origin and licence

MIT, see [LICENSE](LICENSE).

- The framework (`kit/`) and the modules in `apps/` other than `yd_ista` come from [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) (MIT). The modules are unchanged; in the framework `kit/runtime/display.js`, `kitpages.js`, `mgu.js` and `kit/tools/build.py` were changed, and languages that are not used were left out.
- Simplified Chinese translation by 小白151 (GitHub: JackieZ123430), see [NOTICE.zh-CN.md](NOTICE.zh-CN.md).
- Glyphs from the Ubuntu fonts ([Ubuntu Font Licence 1.0](https://ubuntu.com/legal/font-licence)), Noto Sans SC and Barlow (SIL OFL 1.1, licences in `kit/runtime/fonts/`).
