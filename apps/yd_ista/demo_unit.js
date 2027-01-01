'use strict';
/**
 * The demo car's share for the control unit pages: a transfer case, the gearbox's stored records (zf8hp's demo numbers, put
 * back into bytes so that they pass the real decoders), four tyre sensors, and what the cluster says on the bus.
 */
const CAT = require('./zf8hp/catalog'), GEAR = require('./zf8hp/demo').records;

const KOMBI = { mileageKilometre: 27510, fluidLevelFuelTank: 41, range: 520 };
const T0 = Date.now();
const be = (n, size) => { const out = []; for (let i = size - 1; i >= 0; i--) out.push(Math.floor(n / Math.pow(256, i)) & 255); return out; };
const sway = (s, amp) => amp * Math.sin((Date.now() - T0) / 1000 * 6.283 / s);

/* ---------- gearbox ---------- */
// adaptations of a gearbox with some use; what zf8hp's demo leaves as filler numbers is set here
const EGS = {
    4189: [6, 4, 9, 7, 5], '418B': [14, 11, 19, 15, 12], '418C': [3, 2, 4, 3, 3], '41A0': [20], '41A1': [18], '41B3': [-6], '41B4': [11], '412F': [35, -20, 50], '415F': [12, 9, 15], '41B0': [-15, 10, 25], '41B1': [8, 8, 11],
    4133: [41, 38, 44, 36, 29, 27, 18], 4136: [22, 19, 21, 17, 12, 10, 7], '41B9': [6, 5, 7, 4, 3, 2, 1], '41BA': [3, 3, 2, 2, 1, 1, 0], 6090: [2],
};
/** a shift map: a slope with a hollow, another one for each identifier, in 0.01 bar steps */
const cell = (id, i, n) => { const w = n === 24 ? 6 : 8, x = i % w, y = Math.floor(i / w), k = id % 7; return Math.round((k - 3) * 1.5 + 6 * Math.sin((x + k) / 2.2) - 4 * Math.cos((y - k) / 1.8)); };
function gearbox(id) {
    const key = id.toString(16).toUpperCase(), r = CAT.records[key];
    if (!r || !r.fields.length || /^(6000|6005|601D|600.|6031|6081|DA)/.test(key)) return undefined;
    const map = r.fields[0].unit === 'bar', cold = key === '41B6' || key === '41B7';
    const values = EGS[key] || GEAR[key].values, out = new Array(r.length).fill(0);
    r.fields.forEach((f, i) => {
        let raw = map || cold ? cell(id + Math.floor(i / 64), i % 64, r.length) : Math.round((values[i] - f.offset) / f.factor);
        if (raw < 0) raw += Math.pow(256, f.bytes);
        be(raw, f.bytes).forEach((b, j) => { out[f.at + (f.little ? f.bytes - 1 - j : j)] = b; });
    });
    return out;
}

/** what moves: the demo car's own engine speed (its engine unit says it) through a converter and 5th gear, in D */
function drive(car, id) {
    const r = car.reply(0x12, 0x22, [0x48, 0x07]), rpm = r && r[0] === 0x62 ? ((r[3] << 8) | r[4]) / 2 : 760, open = rpm < 1200, input = Math.round(open ? rpm * 0.93 : rpm - 8);
    return {
        0x6000: () => [122 + Math.round(sway(180, 1.4))], 0x6005: () => [125 + Math.round(sway(150, 1.4))], 0x601D: () => [127 + Math.round(sway(150, 1.4))],
        0xDA22: () => [0, open ? 0 : 3], 0xDA2A: () => be(input, 2).concat(be(Math.round(input / 1.313), 2)), 0xDA2E: () => [7, 3], 0xDA34: () => be(Math.round(rpm), 2),
    }[id];
}

/* ---------- tyres ---------- */
// [sensor, position, bar, °C, battery in tenths, telegrams, signal]; the order is not the wheels', as in a car
const TYRES = [[0x4A1C93E2, 3, 2.71, 24, 8, 812, 61], [0x4A1C8F07, 0, 2.42, 26, 8, 934, 74], [0x4A1C91B5, 2, 2.69, 25, 9, 877, 66], [0x4A1C90D4, 1, 2.18, 25, 2, 790, 58]];
const target = (p) => (p > 1 ? 2700 : 2400);
const bar = (t) => Math.round((t[2] + sway(40 + t[1] * 7, 0.01)) * 1000);
function tyres(id) {
    if (id >= 0xDC98 && id <= 0xDC9B) { const t = TYRES[id - 0xDC98]; return be(t[0], 4).concat([t[1]], be(bar(t), 2), [t[3] + 50], be(target(t[1]), 2), be(t[5], 2), [97], be(t[6], 2), be(t[4], 2), [0, 0, 0, 0, 1, 0, 0]); }
    if (id === 0xDCD9) return [].concat.apply([], TYRES.map((t) => be(t[0], 4).concat(be(bar(t), 2), be(t[4], 2), [12]))).concat(new Array(36).fill(0xFF));
    if (id === 0xDAF0) {
        const out = new Array(194).fill(0);
        TYRES.forEach((t, i) => { const at = 14 + 45 * i; be(t[0], 4).forEach((b, j) => { out[at + j] = b; }); out[at + 8] = t[4]; out[at + 11] = t[6]; out[at + 18] = t[1]; });
        return out;
    }
    return undefined;
}

/** the transfer case: actual and requested torque x 4, each with its qualifier; 0x20 = all-wheel drive on, 0xE8 = off */
function torque(off) {
    if (off) return be(-7, 2).concat([0, 2], be(0, 2), [0, 0xE8]);
    const want = 60 + sway(18, 45);
    return be(Math.round((want + sway(5, 4)) * 4), 2).concat([0, 2], be(Math.round(want * 4), 2), [0, 0x20]);
}

/** what the transfer case says of itself: Live Data's demo car, which answers for the other units, has none */
const text = (s) => s.split('').map((c) => c.charCodeAt(0));
const VTG = { 0xF186: [1], 0xF187: text('DEMO-19-F187'), 0xF18A: text('MAGNA'), 0xF18C: text('DEMO-19-F18C'), 0xF191: text('DEMO-19-F191'), 0xF195: text('DEMO-19-F195') };

module.exports = {
    KOMBI,
    units: [[0x19, '0F2180']],
    reply(car, addr, sid, data) {
        if (sid !== 0x22 || data.length !== 2) return undefined;
        const id = (data[0] << 8) | data[1];
        const out = id === 0xF18B ? [0x20, 0x19, 0x05, 0x10 + addr % 10] : addr === 0x18 ? (drive(car, id) || (() => gearbox(id)))() : addr === 0x29 ? tyres(id) : addr === 0x19 ? (id === 0xDB32 ? torque(car.state.rwd) : VTG[id]) : undefined;
        return out && [0x62, data[0], data[1]].concat(out);
    },
};
