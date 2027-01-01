'use strict';
// Values of the brake, transfer case and steering units, from their descriptions (IB_G05, IB_G2X, DSC_G20, DSC_G30N, DSC_G11,
// GSZFBCE, LMV_G11, EPS_G05): layouts as described there, not compared with a car's replies. High byte first throughout.
// Entries in the format of extra_values.js; f.min / f.max: outside = no data. exact: a reply of another length is not shown.
const f = (n, t, at, k, u, x) => Object.assign({ n, t, at }, k !== 1 ? { k } : {}, u ? { u } : {}, x);
const e = (id, d, fields) => ({ sid: 0x22, id: parseInt(id, 16), a: '', d, f: fields, exact: 1 });
const NONE16 = 0xFFFF, NONE32 = 0xFFFFFFFF;

/* ---------- 0x29 brakes ---------- */
const motor = (s, at) => [f('STAT_SPANNUNG_MOTOR_' + s + '_WERT', 's16', at, 0.001, 'V'), f('STAT_STROM_MOTOR_' + s + '_WERT', 's16', at + 2, 0.001, 'A'),
    f('STAT_TEMPERATUR_MOTOR_' + s + '_WERT', 's16', at + 4, 0.1, '°C', { min: -45, max: 500 })];
/** 22 D272: 31 bytes an axle; the last three are bit fields of one byte each. Fields 0..21 the front axle, 22..43 the rear one */
const AXLE = 22, PAD = { change: 2, rest: 6, count: 10, reset: 12 };
const BLOCKS = ['DATUM_UHRZEIT_GUELTIG', 'KM_STAND_GUELTIG', 'VIN_GUELTIG', 'BBV_SENSOR_NICHT_GEST', 'BBV_SENSOR_FEHLER', 'VORDRUCK', 'EMF_ANGEZ', 'KOMM_FEHLER_EMF', 'GESCHW', 'AKTIVER_DRUCKAUFBAU'];
const axle = (s, at) => {
    const n = (x) => 'STAT_' + s + '_' + x;
    return [f(n('IDENT_WERT'), 'u8', at, 1), f(n('S_SIGNAL_WERT'), 'u16', at + 1, 100, 'km'), f(n('S_WECHSEL_WERT'), 'u16', at + 3, 100, 'km'), f(n('S_REST_ORIG_WERT'), 'u16', at + 5, 1, 'km'),
        f(n('S_MIN_WERT'), 'u16', at + 7, 1, 'km'), f(n('S_MAX_WERT'), 'u16', at + 9, 1, 'km'), f(n('S_REST_WERT'), 'u32', at + 11, 1, 'km', { max: 1000000 }),
        f(n('S_GESAMT_1_WERT'), 'u32', at + 15, 1, 'km'), f(n('S_GESAMT_2_WERT'), 'u32', at + 19, 1, 'km'), f(n('S_GESAMT_3_WERT'), 'u32', at + 23, 1, 'km'),
        f(n('SZ_WERT'), 'u8', at + 27, 1), f(n('FLAG_BVA'), 'u8', at + 28, 1, '', { m: 1 })]
        .concat(BLOCKS.map((b, i) => f(n(b + '_BEI_RESET'), 'u8', i < 3 ? at + 29 : at + 30, 1, '', { m: 1 << (i < 3 ? i : i - 3) })));
};
const RDC = ['EIGENRAEDER_BEKANNT', 'RADPOS_ER_BEKANNT', 'DTC_INACTIVE', 'KAL_ANFORDERUNG_AKTIV', 'RAD_ZUORDNUNG_TIMEOUT', 'BANDMODE_AKTIV', 'TEST_EIGENRAD_FAHRT', 'ER_FAHRT_VTHRS_AKTIV', 'BM_TIMEOUT_ACTIVE',
    'HARTE_WARNUNG_UNSPEZIFISCH_AKTIV', 'HARTE_WARNUNG_VL_AKTIV', 'HARTE_WARNUNG_VR_AKTIV', 'HARTE_WARNUNG_HL_AKTIV', 'HARTE_WARNUNG_HR_AKTIV', 'KL_15_EIN', 'FZG_FAEHRT', 'ERKENNUNG_ALLE_RE'];
// (D805: the description calls both positions 'rear right'; the sides are from the results' names, _R before _L)
const BRAKE = {
    D805: e('D805', 'Parking brake actuators', motor('HL', 0).concat(motor('HR', 6), [f('STAT_AKTUATOR_R', 'u8', 12, 1), f('STAT_AKTUATOR_L', 'u8', 13, 1), f('STAT_HU_MODE_STATUS', 'u8', 14, 1)])),
    D80F: e('D80F', 'Parking brake assembly mode', [f('STAT_MODE', 'u8', 0, 1)]),
    DBDF: e('DBDF', 'Brake pad wear sensors', [f('STAT_PILLE_VA', 'u8', 0, 1), f('STAT_PILLE_HA', 'u8', 1, 1)]),
    D272: e('D272', 'Service data of the brakes (CBS)', axle('VA', 0).concat(axle('HA', 31))),
    DC95: e('DC95', 'Tyre pressure control state', RDC.map((n, i) => f('STAT_' + n, 'u8', i, 1))),
};

// the position of the pads in the description's own words; which of 0 and 2 is the clamped state it does not say
const POSITION = { 0: 'Pads in contact', 1: 'Brake closing', 2: 'Brake closed', 3: 'Brake open', 4: 'Brake opening', 5: 'Initialising', 6: 'Unknown or faulty', 7: 'Assembly position', 8: 'Moving to assembly position', 255: 'Invalid' };
const INSPECTION = { 0: 'Active', 1: 'Stage 1', 2: 'Stage 2', 3: 'Stage 3', 4: 'Stage 4', 5: 'Stage 5', 6: 'Stage 6', 255: 'Not active' };
const ACTIVE = { 0: 'Not active', 1: 'Active', 255: 'Invalid' }, KNOWN = { 0: 'Not known', 1: 'Known', 255: 'Invalid' }, YES_NO = { 0: 'no', 1: 'YES' };
const WARNING = { 0: 'Not active', 1: 'Hard warning', 3: 'Gateway or antenna fault', 4: 'Soft warning', 255: 'Invalid' };
// the G11's brake unit: same bytes, other words (sensors with two stages)
const WORN = { 0: 'OK', 1: 'Worn through', 255: 'Invalid' }, WORN_G11 = { 0: 'OK', 1: 'Stage 1 reached', 2: 'Stage 2 reached', 255: 'Not available' };

const PARKING = { group: 'Parking brake', items: [
    { name: 'Parking brake, rear left', c: ['D805/7'], map: POSITION }, { name: 'Parking brake, rear right', c: ['D805/6'], map: POSITION },
    { name: 'Parking brake assembly mode', c: ['D80F/0'], map: { 0: 'Not active', 1: 'Active' } }, { name: 'Parking brake inspection mode', c: ['D805/8'], map: INSPECTION },
    { name: 'Actuator temperature, rear left', c: ['D805/2'], u: '°C', d: 1 }, { name: 'Actuator temperature, rear right', c: ['D805/5'], u: '°C', d: 1 },
    { name: 'Actuator current, rear left', c: ['D805/1'], u: 'A', d: 2 }, { name: 'Actuator current, rear right', c: ['D805/4'], u: 'A', d: 2 },
    { name: 'Actuator voltage, rear left', c: ['D805/0'], u: 'V', d: 2 }, { name: 'Actuator voltage, rear right', c: ['D805/3'], u: 'V', d: 2 },
] };
const pads = (worn) => ({ group: 'Brake pads', items: [
    { name: 'Pad wear sensor, front', c: ['DBDF/0'], map: worn }, { name: 'Pad wear sensor, rear', c: ['DBDF/1'], map: worn },
    { name: 'Front pads: remaining distance', c: ['D272/' + PAD.rest], u: 'km', d: 0, bad: [NONE32] }, { name: 'Rear pads: remaining distance', c: ['D272/' + (AXLE + PAD.rest)], u: 'km', d: 0, bad: [NONE32] },
    { name: 'Front pads: mileage at last change', c: ['D272/' + PAD.change], u: 'km', d: 0, bad: [NONE16] }, { name: 'Rear pads: mileage at last change', c: ['D272/' + (AXLE + PAD.change)], u: 'km', d: 0, bad: [NONE16] },
    { name: 'Front pads: service count', c: ['D272/' + PAD.count], u: '', d: 0, bad: [255] }, { name: 'Rear pads: service count', c: ['D272/' + (AXLE + PAD.count)], u: '', d: 0, bad: [255] },
] });
/** what the unit noted at the last reset of the pads' service item, in the order of BLOCKS: [English, Chinese, shorter English] */
const RESET = [['date and time valid', '日期和时间有效'], ['mileage valid', '里程有效'], ['VIN valid', '车辆识别号有效'], ['wear sensor unplugged', '磨损传感器未插上', 'sensor unplugged'], ['wear sensor faulty', '磨损传感器故障', 'sensor faulty'],
    ['brake pressure present', '存在制动压力', 'brake pressure'], ['parking brake applied', '驻车制动已拉紧', 'parking brake on'], ['parking brake communication fault', '与驻车制动通信故障', 'parking brake comms'], ['vehicle moving', '车辆在行驶'], ['active pressure build-up', '正在主动建压', 'active build-up']];
const RESETS = { group: 'Brake pad service reset', items: [] };
const resetNames = {};
[['Front', '前', 0], ['Rear', '后', AXLE]].forEach((a) => RESET.forEach((r, i) => {
    const name = a[0] + ' reset: ' + r[0];
    resetNames[name] = [a[1] + '摩擦片复位时：' + r[1]].concat(r[2] ? [a[0] + ' reset: ' + r[2]] : []);
    RESETS.items.push({ name, c: ['D272/' + (a[2] + PAD.reset + i)], map: YES_NO });
}));
const TYRES = { group: 'Tyre pressure control', items: [
    { name: 'Tyre pressure calibration request', c: ['DC95/3'], map: { 0: 'Not active', 1: 'Active', 2: 'Calibration rejected', 255: 'Invalid' } },
    { name: 'Own wheels', c: ['DC95/0'], map: KNOWN }, { name: 'Wheel positions', c: ['DC95/1'], map: KNOWN }, { name: 'All wheel electronics', c: ['DC95/16'], map: { 0: 'Not detected', 1: 'Detected', 255: 'Invalid' } },
    { name: 'Wheel assignment timed out', c: ['DC95/4'], map: { 0: 'no', 1: 'YES', 255: 'Invalid' } },
    { name: 'Tyre warning, no wheel given', c: ['DC95/9'], map: WARNING }, { name: 'Tyre warning, front left', c: ['DC95/10'], map: WARNING }, { name: 'Tyre warning, front right', c: ['DC95/11'], map: WARNING },
    { name: 'Tyre warning, rear left', c: ['DC95/12'], map: WARNING }, { name: 'Tyre warning, rear right', c: ['DC95/13'], map: WARNING },
    { name: 'Tyre pressure assembly line mode', c: ['DC95/5'], map: ACTIVE },
] };

/* ---------- 0x18 gearbox, 0x19 transfer case, 0x30 steering ---------- */
const GEARBOX = { DA31: e('DA31', 'Parking brake as the gearbox sees it', [f('STAT_FESTSTELLBREMSE_EIN', 'u16', 0, 1)]) };   // (described as signed, with FFFF = invalid)
// 152 bytes: the ones shown and the last one, which gives the length
const LMV = { DFE7: e('DFE7', 'Transfer case data', [f('STAT_KMVEHICLE_SINCE_OILCHANGE_WERT', 'u32', 38, 1, 'km', { max: 1000000 }), f('STAT_WORKOIL4DIAG_WERT', 'u16', 14, 0.1, 'kWh'),
    f('STAT_LT_INTEGRATOR_KM_TC_WERT', 'u32', 68, 1, 'km', { max: 1000000 }), f('STAT_LT_WORKCLUTCH_WERT', 'u32', 100, 0.01, 'kWh'), f('STAT_DELTAPHICAL_WERT', 'u16', 0, 1 / 64, '°'), f('STAT_DELTAPHICALFIRST_WERT', 'u16', 2, 1 / 64, '°'),
    f('STAT_CNT_CALOK_WERT', 'u32', 4, 1), f('STAT_CNT_CALNOK_WERT', 'u16', 8, 1), f('STAT_CNT_IBLDCVERYLOW_WERT', 'u32', 148, 10, 'ms')]) };
const EPS = { DB5A: e('DB5A', 'Steering angle sensor offset', [f('STAT_LW_OFFSET_WERT', 's16', 0, 0.01, '°', { min: -15, max: 15 })]) };

const units = [
    { addr: 0x29, index: ['0F2500', '0F2CE0', '0F2510', '0F2850'], entries: BRAKE, enums: {}, groups: [PARKING, pads(WORN), TYRES, RESETS] },
    { addr: 0x29, index: ['0F2100'], entries: BRAKE, enums: {}, groups: [PARKING, pads(WORN_G11), TYRES, RESETS] },
    { addr: 0x18, index: ['0F25D0'], entries: GEARBOX, enums: {}, groups: [{ group: 'Parking brake', items: [{ name: 'Parking brake, gearbox view', c: ['DA31/0'], map: { 0: 'Not active', 1: 'Active', 65535: 'Invalid' } }] }] },
    { addr: 0x19, index: ['0F2180'], entries: LMV, enums: {}, groups: [{ group: 'Transfer case oil and wear', items: [
        { name: 'Transfer case: distance on this oil', c: ['DFE7/0'], u: 'km', d: 0, bad: [NONE32] }, { name: 'Transfer case oil wear (work)', c: ['DFE7/1'], u: 'kWh', d: 1, bad: [NONE16] },
        { name: 'Transfer case mileage', c: ['DFE7/2'], u: 'km', d: 0, bad: [NONE32] }, { name: 'Transfer case clutch work, lifetime', c: ['DFE7/3'], u: 'kWh', d: 1, bad: [NONE32] },
        { name: 'Clutch calibration angle, now', c: ['DFE7/4'], u: '°', d: 2, bad: [NONE16] }, { name: 'Clutch calibration angle, first', c: ['DFE7/5'], u: '°', d: 2, bad: [NONE16] },
        { name: 'Clutch calibrations done', c: ['DFE7/6'], u: '', d: 0, bad: [NONE32] }, { name: 'Clutch calibrations not possible', c: ['DFE7/7'], u: '', d: 0, bad: [NONE16] },
    ] }] },
    { addr: 0x30, index: ['0F2580'], entries: EPS, enums: {}, groups: [{ group: 'Steering', items: [{ name: 'Steering angle sensor offset', c: ['DB5A/0'], u: '°', d: 2 }] }] },
];

const names = Object.assign({
    'Parking brake, rear left': ['左后驻车制动器状态'], 'Parking brake, rear right': ['右后驻车制动器状态'], 'Parking brake assembly mode': ['驻车制动装配模式（操作锁止）'], 'Parking brake inspection mode': ['驻车制动年检模式'],
    'Actuator temperature, rear left': ['左后制动执行电机温度'], 'Actuator temperature, rear right': ['右后制动执行电机温度'], 'Actuator current, rear left': ['左后制动执行电机电流'], 'Actuator current, rear right': ['右后制动执行电机电流'],
    'Actuator voltage, rear left': ['左后制动执行电机电压'], 'Actuator voltage, rear right': ['右后制动执行电机电压'],
    'Pad wear sensor, front': ['前摩擦片磨损传感器'], 'Pad wear sensor, rear': ['后摩擦片磨损传感器'], 'Front pads: remaining distance': ['前摩擦片剩余里程'], 'Rear pads: remaining distance': ['后摩擦片剩余里程'],
    'Front pads: mileage at last change': ['前摩擦片上次更换时里程', 'Front pads: last change at'], 'Rear pads: mileage at last change': ['后摩擦片上次更换时里程', 'Rear pads: last change at'],
    'Front pads: service count': ['前摩擦片服务次数'], 'Rear pads: service count': ['后摩擦片服务次数'],
    'Tyre pressure calibration request': ['胎压校准请求', 'Calibration request'], 'Own wheels': ['本车车轮识别'], 'Wheel positions': ['车轮位置识别'], 'All wheel electronics': ['全部车轮电子装置'], 'Wheel assignment timed out': ['车轮分配超时'],
    'Tyre warning, no wheel given': ['胎压警告，未指明车轮'], 'Tyre warning, front left': ['胎压警告，左前'], 'Tyre warning, front right': ['胎压警告，右前'], 'Tyre warning, rear left': ['胎压警告，左后'], 'Tyre warning, rear right': ['胎压警告，右后'],
    'Tyre pressure assembly line mode': ['胎压系统生产线模式', 'Assembly line mode'],
    'Parking brake, gearbox view': ['驻车制动（变速箱接收）'],
    'Transfer case: distance on this oil': ['分动箱油已行驶里程', 'Distance on this oil'], 'Transfer case oil wear (work)': ['分动箱油老化（累计功）', 'Oil wear (work)'], 'Transfer case mileage': ['分动箱里程'],
    'Transfer case clutch work, lifetime': ['分动箱离合器累计功', 'Clutch work, lifetime'], 'Clutch calibration angle, now': ['离合器校准角，当前'], 'Clutch calibration angle, first': ['离合器校准角，首次'],
    'Clutch calibrations done': ['离合器校准完成次数'], 'Clutch calibrations not possible': ['离合器校准未执行次数', 'Calibrations not possible'],
    'Steering angle sensor offset': ['转向角传感器偏移量'],
}, resetNames);
const groupNames = { 'Parking brake': '驻车制动', 'Brake pads': '制动摩擦片', 'Brake pad service reset': '摩擦片保养复位条件', 'Tyre pressure control': '胎压监控', 'Transfer case oil and wear': '分动箱油老化与磨损', Steering: '转向系统' };
const words = {
    'Pads in contact': '已贴合', 'Brake closing': '正在闭合', 'Brake closed': '已闭合', 'Brake open': '已打开', 'Brake opening': '正在打开', Initialising: '正在初始化', 'Unknown or faulty': '未知或故障', 'Assembly position': '装配位置', 'Moving to assembly position': '正在移至装配位置',
    Invalid: '无效', 'Not available': '不可用', Active: '激活', 'Not active': '未激活', Known: '已知', 'Not known': '未知', Detected: '已识别', 'Not detected': '未识别', no: '否', YES: '是', OK: '正常',
    'Stage 1': '第 1 级', 'Stage 2': '第 2 级', 'Stage 3': '第 3 级', 'Stage 4': '第 4 级', 'Stage 5': '第 5 级', 'Stage 6': '第 6 级',
    'Worn through': '已磨穿', 'Stage 1 reached': '已达到第 1 级', 'Stage 2 reached': '已达到第 2 级', 'Calibration rejected': '校准被拒绝', 'Hard warning': '严重警告', 'Soft warning': '轻度警告', 'Gateway or antenna fault': '网关或天线故障',
};

/* ---------- the demo car ---------- */
const be = (v, n) => { const o = []; for (let i = n - 1; i >= 0; i--) o.push(Math.floor(v / Math.pow(256, i)) & 255); return o; };
const cat = (list) => list.reduce((a, x) => a.concat(be(x[0], x[1])), []);
const brakes = (ident, signal, change, rest, total, count) => cat([[ident, 1], [signal, 2], [change, 2], [rest, 2], [rest - 2000, 2], [rest + 2000, 2], [rest, 4], [total, 4], [total, 4], [total, 4], [count, 1], [0, 1], [7, 1], [0, 1]]);
const lmv = new Array(152).fill(0);
[[0, 2, 1130], [2, 2, 1098], [4, 4, 412], [8, 2, 9], [10, 2, 1131], [12, 2, 1098], [14, 2, 163], [38, 4, 61840], [64, 4, 61840], [68, 4, 61792], [100, 4, 4215]].forEach((x) => be(x[2], x[1]).forEach((b, i) => { lmv[x[0] + i] = b; }));
const demo = {
    '29:D805': cat([[0, 2], [0, 2], [243, 2], [0, 2], [0, 2], [239, 2], [2, 1], [2, 1], [255, 1]]),
    '29:D80F': [0], '29:DBDF': [0, 0],
    '29:D272': brakes(2, 0, 312, 28400, 59000, 1).concat(brakes(6, 0, 312, 33600, 64000, 1)),
    '29:DC95': [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1],
    '18:DA31': [0, 1], '19:DFE7': lmv, '30:DB5A': [0xFF, 0xDB],
};
module.exports = { units, names, groupNames, words, demo };
