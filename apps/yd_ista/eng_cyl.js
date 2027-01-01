'use strict';
/** Cylinders: one quantity at a time as a column per cylinder beside its last minute, and which cylinder is off the mean. */
const { C } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');
const { nameOf, unitOf } = require('./str_eng');
const { shown, compare } = require('./svc_engine');
const chart = require('./eng_chart');
const { fixed, signed } = chart;

const DME = 0x12, DME2 = 0x13;
const SPAN_MS = 60000, MEAN_MS = 10000, OTHERS_MS = 2000, FAST_ROUND = 2000, SLOW_ROUND = 10000;
const MAX = 8;
/**
 * name: the catalogue's, ', cylinder N' follows. base: where the columns start; half: the least the scale shows; least: a
 * smaller distance from the mean is none (the resolution of the value and its usual jitter); count: a counter.
 */
const SIGNALS = [
    { key: 'rough', name: 'Rough running', base: 0, half: 2, least: 0.25, d: 1 },
    { key: 'ign', name: 'Ignition angle', base: 0, half: 10, least: 0.3, d: 1 },
    { key: 'knock', name: 'Knock sensor signal', ref: 'Knock reference level', base: 0, half: 1, least: 0.1, d: 2 },
    { key: 'retard', single: 'Knock control retard (mean)', adapt: 'Knock control adaptation', flag: 'Knock detected', base: 0, half: 3, d: 1 },
    { key: 'inj', name: 'Injector correction', base: 1, half: 0.05, least: 0.005, d: 3 },
    { key: 'cycle', monitor: true, count: true, base: 0, half: 4, least: 0, d: 0 },
    { key: 'window', name: 'Misfires', count: true, base: 0, half: 4, least: 0, d: 0 },
];
const P = { x: 560, y: 192, w: 1339, h: 438 };

class CylinderView {
    constructor(app, eng) { this.app = app; this.eng = eng; this.sel = 0; }
    get id() { return 'cyl'; }
    label() { return tr('eng.cyl'); }
    get count() { return SIGNALS.length; }
    hints() { return [['k.turn', 'h.select'], ['k.press', 'eng.mark'], ['k.side', 'h.page'], ['k.up', 'h.tabs']]; }

    /* ---------- which readings ---------- */
    _id(name, i) { const n = name + ', cylinder ' + (i + 1); return this.eng.id(DME, n) || this.eng.id(DME2, n); }
    /** how many columns: what the car says, else every channel the unit has */
    get cylinders() {
        const n = this.eng.misfires.cylinders;
        if (n) return Math.min(MAX, n);
        let k = 0;
        while (k < MAX && this._id('Ignition angle', k)) k++;
        return k;
    }
    ids(s) {
        if (s.monitor) return [];
        if (s.single) return [s.single, s.adapt, s.flag].map((n) => this.eng.id(DME, n)).filter(Boolean);
        const out = [];
        for (let i = 0; i < this.cylinders; i++) [s.name, s.ref].forEach((n) => { const id = n && this._id(n, i); if (id) out.push(id); });
        return out;
    }
    enter() { this.tick(); }
    leave() { this.eng.misfires.stop(); }
    /** the chosen quantity is read all the time, the others now and then for the list's overview */
    tick() {
        const eng = this.eng, s = SIGNALS[this.sel], all = [];
        SIGNALS.forEach((q) => this.ids(q).forEach((id) => { all.push(id); eng.hist.note(id, this.app.values.get(id)); }));
        eng.watch(all, this.ids(s), OTHERS_MS);
        eng.misfires.start(s.monitor ? FAST_ROUND : SLOW_ROUND);
        for (let i = 0; i < this.cylinders; i++) eng.hist.note('misfire ' + i, eng.misfires.get(i));
    }

    /* ---------- the numbers ---------- */
    _key(s, i) { return s.monitor ? 'misfire ' + i : this._id(s.name, i); }
    _now(s, i) {
        if (s.monitor) return shown(this.app, this.eng.misfires.get(i), this.eng.misfires.fresh);
        const id = this._id(s.name, i);
        return id ? this.eng.value(id) : { ok: false, word: 'eng.w.unknown' };
    }
    /** a quantity over all cylinders: { now: [shown], at: compare() of these, cmp: compare() of their 10 s means } */
    look(s) {
        const now = [], mean = [];
        for (let i = 0; i < this.cylinders; i++) {
            const v = this._now(s, i), k = this._key(s, i);
            now.push(v);
            mean.push(!v.ok ? null : s.count ? v.n : this.eng.hist.mean(k, MEAN_MS));
        }
        return { now, at: compare(now.map((v) => (v.ok ? v.n : null)), s.least), cmp: compare(mean, s.least) };
    }

    press() {
        const s = SIGNALS[this.sel];
        this.eng.toggle(s.single ? [this.eng.id(DME, s.single)].filter(Boolean) : this.ids(s), tr('eng.s.' + s.key));
    }

    /* ---------- drawing ---------- */
    draw(cv, hit, list, tap) {
        this.sel = list.sel;
        const cols = [{ label: tr('eng.signal'), x: 39, w: 280, size: 27 }, { label: tr('eng.spread'), x: 442, align: 'right', bold: true, size: 28 }, { label: tr('eng.logged'), x: 527, align: 'right' }];
        U.table(cv, cols, list, (i, k) => {
            const s = SIGNALS[i];
            if (k === 0) return tr('eng.s.' + s.key);
            if (k === 1) return this._overview(s);
            return null;
        }, { w: 518, hit, onRow: tap });
        SIGNALS.forEach((s, i) => { const ids = this.ids(s); if (ids.length && this.eng.isOwn(ids[0])) this.eng.check(cv, 526 - U.width(cv, tr('eng.logged'), 24) / 2, 231 + i * 57 + 27, i === list.sel); });
        this._panel(cv, SIGNALS[list.sel]);
    }
    _overview(s) {
        if (s.single) { const v = this.eng.valueOf(DME, s.single); return v.ok ? fixed(v.n, s.d) + ' ' + unitOf(v.u) : '—'; }
        const c = this.look(s).cmp;
        if (!c) return '—';
        return s.count ? tr('eng.sum', c.sum) : signed(c.dev.reduce((a, d) => (d != null && Math.abs(d) > Math.abs(a) ? d : a), 0), s.d);
    }
    _panel(cv, s) {
        const eng = this.eng, app = this.app;
        const u = this._unit(s);
        U.detail(cv, tr('eng.s.' + s.key) + (u ? '  ·  ' + u : '') + (u && s.ref ? '  ·  ' + tr('eng.refnote') : ''), P);
        const m = eng.misfires, how = m.known ? tr(m.twin ? 'eng.ncyl.twin' : 'eng.ncyl', this.cylinders) : m.cylinders ? tr(m.twin ? 'eng.ncyl.twin' : 'eng.ncyl', m.cylinders) : m.state === 'unread' ? tr('eng.ncyl.ask') : tr(this.cylinders ? 'eng.ncyl.none' : 'eng.ncyl.no');
        const unit = app.units.get(DME);
        if (unit) U.text(cv, how, P.x + P.w - 27, P.y + 33, 24, C.onDark, { align: 'right' });
        const say = (t) => U.para(cv, t, P.x + 40, P.y + 130, 30, C.dim, P.w - 80);
        if (!unit) { say(eng.missing()); return; }
        if (s.single) { this._single(cv, s, say); return; }
        if (s.monitor && !m.known) { say(tr(m.state === 'absent' ? 'eng.nomis' : m.state === 'silent' ? 'eng.nomis.silent' : 'eng.wait')); return; }
        if (!s.monitor && !this.ids(s).length) { say(tr('eng.nocyl', unit.type || unit.abbr)); return; }
        this._chart(cv, s);
    }
    _chart(cv, s) {
        const eng = this.eng, L = this.look(s), n = L.now.length, X = P.x + 104, W = 640, Y = P.y + 66, H = 226, TX = X + W + 34, TW = P.x + P.w - 27 - TX;
        const all = [], series = [], refs = [];
        for (let i = 0; i < n; i++) {
            const pts = eng.hist.points(this._key(s, i));
            pts.forEach((p) => { if (Date.now() - p[0] <= SPAN_MS) all.push(p[1]); });
            series.push({ pts, color: chart.SERIES[i], width: 3 });
            const r = s.ref ? eng.value(this._id(s.ref, i)) : null;
            refs.push(r && r.ok ? r.n : null);
            if (r && r.ok) all.push(r.n);
        }
        const c = L.cmp, hot = c ? (s.count ? (c.sum ? this._most(L) : null) : c.out) : null, sc = chart.scale(all, s.base, s.half, s.count);
        chart.columns(cv, X, Y, W, H, L.now.map((v, i) => ({ n: v.ok ? v.n : null, ref: refs[i], hot: i === hot })), sc, L.at && !s.count ? L.at.mean : null);
        chart.lines(cv, TX, Y, TW, H, series, sc, SPAN_MS, { now: tr('eng.now'), gap: s.monitor ? eng.misfires.fresh : 0 });
        const pitch = W / n, big = n > 6 ? 25 : 32, y = Y + H;
        [['eng.cylno', 34], ['eng.value', 77], ['eng.dev', 112]].forEach((r) => { if (r[0] !== 'eng.dev' || !s.count) U.text(cv, tr(r[0]), X - 12, y + r[1], 22, C.dim, { align: 'right' }); });
        L.now.forEach((v, i) => {
            const cx = X + pitch * (i + 0.5);
            cv.fillRect(cx - 18, y + 17, 17, 17, chart.SERIES[i]);
            U.text(cv, i + 1, cx + 6, y + 34, 26, C.text, { bold: true });
            if (v.ok) U.text(cv, fixed(v.n, s.d), cx, y + 77, big, i === hot ? C.amberText : C.text, { align: 'center', bold: true });
            else U.text(cv, U.cut(cv, tr(v.word), 22, pitch - 6), cx, y + 77, 22, C.dim, { align: 'center' });
            if (L.at && !s.count && L.at.dev[i] != null) U.text(cv, signed(L.at.dev[i], s.d), cx, y + 112, 22, C.dim, { align: 'center' });
        });
        this._words(cv, s, L, hot, TX, y + 66, TW);
    }
    _unit(s) {
        if (s.monitor || s.single) return '';
        for (let i = 0; i < this.cylinders; i++) { const v = this._now(s, i); if (v.ok) return unitOf(v.u); }
        return '';
    }
    _most(L) { let k = 0; L.now.forEach((v, i) => { if (v.ok && (!L.now[k].ok || v.n > L.now[k].n)) k = i; }); return k; }
    /** the comparison in words, right below the trend */
    _words(cv, s, L, hot, x, y, w) {
        const c = L.cmp, u = this._unit(s), q = (t) => t + (u ? ' ' + u : '');
        if (!c) return;
        const line = (t, size, color) => { y = U.para(cv, t, x, y, size, color, w, Math.round(size * 1.3), 2); };
        if (s.count) {
            line(c.sum ? tr('eng.most', hot + 1, L.now[hot].n) : tr('eng.zero'), 26, C.text);
            line(tr('eng.' + s.key + '.note'), 22, C.dim);
            return;
        }
        line(hot == null ? tr('eng.even') : tr('eng.out', hot + 1, q(signed(c.dev[hot], s.d))), 26, C.text);
        line(tr('eng.stat', q(fixed(c.mean, s.d)), fixed(c.range, s.d)), 22, C.dim);
        line(tr(this._idle() ? 'eng.off' : 'eng.novalue'), 22, this._idle() ? C.amberText : C.dim);
    }
    /** the car says that the engine stands (the demo car's own signals are not its engine's) */
    _idle() { return !this.app.demo() && this.app.car.engineOff === true; }
    _single(cv, s, say) {
        const eng = this.eng, id = eng.id(DME, s.single);
        if (!id) { const u = this.app.units.get(DME); say(tr('eng.nocyl', u.type || u.abbr)); return; }
        const v = eng.value(id), X = P.x + 40, pts = eng.hist.points(id), TX = P.x + 540, TW = P.x + P.w - 27 - TX;
        U.text(cv, nameOf(s.single), X, P.y + 92, 26, C.dim);
        if (v.ok) U.big(cv, X, P.y + 176, fixed(v.n, s.d), unitOf(v.u), { size: 80 }); else U.text(cv, tr(v.word), X, P.y + 170, 40, C.dim);
        [['eng.adapt', s.adapt], ['eng.knocking', s.flag]].forEach((r, i) => {
            const o = eng.valueOf(DME, r[1]), y = P.y + 236 + i * 44;
            U.text(cv, U.cut(cv, tr(r[0]), 26, 270), X, y, 26, C.dim);
            const t = !o.ok ? tr(o.word) : o.text != null ? tr(o.n ? 'eng.yes' : 'eng.no') : signed(o.n, s.d) + ' ' + unitOf(o.u);
            U.text(cv, t, X + 290, y, 26, o.ok ? C.text : C.dim, { bold: o.ok });
        });
        chart.lines(cv, TX, P.y + 66, TW, 226, [{ pts, fill: true }], chart.scale(pts.map((p) => p[1]), 0, s.half), SPAN_MS, { now: tr('eng.now'), numbers: true });
        U.para(cv, tr('eng.retard.note'), X, P.y + 372, 26, C.text, P.w - 80);
    }
}
module.exports = { CylinderView, SIGNALS };
