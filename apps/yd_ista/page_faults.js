'use strict';
/**
 * The fault pages: FaultsPage (tab 故障诊断: fault memory, Check Control, answer times), FaultPage (one fault, opened from
 * the list or by app.svc.faults.open()) and ClearPage (a clear and its result per unit). The last two have no main tab: their
 * first sub tab leads back to the list.
 */
const { C, L } = require('./theme');
const U = require('./ui');
const { Page } = require('./page');
const { asNumber, MAX_RECORDS } = require('./dtc_scanner/context');
const { hex } = require('./kit/diag');
const DEMO = require('./demo_faults');
const S = require('./strings');
const { tr } = S;
const { state, stamp } = require('./svc_faults');
const { ReportView } = require('./page_report');
const { PlausView } = require('./page_plaus');

const AUTO_MS = 1500;                     // the first reading starts this long after the link came up
const AGAIN_MS = 8000;                    // and is made again when the transport did not take it
const PRESS_MS = 1000;                    // a press right after a clear was started still belongs to the one that started it
const CC_WAIT_MS = 5000, TIMES = 5;       // answer times: requests per unit when measured
const SLOW_MS = 250, VERY_SLOW_MS = 1000;
const HINTS = (press) => (press ? [['k.turn', 'h.select'], ['k.press', press]] : []).concat([['k.side', 'h.page'], ['k.up', 'h.tabs']]);
const SEV = { crit: C.red, warn: C.amberText, dim: C.dim };
const hexOf = (b) => b.map((x) => hex(x)).join(' ');
const setBits = (b) => [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => b & (1 << i));

/** label and value lines of a panel: [[label, value, color]]; returns the baseline after the last */
function facts(cv, D, y, rows, labelW, pitch) {
    rows.forEach((r) => {
        U.text(cv, r[0], D.x + 27, y, 25, C.dim);
        U.text(cv, U.cut(cv, r[1], 25, D.w - labelW - 50), D.x + 27 + labelW, y, 25, r[2]);
        y += pitch || 38;
    });
    return y;
}
/** a wide button at the foot of a panel */
function foot(cv, D, hit, label, run, o) { const y = D.y + D.h - 62; U.button(cv, D.x + 27, y, D.w - 54, 52, label, o); if (!o || !o.off) hit(D.x + 27, y, D.w - 54, 52, run); }
/** the buttons of a panel, turned through with the knob: items [{ label, run, off }] */
function actions(cv, D, y, hit, items, sel) {
    items.forEach((q, i) => {
        U.button(cv, D.x + 27, y, D.w - 54, 50, q.label, { primary: i === sel && !q.off, off: q.off, focus: i === sel, size: 28 });
        hit(D.x + 27, y, D.w - 54, 50, () => { if (!q.off) q.run(); });
        y += 60;
    });
    return y;
}
/** a message in the empty part of a table */
function note(cv, y, text, color) { return U.para(cv, text, 45, y, 30, color || C.dim, 1110); }

class FaultsPage extends Page {
    constructor(app) {
        super(app);
        this.f = app.svc.faults; this.menu = null; this.made = null; this.timer = null; this.upAt = 0; this.auto = null; this.autoAt = 0; this.cc = null; this.order = []; this.run = null; this.mute = new Set(); this.report = new ReportView(this); this.plaus = new PlausView(this);
        app.onLink.push(() => { this.menu = null; this.order = []; this.run = null; this.mute.clear(); this.upAt = 0; if (this.cc) { this._ccStop(); this._ccStart(); } });
    }
    subs() { return [{ id: 'mem', label: tr('flt.memory') }, { id: 'cc', label: tr('flt.cc') }, { id: 'time', label: tr('flt.time') }, { id: 'plaus', label: tr('pl.tab') }, { id: 'report', label: tr('rp.tab') }]; }
    list(sub) {
        if (sub === 'mem' && this.menu) return this.menu.list;
        if (sub === 'report') return this.report.list();
        if (sub === 'plaus') return this.plaus.list();
        const l = this.at(sub);
        return l.size(sub === 'mem' ? this._rows().length : sub === 'cc' ? this._messages().length : this._units().length + 1);
    }
    hints(sub) {
        if (sub === 'mem' && this.menu) return [['k.turn', 'h.select'], ['k.press', 'h.run'], ['k.left', 'h.back'], ['k.up', 'h.tabs']];
        if (sub === 'report') return this.report.hints();
        if (sub === 'plaus') return this.plaus.hints();
        if (sub === 'cc' && !this._messages().length) return HINTS(null);
        return HINTS(sub === 'mem' ? (this.f.busy === 'clear' ? 'h.open' : 'h.flt.menu') : sub === 'cc' ? 'h.flt.go' : this.run ? 'h.flt.stop' : 'h.flt.measure');
    }
    /** the actions of a row lie over the page: left closes them */
    tilt(sub, t) { if (sub !== 'mem' || !this.menu) return false; if (t === 'W') this.menu = null; return true; }
    enter(sub) {
        this.menu = null;
        if (sub === 'mem') { this._auto(); this.timer = setInterval(() => this._auto(), 300); }
        if (sub === 'cc') this._ccStart();
        if (sub === 'time') this._sort();
        if (sub === 'report') this.report.enter();
        if (sub === 'plaus') this.plaus.enter();
    }
    leave() {
        this.report.leave(); this.plaus.leave();
        clearInterval(this.timer); this.timer = null; this.menu = null;
        this._ccStop();
        this.run = null; this.app.link && this.app.link.drop('flt-time');
    }
    press(sub, i) {
        if (sub === 'mem') { if (!this.menu) { this._openMenu(this._rows()[i]); return; } const q = this.menu.items()[i]; if (q && !q.off) q.run(); return; }
        if (sub === 'cc') { this._goto(this._messages()[i]); return; }
        if (sub === 'report') { this.report.press(); return; }
        if (sub === 'plaus') { this.plaus.press(); return; }
        if (this.run) this.run = null; else this._measure(i === 0 ? this._units() : [this._units()[i - 1]]);
    }
    /** a tap on a row works on the table, also while the actions show */
    tap(sub, i) {
        if (sub === 'mem' && this.menu) { this.menu = null; this.at(sub).select(i); return; }
        super.tap(sub, i);
    }
    draw(cv, sub, hit) { if (sub === 'mem') this._mem(cv, hit); else if (sub === 'cc') this._cc(cv, hit); else if (sub === 'report') this.report.draw(cv, hit, this.list(sub)); else if (sub === 'plaus') this.plaus.draw(cv, hit, this.list(sub), (i) => this.tap(sub, i)); else this._time(cv, hit); }
    /** the state of a fault in a word */
    stateWord(d) { return tr(state(d.status).label); }

    /* ---------- fault memory ---------- */
    /**
     * The first reading of a car, once the link has been there for a moment. A partial one is completed too, and one made
     * without the ignition is made again once it is on. Where the transport had no room it is tried again until it does.
     */
    _auto() {
        const link = this.app.link, f = this.f;
        if (!link || !link.available) { this.upAt = 0; return; }
        if (!this.upAt) { this.upAt = Date.now(); if (f.problem === 'link') f.problem = null; }
        if (link.parked) { if (!f.scanned && !f.busy) f.problem = 'held'; return; }
        if (Date.now() - this.upAt < AUTO_MS || this.app.occupied() || this.app.waking || (f.scanned && !f.scanned.partial && !f.late)) return;
        const token = f.late ? 'late' + f.version : f.scanned || link, again = f.problem === 'transport' && Date.now() - this.autoAt > AGAIN_MS;
        if (this.auto === token && !again) return;
        this.auto = token;
        f.scan().then(() => { this.autoAt = Date.now(); });
    }
    /** the table's rows: the summary, the faults by unit, then units whose memory could not be read */
    _rows() {
        const f = this.f, m = this.made;
        if (m && m.version === f.version) return m.rows;
        const v = f.view, rows = [{ kind: 'all', key: 'all' }];
        if (v) {
            v.ecus.forEach((e) => e.dtcs.forEach((d) => rows.push({ kind: 'dtc', key: e.addr + d.code + d.mem, addr: e.addr, d })));
            v.ecus.filter((e) => e.nrc != null).forEach((e) => rows.push({ kind: 'unit', key: 'u' + e.addr, addr: e.addr, nrc: e.nrc }));
            v.silent.forEach((a) => rows.push({ kind: 'unit', key: 'u' + a, addr: a, nrc: null }));
        }
        // the same row stays selected in a new reading; an open menu belonged to the old one
        const l = this.at('mem'), was = m && m.rows[l.sel], i = was ? rows.findIndex((r) => r.key === was.key) : -1;
        this.made = { version: f.version, rows, faults: v ? v.ecus.reduce((n, e) => n + e.dtcs.length, 0) : 0, units: v ? v.ecus.filter((e) => e.dtcs.length).length : 0 };
        l.size(rows.length); l.select(Math.max(0, i));
        this.menu = null;
        return rows;
    }
    _openMenu(row) {
        if (!row) return;
        if (this.f.busy === 'clear') { this.app.shell.open('faultclear', 'result'); return; }
        const app = this.app, f = this.f, back = { label: tr('flt.do.back'), run: () => { this.menu = null; } }, list = new U.List(7);
        const go = (fn) => () => { this.menu = null; fn(); };
        let title, items;
        if (row.kind === 'all') {
            title = tr('flt.memory');
            const yes = (on) => tr(on ? 'flt.yes' : 'flt.no'), held = () => !!f.busy || !!app.occupied('faults');
            items = () => [
                { label: tr(f.view ? 'flt.do.scan' : 'flt.do.first'), note: tr(held() ? 'err.busy' : 'flt.n.read'), off: held(), run: go(() => f.scan()) },
                { label: tr('flt.do.clearall'), note: tr(held() ? 'err.busy' : f.targets().length ? 'flt.n.clear' : 'flt.n.off'), off: held() || !f.targets().length, run: go(() => f.clear(null)) },
                { label: tr('flt.do.history', yes(app.settings.get('history') === true)), note: tr('flt.n.scope'), run: () => app.settings.set('history', app.settings.get('history') !== true) },
                { label: tr('flt.do.info', yes(f.info)), note: tr('flt.n.scope'), run: () => { f.info = !f.info; } }, back,
            ];
        } else {
            const u = app.units.any(row.addr), a = row.addr;
            title = row.d ? u.abbr + '  ' + row.d.code : u.abbr;
            items = () => (row.d ? [{ label: tr('flt.do.detail'), note: tr('flt.n.detail'), run: go(() => f.open(a, row.d.code, row.d.mem)) }] : []).concat(unitActions(app, a, go), [back]);
        }
        list.size(items().length);
        this.menu = { title, items, list, row: this.at('mem').sel };
    }
    _mem(cv, hit) {
        const f = this.f, rows = this._rows(), v = f.view, l = this.at('mem').size(rows.length), old = f.isSaved || !!f.busy;
        const cols = [{ label: tr('flt.code'), x: 45, size: 28, bold: true }, { label: tr('flt.text'), x: 190, w: 560, size: 28 }, { label: tr('flt.mark'), x: 772, size: 23 }, { label: tr('flt.unit'), x: 870, w: 130, size: 26 }, { label: tr(f.isSaved ? 'flt.state.saved' : 'flt.state'), x: 1164, align: 'right', size: 26 }];
        const end = U.table(cv, cols, l, (i, k) => {
            const r = rows[i];
            if (r.kind === 'all') return k === 0 ? tr('flt.all') : k === 1 ? this._sum() : k === 4 ? this._when() : null;
            if (k === 3) return this.app.units.any(r.addr).abbr;
            if (r.kind === 'unit') return k === 0 ? '—' : k === 1 ? (r.nrc == null ? tr('flt.silent') : tr('flt.refused', this._nrc(r.nrc))) : k === 4 ? { t: tr('flt.unread'), color: C.amberText } : null;
            if (k === 0) return r.d.code;
            if (k === 1) return f.text(r.addr, r.d.code);
            if (k === 2) return f.isNew(r.addr, r.d) ? { t: tr('flt.new'), color: C.red } : f.ignored(r.d.code) ? { t: tr('flt.ignore'), color: C.dim } : r.d.mem === 'info' ? { t: tr('flt.info'), color: C.dim } : null;
            const s = state(r.d.status);
            return { t: tr(s.label), color: SEV[s.sev] };
        }, { hit, onRow: (i) => this.tap('mem', i), off: (i) => i > 0 && old });
        if (rows.length === 1) this._empty(cv, end);
        if (this.menu && this.menu.row !== l.sel) this.menu = null;          // the scroll bar chose another row
        const D = U.detail(cv, this.menu ? tr('flt.menu') + '  ' + this.menu.title : this._title(rows[l.sel]));
        if (this.menu) {
            const it = this.menu.items(), sel = this.menu.list.sel, y = actions(cv, D, D.y + 64, hit, it.map((q, i) => Object.assign({}, q, { run: () => { this.menu.list.select(i); q.run(); } })), sel);
            if (it[sel] && it[sel].note) U.para(cv, it[sel].note, D.x + 27, y + 26, 24, C.dim, D.w - 54, 32, 2);
            return;
        }
        if (l.sel === 0) this._summary(cv, D, v); else this._row(cv, D, rows[l.sel]);
        foot(cv, D, hit, tr(f.busy === 'clear' ? 'flt.res.show' : 'flt.menu'), () => this._openMenu(rows[l.sel]), { primary: true });
    }
    _nrc(n) { const k = 'nrc.' + hex(n); return S.table[k] ? tr(k) : '0x' + hex(n); }
    _title(r) { if (r.kind === 'all') return tr('flt.memory'); const u = this.app.units.any(r.addr); return (r.d ? r.d.code + '  ' : '') + u.abbr + '  ' + u.name; }
    /** "no faults" only for a reading of every unit with the ignition on; else what was read, and what was not */
    _sum() {
        const f = this.f, v = f.view, n = f.unread;
        if (!v) return tr('flt.sum.unread');
        if (this.made.faults) return tr('flt.sum', this.made.faults, this.made.units);
        if (v.ign === false) return tr('flt.sum.off');
        return n ? tr('flt.sum.part', v.ecus.filter((e) => e.nrc == null).length, n) : tr(v.ign ? 'flt.sum.none' : 'flt.sum.unsure');
    }
    /** what is missing for the reading to be the whole truth, or null */
    _lack() { const f = this.f, v = f.view; return !v ? null : v.ign === false ? tr('flt.lack.off') : f.unread ? tr('flt.lack.units', f.unread) : v.ign ? null : tr('flt.lack.unsure'); }
    _when() {
        const f = this.f;
        if (f.busy) return tr(f.busy === 'clear' ? 'flt.clearing' : 'flt.reading');
        return !f.view ? '—' : f.isSaved ? tr('flt.saved') : stamp(f.view.at).slice(11);
    }
    _progress() { const f = this.f; return f.expected ? tr('flt.busy.of', f.replies, Math.max(f.expected, f.replies)) : tr('flt.busy.count', f.replies); }
    /** nothing but the summary in the table: why */
    _empty(cv) {
        const f = this.f, y = 352;
        if (f.busy) {
            note(cv, y, tr('flt.busy.scan'), C.text);
            cv.fillRect(45, y + 34, 700, 26, '#8FAF8A').fillRect(46, y + 35, 698, 24, '#EEF1EE').fillRect(46, y + 35, 698 * Math.min(1, f.replies / Math.max(1, f.expected, f.replies)), 24, C.teal);
            U.text(cv, this._progress(), 45, y + 104, 27, C.dim);
        } else if (f.problem) note(cv, y, tr('flt.p.' + f.problem), C.red);
        else if (f.view) {
            const lack = this._lack(), end = U.para(cv, tr('flt.none', f.view.ecus.filter((e) => e.nrc == null).length), 88, y, 30, C.text, 1060);
            U.square(cv, 45, y - 24, lack ? 'warn' : 'ok', 26);
            if (lack) U.para(cv, lack, 88, end, 30, C.amberText, 1060);
        } else note(cv, y, tr(this.app.units.busy ? 'flt.wait.units' : 'flt.wait'));
    }
    _summary(cv, D, v) {
        const f = this.f, x = D.x + 27, d = f.diff;
        if (!v) U.text(cv, tr('flt.sum.unread'), x, D.y + 110, 38, C.dim);
        else {
            U.big(cv, x, D.y + 134, String(this.made.faults), tr('flt.count'), { size: 84 });
            const y = facts(cv, D, D.y + 184, [
                [tr('flt.units'), tr('flt.units.v', v.ecus.length, this.made.units)], [tr('flt.at'), stamp(v.at) + (f.isSaved ? '  ' + tr('flt.saved') : ''), f.isSaved ? C.red : null],
                [tr('flt.diff'), d ? tr('flt.diff.v', d.fresh.size, d.gone.length) : tr('flt.diff.no'), d && d.fresh.size ? C.red : null], [tr('flt.scope'), tr(v.mask === 0xFF ? 'flt.scope.all' : 'flt.scope.now') + (v.info ? tr('flt.scope.info') : '')],
            ], 170, 36);
            const say = f.busy ? [this._when() + '  ' + (f.busy === 'scan' ? this._progress() : ''), C.dim] : f.problem ? [tr('flt.p.' + f.problem), C.red] : f.isSaved ? [tr('flt.saved.note'), C.red] : v.partial ? [tr('flt.partial'), C.red] : this._lack() ? [this._lack(), C.amberText] : null;
            if (say) U.para(cv, say[0], x, y + 2, 23, say[1], D.w - 54, 29, 2);
            else if (d && d.gone.length) U.para(cv, tr('flt.gone', this._gone(d)), x, y + 2, 23, C.dim, D.w - 54, 29, 2);
        }
    }
    /** the faults of the reading before that are not there any more, by unit */
    _gone(d) {
        const by = new Map();
        d.gone.forEach((x) => by.set(x.addr, (by.get(x.addr) || []).concat(x.code)));
        return Array.from(by.entries()).map((e) => this.app.units.any(e[0]).abbr + ' ' + e[1].join(' ')).join(', ');
    }
    _row(cv, D, r) {
        const f = this.f, x = D.x + 27, w = D.w - 54;
        if (r.kind === 'unit') { U.para(cv, r.nrc == null ? tr('flt.silent') : tr('flt.refused', this._nrc(r.nrc)), x, D.y + 96, 28, C.text, w, 40, 4); return; }
        U.para(cv, f.text(r.addr, r.d.code), x, D.y + 90, 28, C.text, w, 38, 3);
        const bits = U.wrap(cv, setBits(r.d.status).map((i) => tr('flt.bit' + i)).join(S.lang === 'zh' ? '，' : ', '), 24, w - 150, 2), y = D.y + 214, y2 = y + 36 + 34 * (Math.max(1, bits.length) - 1);
        U.text(cv, tr('flt.bits'), x, y, 25, C.dim);
        bits.forEach((b, i) => U.text(cv, b, x + 150, y + i * 34, 24));
        const d = f.diff;
        facts(cv, D, y2, [
            [tr('flt.mem'), tr('flt.mem.' + r.d.mem)], [tr('flt.diff'), d ? tr(f.isNew(r.addr, r.d) ? 'flt.isnew' : 'flt.isold') : tr('flt.diff.no')],
        ], 150, 36);
        if (f.ignored(r.d.code)) U.text(cv, U.cut(cv, tr('flt.ignore.note'), 23, w), x, y2 + 72, 23, C.dim);
    }

    /* ---------- Check Control ---------- */
    /** the cluster's interface is only watched while this shows: held in the background it disturbed other apps */
    _ccStart() {
        const cc = this.cc = { active: new Map(), names: new Map(), heardActive: false, at: Date.now(), stops: [], rows: null };
        const walk = (o, fn) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) { o.forEach((x) => walk(x, fn)); return; } fn(o); Object.keys(o).forEach((k) => walk(o[k], fn)); };
        const active = (v) => {
            if (v == null) return;
            cc.heardActive = true; cc.rows = null;
            walk(v, (o) => { if (o.ccmId === undefined) return; if (o.activeState === 'AKTIV' || o.activeState === 0) cc.active.set(o.ccmId, { addr: o.requestorDiagAddr, reason: String(o.reason) }); else cc.active.delete(o.ccmId); });
        };
        const names = (v) => {
            cc.rows = null;
            walk(v, (o) => { const id = o.cCIdentifer !== undefined ? o.cCIdentifer : o.cCIdentifier, n = String(o.cCShortName || o.cCName || '').replace(/[\x00-\x1f\x7f]/g, '').trim(); if (id !== undefined && n) cc.names.set(id, { name: n, color: String(o.cCColor) }); });
        };
        if (this.app.demo()) { const d = DEMO.cc(S.lang); active(d.basicList); names(d.ccList); return; }
        cc.stops = [this.app.car.hold('de.bmw.infotainment.checkcontrol.CheckControlMaster', { basicList: active }), this.app.car.hold('de.bmw.infotainment.KombiInterface_2', { ccList: names, newCCMessage: names })];
    }
    _ccStop() { if (this.cc) this.cc.stops.forEach((s) => s()); this.cc = null; }
    /** the active messages; when the car does not say which are active, all it named, marked so */
    _messages() {
        const cc = this.cc;
        if (!cc) return [];
        if (!cc.rows) {
            const ids = cc.heardActive ? Array.from(cc.active.keys()) : Array.from(cc.names.keys());
            cc.rows = ids.map((id) => Object.assign({ id, addr: null, reason: null }, cc.active.get(id), cc.names.get(id) || { name: null, color: null }));
        }
        return cc.rows;
    }
    _goto(m) {
        if (!m) return;
        const i = m.addr == null ? -1 : this._rows().findIndex((r) => r.kind === 'dtc' && r.addr === m.addr);
        if (i < 0) { this.app.shell.toast(tr('flt.cc.nof')); return; }
        this.at('mem').select(i); this.app.shell.open('faults', 'mem');
    }
    _level(m) { const k = 'flt.cc.' + m.color; return S.table[k] ? { t: tr(k), color: m.color === 'RED' ? C.red : m.color === 'YELLOW' || m.color === 'ORANGE' ? C.amberText : m.color === 'GREEN' ? C.greenText : C.dim } : { t: '—' }; }
    _from(m) { return m.reason === 'DTC_MESSAGE' ? tr('flt.cc.dtc') : m.reason === 'CC_MESSAGE' ? tr('flt.cc.own') : tr('flt.cc.unknown'); }
    _abbr(m) { return typeof m.addr === 'number' ? this.app.units.any(m.addr).abbr : '—'; }
    _cc(cv, hit) {
        const cc = this.cc, ms = this._messages(), l = this.at('cc').size(ms.length), m = ms[l.sel];
        U.table(cv, [{ label: tr('flt.cc.id'), x: 45, size: 28, bold: true }, { label: tr('flt.cc.msg'), x: 160, w: 480 }, { label: tr('flt.unit'), x: 670, w: 130, size: 26 }, { label: tr('flt.cc.from'), x: 820, w: 220, size: 26 }, { label: tr('flt.cc.level'), x: 1164, align: 'right', size: 26 }], l, (i, k) => {
            const q = ms[i];
            return k === 0 ? String(q.id) : k === 1 ? q.name || tr('flt.cc.noname', q.id) : k === 2 ? this._abbr(q) : k === 3 ? this._from(q) : this._level(q);
        }, { hit, onRow: (i) => this.tap('cc', i) });
        if (!ms.length) {
            // only the list of the active ones can say that there is none
            if (cc && cc.heardActive) { U.square(cv, 45, 271, 'ok', 26); U.text(cv, tr('flt.cc.none'), 88, 295, 30); } else note(cv, 295, tr(cc && Date.now() - cc.at < CC_WAIT_MS ? 'flt.cc.wait' : 'flt.cc.nodata'));
        }
        const D = U.detail(cv, tr('flt.cc')), x = D.x + 27;
        if (!m) return;
        U.para(cv, m.name || tr('flt.cc.noname', m.id), x, D.y + 98, 34, C.text, D.w - 54, 46, 3);
        const lv = this._level(m), u = typeof m.addr === 'number' ? this.app.units.any(m.addr) : null;
        const y = facts(cv, D, D.y + 252, [[tr('flt.cc.level'), lv.t, lv.color], [tr('flt.unit'), u ? u.abbr + '  ' + u.name : '—'], [tr('flt.cc.from'), this._from(m)], [tr('flt.cc.id'), String(m.id)]], 150, 38);
        U.para(cv, tr(cc.heardActive ? 'flt.cc.hint' : 'flt.cc.list'), x, y + 4, 23, cc.heardActive ? C.dim : C.red, D.w - 54, 30, 2);
    }

    /* ---------- answer times ---------- */
    _units() { const us = this.app.units; return this.order.length === us.list.length ? this.order.map((a) => us.any(a)) : us.list; }
    /** slowest first, once: rows must not jump while someone turns through them */
    _sort() { const t = this.f.timing.list().map((x) => x.addr); this.order = this.app.units.list.map((u) => u.addr).sort((a, b) => { const i = t.indexOf(a), k = t.indexOf(b); return (i < 0 ? 999 : i) - (k < 0 ? 999 : k); }); }
    async _measure(us) {
        const run = this.run = { unit: null }, link = this.app.link, on = () => this.run === run && link === this.app.link;
        if (!link || !link.available || !us[0]) { this.run = null; this.app.shell.toast(tr(link && link.available ? 'tree.nobody' : 'err.link'), true); return; }
        for (const u of us) {
            run.unit = u;
            for (let i = 0; i < TIMES && on(); i++) {
                const r = await link.ask(u.addr, 0x22, [0xF1, 0x50], { urgent: true, tag: 'flt-time', ms: 1500 });
                if (!on()) return;
                if (r.why === 'held' || r.why === 'link') { this.app.shell.toast(this.app.why(r), true); this.run = null; return; }
                if (r.uds) this.mute.delete(u.addr); else if (r.why === 'silent') this.mute.add(u.addr);
                if (!r.uds) { if (us.length === 1) this.app.shell.toast(u.abbr + '  ' + this.app.why(r), true); break; }
            }
            if (!on()) return;
        }
        this.run = null;
        if (us.length > 1) this._sort();
    }
    _time(cv, hit) {
        const us = this._units(), l = this.at('time').size(us.length + 1), T = this.f.timing, by = {}, ms = (n) => (n == null ? '—' : String(Math.round(n)));
        T.list().forEach((t) => { by[t.addr] = t; });
        const col = (n) => (n > VERY_SLOW_MS ? C.red : n > SLOW_MS ? C.amberText : null);
        U.table(cv, [{ label: tr('flt.unit'), x: 45, bold: true }, { label: tr('flt.t.name'), x: 210, w: 340, size: 28 }, { label: tr('flt.t.avg') + ' ms', x: 680, align: 'right', bold: true }, { label: tr('flt.t.max') + ' ms', x: 820, align: 'right', size: 28 }, { label: tr('flt.t.last') + ' ms', x: 960, align: 'right', size: 28 }, { label: tr('flt.t.n'), x: 1040, align: 'right', size: 28 }, { label: tr('flt.t.pend'), x: 1164, align: 'right', size: 28 }], l, (i, k) => {
            if (i === 0) return k === 0 ? tr('flt.all') : k === 1 ? { t: tr('flt.t.all') } : null;
            const u = us[i - 1], t = by[u.addr];
            if (k === 0) return u.abbr;
            if (k === 1) return u.name;
            if (this.mute.has(u.addr)) return k === 2 ? { t: tr('err.silent'), color: C.amberText, size: 26 } : null;
            if (!t) return k === 2 ? '—' : null;
            return k === 2 ? { t: ms(t.avg), color: col(t.avg) } : k === 3 ? { t: ms(t.max), color: col(t.max) } : k === 4 ? ms(t.last) : k === 5 ? String(t.n) : String(t.pending);
        }, { hit, onRow: (i) => this.tap('time', i) });
        const u = l.sel ? us[l.sel - 1] : null, t = u && by[u.addr], D = U.detail(cv, u ? u.abbr + '  ' + u.name : tr('flt.time')), x = D.x + 27, w = D.w - 54;
        if (u && this.mute.has(u.addr)) U.text(cv, tr('err.silent'), x, D.y + 118, 40, C.amberText);
        else if (u) U.big(cv, x, D.y + 128, t ? ms(t.avg) : '—', t ? tr('flt.t.ms') : tr('flt.t.no'), { size: 76, color: t && col(t.avg), unitSize: 32 });
        else U.big(cv, x, D.y + 128, String(T.total), tr('flt.t.sent'), { size: 76, unitSize: 32 });
        U.para(cv, tr('flt.t.note'), x, D.y + 170, 23, C.dim, w, 30, 3);
        const rate = T.perSecond(), most = Math.max.apply(null, rate), top = Math.max(4, most), gy = D.y + 278, gh = 84;
        U.text(cv, U.cut(cv, tr('flt.t.rate', most), 23, w), x, D.y + 266, 23, C.dim);
        cv.fillRect(x, gy, w, gh, '#F6F7F7').fillRect(x, gy + gh - 1, w, 1, '#CDD2D1');
        rate.forEach((n, i) => { if (n) cv.fillRect(x + i * w / 60 + 1, gy + gh - 1 - (gh - 6) * n / top, w / 60 - 2, (gh - 6) * n / top, C.teal); });
        const running = this.run && this.run.unit;
        foot(cv, D, hit, running ? tr('flt.t.run', running.abbr) : tr(u ? 'flt.t.go' : 'flt.t.all'), () => this.press('time', l.sel), { primary: !running });
    }
}

/** what can be done with one unit's fault memory; go(fn) wraps what an action does */
function unitActions(app, addr, go) {
    const f = app.svc.faults, u = app.units.any(addr), some = f.targets(addr).length > 0, held = !!f.busy || !!app.occupied('faults');
    const out = [
        { label: tr('flt.do.read', u.abbr), note: tr(held ? 'err.busy' : 'flt.n.read'), off: held, run: go(() => f.read(addr).then((r) => { if (!r.ok) app.shell.toast(u.abbr + '  ' + app.why(r), true); })) },
        { label: tr('flt.do.clear', u.abbr), note: tr(held ? 'err.busy' : some ? 'flt.n.clear' : 'flt.n.off'), off: held || !some, run: go(() => f.clear(addr)) },
    ];
    if (app.unitPage) out.push({ label: tr('flt.do.unit', u.abbr), run: go(() => app.openUnit(addr)) });
    return out;
}

/** a page reached from the fault list: its first sub tab is the way back */
class FromList extends Page {
    constructor(app) { super(app); this.f = app.svc.faults; this.tabId = 'faults'; }
    back() { this.app.shell.open('faults', 'mem'); }
    hints(sub) { return HINTS(this.pressHint(sub)); }
}

class FaultPage extends FromList {
    /** where it was opened from: the fault page of a unit, or the list of all */
    back() { const q = this.f.from; if (q) this.app.shell.open(q.id, q.sub); else super.back(); }
    constructor(app) { super(app); this.timer = null; this.got = null; this.on = false; }
    subs() { return [{ id: 'list', label: tr('flt.do.back') }, { id: 'info', label: tr('flt.d.info') }, { id: 'snap', label: tr('flt.d.snap') }, { id: 'ext', label: tr('flt.d.ext') }]; }
    enter(sub) {
        if (sub === 'list') { this.back(); return; }
        this.on = true; this._load(); this.timer = setInterval(() => this._load(), 300);
    }
    leave() { this.on = false; clearInterval(this.timer); this.timer = null; if (this.app.link) this.app.link.drop('fault'); }
    /** the stored data of the picked fault, once per reading; not from a kept one, whose car may be another by now */
    _load() {
        const f = this.f, p = this.f.pickedNow, link = this.app.link;
        if (!p || f.isSaved || f.busy || !link || !link.available || link.parked) return;
        const key = f.version + ':' + p.e.addr + ':' + p.d.code, going = () => this.on && this.got === g;
        if (this.got && this.got.key === key && (this.got.busy || this.got.c || this.got.failed)) return;
        const g = this.got = { key, busy: true, c: null, failed: null };
        f.details(p.e.addr, p.d.code, going).then((c) => { g.c = c; g.busy = false; }, (e) => { g.busy = false; if (e.message !== 'left') { g.failed = e.message; this.app.log.warn('fault details: ' + e.message); } });
    }
    _again() { const p = this.f.pickedNow; if (!p || (this.got && this.got.busy)) return; this.f.forget(p.e.addr, p.d.code); this.got = null; this._load(); }
    _snaps() { const c = this.got && this.got.c; return c ? c.snapshots.filter((s) => s.did !== null) : []; }
    _ext() { const c = this.got && this.got.c, d = c && c.extended ? c.extended.data : [], out = []; for (let i = 0; i < d.length; i += 8) out.push({ at: i, data: d.slice(i, i + 8) }); return out; }
    _actions() {
        const f = this.f, p = f.pickedNow, go = (fn) => fn;
        return (p ? unitActions(this.app, p.e.addr, go) : []).concat([{ label: tr('flt.do.back'), run: () => this.back() }]);
    }
    list(sub) { return this.at(sub).size(sub === 'snap' ? this._snaps().length : sub === 'ext' ? this._ext().length : this._actions().length); }
    pressHint(sub) { return sub === 'info' ? 'h.run' : 'h.flt.again'; }
    press(sub, i) { if (sub !== 'info') { this._again(); return; } const q = this._actions()[i]; if (q && !q.off) q.run(); }
    draw(cv, sub, hit) {
        const p = this.f.pickedNow;
        if (sub === 'info') this._info(cv, hit, p); else if (sub === 'snap') this._snap(cv, hit, p); else this._extended(cv, hit, p);
    }
    _info(cv, hit, p) {
        const f = this.f, T = L.table, x = 45, w = T.w - 48, pk = f.picked;
        const u = pk && this.app.units.any(pk.addr), type = pk && f.type(pk.addr);
        cv.fillRect(T.x, T.y, T.w, T.head, C.head);
        U.text(cv, u ? U.cut(cv, [u.abbr, u.name, type, u.hex].filter(Boolean).join('   '), 24, w) : tr('flt.d.info'), x, T.y + 28, 24, C.onDark);
        if (pk) {
            const s = p && state(p.d.status);
            U.text(cv, pk.code, x, 290, 50, C.text, { bold: true });
            if (s) U.text(cv, tr(s.label), 1176, 290, 32, SEV[s.sev], { align: 'right' });
            let y = U.para(cv, f.text(pk.addr, pk.code), x, 336, 32, C.text, w, 40, 2);
            const en = S.lang === 'zh' && f.original(pk.addr, pk.code);
            if (en) y = U.para(cv, en, x, y - 5, 24, C.dim, w, 30, 2);
        }
        if (p) {
            cv.fillRect(x, 458, w, 1, '#B5B9B8');
            U.text(cv, tr('flt.d.status') + '  0x' + hex(p.d.status), x, 490, 25, C.dim);
            if (f.ignored(p.d.code)) U.text(cv, tr('flt.ignore.note'), 1176, 490, 23, C.amberText, { align: 'right' });
            for (let i = 0; i < 8; i++) {
                const bx = x + (i >> 2) * 566, by = 526 + (i % 4) * 33, on = !!(p.d.status & (1 << i));
                U.square(cv, bx, by - 19, on ? (i === 0 || i === 7 ? 'bad' : 'warn') : 'wait', 22);
                U.text(cv, U.cut(cv, tr('flt.bit' + i), 25, 500), bx + 36, by, 25, on ? C.text : C.off);
            }
        } else U.para(cv, this._missing(), x, pk ? 500 : 295, 30, C.dim, w);
        const D = U.detail(cv, tr('flt.menu')), d = f.diff;
        let y = D.y + 84;
        if (p) {
            y = facts(cv, D, y, [[tr('flt.mem'), tr('flt.mem.' + p.d.mem)], [tr('flt.diff'), d ? tr(f.isNew(p.e.addr, p.d) ? 'flt.isnew' : 'flt.isold') : tr('flt.diff.no')], [tr('flt.at'), stamp(p.e.at || f.view.at) + (f.isSaved ? '  ' + tr('flt.saved') : ''), f.isSaved ? C.red : null]], 150, 35);
        }
        actions(cv, D, y - 6, hit, this._actions(), this.list('info').sel);
    }
    /** why the picked fault is not there: gone only when its unit was read without it */
    _missing() {
        const pk = this.f.picked, v = this.f.view;
        return tr(!pk ? 'flt.d.pick' : v && v.ecus.some((e) => e.addr === pk.addr && e.nrc == null) ? 'flt.d.gone' : 'flt.d.unread');
    }
    /** why there is nothing to show of what: 'snap' | 'ext'; null when there is */
    _why(what, p) {
        const g = this.got, link = this.app.link, f = this.f;
        if (!p) return this._missing();
        if (f.isSaved) return tr('flt.saved.note');
        if (!link || !link.available) return tr('flt.p.link');
        if (link.parked) return tr('flt.p.held');
        if (!g || g.busy || (!g.c && !g.failed)) return tr('flt.d.busy');         // (left while it was read: it is read again)
        if (g.failed) return tr('flt.d.err', tr('err.transport'));
        const c = g.c, r = c.refused, say = (n) => { const k = 'nrc.' + hex(n); return tr('err.refused', S.table[k] ? tr(k) : '0x' + hex(n)); };
        if (what === 'ext') return r.extended !== undefined ? say(r.extended) : c.silent.indexOf('extended data') >= 0 ? tr('err.silent') : c.extended && c.extended.data.length ? null : tr('flt.d.noext');
        if (r.snapshots !== undefined) return say(r.snapshots);
        if (c.silent.indexOf('snapshot list') >= 0) return tr('err.silent');
        return this._snaps().length ? null : this._parts(c) ? tr('flt.d.part') : tr('flt.d.nosnap');
    }
    /** a record was refused or not answered */
    _parts(c) { return Object.keys(c.refused).concat(c.silent).some((k) => /^snapshot \d/.test(k)); }
    _head() { const pk = this.f.picked; return pk ? pk.code + '  ' + this.app.units.any(pk.addr).abbr : tr('flt.d.info'); }
    _snap(cv, hit, p) {
        const why = this._why('snap', p), s = why ? [] : this._snaps(), l = this.at('snap').size(s.length), r = s[l.sel], c = this.got && this.got.c;
        const num = (b) => { const n = asNumber(b); return n == null ? '—' : String(n); };
        const end = U.table(cv, [{ label: tr('flt.d.rec'), x: 45, bold: true }, { label: tr('flt.d.id'), x: 180, bold: true, size: 28 }, { label: tr('flt.d.len'), x: 400, align: 'right', size: 28 }, { label: tr('flt.d.hex'), x: 450, w: 520, size: 28 }, { label: tr('flt.d.num'), x: 1164, align: 'right' }], l,
            (i, k) => [String(s[i].record), hex(s[i].did, 4), String(s[i].data.length), hexOf(s[i].data), s[i].count > 1 ? '—' : num(s[i].data)][k], { hit, onRow: (i) => this.tap('snap', i) });
        if (why) note(cv, 295, why);
        else if (s.length < l.rows && this._parts(c)) note(cv, end - 14, tr('flt.d.part'), C.amberText);
        const D = U.detail(cv, r ? tr('flt.d.recn', r.record) + '  ' + this._head() : this._head()), x = D.x + 27;
        if (r) {
            U.text(cv, 'ID ' + hex(r.did, 4), x, D.y + 92, 34, C.text, { bold: true });
            U.text(cv, tr('flt.d.bytes', r.data.length), D.x + D.w - 27, D.y + 92, 26, C.dim, { align: 'right' });
            this._dump(cv, x, D.y + 136, r.data, 4);
            const say = (r.count > 1 ? [tr('flt.d.more', r.count)] : []).concat(c.ids.length > MAX_RECORDS ? [tr('flt.d.first', c.ids.length, MAX_RECORDS)] : []);
            say.forEach((q, i) => U.text(cv, U.cut(cv, q, 23, D.w - 54), x, D.y + 268 + i * 26, 23, C.amberText));
        }
        this._foot(cv, D, hit, 'flt.d.raw', !p);
    }
    _extended(cv, hit, p) {
        const why = this._why('ext', p), rows = why ? [] : this._ext(), l = this.at('ext').size(rows.length), r = rows[l.sel];
        U.table(cv, [{ label: tr('flt.d.off'), x: 45, bold: true }, { label: tr('flt.d.hex'), x: 180, size: 30 }, { label: tr('flt.d.num'), x: 1164, align: 'right', size: 26 }], l,
            (i, k) => [String(rows[i].at), hexOf(rows[i].data), rows[i].data.join('  ')][k], { hit, onRow: (i) => this.tap('ext', i) });
        if (why) note(cv, 295, why);
        const D = U.detail(cv, tr('flt.d.ext') + '  ' + this._head());
        if (r) { const n = this.got.c.extended.data.length; U.big(cv, D.x + 27, D.y + 134, String(n), tr('flt.d.bytes', '').trim(), { size: 84 }); }
        this._foot(cv, D, hit, 'flt.d.rawext', !p);
    }
    _dump(cv, x, y, data, max) {
        for (let i = 0; i < max && i * 8 < data.length; i++) U.text(cv, i === max - 1 && data.length > max * 8 ? hexOf(data.slice(i * 8, i * 8 + 7)) + ' ...' : hexOf(data.slice(i * 8, i * 8 + 8)), x, y + i * 34, 28);
    }
    _foot(cv, D, hit, key, off) {
        U.para(cv, tr(key), D.x + 27, D.y + 318 - (S.lang === 'zh' ? 0 : 6), 22, C.dim, D.w - 54, 28, 3);
        foot(cv, D, hit, tr('flt.do.again'), () => this._again(), { off: off || !this.got || this.got.busy });
    }
}

/** a clear, unit by unit while it runs, then its result */
class ClearPage extends FromList {
    constructor(app) { super(app); this.work = -1; }
    subs() { return [{ id: 'list', label: tr('flt.do.back') }, { id: 'result', label: tr('flt.res') }]; }
    enter(sub) { if (sub === 'list') this.back(); }
    get job() { return this.f.job; }
    get running() { return !!this.job && this.job.phase !== 'done'; }
    list(sub) { return this.at(sub).size(this.job ? this.job.units.length : 0); }
    pressHint() { return this.running && this.job.phase === 'clear' ? 'h.flt.stop' : 'h.back'; }
    press() {
        if (!this.running || this.job.phase !== 'clear') { this.back(); return; }
        if (Date.now() - this.job.at > PRESS_MS) this.f.stop();
    }
    tap(sub, i) { this.list(sub).select(i); }
    /** the unit under way is the selected one; at the end the first that is not clean */
    _follow(us, l) {
        const n = this.running ? us.findIndex((u) => u.state === 'run') : -2;
        if (n === this.work || n === -1) return;
        if (n >= 0) l.select(n); else if (this.work >= 0) l.select(Math.max(0, us.findIndex((u) => u.state !== 'ok' || u.after !== 0)));
        this.work = n;
    }
    /** one unit's result: { t, color, say } */
    _res(u) {
        if (u.state === 'bad' && u.after === 0) return { t: tr('flt.res.free'), color: C.greenText, say: tr('flt.res.freev') };
        if (u.state === 'bad') return { t: tr('flt.res.bad'), color: C.red, say: tr('flt.res.badv', this.app.why(u.r)) + (u.r.nrc === 0x22 ? tr('flt.res.bad22') : '') };
        if (u.state !== 'ok') return { t: tr('flt.res.' + u.state), color: u.state === 'run' ? C.tealDark : C.dim, say: tr('flt.res.' + u.state + 'v') };
        if (u.after) return { t: tr('flt.res.left'), color: C.amberText, say: tr('flt.res.leftv', u.left.join(', ')) };
        return { t: tr('flt.res.ok'), color: C.greenText, say: tr(u.after === 0 ? 'flt.res.okv' : this.running ? 'flt.res.okwait' : 'flt.res.nov') };
    }
    draw(cv, sub, hit) {
        const job = this.job, us = job ? job.units : [], l = this.list('result'), done = us.filter((u) => u.state === 'ok').length;
        this._follow(us, l);
        U.table(cv, [{ label: tr('flt.unit'), x: 45, bold: true }, { label: tr('flt.t.name'), x: 210, w: 390 }, { label: tr('flt.res.before'), x: 720, align: 'right' }, { label: tr('flt.res.result'), x: 770, w: 260, size: 28 }, { label: tr('flt.res.after'), x: 1164, align: 'right' }], l, (i, k) => {
            const u = us[i], n = this.app.units.any(u.addr);
            return k === 0 ? n.abbr : k === 1 ? n.name : k === 2 ? String(u.before) : k === 3 ? this._res(u) : u.after == null ? '—' : { t: String(u.after), color: u.after ? C.red : C.greenText };
        }, { hit, onRow: (i) => this.tap('result', i) });
        if (!job) note(cv, 295, tr('flt.res.none'));
        const u = us[l.sel], open = us.some((q) => q.r && q.r.sessionOpen), D = U.detail(cv, u ? this.app.units.any(u.addr).abbr + '  ' + tr('flt.res') : tr('flt.res')), x = D.x + 27, w = D.w - 54;
        if (!u) return;
        const r = this._res(u);
        U.text(cv, r.t, x, D.y + 100, 38, r.color);
        U.para(cv, r.say, x, D.y + 146, 26, C.text, w, 36, 3);
        cv.fillRect(x, D.y + 250, w, 14, '#D3D7D6').fillRect(x, D.y + 250, w * us.filter((q) => q.state !== 'wait' && q.state !== 'run').length / us.length, 14, C.teal);
        U.text(cv, tr('flt.res.sum', done, us.length), x, D.y + 296, 26);
        const say = this.running ? [tr(job.phase === 'scan' ? 'flt.res.scan' : 'flt.res.busy'), C.red] : us.some((q) => q.state === 'skip') ? [tr(job.blocked ? 'flt.res.blocked' : 'flt.res.stopped'), C.red] : open ? [tr('flt.res.session'), C.amberText] : job.kept === true ? [tr('flt.res.kept'), C.dim] : job.kept === false ? [tr('flt.res.notkept'), C.red] : null;
        if (say) U.para(cv, say[0], x, D.y + 332, 24, say[1], w, 32, 2);
        const stop = this.running && job.phase === 'clear';
        foot(cv, D, hit, tr(stop ? 'flt.do.stop' : 'flt.do.back'), () => this.press(), { danger: stop, primary: !stop });
    }
}
module.exports = { FaultsPage, FaultPage, ClearPage };
