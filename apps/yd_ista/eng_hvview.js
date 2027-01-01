'use strict';
/** High voltage and 48 V, only on a car with such a unit: its values, the chosen one's last minute, every cell's voltage. */
const { C } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');
const { nameOf, wordOf, unitOf } = require('./str_eng');
const { shown } = require('./svc_engine');
const { KEYS } = require('./eng_hv');
const chart = require('./eng_chart');
const { fixed } = chart;

const SME = 0x07, BATT48 = 0x02, PCU48 = 0x54, SPAN_MS = 60000, SLOW_FRESH = 20000;
const LEAST = { '%': 4, V: 1, A: 10, kW: 2, W: 100, '°C': 4, kWh: 1, mV: 10, Ah: 1 };
const CELLS = { cells: 1, cmin: 1, cmax: 1 };

class HvView {
    constructor(app, eng) { this.app = app; this.eng = eng; this.rows = []; this.key = null; }
    get id() { return 'hv'; }
    /** which of the units answered; none: the page is not there */
    get here() { const u = this.app.units; return { hv: !!u.get(SME), v48: !!(this._b48() || u.get(PCU48)) }; }
    /** the address of the 48 V battery is the steering column's on other cars */
    _b48() { const x = this.app.units.get(BATT48); return x && x.abbr === 'BATT48' ? x : null; }
    label() { const h = this.here; return tr(h.hv && h.v48 ? 'eng.both' : h.hv ? 'eng.hv' : 'eng.v48'); }
    get count() { this._make(); return this.rows.length; }
    hints() { return [['k.turn', 'h.select'], ['k.side', 'h.page'], ['k.up', 'h.tabs']]; }
    _make() {
        if (this.key === this.eng.version) return;
        this.key = this.eng.version; this.rows = [];
        if (this.here.hv) KEYS.forEach((k) => this.rows.push({ group: 'hv', key: k }));
        [[BATT48, 'b48'], [PCU48, 'dc']].forEach((q) => {
            const u = q[0] === BATT48 ? this._b48() : this.app.units.get(q[0]);
            if (!u) return;
            const ids = this.eng.all(q[0]);
            if (!ids.length) this.rows.push({ group: q[1], none: u.type || u.abbr });
            ids.forEach((v) => this.rows.push({ group: q[1], id: v.id, name: v.name }));
        });
    }
    enter() { this.tick(); }
    leave() { this.eng.hv.stop(); }
    tick() {
        this._make();
        if (this.here.hv) this.eng.hv.start();              // (the unit may answer later than the page is opened)
        const ids = this.rows.filter((r) => r.id).map((r) => r.id);
        this.rows.forEach((r) => { if (!r.none) this.eng.hist.note(r.id || 'hv ' + r.key, this._raw(r)); });
        this.eng.watch(ids);
    }
    press() {}
    _raw(r) { return r.id ? this.app.values.get(r.id) : this.eng.hv.get(r.key); }
    look(r) { return r.none ? { ok: false, word: 'eng.w.unknown' } : shown(this.app, this._raw(r), r.key ? SLOW_FRESH : 0); }
    title(r) { return r.none ? r.none : r.id ? nameOf(r.name) : tr('eng.hv.' + r.key); }
    text(v) { return v.text != null ? wordOf(v.text) : fixed(v.n, v.d == null ? 2 : v.d); }

    draw(cv, hit, list, tap) {
        const rows = this.rows;
        const cols = [{ label: tr('eng.group'), x: 45, size: 25, color: C.dim, w: 150 }, { label: tr('eng.item'), x: 210, w: 520 }, { label: tr('eng.value'), x: 1000, align: 'right', bold: true }, { label: tr('eng.unit'), x: 1030, size: 26, color: C.dim }];
        U.table(cv, cols, list, (i, k) => {
            const r = rows[i], v = this.look(r);
            if (k === 0) return i === list.top || rows[i - 1].group !== r.group ? tr('eng.g.' + r.group) : null;
            if (k === 1) return this.title(r);
            if (k === 2) return v.ok ? { t: this.text(v), size: v.text != null ? 26 : 30 } : { t: tr(v.word), size: 24, bold: false, color: C.dim };
            return v.ok ? unitOf(v.u) : null;
        }, { hit, onRow: tap, off: (i) => this.look(rows[i]).word === 'eng.w.absent' });
        const r = rows[list.sel];
        if (r) this._detail(cv, r);
    }
    _detail(cv, r) {
        const D = U.detail(cv, this.title(r)), v = this.look(r), X = D.x + 27, W = D.w - 54, foot = (t, y, c) => U.para(cv, t, X, y, 22, c || C.dim, W, 30, 2);
        if (r.none) { U.para(cv, tr('eng.v48.none', r.none), X, D.y + 100, 28, C.text, W); return; }
        if (!v.ok) U.text(cv, tr(v.word), X, D.y + 116, 40, C.dim);
        else if (v.text != null) U.text(cv, U.cut(cv, this.text(v), 44, W), X, D.y + 118, 44);
        else U.big(cv, X, D.y + 122, this.text(v), unitOf(v.u), { size: 72, unitSize: 34 });
        const list = this.eng.hv.list;
        if (CELLS[r.key] && v.ok && list) { this._cells(cv, D, list); return; }
        const id = r.id || 'hv ' + r.key, pts = this.eng.hist.points(id), now = Date.now(), vals = pts.filter((p) => now - p[0] <= SPAN_MS).map((p) => p[1]);
        if (!v.ok || v.text == null) {
            const u = unitOf(v.u), s = chart.span(vals, LEAST[u] || 1) || { lo: 0, hi: LEAST[u] || 1 };
            chart.lines(cv, D.x + 100, D.y + 150, D.w - 127, 164, [{ pts, fill: true }], s, SPAN_MS, { now: tr('eng.now'), numbers: true, gap: r.key ? SLOW_FRESH : 0 });
        }
        if (r.key) foot(tr(r.key === 'a' ? 'eng.hv.neg' : r.key === 'kw' ? 'eng.hv.pos' : CELLS[r.key] && v.ok ? 'eng.hv.nolist' : 'eng.hv.src'), D.y + 376); else foot((/negative = charging/.test(r.name) ? tr('eng.v48.neg') + '\n' : '') + tr('eng.v48.src'), D.y + 376);
        if (r.key) foot(tr('eng.hv.warn'), D.y + 412, C.amberText);
    }
    _cells(cv, D, l) {
        chart.cells(cv, D.x + 100, D.y + 150, D.w - 127, 176, l.v, l.lo, l.hi);
        U.text(cv, tr('eng.hv.count', l.v.length), D.x + D.w - 27, D.y + 116, 26, C.dim, { align: 'right' });
        U.text(cv, tr('eng.hv.low', l.lo + 1, fixed(l.v[l.lo], 3)), D.x + 27, D.y + 366, 26);
        U.text(cv, tr('eng.hv.high', l.hi + 1, fixed(l.v[l.hi], 3)), D.x + 27, D.y + 402, 26);
    }
}
module.exports = { HvView };
