'use strict';
/**
 * The measured values of one control unit: a list in groups on the left, the selected value with its extremes and its
 * trend on the right. Only the rows in sight are read. A press holds every number on the page, another one goes on.
 */
const { C } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');
const N = require('./str_unit');
const { View, Accordion, groupTable, facts, foot, notice, fixed, clock, tone, NAME_X } = require('./unit_view');
const { extras } = require('./unit_extras');

const SPAN = 60000, STALE_MS = 6000, WAKE_MS = 30000, SMALL = 14;
// engine unit identifiers read on a car (the notes in Live Data's tables); OBD and UDS ones are standards; the rest is the unit's description only
const SEEN = { 0x12: ['4035', '4436', '4201', '586F', '5881'] };
// the gearbox's records: layout and length checked on cars, the scaling of the oil temperature only
const EGS = 0x18, EGS_SEEN = '6000';
// its unit is not in the description
const NO_UNIT = { 'Engine power (engine unit)': true };
const LAMPS = { 'Check engine lamp (MIL) on': ['u.off', 'u.on'] };

/** the identifiers of a value's source: '4807 OBD 0C' -> ['4807', 'OBD 0C'] */
const parts = (source) => source.match(/(OBD|MON) [0-9A-F]{2}(\/\d+)?|[0-9A-F]{4}(\/\d+)?/g) || [source];
/** as it goes over the wire: '22 4807', '01 0C' */
const wire = (key) => { const k = key.split('/')[0]; return /^OBD/.test(k) ? '01 ' + k.slice(4) : /^MON/.test(k) ? '06 ' + k.slice(4) : /^[0-9A-F]{4}$/.test(k) ? '22 ' + k : k; };

class ValuesView extends View {
    /** o.addr: another unit's values on this page (the transfer case on the DSC's), o.only: one group of them */
    constructor(page, o) {
        super(page);
        this.o = o || {}; this.acc = new Accordion(this.lst); this.track = {}; this.held = null; this.ex = null;
    }
    get unit() { return this.o.addr || this.page.addr; }
    pressHint() { const r = this.acc.row; return !r ? null : r.item ? 'u.h.hold' : 'u.h.open'; }

    /* ---------- on and off ---------- */
    start() {
        this.track = {}; this.held = null; this.woke = Date.now();
        this.ex = extras(this.app, this.unit);
        if (this.ex && this.ex.start) this.ex.start();
        if (this.app.link) this.app.link.wake(this.unit);
        this.refresh(); this.tick(); this._cylinders();
    }
    stop() {
        if (this.ex && this.ex.stop) this.ex.stop();
        this.ex = null; this.poll([]);
        if (this.app.link) { this.app.link.drop('values'); this.app.link.drop('unit'); }
    }
    forget() { this.track = {}; this.held = null; this.poll([]); this.acc.set([]); }
    refresh() {
        const by = {}, groups = [], u = this.app.values.units[this.unit];
        const put = (key, item) => { if (!by[key]) groups.push(by[key] = { key, items: [] }); by[key].items.push(item); };
        if (this.ex) this.ex.items.filter((x) => x.first).forEach((x) => put(x.group, x));
        this.app.values.list(this.unit, true).forEach((v) => { if (v.group !== 'Identification' && (!this.o.only || v.group === this.o.only)) put(v.group, v); });
        if (this.ex) this.ex.items.filter((x) => !x.first).forEach((x) => put(x.group, x));
        // what the unit has already refused as missing goes to the end of its group; the order then stands while the page is shown
        const gone = (v) => (!v.get && u && this.raw(v).state === 'absent' ? 1 : 0);
        groups.forEach((g) => { g.items = g.items.map((v, i) => [gone(v), i, v]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((q) => q[2]); });
        this.acc.set(groups, groups.reduce((n, g) => n + g.items.length, 0) > SMALL);
    }
    /** a four-cylinder's engine unit answers for cylinders 5 and 6 too: its misfire monitors (22 F6A0) say how many there are */
    async _cylinders() {
        const app = this.app, vals = app.values, link = app.link, unit = vals.units[0x12];
        if (this.unit !== 0x12 || !unit || vals.cylinders || !link || !link.available) return;
        const r = await link.ask(0x12, 0x22, [0xF6, 0xA0], { tag: 'unit' });
        if (!r.ok || r.uds.length < 7 || vals !== app.values) return;
        let n = 0;
        while (n < 12 && r.uds[3 + ((n + 1) >> 3)] & (0x80 >> ((n + 1) & 7))) n++;
        if (n < 3) return;
        // (the units may have been identified again in the meantime)
        vals.cylinders = n; if (vals.units[0x12]) vals.units[0x12].items = null;
        if (this.page.shown) this.refresh();
    }
    tick() {
        const now = Date.now(), link = this.app.link;
        if (!link) return;
        if (now - this.woke > WAKE_MS) { this.woke = now; link.wake(this.unit); }
        if (this.ex && this.ex.tick) this.ex.tick(now);
        const seen = this.acc.seen().filter((r) => r.item).map((r) => r.item);
        const own = seen.filter((v) => !v.get && !this._unlisted(v)), fresh = own.filter((v) => this.app.values.get(v.id).state === 'unread');
        // rows that just came into sight go alone until they have answered: the reader's turn could pass them by for seconds
        this.poll(this.held ? [] : (fresh.length ? fresh : own).map((v) => v.id));
        if (!this.held) seen.forEach((v) => this._note(v, now));
    }
    /** a new reading into the value's extremes and its last minute */
    _note(v, now) {
        const x = this.raw(v), t = this.track[v.id] || (this.track[v.id] = { pts: [], at: 0, min: Infinity, max: -Infinity });
        if (x.state !== 'ok' || typeof x.n !== 'number' || x.text !== undefined || x.t === t.at || now - x.t > (v.get ? SPAN : STALE_MS)) return;
        t.at = x.t; t.min = Math.min(t.min, x.n); t.max = Math.max(t.max, x.n);
        t.pts.push([x.t, x.n]);
        while (t.pts.length && now - t.pts[0][0] > SPAN + 2000) t.pts.shift();
    }

    /* ---------- one value ---------- */
    raw(v) { return v.get ? v.get() : this._unlisted(v) ? { state: 'absent' } : this.app.values.get(v.id); }
    /** only from OBD services, and the engine unit's own list of them (01 00, 01 20 ...) does not have it: not asked for */
    _unlisted(v) {
        const u = this.app.values.units[this.unit];
        return !!(u && u.obd) && /^OBD/.test(v.source) && parts(v.source).every((k) => /^OBD/.test(k) && u.obd.indexOf(parseInt(k.slice(4, 6), 16)) < 0);
    }
    /** what the screen says of a value: { s, u, ok, color } - a number only while it is fresh, else its state in words */
    shown(v) {
        if (this.held) return this.held.of[v.id] || { s: tr('u.st.notheld'), color: C.dim };
        const x = this.raw(v), link = this.app.link;
        const bus = v.basis === 'u.b.bus';
        if (!bus && (!link || !link.available)) return { s: tr('u.st.link'), color: C.amberText };
        if (!bus && link.parked) return { s: tr('u.st.parked'), color: C.amberText };
        if (x.state === 'ok') {
            if (!v.once && Date.now() - x.t > (this.ex && v.get && this.ex.stale || STALE_MS)) return { s: tr('u.st.old'), color: C.amberText };
            const lamp = LAMPS[v.name];
            if (lamp && x.n !== undefined) return { s: tr(lamp[x.n ? 1 : 0]), u: '', ok: true, words: true };
            if (x.text !== undefined) return { s: N.word(x.text), u: '', ok: true, words: true };
            return { s: fixed(x.n, v.d), n: x.n, u: x.u || v.u || (NO_UNIT[v.name] ? tr('u.v.nounit') : ''), ok: true };
        }
        if (x.state === 'refused') return { s: this.app.why({ why: 'refused', nrc: x.nrc || 0 }), color: C.amberText };
        if (x.state === 'held') return { s: tr('u.st.parked'), color: C.amberText };
        if (x.state === 'length') return { s: tr('u.g.len'), color: C.amberText };
        return { color: tone(x.state), s: tr({ unread: 'u.st.unread', absent: 'u.st.absent', silent: 'u.st.silent', bad: 'u.st.bad' }[x.state] || 'u.st.unknown') };
    }
    label(v) { return typeof v.name === 'function' ? v.name() : N.name(v.name); }
    groupName(g) { return g.key.slice(0, 2) === 'x.' ? tr('u.' + g.key) : N.group(g.key); }
    /** which identifier gave the value, and what speaks for its meaning */
    source(v) {
        if (v.basis === 'u.b.bus') return { id: v.source, basis: tr(v.basis) };
        const unit = this.app.values.units[this.unit], all = parts(v.source), minus = / - /.test(v.source);
        const got = minus ? all : all.filter((k) => { const r = unit && unit.res[k.split('/')[0]]; return r && r.ok; }).slice(0, 1), use = got.length ? got : all;
        const seen = SEEN[this.unit] || [], ok = (k) => seen.indexOf(k.split('/')[0]) >= 0;
        const basis = v.basis || (this.unit === EGS && all[0] !== EGS_SEEN ? 'u.b.window' : v.proven || use.every(ok) ? 'u.b.proven' : use.every((k) => /^(OBD|MON)/.test(k)) ? 'u.b.obd' : 'u.b.table');
        return { id: use.slice(0, 3).map(wire).join(minus ? ' - ' : ' / '), basis: tr(basis) };
    }

    /* ---------- input ---------- */
    press() {
        const r = this.acc.row;
        if (!r) return;
        if (!r.item) { this.toggle(r.group); return; }
        this.hold();
    }
    /** a group that opens wants to be read: that ends a hold */
    toggle(g) { this.acc.toggle(g); if (this.held && this.acc.open[g.key]) this.hold(); else this.tick(); }
    hold() {
        if (this.held) { this.held = null; this.tick(); return; }
        const of = {};
        this.acc.rows.forEach((r) => { if (r.item) { const s = this.shown(r.item); if (s.ok || this.raw(r.item).state !== 'unread') of[r.item.id] = s; } });
        this.held = { t: Date.now(), of };
        this.tick();
    }

    /* ---------- drawing ---------- */
    draw(cv, hit) {
        const acc = this.acc;
        if (!acc.rows.length) { this._none(cv, hit); return; }
        const cols = [{ label: tr('u.v.name'), x: NAME_X, w: 690 }, { label: tr('u.v.value'), x: 1010, align: 'right', bold: true, w: 330 }, { label: tr('u.v.unit'), x: 1040, size: 26, color: C.dim }];
        let last = null;
        groupTable(cv, cols, acc, hit, (g) => this.groupName(g), (g) => tr('u.v.count', g.items.length), (r, k) => {
            if (!k) return { t: this.label(r.item), color: this.raw(r.item).state === 'absent' ? C.off : null };
            if (k === 1) last = this.shown(r.item);
            return k === 1 ? { t: last.s, bold: !!last.ok, size: last.ok && !last.words ? 32 : 26, color: last.ok ? (this.held ? C.blue : C.text) : last.color } : last.u || null;
        }, (i) => this.tap(i), (g) => this.toggle(g));
        const note = this.ex && this.ex.note && this.ex.note();
        if (note && acc.rows.length <= 5) U.para(cv, note, 45, 566, 25, C.dim, 1130, 36, 2);
        this._detail(cv, hit, acc.row);
    }
    _none(cv, hit) {
        const u = this.app.units.any(this.unit), egs = this.unit === 0x18;
        notice(cv, hit, { state: 'warn', title: tr('u.v.none'), text: egs ? tr('u.egs.none.text', u.type || u.index || tr('u.i.typeless')) : tr('u.v.none.text') });
    }
    _detail(cv, hit, r) {
        const D = U.detail(cv, ''), x = D.x + 27, w = D.w - 54;
        if (!r) return;
        const title = r.item ? this.label(r.item) : this.groupName(r.group);
        let room = w;
        if (this.held) { const t = tr('u.v.held', clock(this.held.t)); room -= U.width(cv, t, 24) + 36; cv.fillRect(D.x + D.w - U.width(cv, t, 24) - 32, D.y + 7, U.width(cv, t, 24) + 22, 33, C.amber); U.text(cv, t, D.x + D.w - 21, D.y + 32, 24, C.white, { align: 'right' }); }
        U.text(cv, U.cut(cv, title, 28, room), x, D.y + 34, 28, C.onDark);
        if (!r.item) {
            const items = r.group.items, open = this.acc.open[r.group.key];
            U.big(cv, x, 318, items.length, tr('u.v.many'), { size: 72 });
            items.slice(0, items.length > 6 ? 5 : 6).forEach((v, i) => U.text(cv, U.cut(cv, this.label(v), 25, w), x, 364 + i * 36, 25, C.dim));
            if (items.length > 6) U.text(cv, tr('u.v.more', items.length), x, 364 + 5 * 36, 25, C.dim);
            foot(cv, D, hit, tr(open ? 'u.v.collapse' : 'u.v.expand'), () => this.toggle(r.group));
            return;
        }
        const s = this.shown(r.item), t = this.track[r.item.id], src = this.source(r.item), some = t && t.pts.length > 0 && !(s.ok && s.words);
        if (s.ok && !s.words) U.big(cv, x, 322, s.s, s.u, { size: 84, unitSize: 34 });
        else U.text(cv, U.cut(cv, s.s, 40, w), x, 306, 40, s.ok ? C.text : s.color);
        if (some) {
            // (the number on show can be one reading ahead of the extremes)
            const n = s.ok ? s.n : t.min, a = tr('u.v.min') + ' ' + fixed(Math.min(t.min, n), r.item.d), b = tr('u.v.max') + ' ' + fixed(Math.max(t.max, n), r.item.d);
            const aw = U.text(cv, a, x, 362, 26); U.text(cv, b, x + Math.max(aw + 40, 220), 362, 26);
            U.text(cv, tr('u.v.trend'), x + w, 362, 23, C.dim, { align: 'right' });
            // (its scale in a column of its own: the curve reaches the left edge)
            const g = U.trend(cv, x + 80, 376, w - 80, 104, t.pts, SPAN, { now: this.held ? this.held.t : 0 });
            if (g && fixed(g.hi, r.item.d) !== fixed(g.lo, r.item.d)) { [[g.hi, 392], [g.lo, 480]].forEach((q) => U.text(cv, fixed(q[0], r.item.d), x + 72, q[1], 22, C.dim, { align: 'right' })); }
        } else if (this.raw(r.item).state !== 'absent') U.text(cv, tr(s.ok && s.words ? 'u.v.notrend' : 'u.v.nodata'), x, 362, 25, C.dim);
        facts(cv, D, 516, [[tr('u.v.id'), src.id], [tr('u.v.basis'), src.basis]], 36);
        foot(cv, D, hit, tr(this.held ? 'u.v.go' : 'u.v.hold'), () => this.hold(), { primary: !!this.held });
    }
}
module.exports = { ValuesView, parts, wire };
