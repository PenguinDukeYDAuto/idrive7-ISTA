'use strict';
/**
 * Demo car: its fault memories (real codes, so their texts show) and Check Control messages. Clearing empties a memory but
 * for the faults that are present; the engine unit refuses the first request, as with some cars the engine unit does.
 */
const DEMO = require('./dtc_scanner/demo');
const f = (code, status, mem) => ({ code, status, mem: mem || 'fault' });
const START = {
    0x12: [f('102A5A', 0x2F), f('102A63', 0x28), f('140011', 0x20)], 0x18: [f('231802', 0x28)], 0x21: [f('D16DEC', 0x24)], 0x29: [f('48069A', 0x28)], 0x30: [f('4823E8', 0x2C)],
    0x40: [f('801CE5', 0x28)], 0x5D: [f('800A05', 0x28, 'info')], 0x61: [f('B7F316', 0x28)], 0x63: [f('B7F81A', 0x2F), f('B7F8FB', 0x28)], 0x78: [f('8012C0', 0x2C)],
};
const LATER = f('B7F676', 0x24);                    // comes up in the cluster after the first reading
const TRY_MS = 20000;
const bytes = (code) => [0, 2, 4].map((i) => parseInt(code.substr(i, 2), 16));

function memory(car) {
    if (!car.state.faults) car.state.faults = { units: JSON.parse(JSON.stringify(START)), scans: 0, cleared: false, refusedAt: 0 };
    return car.state.faults;
}
/** the stored records of a fault: [record number, identifier, data] (the values are made up) */
function records(d) {
    const n = parseInt(d.code, 16), v = 900 + (n % 400);
    if (d.code === '231802') return [];
    return [1, 2, 3].slice(0, 1 + (n % 3)).map((rec) => [rec, 0x1700, [((v + rec * 37) >> 8) & 0xFF, (v + rec * 37) & 0xFF]]);
}
function reply(car, addr, sid, data) {
    if (sid !== 0x19 && sid !== 0x14) return undefined;
    const m = memory(car), list = m.units[addr] || [], bad = (nrc) => [0x7F, sid, nrc];
    if (sid === 0x14) {
        if (addr === 0x12 && Date.now() - m.refusedAt > TRY_MS) { m.refusedAt = Date.now(); return bad(0x22); }
        m.units[addr] = list.filter((d) => d.mem !== 'fault' || (d.status & 0x01)); m.cleared = true;
        return [0x54];
    }
    const sub = data[0], find = () => list.find((d) => bytes(d.code).every((b, i) => b === data[i + 1]));
    if (sub === 0x02 || sub === 0x17) {
        if (sub === 0x02 && addr === 0x60 && ++m.scans === 2 && !m.cleared) m.units[0x60] = [Object.assign({}, LATER)];
        const mem = sub === 0x02 ? 'fault' : 'info', hits = (m.units[addr] || []).filter((d) => d.mem === mem && (d.status & data[1]));
        return hits.reduce((out, d) => out.concat(bytes(d.code), [d.status]), sub === 0x02 ? [0x59, 0x02, 0x7F] : [0x59, 0x17, data[2], 0x7F]);
    }
    if (sub === 0x03) return list.reduce((out, d) => records(d).reduce((o, r) => o.concat(bytes(d.code), [r[0]]), out), [0x59, 0x03]);
    const d = find();
    if (!d) return bad(0x31);
    if (sub === 0x04) { const r = records(d).find((x) => x[0] === data[4]); return r ? [0x59, 0x04].concat(bytes(d.code), [d.status, r[0], 1, r[1] >> 8, r[1] & 0xFF], r[2]) : bad(0x31); }
    if (sub === 0x06) return addr === 0x63 ? bad(0x12) : [0x59, 0x06].concat(bytes(d.code), [d.status, 0x01, 0x05, 0x02, 0x00, 0x2A, 0x10, 0x03, 0x00, 0x01, 0x86, 0xA0, 0x04, 0x28]);
    return undefined;
}

// Check Control as the head unit gives it: which are active, and their names
const ZH = { 186: '检查发动机油位', 229: '传动系统', 36: '制动系统', 312: '转向系统故障', 593: '空调功能受限', 220: '变速箱', 357: '清洗液液位低' };
const cc = (lang) => {
    const list = DEMO.cc.filter((m) => ZH[m.id]);
    return {
        basicList: list.map((m) => ({ ccmId: m.id, activeState: 'AKTIV', requestorDiagAddr: m.ecu, reason: m.reason })),
        ccList: list.map((m) => ({ cCIdentifer: m.id, cCShortName: lang === 'zh' ? ZH[m.id] : m.name, cCColor: m.color })),
    };
};

module.exports = {
    units: [[0x19, '0F2180'], [0x21, '0F2610'], [0x37, '0F2590'], [0x43, '0F26C0'], [0x44, '0F26D0'], [0x5D, '0F24F0'], [0x5E, '0F26A0'], [0x61, '0F2760'], [0x67, '0F2690'], [0x78, '0F2830']],
    reply, cc,
};
