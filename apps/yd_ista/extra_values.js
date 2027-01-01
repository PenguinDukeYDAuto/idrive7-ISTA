'use strict';
// Values of the units Live Data has no catalogue for, in its entry format, from the other apps' own identifiers.
// f.min / f.max: outside = no data. exact: a reply of another length is another layout, not shown.
// The larger tables, from the units' descriptions, are in values_*.js (value_tables.js): each only for the types it was checked for.
const Z = require('./zf8hp/catalog'), TABLES = require('./value_tables');
const f = (n, t, at, k, u, x) => Object.assign({ n, t, at }, k !== 1 ? { k } : {}, u ? { u } : {}, x);
const e = (id, d, fields, x) => Object.assign({ sid: 0x22, id: parseInt(id, 16), a: '', d, f: fields }, x);
const set = (o) => { Object.keys(o).forEach((k) => { o[k] = e(k, o[k][0], o[k].slice(1).filter(Array.isArray).map((a) => f.apply(null, a))); }); return o; };

/** zf8hp/catalog.js records -> entries (raw ones, length null, left out) */
const RPM = { '1/min': 'rpm', 'U/min': 'rpm', '1/m': 'rpm', '0-n': '' };
const egs = {};
Object.keys(Z.records).forEach((k) => {
    const r = Z.records[k];
    if (!r.fields.length) return;
    egs[k] = e(k, r.name, r.fields.map((x, i) => f(r.name + '_' + i, (x.signed ? 's' : 'u') + 8 * x.bytes, x.at, x.factor, RPM[x.unit] !== undefined ? RPM[x.unit] : x.unit,
        Object.assign(x.offset ? { o: x.offset } : {}, x.little && x.bytes > 1 ? { le: 1 } : {}))), { exact: 1 });
});
const TCC = require('./zf8hp/egs').TCC;
const EGS = [{ group: 'Gearbox', items: [
    { name: 'Gearbox oil', c: ['6000'], u: '°C', d: 0, proven: 1 }, { name: 'Mechatronics chip 1', c: ['6005'], u: '°C', d: 0 }, { name: 'Mechatronics chip 2', c: ['601D'], u: '°C', d: 0 },
    { name: 'Gear', c: ['DA2E/0'], map: Z.gearNames }, { name: 'Selector', c: ['DA2E/1'], map: Z.selectorNames },
    { name: 'Engine speed', c: ['DA34'], u: 'rpm', d: 0 }, { name: 'Input shaft', c: ['DA2A/0'], u: 'rpm', d: 0 }, { name: 'Output shaft', c: ['DA2A/1'], u: 'rpm', d: 0 },
    { name: 'Converter clutch', c: ['DA22'], map: TCC }, { name: 'Operating time', c: ['6081'], u: 'min', d: 0 },
] }];
const UNITS = [
    { addr: 0x18, index: ['0F25D0', '0F21E0'], entries: egs, groups: EGS },
    { addr: 0x19, entries: set({ DB32: ['LMV_MOMENT', ['ist', 's16', 0, 0.25, 'Nm', { min: -200, max: 2500 }], ['qual_ist', 'u16', 2, 1], ['soll', 's16', 4, 0.25, 'Nm', { min: -200, max: 2500 }], ['qual_soll', 'u16', 6, 1, '', { x: 1 }]] }),
        groups: [{ group: 'xDrive', items: [{ name: 'Front axle torque', c: ['DB32/0'], u: 'Nm', d: 0, proven: 1 }, { name: 'Front axle torque, requested', c: ['DB32/2'], u: 'Nm', d: 0, proven: 1 }] }] },
    { addr: 0x07, entries: set({
        DDBC: ['HV SOC', ['soc', 'u16', 0, 0.1, '%', { min: 0.5, max: 100 }]], DDB4: ['HV voltage', ['v', 'u16', 0, 0.01, 'V', { min: 150, max: 500 }]],
        DD69: ['HV current', ['a', 's32', 0, 0.01, 'A', { min: -800, max: 800 }]], DDC0: ['HV cell temperature', ['min', 's16', 0, 0.01, '°C'], ['max', 's16', 2, 0.01, '°C'], ['avg', 's16', 4, 0.01, '°C']],
    }), groups: [{ group: 'High-voltage battery', items: [{ name: 'State of charge', c: ['DDBC'], u: '%', d: 1, proven: 1 }, { name: 'Pack voltage', c: ['DDB4'], u: 'V', d: 1, proven: 1 }, { name: 'Pack current', c: ['DD69'], u: 'A', d: 1, proven: 1 },
        { name: 'Cell temperature, lowest', c: ['DDC0/0'], u: '°C', d: 1 }, { name: 'Cell temperature, highest', c: ['DDC0/1'], u: '°C', d: 1 }] }] },
];
/** all there is for a unit of this type: { entries, enums, groups }, or null */
function of(addr, index) {
    const all = UNITS.concat(TABLES.units).filter((u) => u.addr === addr && (!u.index || u.index.indexOf(index) >= 0));
    if (all.length < 2) return all[0] || null;
    return { addr, entries: Object.assign.apply(null, [{}].concat(all.map((u) => u.entries))), enums: Object.assign.apply(null, [{}].concat(all.map((u) => u.enums))), groups: all.reduce((a, u) => a.concat(u.groups), []) };
}
const DEMO = { '18:DA2E': [7, 3], '18:DA2A': [0x06, 0x90, 0x05, 0x00] };
const SPAN = { '°C': [72, 96], rpm: [820, 3100], Nm: [20, 180], V: [348, 356], A: [-40, 60], '%': [58, 64], min: [78000, 78000] }, BYTES = { u8: 1, s8: 1, u16: 2, s16: 2, u32: 4, s32: 4 };
/** made-up data for a field list: raw = (v - o) / k, held to what the field can carry */
function demo(addr, index, id, sid) {
    const x = sid === 0x22 && of(addr, index), key = id.toString(16).toUpperCase(), en = x && x.entries[key];
    if (!en) return null;
    const own = DEMO[addr.toString(16) + ':' + key] || TABLES.demo[addr.toString(16) + ':' + key];
    if (own) return [0x62, id >> 8, id & 255].concat(own);
    const out = new Array(en.f.reduce((m, q) => Math.max(m, q.at + BYTES[q.t]), 0)).fill(0);
    en.f.forEach((q, i) => {
        const r = SPAN[q.u] || [0, 0], v = r[0] + (r[1] - r[0]) * (0.5 + 0.5 * Math.sin(Date.now() / 1000 * 6.283 / (20 + i * 3))), n = BYTES[q.t], top = Math.pow(256, n), s = q.t[0] === 's';
        let raw = Math.max(s ? -top / 2 : 0, Math.min(s ? top / 2 - 1 : top - 1, Math.round((v - (q.o || 0)) / (q.k || 1)))); if (raw < 0) raw += top;
        for (let j = 0; j < n; j++) out[q.at + (q.le ? j : n - 1 - j)] = Math.floor(raw / Math.pow(256, j)) & 255;
    });
    return [0x62, id >> 8, id & 255].concat(out);
}
module.exports = { of, demo };
