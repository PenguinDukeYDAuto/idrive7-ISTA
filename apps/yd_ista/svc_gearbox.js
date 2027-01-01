'use strict';
/**
 * The stored data of the ZF 8HP gearbox unit (0x18): clutch adaptations, shift maps, counters, temperature history. Read
 * only (22 <DID>), one record after the other through the app's link, and only on the two unit types whose records were
 * checked on cars: every record has to have its exact length. Values are decoded by zf8hp/egs.js.
 *
 *   load(dids, { again, first })  reads what is not known yet (again: all of them); first() -> the record to take next
 *   get(did) -> { state: 'ok' | 'unread' | 'absent' | 'raw' | 'error', values, at, why, nrc }
 *   progress -> { done, total } while a load runs, else null;  halt() ends it;  forget() drops everything
 */
const E = require('./zf8hp/egs');
const CAT = require('./zf8hp/catalog');

const EGS = 0x18, TAG = { tag: 'gearbox', ms: 1800 }, GIVE_UP = 3;
const HISTOGRAMS = Object.keys(CAT.records).filter((d) => /^480/.test(d));
// 0F21E0 is the hybrid's gearbox, without a torque converter: records it refuses, and records of another length
const VARIANTS = {
    '0F25D0': { name: 'GSZFBCE', absent: [], layouts: {} },
    '0F21E0': {
        name: 'GSZFBHY1', absent: ['412F', '415F', '41A0', '41A1', '41B0', '41B1', '41B3', '41B4', '602F'].concat(HISTOGRAMS),
        layouts: { 4137: { count: 18 }, 4143: { raw: true }, 4144: { raw: true }, 4440: { raw: true }, 4441: { raw: true }, 6090: { raw: true } },
    },
};
const SETS = {
    clutch: ['413A', '4140', '4130', '4131', '418A', '4189', '418B', '418C'],
    converter: ['41A0', '41A1', '41B3', '41B4', '412F', '415F', '41B0', '41B1'],
    counters: ['4133', '4136', '41B9', '41BA'], cold: ['41B6', '41B7'], heat: ['4441', '4440'],
};

class Gearbox {
    constructor(app) { this.app = app; this.records = {}; this.job = null; this.of = null; }
    get index() { const u = this.app.units.get(EGS); return u ? u.index : null; }
    /** what is known about this unit's records, or null: then nothing is asked */
    get variant() { return VARIANTS[this.index] || null; }
    forget() { this.halt(); this.records = {}; this.of = null; }
    halt() { if (!this.job) return; this.job = null; if (this.app.link) this.app.link.drop(TAG.tag); }
    get progress() { return this.job ? { done: this.job.done, total: this.job.total } : null; }

    get(did) {
        const v = this.variant;
        if (!v || v.absent.indexOf(did) >= 0) return { state: 'absent', values: [] };
        if (v.layouts[did] && v.layouts[did].raw) return { state: 'raw', values: [] };
        return this.records[did] || { state: 'unread', values: [] };
    }
    async load(dids, o) {
        const v = this.variant, again = o && o.again;
        this.halt();
        if (!v || !this.app.link) return false;
        if (this.of !== this.index) { this.records = {}; this.of = this.index; }
        const todo = dids.filter((d) => { const s = this.get(d).state; return s === 'unread' || s === 'error' || (again && s === 'ok'); });
        if (!todo.length) return true;
        const job = this.job = { done: 0, total: todo.length };
        let silent = 0;
        while (todo.length && silent < GIVE_UP) {
            const want = o && o.first ? todo.indexOf(o.first()) : -1, did = todo.splice(Math.max(0, want), 1)[0], id = parseInt(did, 16);
            const r = await this.app.link.ask(EGS, 0x22, [id >> 8, id & 255], TAG);
            if (this.job !== job) return false;                        // left, or another load took its place
            silent = r.ok || r.why === 'refused' ? 0 : silent + 1;
            this._keep(did, r, v);
            job.done++;
        }
        this.job = null;
        return !todo.length;
    }
    _keep(did, r, v) {
        const old = this.records[did];
        if (r.ok) {
            const d = E.decode(did, r.uds, v.layouts[did]);
            this.records[did] = d.ok ? { state: 'ok', values: d.values, at: Date.now() } : { state: 'error', values: [], why: 'length' };
        } else if (!(old && old.state === 'ok')) this.records[did] = { state: 'error', values: [], why: r.why, nrc: r.nrc };
        else old.failed = r.why;                                       // stored data does not age: the last good read stays, with its time
    }

    /* ---------- shift maps ---------- */
    /** every map: { id, did, family, group, from, to, label, cells, at (first cell), counter: [did, index] or null } */
    get maps() {
        if (this._maps) return this._maps;
        const out = [];
        [['1', 1], ['2', 2]].forEach((f) => ['up', 'down', 'skip'].forEach((g) => E.shiftRecords(f[0], g).forEach((s) => out.push({
            id: s.did, did: s.did, family: f[1], group: g, from: s.fromGear, to: s.toGear, label: s.label, cells: CAT.records[s.did].length, at: 0, scale: 1000,
            // the order of the upshift counters is 1 > 2 .. 7 > 8; that of the downshifts is not proven, so they have none
            counter: g === 'up' ? [f[1] === 1 ? '4133' : '4136', s.fromGear - 1] : null,
        }))));
        [['41B6', 1, '41B9'], ['41B7', 2, '41BA']].forEach((c) => { for (let k = 1; k <= 7; k++) out.push({ id: c[0] + ':' + k, did: c[0], family: c[1], group: 'coldup', from: k, to: k + 1, label: k + ' > ' + (k + 1), cells: 64, at: (k - 1) * 64, scale: 1, counter: [c[2], k - 1] }); });
        return (this._maps = out);
    }
    /** a map's cells in mbar: { state, values, at } */
    cells(m) {
        const r = this.get(m.did);
        if (r.state !== 'ok') return r;
        if (!r.mbar) r.mbar = {};
        if (!r.mbar[m.id]) { const v = r.values.slice(m.at, m.at + m.cells).map((x) => Math.round(x * m.scale)); r.mbar[m.id] = { values: v, sum: E.summary(v) }; }
        return { state: 'ok', values: r.mbar[m.id].values, sum: r.mbar[m.id].sum, at: r.at };
    }
    count(m) { if (!m.counter) return null; const r = this.get(m.counter[0]); return r.state === 'ok' ? r.values[m.counter[1]] : null; }
}
module.exports = { Gearbox, VARIANTS, SETS, EGS };
