'use strict';
/**
 * The page of one control unit. It has a fixed address (the four main tabs) or the one it was opened for (the page of any
 * other unit, under the tab of the unit list). What it can show depends on the unit that answers: its sub tabs are Views.
 */
const { tr } = require('./strings');
const { Page } = require('./page');
const { List } = require('./ui');
const { notice, nobody } = require('./unit_view');
const { ValuesView } = require('./unit_values');
const { IdentView, FaultsView } = require('./unit_info');
const { TyresView } = require('./unit_tyres');
const { ClutchView, ShiftView, HeatView } = require('./unit_gearbox');

const TICK_MS = 200, DSC = 0x29, VTG = 0x19, EGS = 0x18, KOMBI = 0x60;

class UnitPage extends Page {
    constructor(app, addr) { super(app); this.addr = addr; this.views = {}; this.cur = null; this.timer = null; this.empty = new List(); }
    /** the unit once its values are known too: they are set a moment after it answered, and the sub tabs depend on both */
    get unit() { return this.app.values.units[this.addr] ? this.app.units.get(this.addr) : null; }
    /** another unit on the same page */
    setAddr(addr) {
        if (addr === this.addr) return;
        this._end(); this.addr = addr; this.views = {};
        if (this.shown) this._sync();
    }
    view(id) {
        if (this.views[id]) return this.views[id];
        const make = {
            values: () => new ValuesView(this), xdrive: () => new ValuesView(this, { addr: VTG }), tyres: () => new TyresView(this), clutch: () => new ClutchView(this), shift: () => new ShiftView(this), heat: () => new HeatView(this),
            ident: () => new IdentView(this), faults: () => new FaultsView(this),
        }[id];
        return make ? (this.views[id] = make()) : null;
    }
    /** only what this unit has: none before it answered */
    subs() {
        const app = this.app, out = [], put = (id, key) => out.push({ id, label: tr(key || 'u.' + id) });
        if (!this.unit) return out;
        if (this.addr === DSC) { put('tyres'); if (app.units.get(VTG)) put('xdrive'); }
        if (this.addr === KOMBI) put('values', 'u.cluster');
        else if (this.addr === EGS || app.valueCount(this.addr) > 0 || (this.addr !== DSC && this._listed())) put('values');
        if (this.addr === EGS && app.svc.gearbox.variant) ['clutch', 'shift', 'heat'].forEach((id) => put(id));
        put('ident');
        if (app.svc.faults) put('faults');
        // under the tab of the unit list nothing else says which unit this is
        if (this.tabId) out[0].label = this.unit.abbr + ' · ' + out[0].label;
        return out;
    }
    /** a unit whose every value was refused keeps its page of them: it says so there */
    _listed() { return this.app.values.list(this.addr, true).some((v) => v.group !== 'Identification'); }

    /* ---------- on and off ---------- */
    enter() { if (!this.timer) this.timer = setInterval(() => this._tick(), TICK_MS); this._sync(); }
    leave() { clearInterval(this.timer); this.timer = null; this._end(); }
    _end() { if (this.cur) { const v = this.cur; this.cur = null; v.stop(); } }
    /** the view of the sub tab that is open: it can also come or go because the unit answered only now */
    _sync() {
        const want = this.unit ? this.view(this.app.shell.sub) : null;
        if (want === this.cur) return;
        this._end();
        if (want) { this.cur = want; want.start(); }
    }
    _tick() { try { this._sync(); if (this.cur) this.cur.tick(); } catch (e) { if (!this.broken) this.app.log.error('unit page', e); this.broken = true; } }
    /** another car behind the link */
    forget() { this._end(); Object.keys(this.views).forEach((k) => this.views[k].forget()); this.views = {}; }
    refresh() { if (this.cur) this.cur.refresh(); }

    /* ---------- for the shell ---------- */
    _view(sub) { return this.unit && sub ? this.view(sub) : null; }
    list(sub) { const v = this._view(sub); return v ? v.list() : this.empty; }
    hints(sub) {
        const v = this._view(sub), h = v ? v.hints() : (this._canScan() ? [['k.press', 'u.h.scan']] : []).concat([['k.side', 'h.page'], ['k.up', 'h.tabs']]);
        return this._first(sub) ? h.reduce((a, q) => a.concat(q[0] === 'k.side' ? [['k.left', 'h.back'], ['k.right', 'h.page']] : [q]), []) : h;
    }
    /** a unit opened from the list of all: left of its first page is that list */
    _first(sub) { const s = this.subs(); return !!this.tabId && (!s.length || s[0].id === sub); }
    tilt(sub, t) { if (t !== 'W' || !this._first(sub)) return false; this.app.shell.open('tree', 'all'); return true; }
    press(sub, i) { const v = this._view(sub); if (v) v.press(i); else if (this._canScan()) this.app.rescan(); }
    /** there is a link to ask over (none yet just after the start), and nobody is asking already */
    _canScan() { const a = this.app; return !!a.link && a.link.available && !a.occupied(); }
    draw(cv, sub, hit) {
        const v = this._view(sub), app = this.app, u = app.units.any(this.addr);
        // a sub tab that came up by itself (the unit answered just now) is started by the next tick
        if (v) { if (v === this.cur) v.draw(cv, hit); return; }
        // why there is nothing: it is being asked (or will be in a moment: the link is opened just after the start), it cannot be asked, nobody asked it, or it did not answer
        const kind = nobody(app), manual = kind === 'no' && this.addr === EGS;
        notice(cv, hit, { state: kind === 'wait' || kind === 'unasked' ? 'wait' : 'warn', title: tr('u.' + kind + '.title', u.abbr + ' ' + u.name), text: tr(manual ? 'u.no.egs' : 'u.' + kind + '.text'), button: this._canScan() ? tr('u.again') : null, run: () => app.rescan() });
    }
}
module.exports = { UnitPage };
