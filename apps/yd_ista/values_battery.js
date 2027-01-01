'use strict';
// History of the 12 V battery in the engine unit (DME8FF) and the battery sensor's last wake-up in the body unit (BDC), as the
// units' description documents lay them out; not yet read on a car. The format is extra_values.js's. Bytes left out on purpose:
// battery type codes and their quality, replacement times (days from an unnamed start), the rest current violation codes, the
// damage indices, the parts of 40B5 without a clear meaning. A full counter (255) is shown as such: the document names no invalid
// value, and it is the fault one looks for; 0 mA counts as no record. 40A9/8: 1 = a replacement that is not permitted (T_B_BZD_WRGBAT_DOP).
const f = (n, t, at, k, u, x) => Object.assign({ n, t, at }, k !== 1 ? { k } : {}, u ? { u } : {}, x);
const e = (id, d, fields) => ({ sid: 0x22, id: parseInt(id, 16), a: '', d, f: fields, exact: 1 });
const PCT = { min: 0, max: 100 }, SOH = 0.00305176, STEP = 224 / 15;       // (the sensor counts time in steps of 896 s)

const DME = {
    '40A9': e('40A9', 'Battery capacity and type', [f('KAPAZITAET_CODIERT', 'u8', 0, 1, 'Ah'), f('TYP_CODIERT', 'u8', 1, 1), f('KAPAZITAET_ORIGINAL', 'u8', 2, 1, 'Ah'), f('TYP_ORIGINAL', 'u8', 3, 1),
        f('KAPAZITAET_ERKANNT', 'u8', 4, 1, 'Ah'), f('Q_KAPAZITAET_ERKANNT', 'u8', 5, 1, '%', { o: -126 }), f('TYP_ERKANNT', 'u8', 6, 1), f('Q_AGM_ERKANNT', 'u8', 7, 1, '%', { o: -126 }), f('FALSCHE_BATTERIE', 'u8', 8, 1, '', { max: 1 })]),
    '40AA': e('40AA', 'Battery replacement', [f('ANZAHL', 'u8', 0, 1), f('KM_LETZTER', 'u16', 1, 10, 'km'), f('KM_VORLETZTER', 'u16', 3, 10, 'km'), f('TAGE_LETZTER', 'u16', 5, 1), f('TAGE_VORLETZTER', 'u16', 7, 1)]),
    // (raw / 1000 A)
    '40AE': e('40AE', 'Rest current of the battery', [0, 1, 2, 3, 4, 5].map((i) => f('RUHESTROM_' + i, 'u8', i, 1, 'mA')).concat([f('RUHESTROMVERLETZUNG', 'hex', 6, 1, '', { len: 12 })])),
    '40B4': e('40B4', 'Deep discharge', [f('TIEFENTLADUNG', 'u8', 0, 1, '', { max: 1 }), f('POWERFAIL_IBS_RESET', 'u8', 1, 1), f('DAUER_GESAMT', 'u16', 2, 1, 'min'), f('SCHAEDIGUNG_AKTUELL', 'u8', 4, 1 / 256), f('SCHAEDIGUNG_GESAMT', 'u16', 5, 0.01)]),
    '40B5': e('40B5', 'Battery ageing', ['CIST', 'WASSERVERLUST', 'STANDZEIT', 'ZYKLEN', 'ENTLADUNG_STAND', 'LADUNG_FAHRT', 'ENTLADUNG_MSA'].map((n, i) => f('SOH_' + n, 's16', 2 * i, SOH, '%', PCT)).concat([
        f('SOH_ZELLDEFEKT', 'u8', 14, 1), f('SOH_TIEFENTLADUNG', 's16', 15, SOH, '%', PCT), f('SOH_INNENWIDERSTAND', 'u8', 17, 1), f('SOH_WEITERE', 'u8', 18, 1),
        f('SOH_BATTERIE', 's8', 19, 1, '%', PCT), f('Q_SOH_BATTERIE', 's8', 20, 1, '%'), f('BATTERIEZUSTAND', 'u8', 21, 1, '', { max: 3 })])),
    '586B': e('586B', 'Time with a rest current of 80 to 200 mA', [f('ZEIT_80_200', 'u8', 0, STEP, 'min')]),
    '586C': e('586C', 'Time with a rest current of 200 to 1000 mA', [f('ZEIT_200_1000', 'u8', 0, STEP, 'min')]),
    '586E': e('586E', 'Time with a rest current above 1000 mA', [f('ZEIT_UEBER_1000', 'u8', 0, STEP, 'min')]),
};
const BDC = { '4F0E': e('4F0E', 'Last wake-up reason of the battery sensor', [f('IBS_WAKEUP', 'u8', 0, 1, '', { min: 1, max: 4 })]) };

const ah = (name, n) => ({ name, c: ['40A9/' + n], u: 'Ah', d: 0, bad: [0, 255] });
const km = (name, n) => ({ name, c: ['40AA/' + n], u: 'km', d: 0, bad: [0, 65535] });
const soh = (name, n) => ({ name, c: ['40B5/' + n], u: '%', d: 0 });
const time = (name, key) => ({ name, c: [key], u: 'min', d: 0, map: { 255: '3808 min or more' } });
const UNITS = [
    { addr: 0x12, index: ['0F2422', '0F2424', '0F2426', '0F2427', '0F2428', '0F2429', '0F242A', '0F242C', '0F242E', '0F2460', '0F25A0', '0F25A2', '0F26B4', '0F26B8', '0F26BC', '0F26E0', '0F26E4', '0F26E8', '0F2930'], entries: DME, enums: {}, groups: [
        { group: 'Battery replacement', items: [
            { name: 'Battery replacements', c: ['40AA/0'], d: 0, bad: [255] }, km('Mileage at the last battery replacement', 1), km('Mileage at the battery replacement before', 2),
            ah('Battery capacity, configured', 0), ah('Battery capacity, original', 2), ah('Battery capacity, detected', 4), { name: 'Wrong battery detected', c: ['40A9/8'], map: { 0: 'no', 1: 'YES' } },
        ] },
        { group: 'Rest current', items: [0, 1, 2, 3, 4, 5].map((i) => ({ name: i ? 'Rest current, ' + i + (i > 1 ? ' rests' : ' rest') + ' before' : 'Rest current, last rest', c: ['40AE/' + i], u: 'mA', d: 0, bad: [0], map: { 255: '255 mA or more' } })).concat([
            time('Time with rest current 80 to 200 mA', '586B'), time('Time with rest current 200 to 1000 mA', '586C'), time('Time with rest current above 1000 mA', '586E'),
        ]) },
        { group: 'Battery ageing', items: [
            { name: 'Battery condition', c: ['40B5/13'], map: { 0: 'OK', 1: 'Check battery', 2: 'Battery not OK', 3: 'Invalid' } }, soh('Battery SOH', 11), soh('SOH by capacity', 0), soh('SOH by water loss', 1), soh('SOH by standing time', 2),
            soh('SOH by charge cycles', 3), soh('SOH by discharge while parked', 4), soh('SOH by charge while driving', 5), soh('SOH by deep discharge', 8),
            { name: 'Deep discharge', c: ['40B4/0'], map: { 0: 'OK', 1: 'Was deeply discharged' } }, { name: 'Deep discharge, total time', c: ['40B4/2'], u: 'min', d: 0, bad: [65535] },
            { name: 'Battery sensor resets by power loss', c: ['40B4/1'], d: 0, bad: [255] },
        ] },
    ] },
    { addr: 0x40, index: ['0F2680', '0F2050', '0F19C0'], entries: BDC, enums: {}, groups: [{ group: 'Sleep and wake-up', items: [
        { name: 'Last wake-up by the battery sensor', c: ['4F0E'], map: { 1: 'Starting limit 1 reached', 2: 'Starting limit 2 reached', 3: 'Rest current too high', 4: 'Recharging function', 255: 'Unknown' } },
    ] }] },
];

const names = {
    'Battery replacements': ['蓄电池更换次数'], 'Mileage at the last battery replacement': ['上次更换时里程', 'Last replacement at'], 'Mileage at the battery replacement before': ['再前一次更换时里程', 'Previous replacement at'],
    'Battery capacity, configured': ['标称容量，登记值', 'Capacity, registered'], 'Battery capacity, original': ['标称容量，原装', 'Capacity, original'], 'Battery capacity, detected': ['标称容量，识别值', 'Capacity, detected'], 'Wrong battery detected': ['识别到错误的蓄电池'],
    'Rest current, last rest': ['休眠电流，最近一次休眠'], 'Time with rest current 80 to 200 mA': ['休眠电流 80 至 200 mA 的时间', 'Time at 80 to 200 mA'], 'Time with rest current 200 to 1000 mA': ['休眠电流 200 至 1000 mA 的时间', 'Time at 200 to 1000 mA'],
    'Time with rest current above 1000 mA': ['休眠电流大于 1000 mA 的时间', 'Time above 1000 mA'],
    'Battery condition': ['蓄电池状态'], 'Battery SOH': ['蓄电池 SOH（供电诊断）', 'Battery SOH (diagnosis)'], 'SOH by capacity': ['SOH，按容量'], 'SOH by water loss': ['SOH，按失水量'], 'SOH by standing time': ['SOH，按停放时间'], 'SOH by charge cycles': ['SOH，按充放电循环'],
    'SOH by discharge while parked': ['SOH，按停车放电', 'SOH by parked discharge'], 'SOH by charge while driving': ['SOH，按行驶充电', 'SOH by driving charge'], 'SOH by deep discharge': ['SOH，按深度放电'],
    'Deep discharge': ['深度放电'], 'Deep discharge, total time': ['深度放电累计时间'], 'Battery sensor resets by power loss': ['蓄电池传感器断电复位次数', 'Battery sensor power resets'],
    'Last wake-up by the battery sensor': ['蓄电池传感器上次唤醒原因', 'Battery sensor wake-up'],
};
[1, 2, 3, 4, 5].forEach((i) => { names['Rest current, ' + i + (i > 1 ? ' rests' : ' rest') + ' before'] = ['休眠电流，往前第 ' + i + ' 次休眠']; });
const groupNames = { 'Battery replacement': '蓄电池更换', 'Rest current': '休眠电流', 'Battery ageing': '蓄电池老化', 'Sleep and wake-up': '休眠与唤醒' };
const words = {
    no: '否', YES: '是', Invalid: '无效', Unknown: '未知', OK: '正常', 'Check battery': '检查蓄电池', 'Battery not OK': '蓄电池不正常', 'Was deeply discharged': '曾深度放电', '255 mA or more': '不小于 255 mA', '3808 min or more': '不小于 3808 min',
    'Starting limit 1 reached': '达到起动能力极限 1', 'Starting limit 2 reached': '达到起动能力极限 2', 'Rest current too high': '休眠电流过高', 'Recharging function': '补充充电功能',
};
const demo = {
    '12:40A9': [90, 1, 90, 1, 88, 211, 1, 216, 0], '12:40AA': [2, 0x09, 0x62, 0x04, 0x9C, 0x26, 0x8E, 0x24, 0x54], '12:40AE': [18, 21, 17, 19, 24, 18, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    '12:40B4': [0, 1, 0, 0, 0, 0, 0], '12:40B5': [0x78, 0x51, 0x7D, 0x70, 0x7A, 0xE1, 0x7C, 0x28, 0x7E, 0xB8, 0x7B, 0x85, 0x7F, 0x5C, 0, 0x7F, 0xFF, 0, 0, 92, 88, 0],
    '12:586B': [3], '12:586C': [1], '12:586E': [0], '40:4F0E': [4],
};
module.exports = { units: UNITS, names, groupNames, words, demo };
