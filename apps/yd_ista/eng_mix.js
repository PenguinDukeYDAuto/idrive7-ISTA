'use strict';
/** Mixture and charge: actual beside target with the deviation, in groups, and the last minute of the chosen pair. */
const { C } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');
const { nameOf, wordOf, unitOf } = require('./str_eng');
const chart = require('./eng_chart');
const { fixed, signed } = chart;

const DME = 0x12, DME2 = 0x13, SPAN_MS = 60000;
// [group, actual, target, more]; zero: the value itself is a correction (its trend stands on 0, or on 1); least: the
// smallest height of the trend; two: a V8's second unit has its own
const ROWS = [
    ['mix', 'Lambda', 'Lambda target', { least: 0.05, two: 1 }],
    ['mix', 'Short term fuel trim', null, { zero: 0, least: 5 }], ['mix', 'Long term fuel trim', null, { zero: 0, least: 5 }],
    ['mix', 'Mixture adaptation (factor)', null, { zero: 1, least: 0.05, two: 1 }], ['mix', 'Injector flow adaptation (mean)', null, { zero: 1, least: 0.05, two: 1 }],
    ['fuel', 'High pressure fuel (rail)', 'High pressure fuel target', { least: 20 }], ['fuel', 'Low pressure fuel', null, { least: 1 }], ['fuel', 'Fuel consumption', null, { least: 2 }],
    ['boost', 'Charge pressure (absolute)', 'Boost target (absolute)', { least: 0.2, two: 1 }], ['boost', 'Boost', null, { least: 0.2 }], ['boost', 'Wastegate position (0 = closed)', null, { least: 20, two: 1 }], ['boost', 'Wastegate actuator duty cycle', null, { least: 20, two: 1 }],
    ['air', 'Air mass flow', null, { least: 20 }], ['air', 'Intake manifold pressure', null, { least: 0.2 }], ['air', 'Throttle', null, { least: 10 }], ['air', 'Accelerator pedal', null, { least: 10 }],
    ['valve', 'Intake camshaft (VANOS)', 'Intake camshaft target', { least: 5 }], ['valve', 'Exhaust camshaft (VANOS)', 'Exhaust camshaft target', { least: 5 }], ['valve', 'Intake valve lift (Valvetronic)', 'Intake valve lift target', { least: 1 }],
    ['oil', 'Oil pressure', null, { least: 1 }],
    ['temp', 'Engine oil (after filter)', null, { least: 4 }], ['temp', 'Coolant', null, { least: 4 }], ['temp', 'Coolant, radiator outlet', null, { least: 4 }], ['temp', 'Intake air', null, { least: 4 }], ['temp', 'Charge air before throttle', null, { least: 4 }],
];

class MixtureView {
    constructor(app, eng) { this.app = app; this.eng = eng; this.rows = []; this.key = null; this.now = null; }
    get id() { return 'mix'; }
    label() { return tr('eng.mix'); }
    get count() { this._make(); return this.rows.length; }
    hints() { return (this.count ? [['k.turn', 'h.select'], ['k.press', 'eng.mark']] : []).concat([['k.side', 'h.page'], ['k.up', 'h.tabs']]); }
    /** the rows this engine unit has in its catalogue; made again when the car or its units change */
    _make() {
        if (this.key === this.eng.version) return;
        this.key = this.eng.version; this.rows = [];
        ROWS.forEach((r) => [DME].concat(r[3].two ? [DME2] : []).forEach((a) => {
            const id = this.eng.id(a, r[1]);
            if (id) this.rows.push({ group: r[0], name: r[1], id, tgt: r[2] ? this.eng.id(a, r[2]) : null, o: r[3], bank2: a === DME2 });
        }));
    }
    enter() { this.tick(); }
    leave() {}
    tick() {
        const ids = [];
        this._make();
        this.rows.forEach((r) => { ids.push(r.id); if (r.tgt) ids.push(r.tgt); });
        ids.forEach((id) => this.eng.hist.note(id, this.app.values.get(id)));
        this.eng.watch(ids, this.now ? [this.now.id].concat(this.now.tgt || []) : []);
    }
    title(r) { const n = nameOf(r.name); return r.bank2 ? tr('eng.bank2', n) : n; }
    press(i) { const r = this.rows[i]; if (r) this.eng.toggle([r.id].concat(r.tgt || []), this.title(r)); }
    /** actual, target and the difference as shown, with the decimals of the actual one */
    look(r) {
        const a = this.eng.value(r.id), t = r.tgt ? this.eng.value(r.tgt) : null, d = a.d != null ? a.d : t && t.d != null ? t.d : 2;
        const num = (v) => (v.text != null ? wordOf(v.text) : fixed(v.n, d));
        return { a, t, d, act: a.ok ? num(a) : null, tgt: t && t.ok ? num(t) : null, dev: a.ok && t && t.ok ? signed(a.n - t.n, d) : null };
    }
    draw(cv, hit, list, tap) {
        const D = tr('none'), rows = this.rows;
        const cols = [{ label: tr('eng.group'), x: 45, size: 25, color: C.dim }, { label: tr('eng.item'), x: 160, w: 430, size: 28 }, { label: tr('eng.act'), x: 712, align: 'right', bold: true }, { label: tr('eng.tgt'), x: 836, align: 'right' },
            { label: tr('eng.dev'), x: 960, align: 'right', color: C.dim }, { label: tr('eng.unit'), x: 990, size: 24, color: C.dim }, { label: tr('eng.logged'), x: 1185, align: 'right' }];
        U.table(cv, cols, list, (i, k) => {
            const r = rows[i], v = this.look(r);
            if (k === 0) return i === list.top || rows[i - 1].group !== r.group ? tr('eng.g.' + r.group) : null;
            if (k === 1) return this.title(r);
            if (k === 2) return v.act != null ? v.act : { t: tr(v.a.word), size: 24, bold: false, color: C.dim };
            if (k === 3) return r.tgt ? v.tgt || D : null;
            if (k === 4) return r.tgt ? v.dev || D : null;
            return k === 5 && v.a.ok ? unitOf(v.a.u) : null;
        }, { hit, onRow: tap, off: (i) => { const w = this.eng.value(rows[i].id).word; return w === 'eng.w.absent' || w === 'eng.w.refused'; } });
        for (let i = list.top; i < Math.min(list.n, list.top + list.rows); i++) if (this.eng.isOwn(rows[i].id)) this.eng.check(cv, 1184 - U.width(cv, tr('eng.logged'), 24) / 2, 231 + (i - list.top) * 57 + 27, i === list.sel);
        const r = this.now = rows[list.sel];
        if (!r) { U.para(cv, this.eng.missing(), 45, 290, 30, C.dim, 1100); U.detail(cv, tr('eng.mix')); return; }
        this._detail(cv, r);
    }
    _detail(cv, r) {
        const D = U.detail(cv, this.title(r)), v = this.look(r), h = this.eng.hist, X = D.x + 27, u = v.a.ok ? unitOf(v.a.u) : '';
        if (v.act != null) U.big(cv, X, D.y + 122, v.act, u, { size: 72, unitSize: 34 }); else U.text(cv, tr(v.a.word), X, D.y + 118, 40, C.dim);
        if (r.tgt) {
            const rx = D.x + D.w - 27, q = (k, t, y) => { const w = U.text(cv, t, rx, y, 28, C.text, { align: 'right', bold: true }); U.text(cv, tr(k), rx - Math.max(w, 90) - 16, y, 24, C.dim, { align: 'right' }); };
            q('eng.tgt', v.tgt || tr('none'), D.y + 88); q('eng.dev', v.dev || tr('none'), D.y + 124);
        }
        const pa = h.points(r.id), pt = r.tgt ? h.points(r.tgt) : [], vals = [], now = Date.now();
        [pa, pt].forEach((l) => l.forEach((p) => { if (now - p[0] <= SPAN_MS) vals.push(p[1]); }));
        const own = pa.filter((p) => now - p[0] <= SPAN_MS).map((p) => p[1]);
        const s = r.o.zero != null ? chart.scale(vals, r.o.zero, r.o.least) : chart.span(vals, r.o.least) || { lo: 0, hi: r.o.least };
        chart.lines(cv, D.x + 100, D.y + 152, D.w - 127, 176, [{ pts: pt, color: C.amber, width: 3 }, { pts: pa, fill: true }], s, SPAN_MS, { now: tr('eng.now'), numbers: true });
        if (r.tgt) {
            const y = D.y + 354;
            const keys = [[C.tealDark, 'eng.act'], [C.amber, 'eng.tgt']], all = keys.reduce((n, q) => n + 40 + U.width(cv, tr(q[1]), 22), 24);
            let x = D.x + 100 + (D.w - 127 - all) / 2;
            keys.forEach((q) => { cv.fillRect(x, y - 10, 30, 4, q[0]); x += 40 + U.text(cv, tr(q[1]), x + 40, y, 22, C.dim) + 24; });
        }
        if (own.length) U.text(cv, tr('eng.minmax', fixed(Math.min.apply(null, own), v.d), fixed(Math.max.apply(null, own), v.d)), X, D.y + 392, 24);
        U.text(cv, U.cut(cv, tr('eng.did', this.eng.source(r.id)), 22, D.w - 54), X, D.y + 426, 22, C.dim);
    }
}
module.exports = { MixtureView, ROWS };
