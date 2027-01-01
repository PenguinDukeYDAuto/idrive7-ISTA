'use strict';
// Automatic start/stop (MSA) in the engine unit DME8FF, as its description document lays it out; not yet read on a car. The
// format is extra_values.js's, high byte first. 22 4092: the running sum of the sizes meets every byte number the document
// gives (20..27, 42..58). The stop / no-stop histories 22 40CC..40D4, 22 4018 and the bits of the status words in 22 4151 are
// left out: the document gives no order of the reply's bytes (40xx) or no meaning of the bits (4151). So are the two flag bytes
// of 4092 (40, 41): which of them is which is only inferred. An older program version of the unit has 53 bytes of 4092, the
// fields behind them then count as no data.
const f = (n, t, at, k, u, x) => Object.assign({ n, t, at }, k !== 1 ? { k } : {}, u ? { u } : {}, x);
const e = (id, d, fields) => ({ sid: 0x22, id: parseInt(id, 16), a: '', d, f: fields, exact: 1 });
const RESULT = { max: 7 }, LAMP = { max: 3 };                    // (above: not in the document's tables)

const ENTRIES = {
    '4092': e('4092', 'Start/stop memory of the battery monitoring', [
        f('ANZAHL_MOTORSTART_GESAMT', 'u16', 2, 5), f('ANZAHL_MSASTART_GESAMT', 'u16', 4, 5), f('ANZAHL_FZGSTOP_GESAMT', 'u16', 6, 5), f('ZEIT_IN_MSA_GESAMT', 'u16', 8, 50, 's'), f('ZEIT_IN_FZGSTOP_GESAMT', 'u16', 10, 50, 's'),
        f('ANZAHL_AV_NIEDRIGER_SOC', 'u8', 42, 1), f('ANZAHL_AV_NIEDRIGE_STARTSPANNUNG', 'u8', 43, 1), f('ANZAHL_AV_HOHE_BATTERIETEMPERATUR', 'u8', 44, 1), f('ANZAHL_AV_HOHER_BORDNETZSTROM', 'u8', 45, 1),
        f('ANZAHL_EA_NIEDRIGER_SOC', 'u8', 46, 1), f('ANZAHL_EA_NIEDRIGE_SPANNUNG', 'u8', 47, 1), f('ANZAHL_AV_NIEDRIGE_BATTTEMP', 'u8', 53, 1), f('ANZAHL_EA_HOHER_ANLAUFSTROM_ELUEFTER', 'u8', 54, 1)]),
    '40B7': e('40B7', 'Voltage drop at automatic starts', ['LETZTER', 'SCHLECHTESTER', '2_SCHLECHTESTER'].reduce((a, n, i) => a.concat([f('SPANNUNGSEINBRUCH_' + n, 'u8', 4 * i, 0.1, 'V'), f('KM_' + n, 'u16', 4 * i + 1, 10, 'km'), f('BATTERIETEMP_' + n, 'u8', 4 * i + 3, 1)]), [])),
    '40BF': e('40BF', 'Start/stop since the battery was replaced', [f('ANZ_SCHLUESSELSTARTS', 'u16', 0, 1), f('ANZ_FAHRZEUGSTOPPS', 'u32', 2, 1), f('ANZ_MSASTOPPS', 'u32', 6, 1), f('DAUER_FAHRZEUGSTOPPS', 'u32', 10, 1, 's'), f('DAUER_MSASTOPPS', 'u32', 14, 1, 's'),
        f('ENTLADUNG_MSASTOPP_1', 'u32', 18, 0.1, 'As'), f('ENTLADUNG_MSASTOPP_2', 'u32', 22, 0.1, 'As'), f('ENTLADUNG_MSASTART_1', 'u32', 26, 0.1, 'As'), f('ENTLADUNG_MSASTART_2', 'u32', 30, 0.1, 'As')]),
    '4151': e('4151', 'Status words of the start/stop strategy', [f('STATUSWORTE', 'hex', 0, 1, '', { len: 80 }), f('MSALED_TASTER', 'u8', 80, 1, '', LAMP), f('MSA_KUPPL', 'u8', 81, 1)]),
    '5443': e('5443', 'Information about an engine stall', [f('INFO_MOTORAUSGEHER', 'u8', 0, 1, '', RESULT)]),
};
delete ENTRIES['4092'].exact;

const sum = (name, n) => ({ name, c: ['4092/' + n], d: 0 });
const time = (name, c) => ({ name, c: [c], u: 'h', d: 1 });
const count = (name, n) => ({ name, c: ['4092/' + n], d: 0, bad: [255] });            // counted once per ignition cycle, 0 to 254
const drop = (name, n) => ({ name, c: ['40B7/' + n], u: 'V', d: 1, bad: [0, 255] });
const UNITS = [{
    addr: 0x12, index: ['0F2422', '0F2424', '0F2426', '0F2427', '0F2428', '0F2429', '0F242A', '0F242C', '0F242E', '0F2460', '0F25A0', '0F25A2', '0F26B4', '0F26B8', '0F26BC', '0F26E0', '0F26E4', '0F26E8', '0F2930'],
    entries: ENTRIES, enums: {}, groups: [{ group: 'Automatic start/stop', items: [
        { name: 'Auto start/stop button lamp', c: ['4151/1'], map: { 0: 'Lamp off', 1: 'Lamp on', 2: 'Lamp off, signal implausible', 3: 'Lamp on, signal implausible' } },
        count('Stop blocked: battery charge low', 5), count('Stop blocked: starting voltage low', 6), count('Stop blocked: battery too hot', 7), count('Stop blocked: battery too cold', 11), count('Stop blocked: electrical load high', 8),
        count('Restarted: battery charge low', 9), count('Restarted: battery voltage low', 10), count('Restarted: cooling fan starting current', 12),
        drop('Voltage drop, last automatic start', 0), drop('Voltage drop, worst automatic start', 3), { name: 'Worst automatic start at', c: ['40B7/4'], u: 'km', d: 0, bad: [0, 65535] },
        { name: 'Engine stall', c: ['5443'], map: { 0: 'No stall', 1: 'Normal stop', 2: 'Start aborted (brake/clutch)', 3: 'No start after button start', 4: 'No start after automatic start',
            5: 'Stalled after button start', 6: 'Stalled after auto start', 7: 'Stalled after an aborted stop' } },
        sum('Engine starts, total', 0), sum('Automatic starts, total', 1), sum('Vehicle stops, total', 2), time('Time at a standstill, total', '4092/4'), time('Time in automatic stop, total', '4092/3'),
        { name: 'Vehicle stops with this battery', c: ['40BF/1'], d: 0 }, { name: 'Automatic stops with this battery', c: ['40BF/2'], d: 0 },
        time('Time at a standstill with this battery', '40BF/3'), time('Time in automatic stop with this battery', '40BF/4'),
    ] }],
}];

const names = {
    'Auto start/stop button lamp': ['自动启停按钮指示灯'], 'Voltage drop, last automatic start': ['最近一次自动起动的电压降', 'Voltage drop, last auto start'],
    'Voltage drop, worst automatic start': ['最差一次自动起动的电压降', 'Voltage drop, worst auto start'], 'Worst automatic start at': ['最差一次自动起动时里程', 'Worst auto start at'],
    'Stop blocked: battery charge low': ['阻止停机（点火循环数）：蓄电池电量低', 'Stop blocked (cycles): low charge'], 'Stop blocked: starting voltage low': ['阻止停机（点火循环数）：起动电压低', 'Stop blocked (cycles): low voltage'], 'Stop blocked: battery too hot': ['阻止停机（点火循环数）：蓄电池温度高', 'Stop blocked (cycles): hot battery'],
    'Stop blocked: battery too cold': ['阻止停机（点火循环数）：蓄电池温度低', 'Stop blocked (cycles): cold battery'], 'Stop blocked: electrical load high': ['阻止停机（点火循环数）：用电负荷高', 'Stop blocked (cycles): high load'],
    'Restarted: battery charge low': ['要求起动（点火循环数）：蓄电池电量低', 'Restarted (cycles): low charge'], 'Restarted: battery voltage low': ['要求起动（点火循环数）：蓄电池电压低', 'Restarted (cycles): low voltage'], 'Restarted: cooling fan starting current': ['要求起动（点火循环数）：风扇起动电流高', 'Restarted (cycles): fan current'],
    'Engine stall': ['发动机熄火信息'], 'Engine starts, total': ['发动机起动次数，累计'], 'Automatic starts, total': ['自动起动次数，累计'], 'Vehicle stops, total': ['停车次数，累计'],
    'Time at a standstill, total': ['停车时间，累计'], 'Time in automatic stop, total': ['自动停机时间，累计'],
    'Vehicle stops with this battery': ['停车次数，当前蓄电池', 'Vehicle stops, this battery'], 'Automatic stops with this battery': ['自动停机次数，当前蓄电池', 'Automatic stops, this battery'],
    'Time at a standstill with this battery': ['停车时间，当前蓄电池', 'Standstill, this battery'], 'Time in automatic stop with this battery': ['自动停机时间，当前蓄电池', 'Auto stop time, this battery'],
};
const groupNames = { 'Automatic start/stop': '自动启停' };
const words = {
    'Lamp off': '熄灭', 'Lamp on': '点亮', 'Lamp off, signal implausible': '熄灭，信号不可信', 'Lamp on, signal implausible': '点亮，信号不可信',
    'No stall': '无熄火', 'Normal stop': '正常停机', 'Start aborted (brake/clutch)': '起动中断（松制动/离合器）', 'No start after button start': '按钮起动未成功', 'No start after automatic start': '自动起动未成功',
    'Stalled after button start': '运行中熄火（按钮起动后）', 'Stalled after auto start': '运行中熄火（自动起动后）', 'Stalled after an aborted stop': '停机中断后熄火',
};
const demo = {
    '12:4092': [0x04, 0xB0, 0x06, 0x90, 0x03, 0x34, 0x04, 0xD8, 0x1A, 0xB8, 0x2D, 0x00, 158, 155, 151, 146, 162, 160, 156, 150, 0x03, 0x84, 0x06, 0xA4, 0x04, 0x4C, 0x01, 0x90,
        135, 0x2F, 0x1C, 48, 138, 0x41, 0x0A, 51, 141, 0x52, 0x60, 55, 0, 0, 4, 1, 0, 2, 3, 1, 0x00, 0x00, 0x03, 0x0D, 0x40, 2, 0, 0, 0x00, 0x00, 100],
    '12:40B7': [14, 0x0A, 0xBE, 70, 31, 0x06, 0x5E, 41, 27, 0x08, 0x0C, 44],
    '12:40BF': [0x01, 0xF4, 0, 0, 0x07, 0x3A, 0, 0, 0x04, 0xBA, 0, 0x02, 0xA3, 0, 0, 0x01, 0x89, 0xC0, 0x01, 0xCC, 0xCE, 0x80, 0, 0, 0, 0, 0, 0x49, 0xDA, 0x40, 0, 0, 0, 0],
    '12:4151': new Array(82).fill(0),
    '12:5443': [1],
};
module.exports = { units: UNITS, names, groupNames, words, demo };
