'use strict';
/**
 * The gearbox unit's stored data in three sub pages: clutch adaptations, shift maps, temperature history. Each reads its
 * records once when it is opened (app.svc.gearbox), shows how far it is, and reads again on request. Corrections and
 * histories only: no limits are published, so nothing here is called good or bad.
 */
const { C, L } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');
const { ranges, clutchMatrix } = require('./zf8hp/catalog');
const { SETS } = require('./svc_gearbox');
const { View, Accordion, groupTable, facts, foot, notice, fixed, clock, tone, NAME_X } = require('./unit_view');

const PACKS = ['A', 'B', 'C', 'D', 'E'];            // A and B are brakes, C D E clutches
const MINUS = '#3F6FA8', PLUS = '#B0693A', OIL = '#4F857F', CHIP = '#8C6BA8';
const signed = (n, u) => (n == null ? null : (n > 0 ? '+' : '') + n + (u ? ' ' + u : ''));

/** what the three pages share: the records of one load, its progress and its button */
class GearboxView extends View {
    get g() { return this.app.svc.gearbox; }
    dids() { return []; }
    pressHint() { return 'u.h.read'; }
    start() { if (this.app.link) this.app.link.wake(0x18); this._load(false); }
    stop() { this.g.halt(); }
    refresh() { if (!this.g.progress) this._load(false); }
    /** a load under way goes on: starting it again would only throw away how far it is */
    press() { if (!this.g.progress) this._load(true); }
    _load(again) { this.g.load(this.dids(), { again, first: () => this.first() }); }
    first() { return null; }
    /** a record's state in words when there are no numbers to show */
    why(r) {
        if (r.state === 'unread') return tr(this.g.progress ? 'u.st.unread' : 'u.g.unread');
        if (r.state === 'error') return r.why === 'link' ? tr('u.st.link') : r.why === 'length' ? tr('u.g.len') : r.why === 'refused' ? this.app.why({ why: 'refused', nrc: r.nrc || 0 }) : r.why === 'silent' ? tr('u.st.silent') : r.why === 'held' ? tr('u.st.parked') : tr('u.g.err');
        return tr({ absent: 'u.g.absent', raw: 'u.g.raw' }[r.state] || 'u.g.err');
    }
    /** progress over the button, or when the shown record r was read; a later try that failed is said, too */
    foot(cv, D, hit, r, run) {
        const p = this.g.progress;
        if (p) {
            foot(cv, D, hit, tr('u.g.busy', p.done, p.total), null, { off: true });
            cv.fillRect(D.x + 27, D.y + D.h - 15, (D.w - 54) * p.done / p.total, 5, C.teal);
        } else foot(cv, D, hit, r && r.failed ? tr('u.g.again', clock(r.at)) : tr('u.g.read') + (r && r.at ? ' · ' + tr('u.g.age', clock(r.at)) : ''), run || (() => this.press()), { size: 27 });
    }
}

/* ---------- clutches ---------- */
class ClutchView extends GearboxView {
    dids() { return SETS.clutch.concat(SETS.converter.filter((d) => this.g.get(d).state !== 'absent')); }
    rows() { return PACKS.concat(this.g.get('41A0').state === 'absent' ? [] : ['tcc', 'engage']); }
    list() { return this.lst.size(this.rows().length); }
    name(k) { return k.length > 1 ? tr('u.g.' + k) : tr(k < 'C' ? 'u.g.brake' : 'u.g.clutch', k); }
    /** a record's value i, or null */
    val(did, i) { const r = this.g.get(did); return r.state === 'ok' ? r.values[i] : null; }
    /** [record, index] of the four columns of a row */
    cells(k) { return k === 'tcc' ? [null, ['41A0', 0], null, ['41A1', 0]] : k === 'engage' ? [null, null, null, null] : ['413A', '4140', '4131', '4130'].map((d) => [d, PACKS.indexOf(k)]); }
    /** the width of a bar's column: the largest value of the record, in round steps */
    span(dids, step) { const m = Math.max.apply(null, [0].concat.apply([0], dids.map((d) => (this.g.get(d).state === 'ok' ? this.g.get(d).values.map(Math.abs) : [])))); return Math.max(step, Math.ceil(m / step) * step); }

    draw(cv, hit) {
        const rows = this.rows(), l = this.list(), T = L.table;
        const cols = [{ label: tr('u.g.part'), x: 45, w: 230, size: 28 }, { label: tr('u.g.fill') + ' mbar', x: 620, align: 'right', bold: true }, { label: tr('u.g.time') + ' ms', x: 960, align: 'right', bold: true }, { label: tr('u.g.np'), x: 1070, align: 'right', size: 27 }, { label: tr('u.g.nt'), x: 1182, align: 'right', size: 27 }];
        U.table(cv, cols, l, (i, k) => {
            if (!k) return this.name(rows[i]);
            if (rows[i] === 'engage') return k === 1 ? { t: tr('u.g.see'), size: 25, color: C.dim, bold: false } : null;
            const c = this.cells(rows[i])[k - 1];
            if (!c) return null;
            const v = this.val(c[0], c[1]);
            return v != null ? (k < 3 ? signed(v) : v) : k > 2 ? '—' : { t: this.why(this.g.get(c[0])), size: 24, color: tone(this.g.get(c[0]).state), bold: false };
        }, { hit, onRow: (i) => this.tap(i) });
        // bars round zero, left of their numbers
        const span = [this.span(['413A'], 50), this.span(['4140', '41A0'], 10)];
        rows.forEach((k, i) => [[300, 0], [710, 1]].forEach((b) => {
            const c = this.cells(k)[b[1]], v = c && this.val(c[0], c[1]);
            if (v == null) return;
            const x = b[0], w = b[1] ? 160 : 210, y = T.y + T.head + (i - l.top) * T.row + 16, m = x + w / 2, len = (w / 2 - 1) * v / span[b[1]];
            cv.fillRect(x, y, w, 24, '#8FAF8A').fillRect(x + 1, y + 1, w - 2, 22, '#EEF1EE').fillRect(Math.min(m, m + len), y + 1, Math.abs(len), 22, v < 0 ? MINUS : PLUS).fillRect(m - 1, y - 3, 2, 30, '#4A4A4A');
        }));
        this._detail(cv, hit, rows[l.sel]);
    }
    _detail(cv, hit, k) {
        const D = U.detail(cv, this.name(k)), x = D.x + 27, w = D.w - 54, i = PACKS.indexOf(k), main = this.g.get(k === 'engage' ? '412F' : k === 'tcc' ? '41A0' : '413A');
        const fact = (label, did, j, u) => { const r = this.g.get(did), v = this.val(did, j); return [tr(label), v == null ? this.why(r) : u ? signed(v, u) : v, v == null ? tone(r.state) : null]; };
        const all = (label, did, u) => { const r = this.g.get(did); return [tr(label), r.state === 'ok' ? r.values.map((v) => (u ? signed(v) : v)).join(' / ') + (u ? ' ' + u : '') : this.why(r), r.state === 'ok' ? null : tone(r.state)]; };
        let list, note = tr('u.g.fix');
        if (k === 'engage') { list = [all('u.g.in', '412F', 'mbar'), all('u.g.nin', '415F'), all('u.g.out', '41B0', 'mbar'), all('u.g.nout', '41B1')]; note = tr('u.g.order') + '\n' + note; }
        else if (k === 'tcc') list = [fact('u.g.time', '41A0', 0, 'ms'), fact('u.g.nt1', '41A1', 0), fact('u.g.base', '41B3', 0, 'mA'), fact('u.g.nbase', '41B4', 0)];
        else {
            const gears = Object.keys(clutchMatrix).filter((g) => clutchMatrix[g].indexOf(k) >= 0).join('  ');
            list = [fact('u.g.fill', '413A', i, 'mbar'), fact('u.g.np1', '4131', i), fact('u.g.time', '4140', i, 'ms'), fact('u.g.nt1', '4130', i), fact('u.g.cold', '418A', i), fact('u.g.ncold', '4189', i), fact('u.g.nshift', '418B', i), fact('u.g.nstart', '418C', i), [tr('u.g.gears'), gears]];
        }
        const y = facts(cv, D, D.y + 80, list, 30.5);
        if (k.length > 1) U.para(cv, note, x, 430, 22, C.dim, w, 29, 5); else U.text(cv, U.cut(cv, tr('u.g.fix1'), 22, w), x, y + 6, 22, C.dim);
        this.foot(cv, D, hit, main);
    }
}

/* ---------- shift maps ---------- */
class ShiftView extends GearboxView {
    constructor(page) { super(page); this.acc = new Accordion(this.lst); }
    pressHint() { const r = this.acc.row; return r && !r.item ? 'u.h.open' : 'u.h.read'; }
    dids() { const seen = {}; return SETS.counters.concat(this.g.maps.map((m) => m.did)).filter((d) => !seen[d] && (seen[d] = 1)); }
    first() { const r = this.acc.row; return r && r.item ? r.item.did : null; }
    start() {
        const by = {}, groups = [];
        this.g.maps.forEach((m) => { const key = m.family + ':' + m.group; if (!by[key]) groups.push(by[key] = { key, items: [] }); by[key].items.push(m); });
        this.acc.set(groups, true);
        super.start();
    }
    /** the selected map again, then whatever is still missing */
    press() {
        const r = this.acc.row;
        if (r && !r.item) { this.acc.toggle(r.group); return; }
        if (!r || this.g.progress) return;
        this.g.load([r.item.did], { again: true }).then((done) => { if (done && this.page.cur === this) this._load(false); });
    }
    kind(g) { const k = g.key.split(':'); return 'KF' + k[0] + ' · ' + tr('u.g.' + k[1]); }

    draw(cv, hit) {
        const cols = [{ label: tr('u.g.shift'), x: NAME_X, bold: true, w: 480 }, { label: tr('u.g.min') + ' mbar', x: 680, align: 'right' }, { label: tr('u.g.mean') + ' mbar', x: 850, align: 'right', bold: true }, { label: tr('u.g.max') + ' mbar', x: 1020, align: 'right' }, { label: tr('u.g.count'), x: 1176, align: 'right' }];
        groupTable(cv, cols, this.acc, hit, (g) => this.kind(g), (g) => tr('u.g.maps', g.items.length), (r, k) => {
            if (!k) return r.item.label;
            if (k === 4) { const n = this.g.count(r.item); return n == null ? { t: '—', color: C.off } : n; }
            const c = this.g.cells(r.item);
            return c.sum ? signed([0, c.sum.min, Math.round(c.sum.mean), c.sum.max][k]) : k === 2 ? { t: this.why(c), size: 25, color: tone(c.state), bold: false } : null;
        }, (i) => this.tap(i), (g) => this.acc.toggle(g));
        const r = this.acc.row;
        if (!r) return;
        const D = U.detail(cv, r.item ? 'KF' + r.item.family + ' · ' + r.item.label + ' · ' + tr('u.g.' + r.item.group) : this.kind(r.group));
        if (r.item) this._map(cv, hit, D, r.item); else this._group(cv, hit, D, r.group);
    }
    _group(cv, hit, D, g) {
        const x = D.x + 27, w = D.w - 54;
        U.big(cv, x, 318, g.items.length, tr('u.g.mapname'), { size: 72 });
        const y = U.para(cv, g.items.map((m) => m.label).join('    '), x, 366, 26, C.dim, w, 38, 3);
        U.para(cv, tr('u.g.fix'), x, Math.max(y + 10, 470), 23, C.dim, w, 32, 3);
        this.foot(cv, D, hit, null, () => this._load(true));
    }
    _map(cv, hit, D, m) {
        const c = this.g.cells(m), x = D.x + 27, y = D.y + 60, w = D.w - 54, cols = m.cells === 64 ? 8 : 6, rows = m.cells / cols, cw = (w + 2) / cols, ch = 224 / rows;
        if (!c.sum) U.text(cv, this.why(c), x, y + 60, 36, tone(c.state));
        else {
            const top = Math.max(20, Math.abs(c.sum.min), Math.abs(c.sum.max));
            c.values.forEach((v, i) => {
                const cx = x + (i % cols) * cw, cy = y + Math.floor(i / cols) * ch, k = Math.round(230 * Math.abs(v) / top), deep = k > 185;
                cv.fillRect(cx, cy, cw - 2, ch - 2, '#F6F7F7');
                if (k) cv.fillRect(cx, cy, cw - 2, ch - 2, (v < 0 ? MINUS : PLUS) + (k + 256).toString(16).slice(1));
                U.text(cv, v, cx + cw / 2 - 1, cy + ch / 2 + 7, 22, deep ? C.white : C.text, { align: 'center' });
            });
        }
        const n = this.g.count(m);
        const b = facts(cv, D, y + 250, [[tr('u.g.count'), n != null ? n : m.counter ? this.why(this.g.get(m.counter[0])) : tr('u.g.nocount'), n != null ? null : C.off], [tr('u.v.id'), '22 ' + m.did]], 30);
        U.text(cv, U.cut(cv, tr('u.g.axes'), 22, w), x, b - 2, 22, C.dim);
        this.foot(cv, D, hit, this.g.get(m.did));
    }
}

/* ---------- temperature history ---------- */
class HeatView extends GearboxView {
    constructor(page) { super(page); this.lst.rows = ranges.length; this.lst.size(ranges.length); this.lst.select(7); }
    dids() { return SETS.heat.filter((d) => this.g.get(d).state !== 'raw'); }
    list() { return this.lst.size(this.dids().length ? ranges.length : 0); }
    pressHint() { return this.dids().length ? super.pressHint() : null; }
    draw(cv, hit) {
        const oil = this.g.get('4441'), chip = this.g.get('4440');
        if (oil.state === 'raw') { notice(cv, hit, { state: 'warn', title: tr('u.heat'), text: tr('u.g.noheat') }); return; }
        const T = L.table, x0 = 92, x1 = 1192, y0 = 262, y1 = 590, pitch = (x1 - x0) / ranges.length, sel = this.lst.sel, top = this._top([oil, chip]);
        cv.fillRect(T.x, T.y, T.w, T.head, C.head);
        U.text(cv, tr('u.g.hours'), 45, T.y + 28, 24, C.onDark);
        let lx = T.x + T.w - 24;
        [['u.g.sub', CHIP], ['u.g.oil', OIL]].forEach((q) => { const w = U.width(cv, tr(q[0]), 24); U.text(cv, tr(q[0]), lx - w, T.y + 28, 24, C.onDark); cv.fillRect(lx - w - 30, T.y + 10, 20, 20, C.white).fillRect(lx - w - 28, T.y + 12, 16, 16, q[1]); lx -= w + 60; });
        cv.fillRect(x0 + sel * pitch, y0 - 14, pitch, y1 - y0 + 14, '#C9DAD7').fillRect(x0 + sel * pitch, y1, pitch, 6, C.teal);
        for (let i = 0; i <= 4; i++) { const y = y1 - (y1 - y0) * i / 4; cv.fillRect(x0, y - 1, x1 - x0, i ? 1 : 2, i ? '#C4C9C8' : '#6A6A6A'); U.text(cv, fixed(top * i / 4), x0 - 12, y + 8, 22, C.dim, { align: 'right' }); }
        [[oil, OIL, 0.12], [chip, CHIP, 0.5]].forEach((s) => {
            if (s[0].state !== 'ok') return;
            s[0].values.forEach((v, i) => { const h = (y1 - y0) * (v / 3600) / top; if (v > 0) cv.fillRect(x0 + (i + s[2]) * pitch, y1 - Math.max(2, h), pitch * 0.36, Math.max(2, h), s[1]); });
        });
        // the upper end of each band under its right edge
        ranges.forEach((r, i) => { const m = /\.\.(-?\d+)$/.exec(r); if (m) U.text(cv, m[1], x0 + (i + 1) * pitch, y1 + 28, 22, i === sel || i === sel - 1 ? C.text : C.dim, { align: 'center' }); hit(x0 + i * pitch, y0 - 14, pitch, y1 - y0 + 44, () => this.lst.select(i)); });
        U.text(cv, '°C', x1, y1 + 28, 22, C.dim, { align: 'right' });
        if (oil.state !== 'ok' && chip.state !== 'ok') U.text(cv, this.why(oil), (x0 + x1) / 2, 420, 34, tone(oil.state), { align: 'center' });
        this._detail(cv, hit, sel, oil, chip);
    }
    /** a round number of hours above the tallest bar, in four even steps */
    _top(rs) {
        const m = Math.max.apply(null, [1].concat(rs.reduce((a, r) => a.concat(r.values), []).map((s) => s / 3600))), p = Math.pow(10, Math.floor(Math.log(m / 4) / Math.LN10));
        return 4 * p * [1, 2, 2.5, 5, 10].find((k) => 4 * p * k >= m);
    }
    _detail(cv, hit, i, oil, chip) {
        const D = U.detail(cv, tr('u.g.band', ranges[i].replace('..', ' .. '))), hours = (s) => fixed(s / 3600, s < 36000 ? 1 : 0) + ' h';
        let y = D.y + 78;
        [[oil, 'u.g.oil', OIL], [chip, 'u.g.sub', CHIP]].forEach((s) => {
            const r = s[0], x = D.x + 27;
            cv.fillRect(x, y - 19, 20, 20, s[2]); U.text(cv, tr(s[1]), x + 32, y, 28);
            if (r.state !== 'ok') { U.text(cv, this.why(r), D.x + D.w - 27, y, 26, tone(r.state), { align: 'right' }); y += 60; return; }
            const all = r.values.reduce((a, b) => a + b, 0), hot = r.values.reduce((a, b, k) => a + (k > ranges.indexOf('116..120') ? b : 0), 0);
            U.text(cv, hours(r.values[i]), D.x + D.w - 27, y, 32, C.text, { align: 'right', bold: true });
            y = facts(cv, D, y + 36, [[tr('u.g.share'), all ? fixed(100 * r.values[i] / all, 1) + ' %' : null], [tr('u.g.total'), hours(all)], [tr('u.g.hot'), hours(hot)]], 32) + 12;
        });
        U.para(cv, tr('u.g.heat'), D.x + 27, 556, 22, C.dim, D.w - 54, 28, 1);
        this.foot(cv, D, hit, oil);
    }
}
module.exports = { ClutchView, ShiftView, HeatView };
