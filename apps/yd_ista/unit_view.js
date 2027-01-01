'use strict';
/**
 * What the sub pages of a control unit have in common. A View is one sub tab: start() / stop() when it comes on screen or
 * leaves it, tick() five times a second in between (the only place that asks the car for something), draw() from what is known.
 * Accordion: groups in one list, where pressing a group's row opens it.
 */
const { C, L } = require('./theme');
const U = require('./ui');
const { List } = U;
const { tr } = require('./strings');

class View {
    constructor(page) { this.page = page; this.app = page.app; this.lst = new List(); this.key = ''; this.vals = null; }
    get addr() { return this.page.addr; }
    list() { return this.lst; }
    hints() { const p = this.pressHint(); return (this.list().n > 1 ? [['k.turn', 'h.select']] : []).concat(p ? [['k.press', p]] : [], [['k.side', 'h.page'], ['k.up', 'h.tabs']]); }
    /** what a press does, or null */
    pressHint() { return null; }
    draw() {}
    press() {}
    /** a tap on a row: selects it, on the selected one presses it */
    tap(i) { if (this.lst.sel === i) this.press(i); else this.lst.select(i); }
    start() {}
    stop() {}
    tick() {}
    /** keeps reading these values (ids of app.values) while the page is shown; [] ends it */
    poll(ids) {
        const v = this.app.values, key = ids.join();
        if (key === this.key && (!ids.length || this.vals === v)) return;
        this.key = key;
        // the reader of a link that was closed must not go on wanting something
        if (this.vals && this.vals !== v) this.vals.watch([]);
        if (!ids.length && !this.vals) return;
        this.vals = ids.length ? v : null;
        v.watch(ids, () => this.page.shown && this.app.values === v && !!this.app.link && this.app.link.available && !this.app.link.parked);
    }
    /** the car (or the unit behind the page) is another one: nothing read so far counts */
    forget() {}
    /** the list of units was made again */
    refresh() {}
}

class Accordion {
    /** list: the List it fills. single: opening a group closes the others, which keeps a long list short for the knob. */
    constructor(list) { this.list = list; this.open = {}; this.groups = []; this.rows = []; this.single = false; }
    /** groups: [{ key, items: [{ id }] }]; the selection stays on the same row where that still exists */
    set(groups, single) {
        const was = this.rows[this.list.sel];
        this.groups = groups; this.single = !!single;
        if (!groups.some((g) => this.open[g.key])) groups.forEach((g, i) => { if (!single || i === 0) this.open[g.key] = true; });
        this._rows(was);
        // at first the first value is selected, not the heading over it
        if (!was && this.rows.length > 1 && this.rows[1].item) this.list.select(1);
    }
    _rows(was) {
        this.rows = [];
        this.groups.forEach((g) => { this.rows.push({ group: g }); if (this.open[g.key]) g.items.forEach((item) => this.rows.push({ group: g, item })); });
        this.list.size(this.rows.length);
        if (!was) return;
        const at = this.rows.findIndex((r) => r.group.key === was.group.key && (r.item ? r.item.id : null) === (was.item ? was.item.id : null));
        this.list.select(at >= 0 ? at : Math.max(0, this.rows.findIndex((r) => r.group.key === was.group.key)));
    }
    toggle(group) {
        const on = !this.open[group.key];
        if (this.single && on) this.open = {};
        this.open[group.key] = on;
        this._rows({ group });
        // an opened group shows its values: its row goes up as far as needed
        const l = this.list, i = l.sel;
        if (on && i + group.items.length >= l.top + l.rows) l.top = Math.max(0, Math.min(l.n - l.rows, i));
    }
    get row() { return this.rows[this.list.sel] || null; }
    /** the rows in sight */
    seen() { return this.rows.slice(this.list.top, this.list.top + this.list.rows); }
}

const NAME_X = 78;
/** the table of an accordion; cell(row, k) for value rows, right(group) = the text at the right of a group's row. on(i) = a tap on a value's row, flip(group) = one on a group's. */
function groupTable(cv, cols, acc, hit, label, right, cell, on, flip) {
    const T = L.table, l = acc.list;
    U.table(cv, cols, l, (i, k, sel) => {
        const r = acc.rows[i];
        if (r.item) return cell(r, k, sel);
        if (k) return null;
        // the band comes under the texts of the row: this is its first cell
        const y = T.y + T.head + (i - l.top) * T.row, c = sel ? C.onTeal : C.text, m = y + T.row / 2 - 1;
        if (!sel) cv.fillRect(T.x, y, T.w, i - l.top === l.rows - 1 ? T.row : T.row - 2, '#BCC7C5');
        cv.fill(acc.open[r.group.key] ? [[45, m - 6], [65, m - 6], [55, m + 8]] : [[48, m - 10], [48, m + 10], [63, m]], c);
        U.text(cv, right(r.group), T.x + T.w - 24, y + 37, 26, sel ? C.onTeal : C.dim, { align: 'right' });
        return { t: label(r.group), bold: true };
    }, { hit, onRow: (i) => { if (acc.rows[i] && !acc.rows[i].item) { l.select(i); flip(acc.rows[i].group); } else on(i); } });
}

/** label left, value right, one below the other from baseline y; items: [[label, value, color]]; returns the next baseline */
function facts(cv, D, y, items, pitch) {
    items.forEach((q) => {
        const v = q[1] == null || q[1] === '' ? '—' : String(q[1]), w = U.width(cv, v, 26);
        U.text(cv, U.cut(cv, q[0], 25, D.w - 54 - Math.min(w, 460) - 20), D.x + 27, y, 25, C.dim);
        U.text(cv, U.cut(cv, v, 26, 460), D.x + D.w - 27, y, 26, q[2] || C.text, { align: 'right' });
        y += pitch || 37;
    });
    return y;
}
/** the button at the foot of the detail panel, for the finger: the knob does the same with a press */
function foot(cv, D, hit, label, run, o) {
    const x = D.x + 27, y = D.y + D.h - 62, w = D.w - 54;
    U.button(cv, x, y, w, 52, label, o);
    if (!o || !o.off) hit(x, y, w, 52, run);
}
/** a page that has only something to say: { state, title, text, button, run } */
function notice(cv, hit, o) {
    const x = 330, y = 250, w = 1260;
    cv.fillRect(x, y, w, 300, '#C0C0C0').fillRect(x + 1, y + 1, w - 2, 298, C.panel).fillRect(x, y, w, 58, C.head);
    U.square(cv, x + 27, y + 18, o.state);
    U.text(cv, U.cut(cv, o.title, 32, w - 110), x + 66, y + 41, 32, C.onDark);
    U.para(cv, o.text, x + 27, y + 112, 28, C.text, w - 54, 42, 3);
    if (o.button) { U.button(cv, x + 27, y + 224, 330, 54, o.button, { primary: true }); hit(x + 27, y + 224, 330, 54, o.run); }
}
/** a number with d decimals; without d as short as it is, -0 never */
function fixed(n, d) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    const s = d == null ? (Math.round(n) === n ? String(n) : n.toFixed(2)) : n.toFixed(d);
    return /^-0(\.0*)?$/.test(s) ? s.slice(1) : s;
}
const two = (n) => (n < 10 ? '0' : '') + n;
function clock(t) { const d = new Date(t); return two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()); }
/** the colour of the word that stands for a missing value: grey only for what the car does not have */
function tone(state) { return state === 'absent' || state === 'raw' ? C.off : state === 'unread' ? C.dim : C.amberText; }
/** why a request gave nothing, for a line in a panel */
function trouble(app) { return !app.link || !app.link.available ? tr('u.st.link') : app.link.parked ? tr('u.st.parked') : null; }
/** why no unit is known: 'wait' (being asked, or in a moment) | 'link' | 'sleep' | 'unasked' (the question did not come through) | 'no' (no answer); texts u.<it>.title / .text */
function nobody(app) { return app.units.busy || !app.link ? 'wait' : !app.link.available ? 'link' : app.link.parked ? 'sleep' : !app.units.tried ? 'unasked' : 'no'; }

module.exports = { nobody, tone, View, Accordion, groupTable, facts, foot, notice, fixed, clock, trouble, NAME_X };
