'use strict';
/**
 * Two sub tabs of 服务功能 that look at the lamps: the ambient lights and the LED channels of the headlights. Views as in
 * page_switch.js; page: the ServicePage, whose dialogs they use.
 */
const { C } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');
const { place } = require('./str_lights');
const { writesOff } = require('./page_settings');
const { WORD, SQUARE, colour } = require('./page_switch');
const { LEFT, RIGHT } = require('./svc_headlamp');

/** lights that sit side by side, drawn far enough from each other to be told apart */
const spread = (v) => (v < 0.12 ? Math.max(0, 0.01 + (v - 0.06) * 3.7) : v > 0.43 && v < 0.47 ? (v < 0.445 ? 0.41 : 0.455) : v);
const side = (v) => (v == null ? v : v > 0.5 ? 1 - spread(1 - v) : spread(v));
const apart = (p) => Object.assign(p, { x: side(p.x), x2: side(p.x2) });
const foot = (cv, hit, D, label, run, o) => { const y = D.y + D.h - 62; U.button(cv, D.x + 27, y, D.w - 54, 52, label, o); if (!o || !o.off) hit(D.x + 27, y, D.w - 54, 52, run); };
/** the box of a test: asks, shows how it goes with a stop button, and how it ended. o: { title, head, lines, warn, svc, start() -> Promise, going() -> lines } */
function testBox(page, o) {
    const app = page.app;
    if (!app.allowed()) { writesOff(app, o.title); return; }
    const go = async (d) => {
        const p = o.start(), run = o.svc.run;
        page._step(d, { heading: o.head, lines: () => (run && run.stopped ? [tr('svc.a.ending')] : o.going(run)), buttons: [{ label: tr('svc.a.stop'), danger: true, off: () => !run || !!run.stopped || !!run.ending, run: () => { o.svc.stop('user'); return false; } }] });
        const r = await p, word = tr('lt.r.' + r.state);
        if (page._open(d)) page._step(d, { heading: o.head, lines: [{ t: word, color: r.state === 'done' ? C.greenText : r.state === 'stopped' ? C.amberText : C.red }].concat(r.lines), buttons: [{ label: tr('close') }] });
        else app.shell.toast(o.title + ' · ' + word, r.state !== 'done' && r.state !== 'stopped');
    };
    const d = page._box(o.title, { heading: o.head, checks: () => o.svc.checks(), lines: o.lines, warn: o.warn || null, onClose: () => o.svc.stop('user'),
        buttons: [{ label: tr('cancel') }, { label: tr('svc.a.start'), primary: true, off: () => !o.svc.may(), run: () => page._safely(d, go(d)) }] });
}

/* ---------- ambient lights ---------- */
class AmbientView {
    constructor(page) { this.page = page; this.app = page.app; }
    /** all, then the lights: those with a fault first */
    get rows() {
        const a = this.app.svc.ambient;
        if (!a.lights || !a.lights.length) return [];
        if (this.of !== a.lights) { this.of = a.lights; this.sorted = a.lights.filter((l) => l.faults.length).concat(a.lights.filter((l) => !l.faults.length)); }
        return [null].concat(this.sorted);
    }
    get n() { return this.rows.length; }
    hint() { return this.n ? 'h.run' : 'h.lt.read'; }
    enter() {}
    leave() { this.app.svc.ambient.stop('leave'); this.app.svc.ambient.leave(); }
    _name(l) { return l ? place(l.loc, this.app.svc.ambient.g11).name : tr('lt.a.all'); }
    _faults(l) { return l.faults.map((f) => tr('lt.a.' + f)).join(', '); }
    _short(l) { return l.faults.length > 2 ? tr('lt.a.many', l.faults.length) : this._faults(l); }
    _read() {
        const a = this.app.svc.ambient, app = this.app, link = app.link;
        if (a.reading) return;
        // a read of some seconds would hold up the request that keeps the flap
        const no = !link || !link.available ? 'link' : link.parked ? 'held' : app.occupied('lights') || app.svc.hold.active ? 'busy' : null;
        if (no) { app.shell.toast(app.why({ why: no }), true); return; }
        a.read().catch((e) => { app.log.error('ambient', e); a.failed = { why: 'transport' }; });
    }
    press(i) {
        const a = this.app.svc.ambient, l = this.rows[i];
        if (!this.n) { this._read(); return; }
        if (!l && !a.together) { this.page._info(tr('lt.t.ambient'), tr('lt.a.all'), tr('lt.a.noall')); return; }
        testBox(this.page, { title: tr('lt.t.ambient'), head: tr('lt.a.head', this._name(l)), lines: [tr('lt.a.ask'), tr('lt.a.ask2')], svc: a, start: () => a.test(l), going: (run) => [{ t: run && run.colour ? tr('lt.a.run', tr('lt.a.' + run.colour)) : tr('svc.a.starting'), color: C.tealDark }] });
    }
    _trouble(w) { return !w ? '—' : w.why === 'format' ? tr('lt.a.format') : this.app.why(w); }
    draw(cv, hit, l, tap) {
        const a = this.app.svc.ambient, rows = this.rows, bad = rows.filter((x) => x && x.faults.length).length;
        U.table(cv, [{ label: tr('lt.a.light'), x: 45, w: 560 }, { label: tr('lt.a.bus'), x: 640, size: 26, color: C.dim }, { label: tr('lt.a.bright'), x: 900, align: 'right', size: 28 }, { label: tr('lt.a.state'), x: 1164, align: 'right', size: 28 }], l, (i, k) => {
            const q = rows[i];
            if (k === 0) return this._name(q);
            if (!q) return k === 3 ? { t: tr('lt.a.test') } : null;
            return k === 1 ? (q.bus + 1) + ' / ' + q.nad : k === 2 ? q.bright + ' %' : q.faults.length ? { t: U.cut(cv, this._short(q), 28, 230), color: C.red } : { t: tr('lt.a.fine'), color: C.greenText };
        }, { hit, onRow: tap });
        const sel = rows[l.sel], D = U.detail(cv, rows.length ? this._name(sel) : tr('lt.t.ambient')), x = D.x + 27, w = D.w - 54;
        if (!rows.length) {
            const say = a.reading ? tr('lt.a.busy') : a.failed ? tr('lt.a.failed', this._trouble(a.failed)) : a.state === 'empty' ? tr('lt.a.empty') : tr('lt.a.none');
            const y = U.para(cv, say, 45, 290, 30, a.failed && !a.reading ? C.amberText : C.text, 1100);
            if (!a.reading) U.para(cv, tr('lt.a.none2'), 45, y + 10, 26, C.dim, 1100, 38);
            U.para(cv, tr('lt.a.hint'), x, D.y + 98, 26, C.dim, w, 38);
            foot(cv, hit, D, tr('lt.a.read'), () => this._read(), { primary: !a.reading, off: a.reading });
            return;
        }
        this._cabin(cv, x, D.y + 66, 186, 296, rows, sel);
        const tx = D.x + 250, tw = D.x + D.w - 27 - tx;
        if (!sel) {
            let y = U.para(cv, tr(bad ? 'lt.a.sum' : 'lt.a.sum0', rows.length - 1, bad), tx, D.y + 96, 28, bad ? C.red : C.greenText, tw, 40, 3);
            if (a.failed) y = U.para(cv, tr('lt.a.old', this._trouble(a.failed)), tx, y + 6, 24, C.amberText, tw, 32, 4);
            if (a.state === 'part') U.para(cv, tr('lt.a.part', this._trouble(a.why)), tx, y + 6, 24, C.amberText, tw, 32, a.failed ? 2 : 4);
            U.button(cv, tx, D.y + D.h - 128, tw, 52, tr(a.reading ? 'lt.a.busy' : 'lt.a.again'), { off: a.reading, size: 26 });
            if (!a.reading) hit(tx, D.y + D.h - 128, tw, 52, () => this._read());
        } else {
            U.square(cv, tx, D.y + 70, sel.faults.length ? 'bad' : 'ok', 26);
            const y = U.para(cv, sel.faults.length ? this._faults(sel) : tr('lt.a.fine'), tx + 38, D.y + 94, 28, sel.faults.length ? C.red : C.greenText, tw - 38, 38, 3);
            (sel.faults.length ? sel.faults.slice(0, 2) : ['fine']).reduce((q, f) => U.para(cv, tr('lt.a.fix' + f), tx, q, 24, C.text, tw, 34, 4) + 8, y + 14);
        }
        foot(cv, hit, D, tr('lt.a.test'), () => this.press(l.sel), { primary: true, off: a.active || a.reading || (!sel && !a.together) });
    }
    /** the cabin from above, front at the top: every light a mark, red with a fault, the chosen one ringed */
    _cabin(cv, x, y, w, h, rows, sel) {
        cv.roundRect(x, y, w, h, 34, '#9AA1A3').roundRect(x + 4, y + 4, w - 8, h - 8, 30, '#E3E6E6');
        cv.fillRect(x + 16, y + 34, w - 32, 4, '#B3B9BA');
        [[0.2, 0.26], [0.58, 0.26], [0.2, 0.56], [0.58, 0.56]].forEach((s) => cv.roundRect(x + s[0] * w, y + s[1] * h, w * 0.22, h * 0.17, 8, '#C6CBCC'));
        const at = (px, py) => [x + 12 + px * (w - 24), y + 8 + py * (h - 16)];
        const mark = (l, on) => {
            const p = apart(place(l.loc, this.app.svc.ambient.g11)), c = l.faults.length ? C.red : on ? C.tealDark : C.teal;
            if (!p.known) return;
            const a = at(p.x, p.y);
            if (p.x2 == null) { if (on) cv.circle(a[0], a[1], 12, C.white).circle(a[0], a[1], 10, c); else cv.circle(a[0], a[1], 5, c); } else { const b = at(p.x2, p.y2); if (on) cv.line(a[0], a[1], b[0], b[1], 15, C.white); cv.line(a[0], a[1], b[0], b[1], on ? 10 : 4, c); }
        };
        [0, 1].forEach((bad) => rows.forEach((l) => { if (l && l !== sel && (l.faults.length > 0) === !!bad) mark(l, false); }));
        if (sel) mark(sel, true);
    }
}

/* ---------- headlights ---------- */
const TYPE = { flm: 'FLM01', fle: 'FLE', flm2: 'FLM02' };
class HeadView {
    constructor(page) { this.page = page; this.app = page.app; }
    get n() { const s = this.app.svc.head; return s.kind ? s.n + 1 : 0; }
    hint() { return this.app.svc.head.state().key === 'ok' ? 'h.run' : null; }
    enter() { const s = this.app.svc.head; this.leave(); s.probe(); this.timer = setInterval(() => s.probe(), 500); }
    leave() { clearInterval(this.timer); this.timer = null; this.app.svc.head.stop('leave'); this.app.svc.head.leave(); }
    _title(i) { return i ? tr('lt.h.n', i) : tr('lt.h.all'); }
    _why() {
        const s = this.app.svc.head.state();
        if (s.key === 'side') return tr('lt.h.side', tr(s.side === LEFT ? 'lt.h.left' : 'lt.h.right'));
        if (s.key === 'refused') return tr('lt.h.refused', this.app.why({ why: 'refused', nrc: s.nrc }));
        return tr({ absent: 'lt.h.absent', manual: 'svc.x.manual', silent: 'svc.x.silent', wait: 'svc.reading', unasked: 'svc.x.unasked' }[s.key] || 'svc.x.link');
    }
    press(i) {
        const s = this.app.svc.head, title = tr('lt.t.head');
        if (s.state().key !== 'ok') { this.page._info(title, title, this._why()); return; }
        const all = []; for (let c = 1; c <= s.n; c++) all.push(c);
        testBox(this.page, { title, head: this._title(i), lines: [tr('lt.h.ask'), tr('lt.h.ask2')], warn: tr('lt.h.warn'), svc: s, start: () => s.test(i ? [i] : all),
            going: (run) => [{ t: run && run.ch ? tr('lt.h.run', run.ch) : tr('lt.h.start'), color: C.tealDark }].concat(run && run.channels.length > 1 ? [tr('lt.h.done', run.done, run.channels.length)] : []) });
    }
    _result(ch) { const v = this.app.svc.head.verdict(ch); return { ok: ['lt.h.ok', C.greenText, 'ok'], none: ['lt.h.none', C.dim, 'wait'], left: ['lt.h.badL', C.red, 'badL'], right: ['lt.h.badR', C.red, 'badR'] }[v] || ['lt.h.untested', C.dim, 'untested']; }
    draw(cv, hit, l, tap) {
        const s = this.app.svc.head, st = s.state(), key = st.key === 'side' ? 'silent' : st.key, live = (a, ch) => { const c = s.now[a] && s.now[a][ch - 1]; return c ? c.cur + ' mA  ' + c.pwm + ' %' : '—'; };
        U.table(cv, [{ label: tr('lt.h.ch'), x: 45, w: 400 }, { label: tr('lt.h.nowL'), x: 690, align: 'right', size: 27 }, { label: tr('lt.h.nowR'), x: 920, align: 'right', size: 27 }, { label: tr('lt.h.result'), x: 1164, align: 'right', size: 28 }], l, (i, k) => {
            if (!i) return k === 0 ? tr('lt.h.all') : null;
            return k === 0 ? tr('lt.h.n', i) : k === 1 ? live(LEFT, i) : k === 2 ? live(RIGHT, i) : { t: tr(this._result(i)[0]), color: this._result(i)[1] };
        }, { hit, onRow: tap, off: () => st.key !== 'ok' });
        const i = l.sel, D = U.detail(cv, this.n ? this._title(i) : tr('lt.t.head')), x = D.x + 27, w = D.w - 54;
        if (!this.n) U.para(cv, this._why(), 45, 288, 30, key === 'wait' ? C.dim : C.amberText, 1100);
        const r = this._result(i), ok = st.key === 'ok', wait = ok && s.rest > 0 && !s.active, mark = ok && i && r[2] !== 'untested';
        U.square(cv, x, D.y + 72, wait && !mark ? 'wait' : mark ? { ok: 'ok', wait: 'wait', none: 'wait' }[r[2]] || 'bad' : SQUARE[key] || 'wait', 26);
        U.text(cv, tr(mark ? r[0] : ok && s.active ? 'svc.a.run' : wait ? 'lt.h.cool' : st.key === 'side' ? (st.side === LEFT ? 'lt.h.left' : 'lt.h.right') : WORD[key]) + (st.key === 'side' ? ' · ' + tr(st.how === 'silent' ? 'svc.a.silent' : 'lt.h.other') : ''), x + 40, D.y + 96, 32, mark ? r[1] : wait ? C.dim : colour(key));
        if (!ok) { if (this.n || st.key !== 'wait') U.para(cv, this._why(), x, D.y + 142, 25, C.dim, w, 35, 7); return; }
        const seen = i && s.seen[i];
        let y = U.para(cv, tr('lt.h.w.' + (i ? (r[2] === 'wait' ? 'none' : r[2]) : 'all')), x, D.y + 142, 25, C.dim, w, 35, 3);
        if (seen && seen[LEFT] && seen[RIGHT]) {
            const say = (f) => tr('lt.h.left') + ' ' + f(seen[LEFT]) + '   ' + tr('lt.h.right') + ' ' + f(seen[RIGHT]);
            U.text(cv, tr('lt.h.read'), x, y + 14, 24, C.dim); U.text(cv, say((c) => c.cur + ' mA'), x + w, y + 14, 24, C.text, { align: 'right' });
        } else {
            if (!i) { let done = 0, bad = 0; for (let c = 1; c <= s.n; c++) { const v = s.verdict(c); if (v) done++; if (v === 'left' || v === 'right') bad++; } if (done) y = U.para(cv, tr('lt.h.sum', done, s.n, bad), x, y + 4, 25, bad ? C.red : C.greenText, w, 35, 1); }
            U.steps(cv, x, D.y + 246, w, ['lt.h.s1', 'lt.h.s2', 'lt.h.s3'].map((q) => tr(q)), 42);
        }
        U.text(cv, TYPE[s.kind], x + w, D.y + 34, 24, C.onDark, { align: 'right' });
        foot(cv, hit, D, wait ? tr('lt.h.rest', Math.ceil(s.rest / 1000)) : tr('svc.a.start'), () => this.press(i), { primary: true, off: s.active || wait, size: wait ? 25 : 30 });
    }
}
module.exports = { AmbientView, HeadView };
