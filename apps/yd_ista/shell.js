'use strict';
/**
 * The frame of every page and the way through it: title bar, main tabs, sub tabs, content, hint bar, dialogs, and
 * knob / touch input. Focus is on the content (body), the main tabs, or an open dialog.
 *
 * A page may take a tilt for itself: tilt(sub, 'E' | 'W') -> true.
 * dialog({ title, heading, checks: () => [{ key, ok }], lines: [text | { t, color }] or () => the same, warn, busy: () => bool,
 *          buttons: [{ label, primary, danger, run, off: () => bool }], onClose })  - run() returning false keeps it open.
 */
const { C, L } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');

const TILT = { 1: 'N', 2: 'N', 4: 'E', 5: 'E', 7: 'S', 8: 'S', 10: 'W', 11: 'W' };

class Shell {
    constructor(app) { this.app = app; this.pages = []; this.page = null; this.sub = null; this.subOf = {}; this.focus = 'body'; this.tabAt = 0; this.dlg = null; this.hits = []; this.knob = null; this.note = null; this.live = false; }
    /** id, page, tab() -> { label, state } or null for a page without a main tab */
    add(id, page, tab) { this.pages.push({ id, page, tab: tab || null }); page.id = id; }
    get tabs() { return this.pages.filter((p) => p.tab); }

    /* ---------- where we are ---------- */
    open(id, sub) {
        const p = this.pages.find((x) => x.id === id);
        if (!p) return;
        const subs = p.page.subs(), want = sub || this.subOf[id];
        const next = subs.some((s) => s.id === want) ? want : subs.length ? subs[0].id : null;
        if (this.page === p.page && this.sub === next) { this.focus = 'body'; return; }
        this._leave();
        this.page = p.page; this.sub = next; this.subOf[id] = next; this.focus = 'body';
        this._enter();
    }
    _enter() { if (this.live && this.page && !this.page.shown) { this.page.shown = true; this._safe(() => this.page.enter(this.sub)); } }
    _leave() { if (this.page && this.page.shown) { this.page.shown = false; this._safe(() => this.page.leave()); } }
    /** the app is on screen or not: a hidden one polls nothing and holds nothing */
    show(on) { if (on === this.live) return; this.live = on; this.down = null; this.knob = null; if (on) this._enter(); else { this.closeDialog(); this._leave(); } }
    _safe(fn) { try { const r = fn(); if (r && r.catch) r.catch((e) => this.app.log.error('page', e)); return r; } catch (e) { this.app.log.error('page', e); return undefined; } }
    /** the sub tab beside this one, then the main tab beside it */
    side(d) {
        const all = this.page.subs(), here = all.find((s) => s.id === this.sub), subs = all.filter((s) => !s.under), i = subs.findIndex((s) => s.id === (here && here.under ? here.under : this.sub));
        if (subs[i + d]) { this.open(this.page.id, subs[i + d].id); return; }
        const t = this.tabs, k = t.findIndex((p) => p.id === (this.page.tabId || this.page.id)), n = t[k + d];
        if (!n) return;
        const s = n.page.subs().filter((q) => !q.under);
        this.open(n.id, s.length ? s[d > 0 ? 0 : s.length - 1].id : null);
    }
    toast(text, bad) { this.note = { text, bad, until: Date.now() + 5000 }; }

    /* ---------- dialogs ---------- */
    dialog(d) { this.closeDialog(); d.sel = Math.max(0, (d.buttons || []).findIndex((b) => !b.primary && !b.danger)); this.dlg = d; }
    closeDialog(d) { const x = this.dlg; if (!x || (d && d !== x)) return; this.dlg = null; if (x.onClose) this._safe(x.onClose); }
    _dlgRun(i) {
        const d = this.dlg, b = d && d.buttons && d.buttons[i];
        if (!b || (d.busy && d.busy()) || (b.off && b.off())) return;
        if (!b.run) { this.closeDialog(d); return; }
        const r = this._safe(b.run);
        if (r !== false && this.dlg === d) this.closeDialog(d);
    }

    /* ---------- input ---------- */
    controller(v) {
        const k = Number(v.frontRotaryEncoderOperation), pb = Number(v.frontRotaryEncoderPushButton), df = Number(v.frontRotaryEncoderDeflection), was = this.knob;
        if (pb === 15 && df === 15) return;
        this.knob = { k, pb, df };
        // the first word after the app came up: a turn has nothing to count from, a press may be the one that opened it; a push is meant
        if (!was) { if (TILT[df]) this.tilt(TILT[df]); return; }
        let d = ((k - was.k + 32768) & 0xffff) - 32768;
        if (Math.abs(d) > 64) d = 0;
        const isDown = (x) => x === 1 || x === 2;
        if (d) this.turn(d);
        if (isDown(pb) && !isDown(was.pb)) this.pressed();
        const tilt = TILT[df];
        if (tilt && TILT[was.df] !== tilt) this.tilt(tilt);
    }
    turn(d) {
        if (this.dlg) { const n = (this.dlg.buttons || []).length; if (n) this.dlg.sel = Math.max(0, Math.min(n - 1, this.dlg.sel + d)); return; }
        if (this.focus === 'tabs') { this.tabAt = Math.max(0, Math.min(this.tabs.length - 1, this.tabAt + d)); return; }
        const l = this.page.list(this.sub);
        if (l) l.move(d); else if (this.page.turn) this._safe(() => this.page.turn(this.sub, d));
    }
    pressed() {
        if (this.dlg) { this._dlgRun(this.dlg.sel); return; }
        if (this.focus === 'tabs') { const t = this.tabs[this.tabAt]; if (t) this.open(t.id); this.focus = 'body'; return; }
        const l = this.page.list(this.sub);
        this._safe(() => this.page.press(this.sub, l ? l.sel : 0));
    }
    tilt(t) {
        if (this.dlg) {
            if (t === 'E' || t === 'W') { const n = (this.dlg.buttons || []).length; if (n > 1) this.turn(t === 'E' ? 1 : -1); else if (t === 'W' && !(this.dlg.busy && this.dlg.busy())) this.closeDialog(); }
            return;
        }
        if (t === 'N') { this.focus = 'tabs'; this.tabAt = Math.max(0, this.tabs.findIndex((p) => p.id === (this.page.tabId || this.page.id))); return; }
        if (t === 'S') { this.focus = 'body'; return; }
        if (this.focus === 'tabs') { this.turn(t === 'E' ? 1 : -1); return; }
        if (this.page.tilt && this._safe(() => this.page.tilt(this.sub, t)) === true) return;
        this.side(t === 'E' ? 1 : -1);
    }
    touch(phase, x, y) {
        const at = () => { for (let i = this.hits.length - 1; i >= 0; i--) { const h = this.hits[i]; if (x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h) return h; } return null; };
        if (phase === 1) { const h = at(); this.down = { x, y, y0: y, h, drag: false }; return; }
        const d = this.down;
        if (!d) return;
        if (phase === 2) {
            if (!d.drag && Math.abs(y - d.y0) > 18) { d.drag = true; d.y = y; }
            const l = !this.dlg && this.page.list(this.sub);
            if (d.drag && l && d.y0 > L.sub.y + L.sub.h && d.y0 < L.hint.y) { const n = Math.trunc((d.y - y) / L.table.row); if (n) { l.scroll(n); d.y -= n * L.table.row; } }
            return;
        }
        this.down = null;
        if (d.drag) return;
        const h = at();
        // the same spot as at the start (rects are made anew each frame)
        if (h && d.h && h.x === d.h.x && h.y === d.h.y && h.w === d.h.w) this._safe(h.run);
    }

    /* ---------- drawing ---------- */
    /** the message at the right of the hint bar, while it shows */
    get noting() { return this.note && Date.now() < this.note.until ? this.note : null; }
    draw(cv) {
        this.hits = [];
        const hit = (x, y, w, h, run) => this.hits.push({ x, y, w, h, run });
        cv.clear(C.page);
        this._title(cv, hit); this._tabs(cv, hit);
        const subs = this.page.subs();
        if (subs.length && !subs.some((s) => s.id === this.sub)) this.sub = subs[0].id;
        this._subs(cv, subs, hit);
        U.frame(cv, subs.length ? 0 : L.frame.top0);
        try { this.page.draw(cv, this.sub, hit); } catch (e) { if (!this.page.failed) this.app.log.error('draw', e); this.page.failed = true; U.text(cv, String(e && e.message), 60, 400, 30, C.red); }
        cv.noclip();
        this._hints(cv, hit);
        if (this.dlg) { this.hits = []; this._dialog(cv, hit); }
    }
    _title(cv, hit) {
        const a = this.app;
        cv.fillRect(0, 0, L.W, L.title.h, C.title).fillRect(0, L.title.h, L.W, 3, C.blue);
        const w = U.text(cv, 'ISTA', 28, 48, 44, C.text, { bold: true });
        U.text(cv, tr('subtitle'), 28 + w + 24, 48, 26, '#535353');
        let x = 1896;
        const vin = a.demo() ? 'WBS00000000000000' : a.units.vin;
        if (vin) { x -= U.width(cv, vin, 30, { bold: true }); U.text(cv, vin, x, 43, 30, C.text, { bold: true }); x -= 62; U.text(cv, 'VIN', x, 43, 28, '#5A5A5A'); x -= 28; }
        const s = a.state(), sw = U.width(cv, s.text, 24);
        U.square(cv, x - sw - 32, 23, s.state); U.text(cv, s.text, x - sw, 43, 24, C.text); x -= sw + 56;
        if (a.demo()) { const t = tr('state.demo'), tw = U.width(cv, t, 24); cv.fillRect(x - tw - 28, 15, tw + 28, 38, C.amber); U.text(cv, t, x - tw - 14, 43, 24, C.white); }
    }
    _tabs(cv, hit) {
        const T = L.tabs, t = this.tabs, w = L.W / t.length, cur = this.page.tabId || this.page.id;
        cv.fillRect(0, T.y, L.W, T.h, C.bar);
        t.forEach((p, i) => {
            const x = i * w, sel = p.id === cur, o = p.tab();
            if (sel) cv.fillRect(x, T.y, i < t.length - 1 ? w - 2 : w, T.h, C.teal);
            if (i) cv.fillRect(x - 2, T.y, 2, T.h, '#A8A8A8');
            U.text(cv, U.cut(cv, o.label, U.CJK.test(o.label) ? 30 : 34, w - (o.state ? 84 : 40), { bold: true }), x + 28, T.y + 43, U.CJK.test(o.label) ? 30 : 34, C.white, { bold: true });
            if (o.state) U.square(cv, x + w - 47, T.y + 20, o.state);
            if (this.focus === 'tabs' && i === this.tabAt) { cv.strokeRoundRect(x + 3, T.y + 3, w - 8, T.h - 6, 0, 4, C.white); }
            hit(x, T.y, w, T.h, () => { this.focus = 'body'; this.open(p.id); });
        });
    }
    /** (one with under is a page inside another: no tab of its own, that one's is lit) */
    _subs(cv, all, hit) {
        const here = all.find((s) => s.id === this.sub), lit = here && here.under ? here.under : this.sub, subs = all.filter((s) => !s.under);
        const S = L.sub, many = subs.length > 5, pitch = many ? Math.min(240, Math.floor((L.W - 24) / subs.length)) : S.pitch, w = many ? pitch - 4 : S.w;
        subs.forEach((s, i) => {
            const x = S.x + i * pitch, sel = s.id === lit;
            U.slant(cv, x, S.y, w, S.h, sel ? C.teal : C.hint);
            const size = many ? 26 : 30;
            U.text(cv, U.cut(cv, s.label, size, w - 50, { bold: true }), x + (many ? 18 : 27), S.y + 33, size, sel ? C.white : C.text, { bold: true });
            hit(x, S.y - 4, pitch, S.h + 4, () => { this.focus = 'body'; this.open(this.page.id, s.id); });
        });
    }
    /** what works while a dialog is open: its buttons, a press named after the chosen one */
    _dlgHints(d) {
        const b = d.buttons || [], q = b[d.sel];
        if (d.busy && d.busy()) return [];
        return (b.length > 1 ? [['k.turn', 'h.select']] : []).concat(q && !(q.off && q.off()) ? [['k.press', q.label]] : []);
    }
    _hints(cv, hit) {
        const H = L.hint;
        let x = 12;
        const list = this.dlg ? this._dlgHints(this.dlg) : this.focus === 'tabs' ? [['k.turn', 'h.select'], ['k.press', 'h.open']] : this.page.hints(this.sub);
        list.concat([['k.back', 'h.leave']]).forEach((h) => {
            const k = tr(h[0]), v = tr(h[1]), kw = U.width(cv, k, 28, { bold: true }), vw = U.width(cv, v, 28), w = kw + vw + 58;
            cv.fillRect(x, H.y, w, H.h, C.hint);
            U.text(cv, k, x + 20, H.y + 34, 28, C.tealDark, { bold: true });
            U.text(cv, v, x + 38 + kw, H.y + 34, 28);
            if (h[0] === 'k.back') hit(x, H.y - 6, w, H.h + 14, () => this.app.quit());
            x += w + 6;
        });
        const l = this.page.list(this.sub), c = l ? l.counter : '';
        if (c) U.text(cv, c, 1896, H.y + 34, 32, C.text, { align: 'right', bold: true });
        const n = this.noting;
        if (n) {
            const right = 1896 - (c ? 150 : 0), w = Math.min(right - x - 20, U.width(cv, n.text, 26) + 44);
            if (w > 120) { cv.fillRect(right - w, H.y, w, H.h, n.bad ? C.red : C.tealDark); U.text(cv, U.cut(cv, n.text, 26, w - 30), right - w + 20, H.y + 33, 26, C.white); }
        }
    }
    _dialog(cv, hit) {
        const d = this.dlg, D = L.dialog, x = D.x, y = D.y, busy = d.busy && d.busy();
        cv.fillRect(x + 8, y + 8, D.w, D.h, '#00000038').fillRect(x, y, D.w, D.h, '#4A4A4A').fillRect(x + 1, y + 1, D.w - 2, D.h - 2, '#EFF0F1').fillRect(x + 1, y + 1, D.w - 2, 54, '#C0C5CE');
        U.text(cv, d.title, x + 27, y + 38, 30);
        let by = y + 108;
        if (d.heading) { U.text(cv, U.cut(cv, typeof d.heading === 'function' ? d.heading() : d.heading, 40, D.w - 54), x + 27, by, 40); by += 48; }
        const checks = d.checks ? d.checks() : [], lack = checks.some((c) => c.ok === null);
        // with a condition not known it cannot start: why, in place of what to mind when it does
        const lines = (typeof d.lines === 'function' ? d.lines() : d.lines || []).map((l) => (typeof l === 'object' ? l : { t: l })).concat(lack || d.warn ? [{ t: lack ? tr('chk.unknown') : d.warn, color: lack ? C.amberText : C.red }] : []);
        // closer together when they would reach the buttons
        const rows = Math.ceil(checks.length / 3), count = lines.reduce((n, l) => n + U.wrap(cv, l.t, 26, D.w - 54).length, 0), tight = by + (rows ? rows * 40 + 12 : 0) + (count - 1) * 37 > y + D.h - 96, ch = tight ? 34 : 40;
        checks.forEach((c, i) => {
            const cx = x + 27 + (i % 3) * 297, cy = by + Math.floor(i / 3) * ch;
            U.square(cv, cx, cy - 20, c.ok === true ? 'ok' : c.ok === false ? 'bad' : 'warn');
            U.text(cv, U.cut(cv, tr(c.key), 25, 250), cx + 32, cy, 25);
        });
        if (rows) by += rows * ch + (tight ? 6 : 12);
        lines.forEach((l) => { by = U.para(cv, l.t, x + 27, by, 26, l.color || C.text, D.w - 54, tight ? 33 : 37); });
        if (busy) return;
        const b = d.buttons || [], bw = b.length > 2 ? 270 : 285, y1 = y + D.h - 81;
        b.forEach((q, i) => {
            const bx = b.length === 1 ? x + D.w - 27 - bw : x + 27 + i * ((D.w - 54 - bw) / (b.length - 1));
            U.button(cv, bx, y1, bw, 62, q.label, { primary: q.primary, danger: q.danger, off: q.off && q.off(), focus: i === d.sel });
            hit(bx, y1, bw, 62, () => { d.sel = i; this._dlgRun(i); });
        });
    }
}
module.exports = { Shell };
