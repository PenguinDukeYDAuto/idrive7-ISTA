'use strict';
/**
 * The sub tab 检测报告 of 故障诊断: collects what the other pages know, shows it, and beside it the same text as QR codes. page:
 * the FaultsPage, whose reading of the faults and Check Control messages it uses. The codes stand still: a new one only on a press.
 */
const { C, L } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');
const S = require('./strings');
require('./str_report');
const { codes } = require('./svc_report');
const { extras } = require('./unit_extras');
const { stamp } = require('./svc_faults');

const LEAST_MS = 3500, MOST_MS = 9000, CC_MS = 5000;    // for the battery, the service items and Check Control to come in
const FIRST_MS = 36000, AGAIN_MS = 10000;              // how long a reading of the faults is waited for: the first one, and a better one
const X = { text: 1179, side: 1215, code: 1461, size: 438 };

class ReportView {
    constructor(page) { this.page = page; this.app = page.app; this.made = null; this.at = 0; }
    get n() { return this.made ? this.made.pages.length : 0; }
    hints() { return (this.n > 1 ? [['k.turn', 'h.rp.page']] : []).concat(this.made || this.failed ? [['k.press', 'h.rp.again']] : [], [['k.side', 'h.page'], ['k.up', 'h.tabs']]); }
    enter() {
        const s = this.app.svc;
        this.leave();
        s.cbs.enter(); s.batt.enter(); this.page._ccStart();
        this.km = extras(this.app, 0x60); this.km.start();
        this.on = true; this.again();
        this.timer = setInterval(() => this._tick(), 250);
    }
    leave() {
        if (!this.on) return;
        this.on = false; clearInterval(this.timer); this.timer = null;
        this.app.svc.cbs.leave(); this.app.svc.batt.leave(); this.km.stop();
    }
    again() { this.made = null; this.failed = false; this.at = Date.now(); this.list().select(0); }
    list() { return this.page.at('report').size(this.n); }
    press() { if (this.made || this.failed) this.again(); }
    /** the faults come from the last reading; none yet: read first, as the page of the faults does */
    _tick() {
        const f = this.app.svc.faults, b = this.app.svc.batt, age = Date.now() - this.at;
        if (this.made || this.failed) return;
        const link = this.app.link, up = link && link.available && !link.parked, due = !f.scanned || f.scanned.partial || f.late;
        if (due) this.page._auto();
        if (f.busy || (up && due && !f.problem && age < (f.view ? AGAIN_MS : FIRST_MS))) { this.reading = true; return; }
        if (this.reading) { this.reading = false; this.at = Math.max(this.at, Date.now() - LEAST_MS + 500); return; }
        // every source has answered, or said that it will not
        const cbs = this.app.svc.cbs, cc = this.page.cc, there = ['volt', 'soc', 'soh'].every((id) => b.get(id).state !== 'wait') && [0x60, 0x12, 0x29].every((a) => cbs.src[a + ':' + 0x1001]) && !!cc && (cc.heardActive || age > CC_MS);
        if (age < LEAST_MS || (!there && up && age < MOST_MS)) return;
        try { this.made = codes(this.lines(), this.app.units.vin); } catch (e) { this.app.log.error('report', e); this.failed = true; }
    }

    /* ---------- the text ---------- */
    lines() {
        const app = this.app, out = [tr('rp.title') + (app.demo() ? ' ' + tr('rp.demo') : ''), tr('rp.date', stamp(Date.now()))];
        const km = this.km.items.find((i) => i.id === 'x:km').get();
        if (km.state === 'ok') out.push(tr('rp.km', km.n));
        return out.concat([''], this._faults(), [''], this._cc(), [''], this._battery(), this._engine(), [''], this._service(), ['', tr('rp.end')]);
    }
    _faults() {
        const f = this.app.svc.faults, v = f.view, out = [tr('rp.s.faults')];
        this.page._rows();
        if (!v) return out.concat([tr('rp.nofaults')]);
        out.push(this.page._sum());
        out.push(f.isSaved ? tr('rp.saved', stamp(v.at)) : tr('rp.read', stamp(v.at)));
        const lack = v.ign === false ? tr('rp.off') : this.page._lack(), info = v.ecus.reduce((n, e) => n + e.dtcs.filter((d) => d.mem === 'info').length, 0);
        if (lack) out.push(lack);
        if (info) out.push(tr('rp.info', info));
        v.ecus.filter((e) => e.dtcs.length).forEach((e) => {
            const u = this.app.units.any(e.addr);
            e.dtcs.forEach((d) => {
                const marks = [this.page.stateWord(d)].concat(d.mem === 'info' ? [tr('flt.info')] : [], f.isNew(e.addr, d) ? [tr('rp.new')] : [], f.ignored(d.code) ? [tr('rp.ignore')] : []);
                out.push('· ' + u.abbr + ' ' + d.code + ' ' + f.text(e.addr, d.code) + (S.lang === 'zh' ? '（' : ' (') + marks.join(S.lang === 'zh' ? '，' : ', ') + (S.lang === 'zh' ? '）' : ')'));
            });
        });
        return out;
    }
    _cc() {
        const ms = this.page._messages(), heard = this.page.cc && this.page.cc.heardActive;
        const list = ms.map((m) => '· ' + (m.name || tr('flt.cc.noname', m.id)));
        return [tr('rp.s.cc')].concat(!heard ? (list.length ? [tr('rp.cc.names')].concat(list) : [tr('rp.cc.no')]) : list.length ? list : [tr('rp.cc.none')]);
    }
    _battery() {
        const b = this.app.svc.batt, one = (id, d) => { const v = b.get(id); return v.state === 'ok' ? [tr('rp.' + id, v.n.toFixed(d))] : []; }, all = one('volt', 2).concat(one('soc', 0), one('soh', 0));
        return [tr('rp.s.batt'), all.length ? all.join(S.lang === 'zh' ? '，' : ', ') : tr('rp.no')];
    }
    _engine() {
        const car = this.app.car, one = (k) => { const n = car.get(k); return n == null ? [] : [tr('rp.' + k, Math.round(n))]; }, all = one('coolant').concat(one('oil'));
        return all.length ? ['', tr('rp.s.engine'), all.join(S.lang === 'zh' ? '，' : ', ')] : [];
    }
    _service() {
        const P = this.app.svcPage, items = this.app.svc.cbs.items().filter((i) => i.state !== 'none');
        if (!items.some((i) => i.state === 'ok')) return [tr('rp.s.cbs'), tr('rp.no')];
        return [tr('rp.s.cbs')].concat(items.map((i) => '· ' + [P._name(i)].concat(i.state !== 'ok' ? [tr('rp.no')] : [], i.over.way || i.over.date ? [tr('rp.due')] : [], i.avail == null ? [] : [tr(i.est ? 'rp.availEst' : 'rp.avail', i.avail)], i.way ? [i.way] : [], i.date ? [i.date] : []).join(S.lang === 'zh' ? '，' : ', ')));
    }

    /* ---------- drawing ---------- */
    draw(cv, hit, l) {
        const T = L.table, m = this.made, p = m && m.pages[l.sel], h = 438;
        cv.fillRect(T.x, T.y, X.text, h, C.panel).fillRect(T.x, T.y, X.text, T.head, C.head);
        U.text(cv, tr('rp.head'), 45, T.y + 28, 24, C.onDark);
        if (!p) {
            U.text(cv, tr(this.failed ? 'rp.fail' : this.reading ? 'rp.wait.faults' : 'rp.wait'), 45, 290, 30, this.failed ? C.red : C.text);
            if (this.failed) { U.button(cv, X.side, T.y + 386, 226, 52, tr('rp.again'), { size: 27 }); hit(X.side, T.y + 386, 226, 52, () => this.press()); }
            return;
        }
        U.text(cv, tr('rp.page', l.sel + 1, m.pages.length), T.x + X.text - 24, T.y + 28, 24, C.onDark, { align: 'right' });
        // one column, or two when it takes more lines than that
        const fold = (w) => p.text.reduce((a, s) => a.concat(U.wrap(cv, s, 23, w).map((q, i) => (i ? '   ' : '') + q)), []), high = 13;
        let rows = fold(X.text - 48), most = high, half = 0;
        if (rows.length > high) { half = (X.text - 48 - 30) / 2; rows = fold(half - 16); most = 2 * high; cv.fillRect(Math.round(45 + half + 14), T.y + 54, 2, h - 70, C.foot); }
        // a heading does not stand alone at the foot of the first column
        if (half && /^== /.test(rows[high - 1])) rows.splice(high - 1, 0, '');
        const cut = rows.length > most, put = (s, i, c) => U.text(cv, s, 45 + Math.floor(i / high) * (half + 30), T.y + 70 + (i % high) * 29, 23, c);
        rows.slice(0, cut ? most - 1 : most).forEach((s, i) => put(s, i, /^== /.test(s) ? C.tealDark : C.text));
        if (cut) put(tr('rp.more', rows.length - most + 1), most - 1, C.dim);
        // beside the code: what to do with it, and the buttons for a finger
        const w = 226, x = X.side;
        U.text(cv, tr('rp.how1'), x, T.y + 28, 26); U.text(cv, tr('rp.how2'), x, T.y + 64, 26);
        const list = this.list(), many = m.pages.length > 1;
        if (many) U.text(cv, tr('rp.how3'), x, T.y + 106, 24, C.dim);
        [['rp.prev', () => list.move(-1), !many || l.sel === 0], ['rp.next', () => list.move(1), !many || l.sel === m.pages.length - 1], ['rp.again', () => this.press(), false]].forEach((b, i) => {
            const y = T.y + 234 + i * 76;
            U.button(cv, x, y, w, 52, tr(b[0]), { off: b[2], size: 27 });
            if (!b[2]) hit(x, y, w, 52, b[1]);
        });
        this._code(cv, p.qr);
    }
    /** black on white with its quiet zone of 4, a module a whole number of pixels */
    _code(cv, q) {
        const x0 = X.code, y0 = L.table.y, n = q.size + 8, k = Math.floor(X.size / n), ox = x0 + Math.floor((X.size - k * q.size) / 2), oy = y0 + Math.floor((X.size - k * q.size) / 2);
        cv.fillRect(x0, y0, X.size, X.size, '#FFFFFF');
        for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size;) {
            if (!q.get(x, y)) { x++; continue; }
            let e = x; while (e < q.size && q.get(e, y)) e++;
            cv.fillRect(ox + x * k, oy + y * k, (e - x) * k, k, '#000000');
            x = e;
        }
    }
}
module.exports = { ReportView };
