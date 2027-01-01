'use strict';
/** The sub tab 路试 of 工程功能: what a test drive gave, beside what it gave before the repair. A view as the page's others. */
const { C } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');
require('./str_drive');
const { KINDS } = require('./svc_road');
const { stamp } = require('./svc_faults');
const { niceSpan } = require('./eng_chart');

const WARM_C = 80, HOT_C = 130;
const isNum = (v) => typeof v === 'number' && isFinite(v);

class RoadView {
    constructor(app) { this.app = app; }
    get id() { return 'road'; }
    label() { return tr('rd.tab'); }
    get count() { return KINDS.length; }
    hints() { return [['k.turn', 'h.select'], ['k.press', 'rd.menu'], ['k.side', 'h.page'], ['k.up', 'h.tabs']]; }
    get svc() { return this.app.svc.road; }
    enter() { this.svc.start(); }
    leave() { this.svc.stop(); }
    tick() {}
    press() {
        const app = this.app, r = this.svc, none = () => !r.any;
        app.shell.dialog({ title: tr('rd.tab'), heading: tr('rd.menu.head'), lines: [tr('rd.menu.t1'), tr('rd.menu.t2')],
            buttons: [{ label: tr('close') }, { label: tr('rd.setbase'), primary: true, off: () => !r.canBase, run: () => { r.setBase(); app.shell.toast(tr('rd.based')); } }, { label: tr('rd.clear'), danger: true, off: none, run: () => { r.clear(); app.shell.toast(tr('rd.cleared')); } }] });
    }
    _val(k, r) { return r ? r.v.toFixed(k.d) + ' ' + k.unit : '—'; }
    /** the best since the reference against it: better is green, worse red, within the spread of such a measurement neither */
    _diff(k) {
        const q = this.svc.change(k);
        if (!q) return null;
        const d = q.d, good = k.less ? d < 0 : d > 0;
        return { t: (d > 0 ? '+' : d < 0 ? '-' : '') + Math.abs(d).toFixed(k.d) + ' ' + k.unit, color: q.same || q.why ? C.dim : good ? C.greenText : C.red };
    }
    _state(k) {
        const s = this.svc.state, run = [tr('rd.s.run'), 'ok'];
        if (k.id[0] === 'a') return s.accel === 'run' ? run : s.accel === 'ready' ? [tr('rd.s.ready'), 'ok'] : [tr('rd.s.wait'), 'wait'];
        if (k.id[0] === 'r') return s.roll === 'run' ? run : [tr('rd.s.roll'), 'wait'];
        if (k.id === 'b100') return s.brake === 'run' ? run : s.brake === 'ready' ? [tr('rd.s.brake'), 'ok'] : [tr('rd.s.arm'), 'wait'];
        return s.pull === 'run' ? run : s.pull === 'short' ? [tr('rd.s.short'), 'warn'] : [tr('rd.s.pull'), 'wait'];
    }
    draw(cv, hit, l, tap) {
        const r = this.svc, d = r.d;
        U.table(cv, [{ label: tr('rd.item'), x: 45, w: 400 }, { label: tr('rd.last'), x: 600, align: 'right', bold: true }, { label: tr('rd.best'), x: 780, align: 'right', size: 28 }, { label: tr('rd.base'), x: 960, align: 'right', size: 28 }, { label: tr('rd.diff'), x: 1164, align: 'right', size: 28 }], l, (i, c) => {
            const k = KINDS[i], s = r.of(k.id);
            return c === 0 ? tr('rd.k.' + k.id) : c === 1 ? this._val(k, s.last) : c === 2 ? this._val(k, s.best) : c === 3 ? this._val(k, s.base) : this._diff(k);
        }, { hit, onRow: tap });
        const k = KINDS[l.sel], ch = r.change(k), note = k.id === 'power' || k.id === 'torque' || !!(ch && ch.why), s = r.of(k.id), st = this._state(k), D = U.detail(cv, tr('rd.k.' + k.id)), x = D.x + 27, w = D.w - 54;
        U.square(cv, x, D.y + 64, st[1], 26);
        U.text(cv, U.cut(cv, st[0], 27, w - 40), x + 40, D.y + 87, 27, st[1] === 'ok' ? C.greenText : st[1] === 'warn' ? C.amberText : C.dim);
        U.text(cv, tr('rd.live', isNum(d.speed) ? Math.round(d.speed) : '—') + (isNum(d.gLong) ? '   ' + d.gLong.toFixed(2).replace(/^-(0\.00)$/, '$1') + ' g' : ''), x, D.y + 126, 25);
        if (isNum(d.oil)) U.text(cv, tr('rd.oil', Math.round(d.oil)), x + w, D.y + 126, 25, d.oil < WARM_C || d.oil > HOT_C ? C.amberText : C.text, { align: 'right' });
        const say = isNum(d.oil) && d.oil < WARM_C ? tr('rd.cold') : isNum(d.oil) && d.oil > HOT_C ? tr('rd.hot') : tr('rd.safe');
        U.text(cv, U.cut(cv, say, 23, w), x, D.y + 160, 23, say === tr('rd.safe') ? C.dim : C.amberText);
        if (!s.last) U.text(cv, tr('rd.none'), x, D.y + 230, 30, C.dim);
        else {
            const n = U.text(cv, s.last.v.toFixed(k.d), x, D.y + 222, 54, C.text, { font: 'num' });
            U.text(cv, k.unit, x + n + 12, D.y + 222, 28, C.tealDark, { bold: true });
            U.text(cv, tr('rd.at', stamp(s.last.at).slice(5)) + (s.last.pct !== null && Math.abs(s.last.pct) >= 1 ? ' · ' + tr('rd.slope', s.last.pct) : s.last.oil == null ? '' : ' · ' + tr('rd.oil', s.last.oil)), x + w, D.y + 222, 22, C.dim, { align: 'right' });
            this._curve(cv, x + 60, D.y + 240, w - 60, note ? 68 : 88, k, s);
        }
        const foot = D.y + D.h - 62;
        if (note) U.text(cv, U.cut(cv, ch && ch.why ? tr('rd.why.' + ch.why) : tr('rd.est', (s.last && s.last.kg) || this.app.settings.get('roadWeight')), 22, w), x, foot - 12 + (s.last ? 0 : -60), 22, C.dim);
        U.button(cv, x, foot, w, 52, tr('rd.menu'));
        hit(x, foot, w, 52, () => this.press());
    }
    /** the last run over the one before the repair: speed over time or distance, power or torque over rpm */
    _curve(cv, x, y, w, h, k, s) {
        const both = [s.base && s.base !== s.last && s.base.at !== s.last.at ? [s.base.x, C.amber, 2] : null, [s.last.x, C.tealDark, 3]].filter(Boolean), all = both.reduce((a, b) => a.concat(b[0]), []);
        if (all.length < 2) return;
        const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), rev = k.id === 'power' || k.id === 'torque', x0 = rev ? Math.floor(Math.min.apply(null, xs) / 500) * 500 : 0, x1 = Math.max.apply(null, xs), top = niceSpan(Math.max.apply(null, ys)), low = k.id[0] === 'r' ? Number(k.id.slice(1)) : 0;
        const px = (v) => x + (v - x0) / (x1 - x0 || 1) * w, py = (v) => y + h - (Math.max(low, v) - low) / (top - low || 1) * h;
        cv.fillRect(x, y, w, h, '#F6F7F7');
        for (let i = 0; i <= 2; i++) { const gy = y + h * i / 2 - (i === 2 ? 1 : 0); cv.fillRect(x, gy, w, 1, '#CDD2D1'); U.text(cv, String(Math.round(top - (top - low) * i / 2)), x - 10, gy + 8, 22, C.dim, { align: 'right' }); }
        both.forEach((b) => { if (b[0].length > 1) cv.polyline(b[0].map((p) => [px(p[0]), py(p[1])]), b[2], b[1]); });
        const unit = rev ? ' rpm' : k.id === 'b100' ? ' m' : ' s';
        if (both.length > 1) { cv.fillRect(x + 90, y + h + 14, 26, 4, C.tealDark); const n = U.text(cv, tr('rd.l.last'), x + 124, y + h + 24, 22, C.dim); cv.fillRect(x + 148 + n, y + h + 14, 26, 4, C.amber); U.text(cv, tr('rd.l.base'), x + 182 + n, y + h + 24, 22, C.dim); }
        U.text(cv, String(Math.round(x0)), x, y + h + 24, 22, C.dim); U.text(cv, (rev ? String(Math.round(x1)) : x1.toFixed(1)) + unit, x + w, y + h + 24, 22, C.dim, { align: 'right' });
    }
}
module.exports = { RoadView };
