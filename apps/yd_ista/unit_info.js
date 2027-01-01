'use strict';
/** Two sub pages every control unit has: what it says of itself (UDS 22 F1xx), and its part of the fault memory. */
const { C } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');
const N = require('./str_unit');
const { View, facts, foot, notice, trouble, tone } = require('./unit_view');

const SESSION = 'F186', SESSION_MS = 4000;       // the only entry that can change while the page is shown
const two = (n) => (n + 256).toString(16).slice(1).toUpperCase();

/** a manufacturing date as the units give it, BCD year month day; null when the bytes are no date */
function date(raw) {
    const b = raw.map((x) => (x >> 4 < 10 && (x & 15) < 10 ? (x >> 4) * 10 + (x & 15) : -1)), y = b.length === 4 ? b[0] * 100 + b[1] : b.length === 3 ? 2000 + b[0] : 0;
    const m = b[b.length - 2], d = b[b.length - 1];
    return b.every((n) => n >= 0) && y >= 1990 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d : null;
}

class IdentView extends View {
    constructor(page) { super(page); this.rows = []; }
    pressHint() { const r = this.rows[this.lst.sel]; return r && r.id ? 'u.h.read' : null; }
    start() { if (this.app.link) this.app.link.wake(this.addr); this.refresh(); this.tick(); }
    stop() { this.poll([]); if (this.app.link) this.app.link.drop('values'); }
    forget() { this.poll([]); }
    refresh() {
        const u = this.app.units.any(this.addr);
        this.rows = [{ label: 'u.i.unit', value: () => u.abbr + ' · ' + u.name }, { label: 'u.i.type', value: () => u.type || tr('u.i.typeless') }, { label: 'u.i.addr', value: () => u.hex }]
            .concat(this.app.values.list(this.addr, true).filter((v) => v.group === 'Identification').map((v) => ({ id: v.id, key: v.source, name: v.name })));
        this.lst.size(this.rows.length);
    }
    tick() {
        const now = Date.now();
        this.poll(this.rows.slice(this.lst.top, this.lst.top + this.lst.rows).filter((r) => {
            if (!r.id) return false;
            const v = this.app.values.get(r.id);
            // (one refused as missing is asked again too, by values.js after its pause: the refusal may have been another app's)
            return v.state !== 'ok' || (r.key === SESSION && now - v.t > SESSION_MS);
        }).map((r) => r.id));
    }
    /** the old answer goes, so that it is asked for at once and the page says so; not where nothing can be asked */
    press(i) {
        const r = this.rows[i], u = this.app.values.units[this.addr];
        if (!r || !r.id || !u || trouble(this.app)) return;
        delete u.res[r.key];
        this.app.link.wake(this.addr);
        this.tick();
    }
    /** the bytes of the last answer, or null */
    bytes(r) { const u = this.app.values.units[this.addr], x = u && u.res[r.key]; return x && x.ok ? x.b.slice(3) : null; }
    text(r) {
        if (!r.id) return { s: r.value(), ok: true };
        const v = this.app.values.get(r.id);
        if (v.state === 'ok') {
            const b = this.bytes(r), day = r.key === 'F18B' && b ? date(b) : null;
            return { s: day || (r.key === 'F150' ? String(v.text).split(' ').join('') : N.word(v.text)) || String(v.n), ok: true };
        }
        const w = trouble(this.app);
        return { color: v.state === 'unread' && w ? C.amberText : tone(v.state), s: v.state === 'refused' ? this.app.why({ why: 'refused', nrc: v.nrc || 0 }) : v.state === 'unread' && w ? w : tr({ unread: 'u.st.unread', absent: 'u.st.absent', silent: 'u.st.silent', bad: 'u.st.bad' }[v.state] || 'u.st.unknown') };
    }
    label(r) { return r.id ? N.name(r.name) : tr(r.label); }
    draw(cv, hit) {
        const rows = this.rows;
        U.table(cv, [{ label: tr('u.i.name'), x: 45, w: 480 }, { label: tr('u.i.value'), x: 560, w: 625, size: 28 }], this.lst, (i, k) => {
            if (!k) return this.label(rows[i]);
            const t = this.text(rows[i]);
            return { t: t.s, color: t.ok ? C.text : t.color, size: t.ok ? 28 : 26 };
        }, { hit, onRow: (i) => this.tap(i) });
        const r = rows[this.lst.sel];
        if (!r) return;
        const D = U.detail(cv, this.label(r)), x = D.x + 27, w = D.w - 54, t = this.text(r), b = r.id ? this.bytes(r) : null;
        const y = U.para(cv, t.s, x, 292, 34, t.ok ? C.text : t.color, w, 46, 3);
        if (!r.id) { U.para(cv, tr('u.i.known'), x, y + 14, 25, C.dim, w, 36, 2); return; }
        const y1 = facts(cv, D, Math.max(y + 18, 400), [[tr('u.v.id'), '22 ' + r.key], [tr('u.v.basis'), tr('u.b.iso')]]);
        if (b) { U.text(cv, tr('u.i.raw'), x, y1, 25, C.dim); U.para(cv, b.map(two).join(' '), x, y1 + 32, 22, C.text, w, 28, 2); }
        foot(cv, D, hit, tr('u.g.read'), () => this.press(this.lst.sel), { off: !!trouble(this.app) || this.app.values.get(r.id).state === 'unread' });
    }
}

/** the faults of this unit, as the fault memory part (app.svc.faults) has read them; it does the reading too */
class FaultsView extends View {
    constructor(page) { super(page); this.seen = null; this.fail = null; }
    get svc() { return this.app.svc.faults || null; }
    pressHint() { const r = this.rows(); return !r ? 'u.h.fault' : r.length ? 'h.detail' : 'u.h.read'; }
    start() { this.seen = null; }
    forget() { this.seen = null; this.fail = null; }
    /** asked for several times a frame, and each row looks its text up: kept for a moment */
    rows() {
        const now = Date.now(), f = this.svc;
        if (!this.seen || now - this.seen.t > 400) this.seen = { t: now, rows: (f && f.of && f.of(this.addr)) || null };
        return this.seen.rows;
    }
    list() { const r = this.rows(); return this.lst.size(r ? r.length : 0); }
    press(i) {
        const r = this.rows();
        if (!r || !r.length) this.read(); else if (r[i] && this.svc.open) this.svc.open(this.addr, r[i].code, r[i].mem);
    }
    read() {
        const f = this.svc, addr = this.addr;
        if (!f || !f.read) { this.app.shell.open('faults'); return; }
        if (f.busy || this.app.occupied('faults')) { this.app.shell.toast(this.app.why({ why: 'busy' }), true); return; }
        this.fail = null;
        const after = (r) => { this.seen = null; if (r && !r.ok && addr === this.addr) this.fail = r; };
        f.read(addr).then(after, (e) => after({ ok: false, why: 'transport', detail: e.message }));
    }
    draw(cv, hit) {
        const rows = this.rows(), l = this.list();
        if (!rows) {
            const busy = this.svc.busy;
            notice(cv, hit, { state: this.fail && !busy ? 'warn' : 'wait', title: tr(busy ? 'u.f.busy' : this.fail ? 'u.f.fail' : 'u.f.unread'), text: !busy && this.fail ? this.app.why(this.fail) : tr('u.f.unread.text'), button: busy ? null : tr('u.f.read'), run: () => this.read() });
            return;
        }
        if (!rows.length) {
            const u = this.app.units.any(this.addr), busy = !!this.svc.busy;
            notice(cv, hit, { state: busy ? 'wait' : 'ok', title: tr(busy ? 'u.f.busy' : 'u.f.none'), text: u.name + ' ' + u.hex, button: busy ? null : tr('u.g.read'), run: () => this.read() });
            return;
        }
        const grade = (r) => ({ crit: C.red, warn: C.amberText, dim: C.dim }[r.sev] || C.text);
        U.table(cv, [{ label: tr('u.f.code'), x: 45, bold: true, w: 150 }, { label: tr('u.f.text'), x: 215, w: 690, size: 27 }, { label: tr('u.f.state'), x: 1185, align: 'right', size: 25, w: 260 }], l,
            (i, k) => (k === 0 ? rows[i].code : k === 1 ? rows[i].text || tr('u.f.notext') : { t: rows[i].mem === 'info' ? tr('u.f.info', rows[i].label) : rows[i].label || '—', color: rows[i].mem === 'info' ? C.dim : grade(rows[i]) }), { hit, onRow: (i) => this.tap(i) });
        const r = rows[l.sel], D = U.detail(cv, r.code), x = D.x + 27;
        U.para(cv, r.text || tr('u.f.notext'), x, 284, 30, C.text, D.w - 54, 42, 4);
        facts(cv, D, 470, [[tr('u.f.state'), r.label, grade(r)], [tr('u.f.mem'), tr(r.mem === 'info' ? 'u.f.mem.info' : 'u.f.mem.fault')], [tr('u.i.unit'), this.app.units.any(this.addr).abbr]]);
        foot(cv, D, hit, tr('u.f.open'), () => this.press(l.sel), { primary: true });
    }
}
module.exports = { IdentView, FaultsView, date };
