'use strict';
/**
 * What the shell expects of a page; every page extends this. app: { ctx, log, shell, link, units, values, car, settings, demo(), svc }.
 *
 *   subs()          [{ id, label }] sub tabs ([] = none, the content then starts higher); under: opened from that other one, without a tab
 *   list(sub)       the List the knob turns through, or null
 *   draw(cv, sub, hit)   the content; hit(x, y, w, h, run) makes a spot that can be tapped
 *   press(sub, i)   the knob pressed (or a second tap on the selected row)
 *   hints(sub)      [[key, action]] of the hint bar, string keys; only what works now
 *   tilt(sub, t)    optional: 'E' | 'W' pushed, true when the page has done something with it
 *   enter(sub) / leave()   shown / left (also when the app is hidden): start and stop polling here
 */
const { List } = require('./ui');
class Page {
    constructor(app) { this.app = app; this.lists = {}; this.shown = false; }
    subs() { return []; }
    /** one List per sub tab, kept */
    at(sub, rows) { const k = sub || '-'; return this.lists[k] || (this.lists[k] = new List(rows)); }
    list(sub) { return this.at(sub); }
    draw() {}
    press() {}
    hints() { return [['k.turn', 'h.select'], ['k.press', 'h.run'], ['k.side', 'h.page'], ['k.up', 'h.tabs']]; }
    enter() {}
    leave() {}
    /** a tap on row i: selects it, a tap on the selected one presses it */
    tap(sub, i) { const l = this.list(sub); if (l.sel === i) this.press(sub, i); else l.select(i); }
}
module.exports = { Page };
