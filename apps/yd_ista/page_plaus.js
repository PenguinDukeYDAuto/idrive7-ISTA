'use strict';
/** The sub tab 合理性检查 of 故障诊断: five pairs of signals that have to agree, watched while this shows. page: the FaultsPage. */
const { C } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');
require('./str_drive');
const { IDS, say } = require('./svc_plaus');
const chart = require('./eng_chart');
const { stamp } = require('./svc_faults');

const SQUARE = { OK: 'ok', ODD: 'bad', LATE: 'warn', 'NO DATA': 'wait' }, COLOUR = { OK: C.greenText, ODD: C.red, LATE: C.amberText, 'NO DATA': C.dim };
const SPAN_MS = 120000;

class PlausView {
    constructor(page) { this.page = page; this.app = page.app; }
    get svc() { return this.app.svc.plaus; }
    list() { return this.page.at('plaus').size(IDS.length); }
    hints() { return [['k.turn', 'h.select'], ['k.press', 'h.pl.clear'], ['k.side', 'h.page'], ['k.up', 'h.tabs']]; }
    enter() { this.svc.start(); }
    leave() { this.svc.stop(); }
    press() {
        const app = this.app;
        app.shell.dialog({ title: tr('pl.tab'), heading: tr('pl.clear.head'), lines: [tr('pl.clear.text')], buttons: [{ label: tr('cancel') }, { label: tr('pl.clear'), danger: true, run: () => { this.svc.clear(); } }] });
    }
    /** what the chart of a check shows: [{ key, pts, color }] */
    _series(id, s) {
        const h = (n) => s.hist[n] || [];
        if (id === 'gear') { const v = h('speed'); let i = 0; return [{ key: 'ratio', color: C.tealDark, pts: h('rpm').map((r) => { while (i < v.length - 1 && v[i + 1][0] <= r[0]) i++; return v[i] && v[i][1] > 15 && Math.abs(v[i][0] - r[0]) < 1500 ? [r[0], r[1] / v[i][1]] : null; }).filter(Boolean) }]; }
        if (id === 'temps') return [{ key: 'coolant', color: C.amber, pts: h('coolant') }, { key: 'oil', color: C.tealDark, pts: h('oil') }];
        if (id === 'gspeed') return [{ key: 'calc', color: C.amber, pts: (s.gPairs || []).map((p) => [p[0], p[2]]) }, { key: 'sent', color: C.tealDark, pts: (s.gPairs || []).map((p) => [p[0], p[1]]) }];
        return id === 'outside' ? [{ key: 'outside', color: C.tealDark, pts: h('outside') }] : [];
    }
    draw(cv, hit, l, tap) {
        const s = this.svc.checks, T = 231;
        U.table(cv, [{ label: tr('pl.check'), x: 45, w: 330 }, { label: tr('pl.now'), x: 390, w: 620, size: 26, color: C.dim }, { label: tr('pl.state'), x: 1164, align: 'right', size: 28 }], l, (i, k) => {
            const c = s.checks[IDS[i]];
            return k === 0 ? tr('pl.c.' + IDS[i]) : k === 1 ? say(c.reason) : { t: tr('pl.' + c.state), color: COLOUR[c.state] };
        }, { hit, onRow: tap });
        const y = T + IDS.length * 57 + 34, ev = s.events.slice(-3).reverse();
        U.text(cv, tr('pl.found'), 45, y, 24, C.tealDark);
        if (!ev.length) U.text(cv, tr('pl.found.none'), 200, y, 24, C.dim);
        ev.forEach((e, i) => U.text(cv, U.cut(cv, stamp(e.t).slice(5) + '   ' + tr('pl.c.' + e.id) + ': ' + say(e.reason), 23, 980), 200, y + i * 32, 23, C.text));
        const id = IDS[l.sel], c = s.checks[id], D = U.detail(cv, tr('pl.c.' + id)), x = D.x + 27, w = D.w - 54;
        U.square(cv, x, D.y + 68, SQUARE[c.state], 26);
        U.text(cv, tr('pl.' + c.state), x + 40, D.y + 92, 32, COLOUR[c.state]);
        const end = U.para(cv, tr(c.state === 'ODD' || c.state === 'LATE' ? 'pl.a.' + id : 'pl.t.' + id), x, D.y + 132, 24, c.state === 'ODD' || c.state === 'LATE' ? C.text : C.dim, w, 33, 3);
        this._chart(cv, id, s, D, Math.max(end, D.y + 200));
        U.para(cv, tr(c.state === 'ODD' || c.state === 'LATE' ? 'pl.note' : 'pl.hint'), x, D.y + D.h - 16, 22, C.dim, w, 28, 1);
    }
    _chart(cv, id, s, D, y) {
        const x = D.x + 27, w = D.w - 54;
        if (id === 'late') {
            s.ages(this.svc.now()).forEach((a, i) => {
                const yy = y + 18 + i * 48, key = { rpm: 'rpm', speed: 'speed', 'forward g': 'g' }[a.name];
                U.text(cv, tr('pl.n.' + key), x, yy + 20, 24);
                U.level(cv, x + 120, yy, w - 250, 24, a.age == null ? null : Math.min(100, a.age / 50), a.age > 2000 && s.checks.late.state === 'LATE' ? C.amber : C.teal);
                U.text(cv, a.age == null ? '—' : tr('pl.sec', (a.age / 1000).toFixed(1)), x + w, yy + 20, 24, C.text, { align: 'right' });
            });
            U.text(cv, tr('pl.l.gap'), x, y + 180, 22, C.dim);
            return;
        }
        const now = this.svc.now(), se = this._series(id, s), vals = [];
        se.forEach((q) => q.pts.forEach((p) => { if (now - p[0] <= SPAN_MS) vals.push(p[1]); }));
        const least = { gear: 20, temps: 10, gspeed: 0.4, outside: 4 }[id], r = chart.span(vals, least) || { lo: 0, hi: least };
        chart.lines(cv, x + 73, y, w - 73, 130, se.map((q) => ({ pts: q.pts, color: q.color, width: 3 })), r, SPAN_MS, { now: tr('eng.now'), numbers: true, gap: id === 'temps' || id === 'outside' ? SPAN_MS : 6000 });
        const all = se.reduce((n, q) => n + 40 + U.width(cv, tr('pl.l.' + q.key), 22), 24 * (se.length - 1));
        let at = x + 73 + (w - 73 - all) / 2;
        se.forEach((q) => { cv.fillRect(at, y + 130 + 16, 30, 4, q.color); at += 64 + U.text(cv, tr('pl.l.' + q.key), at + 40, y + 130 + 26, 22, C.dim); });
    }
}
module.exports = { PlausView };
