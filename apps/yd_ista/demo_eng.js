'use strict';
/**
 * Demo car, engineering share: one engine whose values belong together (idle, a pull, overrun, every 40 s), a misfire
 * monitor for six cylinders, and a 48 V battery with its converter. Cylinder 4 is a little off in everything, as a tired
 * spark plug would show. Raw bytes in the units' own scaling, so that the real decoding runs.
 */
const be = (v, n) => { const out = []; let x = Math.round(v); if (x < 0) x += Math.pow(256, n); for (let i = n - 1; i >= 0; i--) out.push(Math.floor(x / Math.pow(256, i)) & 255); return out; };
const enc = (v, k, n, o) => be((v - (o || 0)) / k, n);
const step = (t, a, b) => { const x = Math.max(0, Math.min(1, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const CYCLE_S = 40, WEAK = 3, CYL = 6;

/** the engine at t seconds: pedal and what follows it, each with its own delay */
function engine(t) {
    const at = (d) => { const p = (t - d + CYCLE_S * 10) % CYCLE_S; return step(p, 14, 17) * (1 - step(p, 26, 29)); };
    const slow = (d, a, b) => { const p = (t - d + CYCLE_S * 10) % CYCLE_S; return step(p, 14, 14 + a) * (1 - step(p, 26, 26 + b)); };
    const n = (k) => Math.sin(t * k) * 0.6 + Math.sin(t * k * 2.7 + 1) * 0.4;
    const pull = at(0), rpm = 760 + 3300 * slow(0.4, 9, 9) + 12 * n(5), air = slow(0.8, 4, 3), ask = slow(0.2, 3, 2);
    return { t, n, pull, rpm, air, ask, lamT: 1 - 0.09 * ask, lam: 1 - 0.09 * air + 0.012 * n(4), map: 360 + 1500 * air, chargeT: 1020 + 880 * ask, charge: 1012 + 870 * air + 9 * n(3) };
}
const wobble = (e, i, k) => e.n(k + i * 0.37);
const ofCylinder = (dids, fn) => dids.reduce((o, id, i) => { o[id] = (e) => fn(e, i); return o; }, {});
const weak = (i, a, b) => (i === WEAK ? a : b || 0);

const DME = Object.assign({
    0x4807: (e) => enc(e.rpm, 0.5, 2), 0x4600: (e) => enc(4 + 78 * e.pull, 0.0078125, 2), 0x5814: (e) => enc(82 * e.pull, 0.01220703, 2), 0x5891: (e) => enc(28 + 390 * e.air, 0.5, 2),
    0x59FA: (e) => enc(9 + 5 * e.air, 0.75, 1), 0x554C: (e) => enc(0.95 * e.air, 0.375, 1), 0x554A: () => enc(-0.6, 0.1, 2),
    0x5889: (e) => enc(e.lam, 1 / 4096, 2), 0x5816: (e) => enc(e.lamT, 1 / 4096, 2), 0x4A9D: () => enc(1.012, 0.000030517578, 2), 0x546E: () => enc(0.997, 0.00003052, 2),
    0x58EF: (e) => enc(10 + 19 * e.air + 0.15 * e.n(6), 0.0005, 2), 0x5837: (e) => enc(10 + 19 * e.ask, 0.0005, 2), 0x58F3: (e) => enc(520 + 40 * e.air, 0.1, 2), 0x5656: (e) => enc(0.32 + 8.6 * e.air, 0.00119209, 2),
    0x4205: (e) => enc(e.charge, 0.078125, 2), 0x4AB0: (e) => enc(e.chargeT, 0.0390625, 2), 0x4201: () => enc(1008, 0.0390625, 2), 0x4536: (e) => enc(e.chargeT - e.charge, 0.125, 2), 0x4A2D: (e) => enc(e.map, 0.078125, 2),
    0x5927: (e) => enc(64 - 50 * e.air, 0.390625, 1), 0x4AAB: (e) => enc(32 + 41 * e.ask, 0.001525878906, 2), 0x5511: (e) => enc(15 + 480 * e.air * e.rpm / 4000, 0.1, 2), 0x5813: (e) => enc(24 + 130 * e.air, 0.75, 1),
    0x4300: (e) => enc(91 + 2 * e.n(0.1), 0.1, 2, -273.14), 0x5890: (e) => enc(80 + 3 * e.n(0.08), 0.75, 1, -48), 0x580F: (e) => enc(31 + 3 * e.air, 0.75, 1, -48), 0x59D4: (e) => enc(36 + 12 * e.air, 0.0234375, 2, -273.15),
    0x4436: (e) => be(2150 + 0.75 * (e.rpm - 760), 2), 0x5817: () => enc(17.5, 0.1, 2, -273.14), 0x5821: () => enc(58, 0.75, 1, -48), 0x5896: (e) => enc(520 + 210 * e.air, 0.1, 2, -273.14),
    0x452E: (e) => enc(112 - 24 * e.air + 0.4 * e.n(3), 0.1, 2), 0x452B: (e) => enc(112 - 24 * e.ask, 0.1, 2), 0x452C: (e) => enc(-104 + 16 * e.air + 0.3 * e.n(3), 0.1, 2), 0x452A: (e) => enc(-104 + 16 * e.ask, 0.1, 2),
    0x4602: (e) => enc(1.3 + 8.1 * e.air, 0.001, 2), 0x4603: (e) => enc(1.3 + 8.1 * e.ask, 0.001, 2),
},
ofCylinder([0x4A30, 0x4A31, 0x4A32, 0x4A33, 0x4A34, 0x4A35], (e, i) => enc(weak(i, 1.5, -0.3) + 0.45 * wobble(e, i, 3), 0.0625, 2)),
ofCylinder([0x4A49, 0x4A4A, 0x4A4C, 0x4A4D, 0x4A4E, 0x4A4F], (e, i) => enc(9 + 5 * e.air - weak(i, 1.6 * e.air) + 0.2 * wobble(e, i, 1), 0.1, 2)),
ofCylinder([0x5883, 0x5885, 0x5886, 0x5888, 0x5894, 0x5895], (e, i) => enc(0.32 + 0.45 * e.air + weak(i, 0.28 * e.air) + 0.06 * wobble(e, i, 5), 7.62939e-7, 4)),
ofCylinder([0x4A37, 0x4A38, 0x4A39, 0x4A3A, 0x4A3B, 0x4A3C], (e, i) => enc(0.62 + 0.75 * e.air + i * 0.01, 7.62939e-7, 4)),
ofCylinder([0x55B4, 0x55B5, 0x55B6, 0x55B7, 0x55B8, 0x55B9], (e, i) => enc([1.004, 0.997, 1.001, 1.023, 0.994, 1.002][i], 0.00003052, 2)),
ofCylinder([0x4B23, 0x4B24, 0x4B25, 0x4B30, 0x4B31, 0x4B32], (e, i) => be(weak(i, 1 + Math.floor(e.t / 9) % 3), 2)));

const OBD = {
    0x04: (e) => enc(21 + 66 * e.air, 100 / 255, 1), 0x06: (e) => enc(1.6 * e.n(1.3), 100 / 128, 1, -100), 0x07: () => enc(1.6, 100 / 128, 1, -100),
};

/** the misfire monitors: the list, then per cylinder test 0B (mean of ten cycles) and 0C (this cycle), 9 bytes each */
function monitor(e, mid) {
    if (mid === 0xA0) return [0x46, 0xA0, 0xFE, 0, 0, 0];
    const i = mid - 0xA2;
    if (i < 0 || i >= CYL) return [0x7F, 0x06, 0x31];
    const n = weak(i, 3 + Math.floor(e.t / 25), i === 1 ? 1 : 0), rec = (tid, v) => [mid, tid, 0x24].concat(be(v, 2), [0, 0, 0xFF, 0xFF]);
    return [0x46].concat(rec(0x0B, weak(i, 4)), rec(0x0C, n));
}

/** 48 V: the starter generator helps in a pull and charges on the overrun; negative = charging */
function battery48(e) {
    const p = e.t % CYCLE_S, a = 55 * step(p, 14, 15) * (1 - step(p, 18, 20)) - 85 * step(p, 27, 28) * (1 - step(p, 32, 34)) + 4;
    const v = 47.6 - a * 0.012;
    return { a, v, soc: 61 - 2 * step(p, 14, 20) + 2 * step(p, 27, 34) };
}
const V48 = {
    0x02: {
        0xAA56: (b) => enc(b.v, 0.01, 2).concat(enc(b.a, 0.1, 2), enc(27, 0.5, 2), be(2150, 2), be(4100, 2), be(4060, 2), enc(1.2, 0.1, 2), [Math.round(b.soc), 90], enc(b.v, 0.01, 2), [110, 6, 7, 85, 104, 104, 80, 80, 95, 80]),
        0x50AC: () => [95],
    },
    0x54: { 0xDA90: (b) => be(14180, 2).concat(be(b.v * 1000, 2), enc(36, 0.1, 2), enc(36 * 14.18 / b.v, 0.1, 2), be(510, 2), be(530, 2), [9]) },
};

module.exports = {
    units: [[0x02, '0F2810'], [0x54, '0F2720']],
    reply(car, addr, sid, data) {
        const e = engine((Date.now() - car.t0) / 1000), id = sid === 0x22 ? (data[0] << 8) | data[1] : data[0];
        if (addr === 0x12) {
            if (sid === 0x22 && DME[id]) return [0x62, data[0], data[1]].concat(DME[id](e));
            if (sid === 0x01 && OBD[id]) return [0x41, id].concat(OBD[id](e));
            if (sid === 0x06) return monitor(e, id);
        }
        if (sid === 0x22 && V48[addr] && V48[addr][id]) return [0x62, data[0], data[1]].concat(V48[addr][id](battery48(e)));
        return undefined;
    },
};
