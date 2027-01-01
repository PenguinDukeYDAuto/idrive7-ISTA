'use strict';
/**
 * Do the signals agree with each other? The checks are the Fault Scanner's (dtc_scanner/plausibility.js); this file feeds them
 * while the page is shown, keeps what was learned of the gearbox and what was found, and says it in words.
 * Nothing is asked of a control unit: only what the car sends by itself.
 */
const fs = require('fs');
const path = require('path');
const { Sanity, IDS } = require('./dtc_scanner/plausibility');
const { DriveFeed, steady } = require('./drivefeed');
const S = require('./strings');
const { tr } = S;

const TICK_MS = 200, SAVE_MS = 30000, FEED_MS = 400;
const COLD_C = 60, AWAY_MS = 900000, STOPPED_RPM = 400;
const SETTLED_MS = 600000, STEP = 1.6;            // no new gear for that long; gears further apart have one between them
const FAST = ['rpm', 'speed', 'gLong'], SLOW = ['oil', 'coolant', 'outside'], STATES = ['ODD', 'LATE'];
// reasons that compare nothing yet: not called OK
const NOT_YET = /^Warming up|^Compared above|^Checked while|gears learned;/;
const isNum = (v) => typeof v === 'number' && isFinite(v);
// the reasons plausibility.js gives (English), as the text that says the same
const SAY = [
    [/^Waiting for the car/, 'pl.r.wait'], [/^Learning the gears: (\d+)/, 'pl.r.learn'], [/^(\d+) gears learned/, 'pl.r.learned'], [/^On gear (\d+): ([\d.]+)/, 'pl.r.ongear'], [/^Shifting/, 'pl.r.shift'],
    [/^([\d.]+) rpm per km\/h is on no gear for (\d+)/, 'pl.r.nogear'], [/^Waiting for oil/, 'pl.r.waittemp'], [/^Oil jumped (-?\d+) C in ([\d.]+)/, 'pl.r.oiljump'], [/^Coolant jumped (-?\d+) C in ([\d.]+)/, 'pl.r.coljump'],
    [/^Oil (-?\d+) C is (-?\d+) C below/, 'pl.r.oillow'], [/^Warming up.*\((\d+) so far/, 'pl.r.warming'], [/^Oil (-?\d+) C, coolant (-?\d+)/, 'pl.r.temps'],
    [/^Waiting for forward g/, 'pl.r.waitg'], [/^Compared above 20/, 'pl.r.g20'], [/^Sent (-?[\d.]+) g, the speed change says (-?[\d.]+)/, 'pl.r.gbad'], [/^Sent (-?[\d.]+) g, from the speed (-?[\d.]+)/, 'pl.r.gok'],
    [/^Waiting for the outside/, 'pl.r.waitout'], [/^Jumped from (-?[\d.]+) to (-?[\d.]+) C in ([\d.]+)/, 'pl.r.outjump'], [/^(-?[\d.]+) C, no sudden/, 'pl.r.outok'],
    [/^New gear/, 'pl.r.newgear'],
    [/^Checked while driving/, 'pl.r.drive'], [/^rpm, speed and g arrive/, 'pl.r.ontime'],
];
function say(reason) {
    for (const [re, key] of SAY) { const m = re.exec(reason); if (m) return tr.apply(null, [key].concat(m.slice(1))); }
    const name = (n) => tr('pl.n.' + { rpm: 'rpm', speed: 'speed', gLong: 'g', 'forward g': 'g' }[n]), join = (l) => l.join(S.lang === 'zh' ? '、' : ', ');
    const no = /^Not heard: (.*)/.exec(reason);
    if (no) return tr('pl.r.unheard', join(no[1].split(', ').map(name)));
    // the late signals, and the longest time one has been quiet
    const re = /(rpm|speed|forward g) quiet ([\d.]+)/g, late = [];
    let most = 0;
    for (let m = re.exec(reason); m; m = re.exec(reason)) { late.push(name(m[1])); most = Math.max(most, Number(m[2])); }
    return late.length ? tr('pl.r.quiet', join(late), most.toFixed(1)) : reason;
}

/**
 * The Fault Scanner's checks, for a car that sends most values only when they change, and without calling a healthy one odd:
 * a ratio that may be a gear not learned yet is not judged (a slipping clutch lies between two learned neighbours), the warm
 * time starts anew with a cold engine, and a stopped engine's rpm is not late.
 */
class Watch extends Sanity {
    constructor(o) { super(o); this.calm = isNum(o && o.calm) ? o.calm : 0; this.known = this.learned().length; }
    pause(t) { super.pause(); this.pausedAt = t; }
    resume(t) { if (this.pausedAt !== undefined && t - this.pausedAt > AWAY_MS) this.warmMs = 0; this.fedAt = 0; }
    lose(name) { delete this.v[name]; delete this.at[name]; if (name === 'rpm' || name === 'speed') this.ratio = []; }
    tick(t) {
        const v = this.v, n = this.learned().length;
        if (v.coolant < COLD_C) this.warmMs = 0;
        if (isNum(v.rpm) && v.rpm < STOPPED_RPM) this.at.rpm = t;
        // the slow ones come on a change only: the last value holds until then, so that a jump is seen as one
        if (t - (this.fedAt || 0) >= FEED_MS) { this.fedAt = t; SLOW.forEach((k) => { if (isNum(v[k])) this.feed(k, v[k], t); }); }
        if (n !== this.known) { this.known = n; this.calm = 0; } else if (this.lastTick && v.speed > 30 && v.rpm > 1100) this.calm += Math.min(2000, t - this.lastTick);
        super.tick(t);
    }
    /** rpm per km/h between two learned neighbours, and the gearbox known: a slip, not a gear */
    _slips() {
        const k = this.v.rpm / this.v.speed, l = this.learned(), i = l.findIndex((g) => g.k < k);          // (tallest ratio first)
        return i > 0 && l[i - 1].k / l[i].k < STEP && this.calm >= SETTLED_MS;
    }
    _set(id, state, reason, t) {
        if (id === 'gear' && state === 'ODD' && !this._slips()) { state = 'NO DATA'; reason = 'New gear'; }
        if (state === 'OK' && NOT_YET.test(reason)) state = 'NO DATA';
        if (id === 'late' && state === 'OK') { const no = FAST.filter((k) => this.at[k] === undefined); if (no.length) { state = 'NO DATA'; reason = 'Not heard: ' + no.join(', '); } }
        const n = this.events[this.events.length - 1];
        super._set(id, state, reason, t);
        const e = this.events[this.events.length - 1];
        if (e !== n) e.t = Date.now();                       // (t never jumps, and is no time of day)
    }
    save() { return Object.assign(super.save(), { calm: Math.round(this.calm) }); }
}

class Plaus {
    constructor(app) {
        this.app = app; this.feed = new DriveFeed(app); this.file = path.join(app.dataDir, 'plausibility.json'); this.real = null; this.made = null; this.on = false; this.base = Date.now() - steady();
        app.onLink.push(() => { if (this.on && this.feed.demo !== app.demo()) { this.stop(); this.start(); } });
    }
    /** a time that never jumps, whatever is done to the clock */
    now() { return this.base + steady(); }
    _load() { let s = {}; try { s = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { /* nothing kept yet */ } return new Watch({ calm: s.calm, gears: Array.isArray(s.gears) ? s.gears.filter((g) => g && isNum(g.k)) : [], events: Array.isArray(s.events) ? s.events.filter((e) => e && IDS.indexOf(e.id) >= 0 && typeof e.reason === 'string' && isNum(e.t) && STATES.indexOf(e.state) >= 0) : [] }); }
    /** the checks of the car there is now; what the demo car taught is never kept */
    get checks() { return this.app.demo() ? this.made || (this.made = new Watch()) : this.real || (this.real = this._load()); }
    start() {
        if (this.on) return;
        const s = this.cur = this.checks;
        this.on = true; this.savedAt = steady(); s.resume(this.now());
        this.feed.start((k, v) => { if (isNum(v)) s.feed(k, v, this.now()); else s.lose(k); });
        this.timer = setInterval(() => { s.tick(this.now()); if (steady() - this.savedAt > SAVE_MS) this._save(); }, TICK_MS);
    }
    stop() {
        if (!this.on) return;
        this.on = false; clearInterval(this.timer); this.timer = null;
        this.feed.stop(); this.cur.pause(this.now()); this._save();
    }
    /** at the end of the app */
    save() { if (this.cur) this._save(); }
    _write(s) { fs.writeFileSync(this.file + '.new', JSON.stringify(s.save())); fs.renameSync(this.file + '.new', this.file); }
    _save() {
        this.savedAt = steady();
        if (this.cur !== this.real || !this.cur.dirty) return;
        this.cur.dirty = false;
        try { this._write(this.cur); } catch (e) { this.app.log.warn('plausibility: ' + e.message); }
    }
    /** what was found and learned is forgotten */
    clear() {
        const was = this.on;
        this.stop();
        if (this.app.demo()) this.made = null; else { this.real = new Watch(); try { this._write(this.real); } catch (e) { this.app.log.warn('plausibility: ' + e.message); } }
        if (was) this.start();
    }
}
module.exports = { Plaus, IDS, say };
