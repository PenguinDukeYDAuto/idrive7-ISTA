'use strict';
/**
 * Two sub tabs of 服务功能 that switch something for longer: the exhaust flap held open or shut, and xDrive off / on. Each a
 * view { n, enter(), leave(), press(i), draw(cv, hit, list, tap) }; page: the ServicePage, whose dialogs they use.
 */
const { C } = require('./theme');
const U = require('./ui');
const S = require('./strings');
const { tr } = S;
require('./str_switch');
const { writesOff } = require('./page_settings');

const WORD = { ok: 'svc.a.ok', wait: 'svc.a.wait', closed: 'svc.a.closed', v8: 'svc.a.closed', manual: 'svc.a.closed', absent: 'svc.a.absent', refused: 'svc.a.refused', silent: 'svc.a.silent', link: 'state.offline', held: 'state.parked', unasked: 'svc.unasked' };
const SQUARE = { ok: 'ok', refused: 'bad', closed: 'warn', v8: 'warn', manual: 'warn', silent: 'warn', unasked: 'warn' };
const colour = (k) => (k === 'ok' ? C.greenText : k === 'refused' ? C.red : k === 'wait' || k === 'absent' ? C.dim : C.amberText);
const B = { x: 21, y: 426, w: 1179, h: 204, head: 39 };

/** under the table: what is now, four values side by side, and a line below; v: [label, text, colour, unit] */
function now(cv, v, line, bad) {
    cv.fillRect(B.x, B.y, B.w, B.h, C.panel).fillRect(B.x, B.y, B.w, B.head, C.head);
    U.text(cv, tr('sw.now'), B.x + 24, B.y + 28, 24, C.onDark);
    const w = B.w / v.length;
    v.forEach((q, i) => {
        const x = B.x + 24 + i * w, room = w - 36;
        if (i) cv.fillRect(Math.round(B.x + i * w), B.y + 54, 2, 84, C.foot);
        U.text(cv, q[0], x, B.y + 76, 24, C.dim);
        const size = U.width(cv, q[1], 36, { bold: true }) + (q[3] ? 50 : 0) > room ? 27 : 36, n = U.text(cv, U.cut(cv, q[1], size, room, { bold: true }), x, B.y + 122, size, q[2] || C.text, { bold: true });
        if (q[3]) U.text(cv, q[3], x + n + 10, B.y + 122, 24, C.dim);
    });
    cv.fillRect(B.x + 24, B.y + 150, B.w - 48, 1, C.foot);
    if (line) U.text(cv, U.cut(cv, line, 25, B.w - 48), B.x + 24, B.y + 184, 25, bad ? C.amberText : C.dim);
}
/** the detail panel: state, text, steps, button; go: null without a button */
function panel(cv, hit, title, key, about, steps, go) {
    const D = U.detail(cv, title), x = D.x + 27, w = D.w - 54;
    U.square(cv, x, D.y + 72, SQUARE[key] || 'wait', 26);
    U.text(cv, tr(WORD[key]), x + 40, D.y + 96, 32, colour(key));
    U.para(cv, about, x, D.y + 142, 25, C.dim, w, 35, go ? 3 : 7);
    if (!go) return;
    U.steps(cv, x, D.y + 246, w, steps, 42);
    U.button(cv, x, D.y + D.h - 62, w, 52, go.label, { primary: true, off: go.off });
    hit(x, D.y + D.h - 62, w, 52, go.run);
}

/** the same without its heading, where the table above takes five rows */
function low(cv, v, line, bad) {
    const y = 524, h = 106, w = B.w / v.length;
    cv.fillRect(B.x, y, B.w, h, C.panel);
    v.forEach((q, i) => {
        const x = B.x + 24 + i * w, room = w - 36;
        if (i) cv.fillRect(Math.round(B.x + i * w), y + 10, 2, 52, C.foot);
        U.text(cv, q[0], x, y + 25, 22, C.dim);
        const size = U.width(cv, q[1], 30, { bold: true }) + (q[3] ? 44 : 0) > room ? 24 : 30, n = U.text(cv, U.cut(cv, q[1], size, room, { bold: true }), x, y + 61, size, q[2] || C.text, { bold: true });
        if (q[3]) U.text(cv, q[3], x + n + 8, y + 61, 22, C.dim);
    });
    cv.fillRect(B.x + 24, y + 70, B.w - 48, 1, C.foot);
    if (line) U.text(cv, U.cut(cv, line, 23, B.w - 48), B.x + 24, y + 95, 23, bad ? C.amberText : C.dim);
}

const AUTO = ['drive', 'start'];
class FlapView {
    constructor(page) { this.page = page; this.app = page.app; this.rows = ['oem', 'open', 'close'].concat(AUTO); }
    get n() { return this.rows.length; }
    enter() { const s = this.app.svc; this.leave(); s.act.probe(); this.timer = setInterval(() => { s.act.probe(); s.hold.read(); }, 500); }
    leave() { clearInterval(this.timer); this.timer = null; this.app.svc.hold.leave(); this.app.svc.act.leave(); }
    _about(k, key) {
        const act = this.app.svc.act;
        if (key === 'v8') return tr('sw.f.v8');
        return key === 'ok' || (k === 'oem' && key !== 'absent') ? tr('sw.f.' + k + '.t') : act.why('flap', this.app.svc.hold.state());
    }
    press(i) {
        const app = this.app, page = this.page, hold = app.svc.hold, k = this.rows[i], key = hold.state().key, title = tr('sw.t.flap');
        if (AUTO.indexOf(k) >= 0) { this._auto(k, key, title); return; }
        if (k === 'oem') { const was = app.svc.auto.byHand(); if (hold.mode) hold.end('user').then(() => { if (hold.said && !hold.mode) app.shell.toast(hold.said.text, hold.said.bad); }); else app.shell.toast(tr(was ? 'sw.a.off' : 'sw.f.idle')); return; }
        if (hold.mode === k) { const was = app.svc.auto.byHand(); app.shell.toast(tr('state.flap' + (k === 'open' ? 'Open' : 'Close')) + (was ? ' · ' + tr('sw.a.off') : '')); return; }
        if (key !== 'ok') { page._info(title, tr('sw.f.' + k), this._about(k, key)); return; }
        if (!app.allowed()) { writesOff(app, title); return; }
        const go = async (d) => {
            page._step(d, { heading: tr('sw.f.' + k), lines: [tr('svc.a.starting')], wait: true });
            app.svc.auto.byHand();
            const r = await hold.start(k);
            if (!page._open(d)) { if (r && !r.ok) app.shell.toast(tr('sw.f.fail') + ' · ' + r.text, true); return; }
            if (r && r.ok) { app.shell.closeDialog(); app.shell.toast(tr('sw.f.done.' + k)); return; }
            page._step(d, { heading: tr('sw.f.' + k), lines: [{ t: tr('sw.f.fail'), color: C.red }, r ? r.text : tr('svc.a.endStop')], buttons: [{ label: tr('close') }] });
        };
        const d = page._box(title, { heading: tr('sw.f.head.' + k), checks: () => hold.checks(k), lines: [tr('sw.f.' + k + '.t')], warn: tr('sw.f.warn'),
            buttons: [{ label: tr('cancel') }, { label: tr('sw.go'), primary: true, off: () => !hold.may(k), run: () => page._safely(d, go(d)) }] });
    }
    /** the flap by itself: on after one has read what it does, off at once */
    _auto(k, key, title) {
        const app = this.app, auto = app.svc.auto, page = this.page;
        if (auto.mode === k) { auto.set('off'); app.shell.toast(tr('sw.a.off')); return; }
        if (key !== 'ok') { page._info(title, tr('sw.f.' + k), this._about(k, key)); return; }
        if (!app.allowed()) { writesOff(app, title); return; }
        page._box(title, { heading: tr('sw.f.head.' + k), lines: [tr('sw.a.' + k + '.1'), tr('sw.a.2')], warn: tr('sw.f.warn'), buttons: [{ label: tr('cancel') }, { label: tr('sw.a.on'), primary: true, run: () => { auto.set(k); app.shell.toast(tr('sw.a.done')); } }] });
    }
    _word(k) {
        const h = this.app.svc.hold;
        if (AUTO.indexOf(k) >= 0) return this.app.svc.auto.mode === k ? (this.app.allowed() ? 'sw.a.is' : 'sw.a.idle') : null;
        if (k === 'oem') return h.phase === 'idle' && !h.mode ? 'sw.current' : null;
        return h.mode !== k ? null : h.phase === 'pause' ? 'sw.paused' : h.sure ? 'sw.on' : 'sw.send';
    }
    draw(cv, hit, l, tap) {
        const auto = this.app.svc.auto, h = this.app.svc.hold, key = h.state().key, k = this.rows[l.sel], n = h.pct, rpm = this.app.car.get('rpm');
        U.table(cv, [{ label: tr('sw.item'), x: 45, w: 560 }, { label: tr('sw.cmd'), x: 640, w: 330, size: 24, color: C.dim }, { label: tr('svc.a.state'), x: 1164, align: 'right', size: 28, color: C.greenText }], l,
            (i, c) => (c === 0 ? tr('sw.f.' + this.rows[i]) : c === 1 ? ['2F 60FD 00', '2F 60FD 03 03E8', '2F 60FD 03 2328', auto.driveName ? tr('sw.a.now', S.table['sw.m.' + auto.driveName] ? tr('sw.m.' + auto.driveName) : auto.driveName) : tr('sw.a.nomode'), tr('sw.a.once')][i] : this._word(this.rows[i]) && tr(this._word(this.rows[i]))), { hit, onRow: tap, off: (i) => i > 0 && key !== 'ok' });
        const by = h.phase === 'end' ? 'end' : !h.mode ? 'car' : h.phase === 'pause' ? 'pause' : h.sure ? h.mode : null;
        low(cv, [[tr('sw.f.by'), by ? tr('sw.f.by.' + by) : tr('sw.send'), h.mode ? C.tealDark : C.text],
            [tr('sw.f.pct'), n == null ? (h.pcts.length > 1 ? h.pcts.map((q) => (q === null ? '—' : q)).join(' / ') + ' %' : '—') : (h.pcts.length > 1 ? h.pcts.join(' / ') : n) + ' %' + (n <= 20 ? ' ' + tr('svc.a.open') : n >= 80 ? ' ' + tr('svc.a.shut') : '')],
            [tr('sw.f.rpm'), rpm == null ? '—' : String(Math.round(rpm)), C.text, rpm == null ? null : 'rpm'],
            [tr('sw.f.next'), h.phase === 'hold' ? String(Math.max(0, Math.ceil((h.next - Date.now()) / 1000))) : '—', C.text, h.phase === 'hold' ? 's' : null]],
        h.said ? h.said.text : h.mode ? tr('sw.f.' + h.mode + '.t') : tr('sw.f.idle'), h.said && h.said.bad);
        const own = AUTO.indexOf(k) >= 0, is = auto.mode === k, can = own || (k === 'oem' ? !!h.mode || auto.mode === 'drive' : key === 'ok' && h.mode !== k);
        panel(cv, hit, tr('sw.f.' + k), key, this._about(k, key), (k === 'drive' ? ['sw.a.d1', 'sw.a.d2', 'sw.a.d3'] : k === 'start' ? ['sw.a.s1', 'sw.a.s2', 'sw.a.s3'] : [h.twin ? 'sw.f.s1v' : 'sw.f.s1', auto.mode === 'off' ? 'sw.f.s2' : 'sw.f.s2a', 'sw.f.s3']).map((q) => tr(q)), key === 'ok' ? { label: own ? tr(is ? 'sw.a.stop' : 'sw.a.on') : tr('sw.f.' + k), off: !can, run: () => this.press(l.sel) } : null);
    }
}

class DriveView {
    constructor(page) { this.page = page; this.app = page.app; this.rows = ['off', 'on']; }
    get n() { return this.rows.length; }
    enter() { const x = this.app.svc.xdrive; this.leave(); x.probe(); this.timer = setInterval(() => x.probe(), 500); }
    leave() { clearInterval(this.timer); this.timer = null; this.app.svc.xdrive.leave(); }
    _about(k) {
        const x = this.app.svc.xdrive, s = x.state();
        if (s.key === 'ok') return tr(k === 'on' && !x.canOn ? 'sw.x.on.no' : 'sw.x.' + k + '.t');
        if (s.key === 'refused') return tr('sw.x.refused', this.app.why({ why: 'refused', nrc: s.nrc }));
        return tr({ absent: 'sw.x.absent', closed: 'sw.x.closed', manual: 'sw.x.manual', silent: x.found ? 'sw.x.silentT' : 'sw.x.noDsc', wait: 'sw.x.wait', unasked: 'svc.x.unasked' }[s.key] || 'svc.x.link');
    }
    press(i) {
        const app = this.app, page = this.page, x = app.svc.xdrive, k = this.rows[i], title = tr('sw.t.drive');
        if (x.state().key !== 'ok' || (k === 'on' && !x.canOn)) { page._info(title, tr('sw.x.' + k), this._about(k)); return; }
        if (!app.allowed()) { writesOff(app, title); return; }
        const go = async (d) => {
            page._step(d, { heading: tr('sw.x.' + k), lines: [tr('sw.x.run')], wait: true });
            const r = await x.run(k), word = tr('sw.x.' + r.state);
            if (!page._open(d)) { app.shell.toast(tr('sw.t.drive') + ' · ' + word, r.state !== 'confirmed'); return; }
            page._step(d, { heading: tr('sw.x.' + k), lines: [{ t: word, color: r.state === 'confirmed' ? C.greenText : r.state === 'failed' ? C.red : C.amberText }, r.text], buttons: [{ label: tr('close') }] });
        };
        const d = page._box(title, { heading: tr('sw.x.head.' + k), checks: () => x.checks(), lines: [x.path && !x.path.proven ? tr('sw.x.unproven') : k === 'off' ? tr('sw.x.l1') : null, tr('sw.x.brake')].filter(Boolean), warn: k === 'off' ? tr('sw.x.warn') : null,
            buttons: [{ label: tr('cancel') }, { label: tr('sw.stays'), primary: true, off: () => !x.may(k), run: () => page._safely(d, go(d)) }] });
    }
    draw(cv, hit, l, tap) {
        const x = this.app.svc.xdrive, s = x.state(), m = x.mode(), t = x.now, k = this.rows[l.sel], u = this.app.units, type = (a) => { const q = u.get(a); return (q && (q.type || q.index)) || '—'; };
        const is = { off: m === 'rwd', on: m === 'awd' }, nm = (n) => (n == null ? '—' : String(Math.round(n)));
        U.table(cv, [{ label: tr('sw.item'), x: 45, w: 560 }, { label: tr('sw.cmd'), x: 640, size: 24, color: C.dim }, { label: tr('svc.a.state'), x: 1164, align: 'right', size: 28 }], l,
            (i, c) => (c === 0 ? tr('sw.x.' + this.rows[i]) : c === 1 ? (x.path && x.path.write === 'xdriveVip' ? ['2E DB2F 00', '—'] : ['2E DBE1 00', x.canOn ? '2E DBE1 01' : '—'])[i]
                : is[this.rows[i]] ? { t: tr('sw.current'), color: C.greenText } : i === 1 && s.key === 'ok' && !x.canOn ? { t: tr('svc.off'), color: C.amberText } : null), { hit, onRow: tap, off: (i) => s.key !== 'ok' || (i === 1 && !x.canOn) });
        now(cv, [[tr('sw.x.mode'), tr('sw.x.m.' + m), m === 'awd' ? C.greenText : m === 'unknown' ? C.dim : C.amberText], [tr('sw.x.is'), nm(t && t.is), C.text, t ? 'Nm' : null], [tr('sw.x.want'), nm(t && t.want), C.text, t ? 'Nm' : null], [tr('sw.x.type'), type(0x29) + ' / ' + type(0x19)]],
            m === 'rwd' ? tr('sw.x.isOff') : tr('sw.x.by'), m === 'rwd');
        const ready = s.key === 'ok' && (k === 'off' || x.canOn), late = x.path && x.path.type === '0F2850';
        panel(cv, hit, tr('sw.x.' + k), s.key === 'ok' && !ready ? 'closed' : s.key, this._about(k), ['sw.x.s1', late ? 'sw.x.s2run' : 'sw.x.s2', 'sw.x.s3'].map((q) => tr(q)), ready ? { label: tr('sw.x.' + k), off: x.running || is[k], run: () => this.press(l.sel) } : null);
    }
}
module.exports = { FlapView, DriveView, WORD, SQUARE, colour };
