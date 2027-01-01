'use strict';
/**
 * What the car says by itself (SOME/IP), each value with the time it was last heard: one watch per interface for the whole
 * app. checks(need) is the gate of every service function: a value not known, or too old, is not satisfied.
 */
const { fromValue, isParked, watchCondition, watchPower } = require('./kit/condition');
const Car = require('./kit/car');
const { steady } = require('./steady');

const FRESH_MS = 8000, POLL_MS = 2000;
const PARKED_GRACE_MS = 60000, INVALID_GRACE_MS = 3001;    // as the diagnostic link's sleep guard (kit/diag.js)
const STOPPED_RPM = 400;                                    // no engine runs below it: a hybrid's keeps the last value of its run-down (kit/car.js)
const SPEED = 'de.bmw.infotainment.vehicle.Vehicle2';
const STAGE = { 1: 'P', 2: 'R', 3: 'N', 4: 'D', P: 'P', R: 'R', N: 'N', D: 'D' };
const num = (v, none) => (typeof v === 'number' && v !== none ? v : null);

class CarState {
    /** o: { signals, log, demo: () => bool, live: () => app on screen, ready: () => link usable, allowed: () => bool, panic: () => bool } */
    constructor(o) {
        Object.assign(this, o); this.v = {}; this.subs = {}; this.onIgnition = []; this.from = { box: null, sel: null };
        this.selector = false;          // a P, N or D was heard: the car has a selector (a manual only ever says R)
    }
    start() {
        this._sleepGuard();
        this.rereads = this._readable(SPEED, 'statusCarSpeed2');
        this._watch('de.bmw.infrastructure.VehicleCondition', {
            VehicleCondition: (v) => this._condition('a', v), vehicleConditionNoCrc: (v) => this._condition('b', v),
        });
        this._watch('de.bmw.infotainment.vehicle.CDS', {
            statusEngineSpeed2: (v) => { const n = num(v && v.actualValueRPMEngineCrankshaft, 65535); this._set('rpm', n == null ? null : n * 0.25); },
            statusEngineTemperature: (v) => { const c = num(v && v.temperatureEngineDrive, 255), o = num(v && v.temperatureEngineOilDrive, 255); this._set('coolant', c == null ? null : c - 48); this._set('oil', o == null ? null : o - 48); },
            statusBattery2: (v) => this._set('charge12', num(v && v.conditionBatteryChargingCondition, 255)),
        }, POLL_MS);
        this._watch(SPEED, {
            statusCarSpeed2: (v) => { const n = num(v && v.speedVehicleCentreOfGravity, 65535); this._set('speed', n == null ? null : n * 0.015625); },
        }, POLL_MS);
        this._watch('de.bmw.infrastructure.VehicleInformation', {
            statusGearboxDrive: (v) => { if (v) this._stage('box', STAGE[v.statusActualStageDrive]); },
            DataPowerTrain2: (v) => { if (v) this._stage('sel', (Car.selectionOf(v.statusGearSelectionDrive) || {}).stage); },
        });
    }
    /**
     * The re-reads above are signals of their own: they wait once the car is left or the head unit is off, also when there
     * is no link of the real car (demo data), and while nobody looks at them.
     */
    _sleepGuard() {
        const S = this.signals, g = { left: 0, off: 0, sleeping: false, on: 0 };
        if (typeof S.holdPolls !== 'function') return;
        watchCondition(S, this.log, (n) => {
            if (n === undefined) { g.on = Date.now() + INVALID_GRACE_MS; return; }
            g.on = n >= 7 ? Infinity : 0;
            g.left = isParked(n) ? g.left || Date.now() : 0;
        }, { strict: true });
        watchPower(S, this.log, (on, raw, sleeping) => { g.sleeping = sleeping; g.off = on ? 0 : g.off || Date.now(); }, { distinguishSleep: true });
        const long = (t) => t > 0 && Date.now() - t >= PARKED_GRACE_MS;
        S.holdPolls(() => !this.live() || this.demo() || long(g.left) || (long(g.off) && (g.sleeping || Date.now() >= g.on)));
    }
    /** false: this unit's interface has no getter for the field (the build leaves it out then), it only comes on a change */
    _readable(iface, field) {
        try { const f = this.signals.loadConfig(iface).fields[field]; return !f || !!f.getter; } catch (e) { return true; }
    }
    _watch(iface, handlers, pollMs) {
        this.signals.watch(iface, '1', handlers, this.log, pollMs ? { pollMs } : undefined).then((s) => { this.subs[iface] = s; }, (e) => this.log.warn(iface + ': ' + e));
    }
    /** an interface only while a page shows it; returns stop() */
    hold(iface, handlers, pollMs) {
        let sub = null, off = false;
        this.signals.watch(iface, '1', handlers, this.log, pollMs ? { pollMs } : undefined).then((s) => { sub = s; if (off && s && s.shutdown) s.shutdown(); }, (e) => this.log.warn(iface + ': ' + e));
        return () => { off = true; if (sub && sub.shutdown) sub.shutdown(); sub = null; };
    }
    _set(k, n) { this.v[k] = { n, t: Date.now() }; }
    _condition(copy, v) {
        const n = fromValue(v, true), raw = v && v.statusConditionVehicle;
        if (n === undefined && raw !== 15 && raw !== 'SIGNAL_UNBEFUELLT') return;
        this.cond = this.cond || {}; this.cond[copy] = n;
        const a = this.cond.a, b = this.cond.b;
        const c = a !== undefined ? a : b !== undefined ? b : null, on = c == null ? null : c >= 7, was = this.wasOn;
        this._set('condition', c);
        if (on === true && was !== true) this.onAt = steady();       // (also when it was on already as this app started)
        if (on !== null) this.wasOn = on;
        if (on === true && was === false) this.onIgnition.forEach((fn) => fn());
    }
    /**
     * P / R / N / D, or null while the car sends none (then nothing that asks for P may go). Two signals say it, each for
     * itself: one that does not know (N or P, initialising) takes nothing from the other; where they differ, P does not count.
     */
    _stage(from, stage) {
        this.from[from] = stage || null;
        const a = this.from.box, b = this.from.sel;
        if (stage && stage !== 'R') this.selector = true;
        this._set('stage', a && b ? (a === 'P' ? b : a) : a || b);
    }
    /** a value now: number / text or null. Sent on change only (condition, stage): never too old. */
    get(k) {
        if (this.demo()) return { rpm: 0, speed: 0, condition: 7, stage: 'P', coolant: 86, oil: 91, charge12: 82 }[k];
        const x = this.v[k];
        if (!x || x.n == null) return null;
        return k === 'condition' || k === 'stage' || Date.now() - x.t < FRESH_MS ? x.n : null;
    }
    get ignition() { const c = this.get('condition'); return c == null ? null : c === 7 || c === 8 || c === 10; }
    /** where the speed only comes on a change, no word since a 0 is still a 0; not on its own, the car has to be off or in P */
    get still() {
        const s = this.get('speed'), x = this.v.speed, sub = this.subs[SPEED];
        if (s != null) return s < 0.5;
        return x && x.n === 0 && this.rereads === false && !(sub && sub.available === false) && (this.get('condition') === 7 || this.get('stage') === 'P') ? true : null;
    }
    /** state 7 is ignition on without the engine, whatever the last rpm said */
    get engineOff() { const c = this.get('condition'), r = this.get('rpm'); return c === 7 ? true : r == null ? null : r < STOPPED_RPM; }
    /**
     * need: any of 'ign', 'engine' (off), 'still', 'park'. Always asked: service functions allowed, link, Stop all.
     * -> [{ key, ok: true | false | null (not known) }]; only all true lets a write go.
     */
    checks(need) {
        const st = this.get('stage');
        const all = { ign: this.ignition, engine: this.engineOff, still: this.still, park: st == null ? null : st === 'P' };
        const out = [{ key: 'chk.write', ok: !!this.allowed() }, { key: 'chk.link', ok: !!this.ready() }];
        if (this.panic()) out.push({ key: 'chk.panic', ok: false });
        need.forEach((k) => out.push({ key: 'chk.' + k, ok: all[k] }));
        return out;
    }
    may(need) { return this.checks(need).every((c) => c.ok === true); }
}
module.exports = { CarState };
