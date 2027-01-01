'use strict';
/**
 * The high-voltage battery (SME, 0x07), read only. Each value has the identifiers known for it, plug-in hybrids and
 * electric cars using different ones; the first that answers with a plausible number is kept. One refused as missing three
 * times running is left alone for a while (a refusal names no identifier: a single one may be the answer to another app). Outside min .. max is no data (an electric car answers zeros to a hybrid's identifiers).
 */
const SME = 0x07;
const f = (at, bytes, k, min, max, x) => Object.assign({ at, bytes, k, min, max }, x);
const S = { signed: true };
const READS = [
    // fast: what moves
    { fast: true, c: [['DDB4', { v: f(0, 2, 0.01, 150, 500) }], ['DD68', { v: f(0, 2, 0.01, 150, 500) }], ['DD66', { v: f(0, 2, 0.01, 150, 500) }], ['DDEF', { v: f(0, 2, 1, 150, 500) }], ['E54D', { v: f(0, 2, 0.01, 150, 500) }]] },
    { fast: true, c: [['DD69', { a: f(0, 4, 0.01, -800, 800, S) }], ['E561', { a: f(0, 4, 0.01, -800, 800, S) }]] },
    { c: [['DDBC', { soc: f(0, 2, 0.1, 0.5, 100) }], ['E5CE', { soc: f(0, 2, 0.01, 0, 100) }]] },
    { c: [['E554', { list: 1 }], ['E553', { cmin: f(0, 2, 0.001, 2.5, 4.4), cmax: f(2, 2, 0.001, 2.5, 4.4) }], ['DFA5', { list: 1 }], ['DDBF', { cmin: f(0, 2, 0.001, 2.5, 4.4), cmax: f(2, 2, 0.001, 2.5, 4.4) }]] },
    { c: [['DDC0', { tmin: f(0, 2, 0.01, -40, 80, S), tmax: f(2, 2, 0.01, -40, 80, S), tavg: f(4, 2, 0.01, -40, 80, S) }]] },
    { c: [['DD6C', { cool: f(0, 2, 0.01, -40, 100, S) }]] },
    { c: [['DD7D', { ichg: f(0, 2, 0.1, 0, 1000), idis: f(2, 2, 0.1, 0, 1000) }]] },
    { c: [['DD7B', { soh: f(0, 1, 1, 40, 110) }], ['6335', { soh: f(0, 1, 1, 40, 110) }]] },
    { c: [['E5C7', { kwh: f(0, 2, 0.01, -2, 200, { o: -50 }), cap: f(2, 2, 0.01, 10, 200, { o: -50 }) }]] },
];
const UNIT = { v: ['V', 1], a: ['A', 1], kw: ['kW', 1], soc: ['%', 1], kwh: ['kWh', 1], cap: ['kWh', 1], soh: ['%', 0], cells: ['mV', 0], cmin: ['V', 3], cmax: ['V', 3], tmin: ['°C', 1], tmax: ['°C', 1], tavg: ['°C', 1], cool: ['°C', 1], ichg: ['A', 0], idis: ['A', 0] };
/** the rows of the page, in order */
const KEYS = ['soc', 'v', 'a', 'kw', 'kwh', 'cap', 'soh', 'cells', 'cmin', 'cmax', 'tmin', 'tavg', 'tmax', 'cool', 'ichg', 'idis'];
const SLOW_MS = 5000, FAST_MS = 200, MISSING = [0x11, 0x12, 0x31], REFUSALS = 3, GONE_MS = 300000;

const word = (b, at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[at + i]; return v; };
/** one field of the data after the identifier: a number, or null (too short, not plausible) */
function field(b, x) {
    if (b.length < x.at + x.bytes) return null;
    let raw = word(b, x.at, x.bytes);
    if (x.signed && raw >= Math.pow(256, x.bytes) / 2) raw -= Math.pow(256, x.bytes);
    const n = raw * x.k + (x.o || 0);
    return n < x.min || n > x.max ? null : n;
}
/** every cell's voltage: 2 bytes each in 1 mV, the empty slots at the end cut off; null unless most of them are cells */
function cellList(b) {
    const out = [], ok = (n) => n >= 2.5 && n <= 4.4;
    for (let i = 0; i + 1 < b.length; i += 2) out.push(word(b, i, 2) / 1000);
    while (out.length && !ok(out[out.length - 1])) out.pop();
    const good = out.filter(ok).length;
    return good && good === out.length && good * 4 >= b.length ? out : null;
}

class HvBattery {
    constructor(app) { this.app = app; this.on = false; this.reset(); }
    reset() { this.gen = (this.gen || 0) + 1; this.v = {}; this.list = null; this.st = READS.map(() => ({ pick: null, gone: {}, t: 0 })); this.turn = 0; }
    get here() { return !!this.app.units.get(SME); }
    /** as values.js gives a value */
    get(key) {
        if (key === 'kw') {                                 // the unit counts current into the battery as positive
            const v = this.get('v'), a = this.get('a');
            if (v.state !== 'ok') return v;
            return a.state !== 'ok' ? a : { state: 'ok', n: -v.n * a.n / 1000, u: 'kW', d: 1, t: Math.min(v.t, a.t) };
        }
        return this.v[key] || { state: 'unread' };
    }
    _set(key, n) { const u = UNIT[key]; this.v[key] = { state: 'ok', n, u: u[0], d: u[1], t: Date.now() }; }
    /** a reply's data into values: false when it holds none that is plausible */
    take(fields, b) {
        if (fields.list) {
            const c = cellList(b);
            if (!c) return false;
            let lo = 0, hi = 0;
            c.forEach((n, i) => { if (n < c[lo]) lo = i; if (n > c[hi]) hi = i; });
            this.list = { v: c, lo, hi, t: Date.now() };
            this._set('cmin', c[lo]); this._set('cmax', c[hi]); this._set('cells', (c[hi] - c[lo]) * 1000);
            return true;
        }
        const got = Object.keys(fields).map((k) => [k, field(b, fields[k])]).filter((x) => x[1] != null);
        if (got.length !== Object.keys(fields).length) return false;
        got.forEach((x) => this._set(x[0], x[1]));
        if (fields.cmin) this.list = null;                  // (another identifier than the list's: that one is old)
        if (fields.cmin) this._set('cells', (this.v.cmax.n - this.v.cmin.n) * 1000);
        return true;
    }
    _fail(r, state) {
        r.c.forEach((c) => Object.keys(c[1]).forEach((k) => { (k === 'list' ? ['cmin', 'cmax', 'cells'] : [k]).forEach((q) => { this.v[q] = { state }; }); }));
    }
    _gone(s, k) { return !!s.gone[k] && Math.abs(Date.now() - s.gone[k]) < GONE_MS; }
    async _read(i) {
        const r = READS[i], s = this.st[i], gen = this.gen, order = r.c.map((c, k) => k).filter((k) => !this._gone(s, k));
        s.t = Date.now();
        if (s.pick != null) order.sort((a, b) => (b === s.pick) - (a === s.pick));
        let state = 'absent';
        for (const k of order) {
            const did = parseInt(r.c[k][0], 16);
            let x = null;
            for (let n = 0; n < REFUSALS && gen === this.gen && (!x || x.why === 'refused'); n++) x = await this.app.link.ask(SME, 0x22, [did >> 8, did & 255], { ms: 1500, tag: 'eng' });
            if (gen !== this.gen || x.why === 'link' || x.why === 'held' || x.why === 'transport') return;      // (not asked: the value before it gets old)
            if (x.ok && this.take(r.c[k][1], x.uds.slice(3))) { s.pick = k; return; }
            if (x.ok) state = 'bad';
            else if (x.why === 'refused' && MISSING.indexOf(x.nrc) >= 0) s.gone[k] = Date.now();
            else { state = x.why === 'refused' ? 'refused' : 'silent'; if (s.pick === k) break; }
        }
        this._fail(r, state);
    }
    /** the next one due: a slow one between two fast ones */
    _next() {
        const now = Date.now(), n = READS.length;
        const open = (i) => READS[i].c.some((c, k) => !this._gone(this.st[i], k));
        const due = (i) => open(i) && Math.abs(now - this.st[i].t) >= (READS[i].fast ? FAST_MS : SLOW_MS);
        this.turn++;
        for (let k = 0; k < n; k++) { const i = (this.turn + k) % n; if (!!READS[i].fast === (this.turn % 2 === 0) && due(i)) return i; }
        for (let k = 0; k < n; k++) { const i = (this.turn + k) % n; if (due(i)) return i; }
        return -1;
    }
    start() {
        if (this.on) return;
        this.on = true;
        const run = this.run = {};
        (async () => {
            while (this.on && this.run === run) {
                const l = this.app.link, i = l && l.available && !l.parked && this.here ? this._next() : -1;
                try { if (i >= 0) await this._read(i); } catch (e) { this.app.log.warn('high voltage: ' + e.message); }
                await new Promise((r) => setTimeout(r, i >= 0 ? 20 : 200));
            }
        })();
    }
    stop() { this.on = false; this.run = null; if (this.app.link) this.app.link.drop('eng'); }
}

module.exports = { HvBattery, KEYS, READS, field, cellList };
