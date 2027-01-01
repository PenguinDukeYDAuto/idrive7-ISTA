'use strict';
/** Demo car: its control units and what every one of them says about itself, and the engine and other measured values. */
const DEMO = require('./live_data/demo'), EXTRA = require('./extra_values');
const UNITS = DEMO.UNITS.filter((u) => u[0] !== 0x18).concat([[0x18, '0F25D0']]);
const need = (e) => (e ? e.f.reduce((m, f) => Math.max(m, f.at + (f.len || { u8: 1, s8: 1, u16: 2, s16: 2, u32: 4, s32: 4 }[f.t] || 1)), 0) : 1);
module.exports = {
    units: UNITS,
    reply(car, addr, sid, data) {
        if (sid !== 0x22 && sid !== 0x01 && sid !== 0x09 && sid !== 0x06) return undefined;
        const id = sid === 0x22 ? (data[0] << 8) | data[1] : data[0], e = car.entry(addr, sid, id);
        if (sid === 0x22) { const x = EXTRA.demo(addr, car.units.get(addr), id, sid); if (x) return x; }
        const r = DEMO.reply(addr, sid, id, need(e), e);
        return r && !(r[0] === 0x7F && r[2] === 0x31) ? r : undefined;
    },
};
