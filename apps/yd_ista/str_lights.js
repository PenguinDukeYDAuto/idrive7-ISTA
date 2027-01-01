'use strict';
/** Texts of the lamp tests (keys lt.*) and the places of the ambient lights: [Chinese, English]. */
const { add, pick } = require('./strings');
const LIN = require('./ambient_config/lin');

// the places in Chinese, by the code the body controller gives; the English ones are lin.js's own
const D = '驾驶员侧', P = '乘客侧', F = '前', B = '后';
const ZH = {
    0x01: D + F + '脚部', 0x02: D + B + '脚部', 0x03: P + F + '脚部', 0x04: P + B + '脚部',
    0x05: D + '前门灯条', 0x06: D + '前门装饰条', 0x07: D + '前门把手', 0x08: D + '前门储物盒', 0x09: D + '后门灯条', 0x0a: D + '后门装饰条', 0x0b: D + '后门储物盒',
    0x0c: P + '前门灯条', 0x0d: P + '前门装饰条', 0x0e: P + '前门把手', 0x0f: P + '前门储物盒', 0x10: P + '后门灯条', 0x11: P + '后门装饰条', 0x12: P + '后门储物盒',
    0x13: '仪表板灯条，' + D, 0x14: '仪表板装饰条，' + D, 0x15: '仪表板灯条，中部', 0x16: '仪表板装饰条，中部', 0x17: '仪表板灯条，' + P, 0x18: '仪表板装饰条，' + P,
    0x19: D + ' B 柱', 0x1a: P + ' B 柱', 0x1b: D + '座椅靠背', 0x1c: P + '座椅靠背', 0x1d: '中控台下方储物盒', 0x1e: '中央扶手储物盒', 0x1f: '选挡杆左侧', 0x20: '选挡杆右侧',
    0x21: D + '后门把手', 0x22: P + '后门把手', 0x2b: '中控台灯条，' + D + F, 0x2c: '中控台灯条，' + D + B, 0x2d: '中控台灯条，' + P + F, 0x2e: '中控台灯条，' + P + B,
    0x2f: '中控台装饰条，' + D + F, 0x30: '中控台装饰条，' + D + B, 0x31: '中控台装饰条，' + P + F, 0x32: '中控台装饰条，' + P + B, 0x33: D + '第二排座椅靠背', 0x34: P + '第二排座椅靠背',
    0x35: '天窗左前', 0x36: '天窗左前，后段', 0x37: '天窗右前', 0x38: '天窗右前，后段', 0x39: '天窗左后', 0x3a: '天窗左后，后段', 0x3b: '天窗右后', 0x3c: '天窗右后，后段',
    0x3d: '左侧后部灯条', 0x3e: '右侧后部灯条', 0x4b: '前杯架', 0x4c: '后杯架', 0x6f: '车顶灯组，' + D, 0x70: '车顶灯组，' + P,
    0x62: D + '前门灯条 2', 0x63: D + '后门灯条 2', 0x64: P + '前门灯条 2', 0x65: P + '后门灯条 2',
};
for (let c = 0x3f; c <= 0x46; c++) ZH[c] = (c < 0x43 ? D : P) + '车门背光装饰 ' + ((c - 0x3f) % 4 + 1);
for (let c = 0x47; c <= 0x4a; c++) ZH[c] = '中控台背光装饰 ' + (c - 0x46);
// BDC_G11 counts doors and dash by height
const G11 = {
    0x05: D + '前门，上', 0x06: D + '前门，中', 0x07: D + '前门，下', 0x09: D + '后门，上', 0x0a: D + '后门，下', 0x0c: P + '前门，上', 0x0d: P + '前门，中', 0x0e: P + '前门，下',
    0x10: P + '后门，上', 0x11: P + '后门，下', 0x13: '仪表板上部，' + D, 0x14: '仪表板下部，' + D, 0x15: '仪表板上部，中部', 0x16: '仪表板下部，中部', 0x17: '仪表板上部，' + P, 0x18: '仪表板下部，' + P,
};
/** where a light sits: { name, x, y, x2, y2 } (x from the driver's side 0 to the passenger's 1, y from the dash 0 to the boot 1) */
function place(loc, g11) {
    const p = LIN.place(loc, g11 ? LIN.BDC_G11 : null), hex = '0x' + (loc + 256).toString(16).slice(1).toUpperCase();
    const zh = (g11 && G11[loc]) || ZH[loc];
    // (four of a kind: numbered, as in Chinese)
    const no = loc >= 0x3f && loc <= 0x4a ? ' ' + ((loc - (loc < 0x47 ? 0x3f : 0x47)) % 4 + 1) : '';
    return { name: pick([zh || '位置 ' + hex, LIN.PLACES[loc] ? p.name + no : 'Place ' + hex]), known: !!LIN.PLACES[loc], x: p.x, y: p.y, x2: p.x2, y2: p.y2 };
}

add({
    'lt.t.ambient': ['氛围灯', 'Ambient'], 'lt.t.head': ['大灯 LED', 'Headlight LED'], 'lt.chk.rest': ['大灯冷却时间已过', 'Headlights have rested'],

    /* ---------- ambient lights ---------- */
    'lt.a.light': ['灯', 'Light'], 'lt.a.bus': ['LIN / 地址', 'LIN / no.'], 'lt.a.bright': ['亮度', 'Level'], 'lt.a.state': ['状态', 'State'], 'lt.a.all': ['全部氛围灯', 'All ambient lights'],
    'lt.a.fine': ['无故障', 'no fault'], 'lt.a.short': ['短路', 'short circuit'], 'lt.a.temp': ['过热', 'too hot'], 'lt.a.open': ['断路', 'open circuit'], 'lt.a.internal': ['内部故障', 'internal fault'],
    'lt.a.many': ['{0} 种故障', '{0} faults'], 'lt.a.old': ['重新读取失败：{0}。以下是上次的结果。', 'Not read again: {0}. This is the result of the read before.'],
    'lt.a.sum': ['共 {0} 个灯，{1} 个报告故障', '{0} lights, {1} report a fault'], 'lt.a.sum0': ['共 {0} 个灯，均未报告故障', '{0} lights, none reports a fault'],
    'lt.a.none': ['按下读取每个氛围灯的状态。', 'Press to read the state of every ambient light.'], 'lt.a.none2': ['读取需要几秒。少数 G21 / G22 读取后，车身域控制器可能要到重新点火才再次应答。', 'This takes a few seconds. On a few G21 / G22 the body controller may not answer again until the next ignition cycle.'],
    'lt.a.busy': ['正在读取两条 LIN 总线 ...', 'Reading both LIN buses ...'], 'lt.a.empty': ['车身域控制器没有报告任何氛围灯。', 'The body controller reports no ambient light.'], 'lt.a.failed': ['没有读到：{0}', 'Not read: {0}'], 'lt.a.format': ['应答格式未知', 'unknown kind of answer'],
    'lt.a.part': ['只读到一条 LIN 总线，另一条：{0}', 'Only one LIN bus was read; the other: {0}'], 'lt.a.again': ['重新读取', 'Read again'], 'lt.a.read': ['读取氛围灯', 'Read the lights'],
    'lt.a.test': ['点亮测试', 'Light test'], 'lt.a.head': ['测试：{0}', 'Test: {0}'], 'lt.a.ask': ['依次显示红、绿、蓝、白，每种约 2 秒，然后恢复车辆原来的颜色。', 'Red, green, blue and white for about 2 s each, then the colour of the car again.'],
    'lt.a.ask2': ['缺少某种颜色，说明该颜色的 LED 不亮。', 'A colour that is missing: the LED of that colour does not light.'],
    'lt.a.run': ['正在显示：{0}', 'Showing: {0}'], 'lt.a.red': ['红色', 'red'], 'lt.a.green': ['绿色', 'green'], 'lt.a.blue': ['蓝色', 'blue'], 'lt.a.white': ['白色', 'white'],
    'lt.a.fixshort': ['检查插头和线束是否短路，必要时更换灯组。', 'Check plug and wiring for a short, or replace the module.'], 'lt.a.fixopen': ['检查插头是否松动、线束是否断开。', 'Check the plug and the wiring for a break.'], 'lt.a.fixtemp': ['等待冷却后重新读取；仍然过热时更换灯组。', 'Let it cool and read again; still too hot: replace the module.'], 'lt.a.fixinternal': ['灯组内部故障，通常需要更换。', 'Fault inside the module: it usually has to be replaced.'],
    'lt.a.fixfine': ['控制单元没有报告故障。仍不亮时可做点亮测试。', 'No fault reported. If it stays dark, run the light test.'], 'lt.a.noall': ['这种车身域控制器只能逐个测试。', 'This body controller is tested light by light only.'],
    'lt.a.endDone': ['四种颜色都已显示。', 'All four colours were shown.'], 'lt.a.back': ['已恢复车辆原来的颜色。', 'The lights have the colour of the car again.'], 'lt.a.endStop': ['已停止。', 'Stopped.'], 'lt.a.endCond': ['条件不再满足，已停止。', 'Conditions no longer met, stopped.'], 'lt.a.backOpen': ['恢复未得到确认，约 4 秒后自动恢复。', 'The end was not confirmed; the colour returns by itself after about 4 s.'],
    'h.lt.read': ['读取', 'read'], 'lt.a.hint': ['只读取，不写入任何数据。', 'This only reads, nothing is written.'],
    'lt.r.done': ['测试完成', 'Test done'], 'lt.r.stopped': ['测试已停止', 'Test stopped'], 'lt.r.broke': ['测试中断', 'Test broken off'], 'lt.r.not': ['未启动', 'Not started'],

    /* ---------- headlights ---------- */
    'lt.h.ch': ['LED 通道', 'LED channel'], 'lt.h.left': ['左大灯', 'Left'], 'lt.h.right': ['右大灯', 'Right'], 'lt.h.result': ['测试结果', 'Test result'], 'lt.h.all': ['依次点亮全部通道', 'All channels in turn'], 'lt.h.n': ['通道 {0}', 'Channel {0}'],
    'lt.h.ok': ['两侧有电流', 'current on both'], 'lt.h.none': ['两侧无电流', 'no current'], 'lt.h.badL': ['左侧无电流', 'none on the left'], 'lt.h.badR': ['右侧无电流', 'none on the right'], 'lt.h.untested': ['未测试', 'not tested'],
    'lt.h.w.ok': ['左右两侧都报告了电流。是否真的发光，仍要现场查看。', 'Both sides report a current. Whether it really lights has to be seen.'],
    'lt.h.w.none': ['两侧都没有电流：本车通常没有装配这个通道。', 'No current on either side: this car most likely does not have the channel.'],
    'lt.h.w.badL': ['只有右侧有电流。请检查左大灯的 LED 模块、插头和线束。', 'Only the right side has a current. Check the LED module, plug and wiring of the left headlight.'], 'lt.h.w.badR': ['只有左侧有电流。请检查右大灯的 LED 模块、插头和线束。', 'Only the left side has a current. Check the LED module, plug and wiring of the right headlight.'],
    'lt.h.w.untested': ['单独点亮两侧大灯的这个通道，并读取电流，比较左右两侧。', 'Lights this channel in both headlights, reads its current and compares the two sides.'],
    'lt.h.w.all': ['逐个点亮每个通道，比较左右两侧的电流，找出不亮的一侧。', 'Lights one channel after the other and compares the currents of both sides, to find the dark one.'],
    'lt.h.sum': ['已测试 {0} / {1}，左右不一致 {2} 个', '{0} of {1} tested, {2} differ between the sides'],
    'lt.h.side': ['{0}没有按同样方式应答。请先检查它的供电、插头和故障存储器。', '{0} headlight: it does not answer as the other does. Check its supply, plug and fault memory first.'], 'lt.h.other': ['应答不同', 'other answer'],
    'lt.h.nowL': ['左（当前）', 'Left, now'], 'lt.h.nowR': ['右（当前）', 'Right, now'], 'lt.h.cool': ['冷却中', 'Resting'],
    'lt.h.absent': ['大灯控制单元没有已知的 LED 通道数据。本车可能不是 LED 大灯，或是其他型号。', 'The headlight units give no known LED channel data. Perhaps halogen lamps, or another type.'], 'lt.h.refused': ['大灯控制单元无法读取，{0}。', 'The headlight units cannot be read, {0}.'],
    'lt.h.ask': ['点亮时其他 LED 会熄灭，结束后恢复原状。', 'The other LEDs go dark meanwhile and come back at the end.'], 'lt.h.ask2': ['请在暗处观察两侧大灯是否都亮。', 'Watch in the dark whether both headlights light.'], 'lt.h.warn': ['LED 很亮，请不要直视。', 'The LEDs are very bright: do not look into them.'],
    'lt.h.s1': ['停车挂 P 挡，熄火，点火开关打开', 'In P, engine off, ignition on'], 'lt.h.s2': ['按下旋钮，选“启动”', 'Press the knob, choose Start'], 'lt.h.s3': ['观察两侧，不亮的一侧会标出', 'Watch both sides; a dark one is marked'],
    'lt.h.start': ['正在准备大灯 ...', 'Preparing the headlights ...'], 'lt.h.run': ['正在点亮通道 {0}', 'Lighting channel {0}'], 'lt.h.done': ['已完成 {0} / {1}', '{0} of {1} done'],
    'lt.h.endDone': ['已测出 {0} 个通道。', '{0} channels measured.'], 'lt.h.missed': ['{0} 个通道没有读到电流数据。', ' {0} gave no reading.'], 'lt.h.back': ['大灯已交还车辆。', 'The headlights are the car\'s again.'], 'lt.h.backOpen': ['交还未得到确认，约 5 秒后自动恢复。', 'Handing back was not confirmed; it happens by itself after about 5 s.'],
    'lt.h.deaf': ['大灯接受了指令，但没有按指令点亮，因此不作判断。', 'The headlights took the request but did not follow it, so nothing is concluded.'],
    'lt.h.hot': ['大灯温度过高（{0} °C），请冷却后再试。', 'The headlights are too hot ({0} °C). Let them cool first.'], 'lt.h.nofit': ['大灯自检没有点亮任何通道，因此不继续。', 'The lamp test of the units lit nothing, so nothing is driven.'],
    'lt.h.rest': ['大灯冷却中，还需 {0} 秒。', 'The headlights rest for {0} s more.'], 'lt.h.read': ['点亮时电流', 'Current when lit'],
});
module.exports = { place };
