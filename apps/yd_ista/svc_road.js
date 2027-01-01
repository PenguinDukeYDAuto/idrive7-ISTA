'use strict';
/**
 * Test drives, measured by themselves while the page is shown: acceleration from a standstill and from a roll, the braking
 * distance, power and torque of a full-throttle pull (estimated from acceleration and weight). Only from what the car sends;
 * nothing is asked of it or sent to it. Timers and physics are those of Drag Timer, Brake Test and Virtual Dyno.
 *
 *   KINDS              [{ id, unit, d, less }]   less: a smaller value is the better one
 *   of(id)             { last, best, base } each { v, at, oil, x, pct, kg, k } or undefined;  x: the curve [[x, y], ...]
 *                      pct: the road's slope, kg: the weight used, k: rpm per km/h of the gear (null: not known)
 *   change(k)          the best since then against the reference: { d, same, why } or null;  why: 'kg' | 'gear' | 'slope', not comparable
 *   setBase(), clear() the best results become the reference ("before the repair") and a new series begins; everything is forgotten
 *   state              { accel: 'wait' | 'ready' | 'run', brake: 'arm' | 'ready' | 'run', pull: 'idle' | 'run' | 'short' }
 */
const fs = require('fs');
const path = require('path');
const { RunTimer } = require('./kit/run_timer');
const { RollTimer } = require('./draggy/roll_timer');
const { Slope } = require('./draggy/slope');
const Phys = require('./dyno/physics');
const { DriveFeed, steady } = require('./drivefeed');

const KINDS = [
    { id: 'a100', unit: 's', d: 2, less: true }, { id: 'a200', unit: 's', d: 2, less: true }, { id: 'r80', unit: 's', d: 2, less: true }, { id: 'r100', unit: 's', d: 2, less: true },
    { id: 'b100', unit: 'm', d: 1, less: true }, { id: 'power', unit: 'kW', d: 0 }, { id: 'torque', unit: 'Nm', d: 0 },
];
const TICK_MS = 50, KMH_PER_G = Phys.G0 * 3.6;
const BRAKE = { from: 100, over: 103, trigger: 0.4, least: 0.1, released: 1200 };
const PULL = { g: 0.12, kmh: 15, rpm: 1200, span: 1500, points: 15, end: 500, gear: 0.04 };
const DYNO = { loss: 15, cda: 0.65, crr: 0.013, rho: 1.2 };
// what is no measurement: a speed that was away (ms, km/h) or that no car can reach (km/h at once, and per second)
const GAP = { ms: 700, kmh: 5, jump: 10, perS: 54 }, CREEP = { kmh: 5, ms: 2000 };
const SPREAD = { a: 0.02, r: 0.03, b: 0.03, p: 0.03, t: 0.03 }, LEAST_S = 0.1, DOWN = 2, SLOPES = 1.5, GEARS = 0.04;
const isNum = (v) => typeof v === 'number' && isFinite(v);

/** 100-0 km/h: from the moment the speed falls through 100 while braking hard until the car stands. */
class BrakeTimer {
    constructor(onDone) { this.onDone = onDone; this.reset(); }
    reset() { this.state = 'arm'; this.prev = null; this.run = null; this.curve = []; this.g = null; }
    /** when the speed had dropped by need, of lost by t: along the measured deceleration between two speed samples */
    _cross(need, lost, t) {
        const c = this.curve, t1 = c.length ? c[0][0] : this.prev.t, end = c.length ? c[c.length - 1][1] : 0;
        if (!(end > 0)) return t1 + need / lost * (t - t1);
        const k = lost / end;
        for (let i = 1; i < c.length; i++) if (k * c[i][1] >= need) return c[i - 1][0] + (need - k * c[i - 1][1]) / (k * (c[i][1] - c[i - 1][1])) * (c[i][0] - c[i - 1][0]);
        return t;
    }
    /** v: km/h, with the last g; called for each new value of either */
    feed(t, v, g) {
        if (!isNum(v)) return;
        const p = this.prev, fresh = !p || v !== p.v, braking = isNum(g) && -g >= BRAKE.least, c = this.curve[this.curve.length - 1];
        if (c && t > c[0]) this.curve.push([t, c[1] + (braking ? -g * KMH_PER_G * (t - c[0]) / 1000 : 0)]);
        if (this.state === 'run') {
            const r = this.run, dt = (t - p.t) / 1000;
            if (dt <= 0) return;
            if (isNum(g)) r.peak = Math.max(r.peak, -g);
            if (fresh) { r.dist += (p.v + v) / 2 / 3.6 * dt; r.x.push([r.dist, v]); }
            r.off = isNum(g) && -g < BRAKE.least && v >= 0.5 ? r.off || t : 0;
            if (v < 0.5) { this.state = 'arm'; this.run = null; this.onDone({ t0: r.t0, t1: t, m: r.dist, s: (t - r.t0) / 1000, peak: r.peak, x: r.x }); } else if (r.off && t - r.off > BRAKE.released) { this.state = 'arm'; this.run = null; }
        } else {
            if (this.state === 'ready' && p && fresh && p.v >= BRAKE.from && v < BRAKE.from && isNum(g) && -g >= BRAKE.trigger) {
                const t0 = this._cross(p.v - BRAKE.from, p.v - v, t), d0 = (BRAKE.from + v) / 2 / 3.6 * (t - t0) / 1000;
                this.run = { t0, dist: d0, peak: -g, off: 0, x: [[0, BRAKE.from], [d0, v]] }; this.state = 'run';
            } else if (v > BRAKE.over) this.state = 'ready'; else if (v < BRAKE.from - 3) this.state = 'arm';
        }
        if (fresh || !braking) this.curve = [[t, 0]];
        if (fresh) this.prev = { t, v };
    }
}

/** A pull in one gear at full throttle -> power and torque at the crank. */
class PullMeter {
    constructor(weight, onDone) { this.weight = weight; this.onDone = onDone; this.reset(); }
    reset() { this.pull = null; this.recent = []; this.shortAt = 0; }
    get state() { return this.pull ? 'run' : steady() - this.shortAt < 4000 && this.shortAt ? 'short' : 'idle'; }
    feed(t, d) {
        if (!isNum(d.rpm) || !isNum(d.speed) || !isNum(d.gLong)) return;
        const s = { t, rpm: d.rpm, v: d.speed, g: d.gLong, ecu: null };
        this.recent.push(s);
        while (t - this.recent[0].t > Phys.PRE_MS + 1000) this.recent.shift();
        if (s.g > PULL.g && s.v > PULL.kmh && s.rpm > PULL.rpm) {
            if (!this.pull) this.pull = { segs: [], pre: this.recent.filter((x) => x.t < t - 200) };
            const k = s.rpm / s.v, segs = this.pull.segs;
            let seg = segs[segs.length - 1];
            if (!seg || Math.abs(k - seg.k) / seg.k > PULL.gear) { seg = { k, pts: [] }; segs.push(seg); }
            seg.k += (k - seg.k) * 0.1; seg.pts.push(s); this.pull.hard = t;
        } else if (this.pull && t - this.pull.hard > PULL.end) this._end();
    }
    _end() {
        const p = this.pull; this.pull = null;
        // of the gears that saw enough revs the tallest: the least wheelspin
        const seg = p.segs.filter((s) => { const r = s.pts.map((x) => x.rpm); return s.pts.length > PULL.points && Math.max.apply(null, r) - Math.min.apply(null, r) >= PULL.span; }).sort((a, b) => a.k - b.k)[0];
        const r = seg && Phys.analyse(seg.pts, p.pre, { m: this.weight(), loss: DYNO.loss, cda: DYNO.cda, crr: DYNO.crr, rho: DYNO.rho, accel: 'sensor', inertia: null, cf: null });
        if (!r) { this.shortAt = steady(); return; }
        this.onDone(r, seg.k);
    }
}

class Road {
    constructor(app) {
        this.app = app; this.feed = new DriveFeed(app); this.file = path.join(app.dataDir, 'road.json'); this.made = {}; this.on = false; this.version = 0;
        try { this.real = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { this.real = {}; }
        KINDS.forEach((k) => { const r = this.real[k.id]; if (r && ['last', 'best', 'base'].some((x) => r[x] && !(isNum(r[x].v) && Array.isArray(r[x].x)))) delete this.real[k.id]; });
        this.stand = new RunTimer([{ key: 'a100', label: '', from: 0, to: 100 }, { key: 'a200', label: '', from: 0, to: 200 }], { onLaunch: () => { this.got = {}; } });
        this.roll = new RollTimer([{ key: 'r80', from: 80, to: 120 }, { key: 'r100', from: 100, to: 200 }], {});
        this.brake = new BrakeTimer((r) => this._put('b100', r.m, r.x, { pct: this.slope.over(r.t0, r.t1) }));
        const kg = () => Number(app.settings.get('roadWeight')) || 1750;
        this.pull = new PullMeter(kg, (r, k) => { this._put('power', r.peakP / 1000, r.curve.map((c) => [c.rpm, c.p / 1000]), { kg: kg(), k }); this._put('torque', r.peakT, r.curve.map((c) => [c.rpm, c.t]), { kg: kg(), k }); });
        app.onLink.push(() => { if (this.on && this.feed.demo !== app.demo()) { this.stop(); this.start(); } });
    }
    get store() { return this.app.demo() ? this.made : this.real; }
    of(id) { return this.store[id] || {}; }
    get d() { return this.feed.d; }
    get state() { const s = this.stand.state; return { accel: s === 'ready' || s === 'run' ? s : 'wait', roll: this.roll.state === 'run' ? 'run' : 'wait', brake: this.brake.state, pull: this.pull.state }; }
    start() {
        if (this.on) return;
        this.on = true; this.into = this.store;
        this._reset();
        // (standing already: said once, in case the car only sends a speed that changes)
        if (!this.app.demo() && this.app.car.still === true) this.stand.feed(steady(), 0);
        this.feed.start((k, v, t) => {
            const d = this.feed.d;
            if (k === 'speed') {
                if (!isNum(v)) { this._reset(); return; }
                if (this._lost(t, v)) this._reset();
                this.was = { t, v };
                this.slope.speed(t, v); this.stand.feed(t, v); this.roll.feed(t, v); this._creep(t); this._done();
            }
            if (k === 'gLong' && isNum(v)) this.slope.accel(t, v * Phys.G0);
            if (k === 'speed' || k === 'gLong') this.brake.feed(t, d.speed, d.gLong);
            if (k === 'speed' || k === 'gLong' || k === 'rpm') this.pull.feed(t, d);
        });
        this.timer = setInterval(() => { const t = steady(); this.stand.idle(t); this.roll.idle(t); this._creep(t); }, TICK_MS);
    }
    /** every measurement under way is given up */
    _reset() { this.stand.reset(); this.stand.prev = null; this.roll.reset(); this.roll.prev = null; this.brake.reset(); this.pull.reset(); this.slope = new Slope(); this.was = null; this.got = {}; this.ends = {}; }
    /** the speed was away, or jumped as no car does: what was under way would be a made-up result */
    _lost(t, v) {
        const p = this.was;
        if (!p) return false;
        const dv = Math.abs(v - p.v), gap = t - p.t;
        // (standing sends nothing: known to stand until now)
        return p.v < 0.5 ? v > GAP.jump : (gap > GAP.ms && dv > GAP.kmh) || dv > GAP.jump + GAP.perS * gap / 1000;
    }
    /** rolling along before the launch: not timed from there */
    _creep(t) { const s = this.stand; if (s.state === 'run' && s.prev && s.prev.v < CREEP.kmh && s.vmax < CREEP.kmh && t - s.tLaunch > CREEP.ms) s.reset(); }
    /** each result as soon as it is there: the page may be left before the car slows down */
    _done() {
        const s = this.stand, r = this.roll;
        Object.keys(s.result).forEach((k) => { if (this.got[k]) return; this.got[k] = true; const v = s.result[k]; this._put(k, v, s.trace.filter((p) => p[0] <= v + 0.1), { pct: this.slope.over(s.t0, s.t0 + v * 1000) }); });
        Object.keys(r.result).forEach((k) => { if (this.ends[k] === r.end[k]) return; this.ends[k] = r.end[k]; const a = (r.start[k] - r.t0) / 1000, b = (r.end[k] - r.t0) / 1000; this._put(k, r.result[k], r.trace.filter((p) => p[0] >= a - 0.1 && p[0] <= b + 0.1).map((p) => [p[0] - a, p[1]]), { pct: this.slope.over(r.start[k], r.end[k]) }); });
    }
    stop() { if (!this.on) return; this.on = false; clearInterval(this.timer); this.timer = null; this.feed.stop(); }
    _put(id, v, x, o) {
        if (!this.on || this.into !== this.store || !isNum(v) || v <= 0) return;
        const k = KINDS.find((q) => q.id === id), s = this.store[id] || (this.store[id] = {}), thin = x.length > 120 ? x.filter((p, i) => !(i % Math.ceil(x.length / 120)) || i === x.length - 1) : x;
        const r = { v: Math.round(v * 1000) / 1000, at: Date.now(), oil: isNum(this.d.oil) ? Math.round(this.d.oil) : null, pct: isNum(o && o.pct) ? Math.round(o.pct * 10) / 10 : null, kg: (o && o.kg) || null, k: isNum(o && o.k) ? Math.round(o.k * 10) / 10 : null, x: thin.map((p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 10) / 10]) };
        s.last = r;
        // the slope helps: kept as the last one, never the best (braking: uphill). Power by another weight is another scale.
        const helped = r.pct !== null && (id === 'b100' ? r.pct > DOWN : r.pct < -DOWN);
        if (!helped && (!s.best || s.best.kg !== r.kg || (k.less ? r.v < s.best.v : r.v > s.best.v))) s.best = r;
        this.app.log.info('road test ' + id + ': ' + r.v);
        this._save();
    }
    _save() { this.version++; if (this.store !== this.real) return; try { fs.writeFileSync(this.file + '.new', JSON.stringify(this.real)); fs.renameSync(this.file + '.new', this.file); } catch (e) { this.app.log.warn('road test: ' + e.message); } }
    get any() { return KINDS.some((k) => this.of(k.id).last || this.of(k.id).base); }
    setBase() { KINDS.forEach((k) => { const s = this.store[k.id]; if (s && s.best) this.store[k.id] = { base: s.best }; }); this._save(); }
    get canBase() { return KINDS.some((k) => this.of(k.id).best); }
    change(k) {
        const s = this.of(k.id), a = s.best, b = s.base;
        if (!a || !b) return null;
        const d = a.v - b.v, far = (q, lim) => isNum(a[q]) && isNum(b[q]) && Math.abs(a[q] - b[q]) > lim;
        const why = a.kg !== b.kg ? 'kg' : far('k', GEARS * (b.k || 1)) ? 'gear' : far('pct', SLOPES) ? 'slope' : null;
        return { d, why, same: Math.abs(d) < Math.max(SPREAD[k.id[0]] * b.v, k.unit === 's' ? LEAST_S : 0) };
    }
    clear() { const s = this.store; Object.keys(s).forEach((k) => { delete s[k]; }); this._save(); }
}
module.exports = { Road, KINDS, BrakeTimer, PullMeter };
