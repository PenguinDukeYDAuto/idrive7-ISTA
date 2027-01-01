'use strict';
/**
 * Tyre sensors (RDC) as the DSC holds them: a picture of the car with its four wheels. The reading order, the decoders and
 * which sensor sits on which wheel are car_vitals/tpms.js's; the requests go through the app's one link.
 */
const { C } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');
const { Tpms, POSITIONS } = require('./car_vitals/tpms');
const { View, facts, notice, trouble, fixed } = require('./unit_view');

// the DSC's list of all sensors is read every 30 s: older than this it has missed a turn
const TAG = 'tyres', SLOW_STALE_MS = 45000;
const CARD = { w: 432, h: 215, at: { FL: [33, 192], FR: [756, 192], RL: [33, 415], RR: [756, 415] } };
const SQUARE = { OK: 'ok', LOW: 'warn', CRITICAL: 'bad', UNKNOWN: 'warn', UNAVAILABLE: 'wait' };

class TyresView extends View {
    constructor(page) { super(page); this.lst.rows = 4; this.lst.size(4); this.forget(); }
    pressHint() { return 'u.h.read'; }
    start() {
        this.stopped = false; this.busy = false;
        if (this.app.link) this.app.link.wake(this.addr);
        this._soon(); this.tick();
    }
    stop() { this.stopped = true; if (this.app.link) this.app.link.drop(TAG); }
    /** the reader asks through app.link at the time of each request: the link can be another one by then */
    forget() {
        const app = this.app;
        this.t = new Tpms({ physical: (a, sid, data, ms, accept) => app.link.physical(a, sid, data, ms, accept, { tag: TAG }) }, { ecu: 0x29, config: { slowStaleMs: SLOW_STALE_MS } });
        this.busy = false; this.why = ''; this._soon();
    }
    /** the four wheels first, one after the other; the two slow records follow when those are there */
    _soon() { const t = this.t, now = Date.now(); t.fastAt = -Infinity; t.fail = {}; t.nextTry = {}; t.lifeAt = now - t.slowMs + 5000; t.statusAt = now - t.slowMs + 12000; this.first = 4; }
    press() { this._soon(); this.tick(); }
    tick() {
        const link = this.app.link, t = this.t;
        if (this.busy || this.stopped || !link || !link.available || link.parked) return;
        const kind = t.next(Date.now());
        if (!kind) return;
        this.busy = true;
        t.read(kind).then((r) => {
            if (t !== this.t) return;
            this.busy = false;
            if (kind !== 'block') return;
            this.why = r.ok ? '' : r.why;
            // refused three times over: the reader pauses, and there is nothing to wait for
            if (this.first) this.first = t.fail.block >= 3 ? 0 : this.first - 1;
            if (this.first) t.fastAt = -Infinity;
        });
    }
    get wheels() { return this.t.snapshot({ linkDown: !this.app.link || !this.app.link.available || this.app.link.parked }).wheels; }
    /** the wheel's own record of the four, for what the reader's picture leaves out */
    block(w) { const k = w.sensorId && Object.keys(this.t.blocks).find((d) => this.t.blocks[d].data.id === w.sensorId); return k ? this.t.blocks[k] : null; }
    /** when the pressure on show was read: with the wheel's own record, or, where that is too old, with the list of all sensors */
    _read(w, b) { return b && Date.now() - b.t <= this.t.staleMs ? b.t : w.pressureBar != null && this.t.life ? this.t.life.t : b ? b.t : null; }
    _word(w) { return w.state === 'UNAVAILABLE' && this.first && !trouble(this.app) ? tr('u.t.reading') : tr('u.t.' + w.state); }
    /** far under the target red, a little under or much over amber */
    _color(w) { if (!w.targetBar || w.pressureBar == null) return C.text; const k = w.pressureBar / w.targetBar; return k < 0.85 ? C.red : k < 0.93 || k > 1.15 ? C.amberText : C.text; }

    draw(cv, hit) {
        const ws = this.wheels, off = trouble(this.app);
        if (!this.t.hasData() && !this.first && this.why) {
            notice(cv, hit, { state: 'warn', title: tr('u.tyres'), text: tr('u.t.none', this._reason()), button: tr('u.g.read'), run: () => this.press() });
            return;
        }
        this._car(cv, ws);
        POSITIONS.forEach((p, i) => this._card(cv, hit, p, i, ws[p]));
        const p = POSITIONS[this.lst.sel], w = ws[p], b = this.block(w), at = this._read(w, b), D = U.detail(cv, tr('u.t.' + p) + ' · RDC'), x = D.x + 27;
        if (w.pressureBar != null) U.big(cv, x, 322, w.pressureBar.toFixed(2), 'bar', { size: 84, unitSize: 34, color: this._color(w) });
        else U.text(cv, off || this._word(w), x, 306, 40, this.first && !off ? C.dim : C.amberText);
        const dev = w.pressureBar != null && w.targetBar ? w.pressureBar - w.targetBar : null;
        facts(cv, D, 372, [
            [tr('u.t.target'), w.targetBar == null ? null : w.targetBar.toFixed(2) + ' bar'], [tr('u.t.dev'), dev == null ? null : (dev > 0 ? '+' : '') + fixed(dev, 2) + ' bar'],
            [tr('u.t.temp'), w.tempC == null ? null : w.tempC + ' °C'], [tr('u.t.id'), w.idText], [tr('u.t.life'), w.batteryLife.text],
            [tr('u.t.telegrams'), b ? b.data.goodTelegrams : null], [tr('u.t.rssi'), b ? b.data.rssi : null], [tr('u.t.age'), at ? tr('u.t.ago', Math.max(0, Math.round((Date.now() - at) / 1000))) : null],
        ], 34);
    }
    _reason() { const m = /^NRC ([0-9A-F]{2})/.exec(this.why); return m ? this.app.why({ why: 'refused', nrc: parseInt(m[1], 16) }) : tr('u.st.silent'); }
    _card(cv, hit, p, i, w) {
        const q = CARD.at[p], x = q[0], y = q[1], W = CARD.w, on = this.lst.sel === i;
        if (on) cv.fillRect(x - 5, y - 5, W + 10, CARD.h + 10, C.teal);
        cv.fillRect(x, y, W, CARD.h, C.panel).fillRect(x, y, W, 46, on ? C.teal : C.foot);
        U.text(cv, tr('u.t.' + p), x + 20, y + 33, 28, on ? C.white : C.text, { bold: true });
        const s = this._word(w), sw = U.width(cv, s, 24);
        U.text(cv, s, x + W - 20, y + 33, 24, on ? C.white : C.dim, { align: 'right' });
        U.square(cv, x + W - sw - 52, y + 12, SQUARE[w.state]);
        if (w.pressureBar != null) U.big(cv, x + 20, y + 112, w.pressureBar.toFixed(2), 'bar', { size: 62, unitSize: 28, color: this._color(w) });
        else U.text(cv, '—', x + 20, y + 112, 50, C.off);
        U.text(cv, w.tempC == null ? '—' : w.tempC + ' °C', x + W - 20, y + 112, 34, w.tempC == null ? C.off : C.text, { align: 'right' });
        U.text(cv, tr('u.t.target'), x + 20, y + 154, 24, C.dim); U.text(cv, w.targetBar == null ? '—' : w.targetBar.toFixed(2) + ' bar', x + W - 20, y + 154, 25, C.text, { align: 'right' });
        U.text(cv, tr('u.t.life'), x + 20, y + 190, 24, C.dim); U.text(cv, w.batteryLife.text || '—', x + W - 20, y + 190, 25, w.batteryLife.level === 'critical' ? C.red : w.batteryLife.level === 'low' ? C.amberText : C.text, { align: 'right' });
        hit(x, y, W, CARD.h, () => this.tap(i));
    }
    /** the car from above, front at the top; a wheel has the colour of its state */
    _car(cv, ws) {
        const cx = 610, top = 209, h = 404, w = 176, body = '#9AA1A3', glass = '#5E686B';
        cv.roundRect(cx - w / 2, top, w, h, 46, body).roundRect(cx - w / 2 + 6, top + 6, w - 12, h - 12, 42, '#C6CBCC');
        cv.fill([[cx - 62, top + 142], [cx + 62, top + 142], [cx + 52, top + 176], [cx - 52, top + 176]], glass);
        cv.fill([[cx - 52, top + 296], [cx + 52, top + 296], [cx + 60, top + 324], [cx - 60, top + 324]], glass);
        cv.roundRect(cx - 52, top + 182, 104, 108, 10, '#B3B9BA');
        cv.fillRect(cx - 70, top + 26, 34, 10, C.white).fillRect(cx + 36, top + 26, 34, 10, C.white).fillRect(cx - 70, top + h - 34, 34, 8, C.red).fillRect(cx + 36, top + h - 34, 34, 8, C.red);
        const tone = { ok: C.green, warn: C.amber, bad: C.red, wait: C.grey };
        POSITIONS.forEach((p, i) => {
            const x = cx + (p[1] === 'L' ? -1 : 1) * (w / 2 + 2), y = p[0] === 'F' ? top + 92 : top + h - 100;
            if (this.lst.sel === i) cv.roundRect(x - 19, y - 41, 38, 82, 9, C.teal);
            cv.roundRect(x - 14, y - 36, 28, 72, 7, '#2A2D2E').fillRect(x - 4, y - 26, 8, 52, tone[SQUARE[ws[p].state]]);
        });
    }
}
module.exports = { TyresView };
