'use strict';
/**
 * The exhaust flap by itself (from Engine Config: auto.js, which has the driving modes). Off unless chosen on the flap page:
 *
 *   'drive'   follows the driving mode: Sport opens, Eco Pro shuts, everything else is the car's
 *   'start'   opens once after every start of the car; what the driver chooses later counts until the next one
 *
 * It only chooses: every request goes through FlapHold with all its conditions (service functions on, ignition, no Stop all,
 * the limit in rpm), which also gives the flap back. It works with the app in the background, so the platform starts the app
 * with the car (app.json "autostart"); while this is off the app then does nothing and sends nothing.
 *
 * It waits until the units were identified at least 3 s after the ignition (app.settled): a V8 is told by its second engine unit.
 * own: the flap is held because of this, not by the driver's hand; only then does switching this off give it back.
 */
const { flapFor, modeName } = require('./live_adjustments/auto');
const { steady } = require('./steady');

const FES = 'de.bmw.infotainment.drivingexcitement.FES';
const TIME = { tick: 500, probe: 2000, again: 5000, most: 60000 };     // (ms; the tests shorten them)
const RESUME_RPM = 3500;                                               // as FlapHold: shut again only under this
const WANT = { OPEN: 'open', CLOSED: 'close', OEM: 'oem' };
const MODES = ['off', 'drive', 'start'];
const DEMO = ['SPORT_DYNAMIC', 4, 'ECO_PRO_EFFICIENT'], DEMO_MS = 20000;

class FlapAuto {
    constructor(app) {
        this.app = app; this.raw = null; this.busy = false; this.own = false; this._fresh();
        app.car.hold(FES, { statusFESVehicleDynamicSwitchHMI: (v) => { const x = v && v.actualValueModeDrivingExperience; if (flapFor(x)) this.raw = x; } });
        app.onLink.push(() => { this.next = 0; this.fails = 0; this.lost = 0; });
        this._run();
    }
    _fresh() { this.due = true; this.next = 0; this.fails = 0; this.lost = 0; }
    _later(n) { this.next = steady() + Math.min(TIME.most, TIME.again * Math.pow(2, n)); }
    _run() { this.timer = setTimeout(() => { this.tick().catch((e) => this.app.log.error('flap auto', e)).then(() => this._run()); }, TIME.tick); if (this.timer.unref) this.timer.unref(); }
    get mode() { const m = this.app.settings.get('flapAuto'); return MODES.indexOf(m) > 0 ? m : 'off'; }
    get on() { return this.mode !== 'off' && this.app.allowed(); }
    /** the driving mode now, as the car names it, and in a word; null: not heard */
    get drive() { return this.app.demo() ? DEMO[Math.floor(Date.now() / DEMO_MS) % DEMO.length] : this.raw; }
    get driveName() { return this.drive == null ? null : modeName(this.drive); }
    /** what the driving mode asks for: 'open' | 'close' | 'oem' | null */
    get wish() { return WANT[flapFor(this.drive)] || null; }

    set(mode) {
        if (MODES.indexOf(mode) < 0) throw new Error('ista: flap auto ' + mode);
        this._fresh();
        this.app.settings.set('flapAuto', mode, 'user');
        this.app.log.info('flap auto: ' + mode);
    }
    /** the setting changed, wherever */
    changed() { this._fresh(); if (this.mode === 'off' && this.own) { this.own = false; this.app.svc.hold.end('user'); } }
    /** the driver chose by hand: the driving mode is not followed any more (true: it was); 'start' waits for the next one */
    byHand() { const was = this.mode === 'drive'; this.own = false; if (was) this.set('off'); this.due = false; return was; }

    async tick() {
        const app = this.app, hold = app.svc.hold, now = steady(), ign = app.car.ignition, cond = app.car.get('condition');
        if (this.own && !hold.mode) {
            this.own = false;
            // ended by a gap in what the car says, not by anybody: opened again. Not taken any more: again less and less often
            if (hold.over === 'noign' || hold.over === 'link') this.due = true;
            if (hold.over === 'lost') this._later(this.lost++);
        }
        // (also while it is off: a start that is not counted would open the flap in the middle of a drive later)
        // (not at 12, the engine being switched off: the ignition may stay on)
        if (ign === false) { if (cond !== null && cond < 7) this._fresh(); return; }
        if (this.busy || !this.on || ign !== true || app.panic() || app.closing) return;
        const want = this.mode === 'drive' ? this.wish : this.due ? 'open' : null;
        if (!want) return;
        if (want === 'oem') { if (hold.mode) await hold.end('mode'); return; }
        if (hold.mode === want) { this.due = false; return; }
        if (hold.phase === 'send' || hold.phase === 'end' || now < this.next) return;
        app.wake();
        if (!app.settled) return;
        if (hold.state().key !== 'ok') { this.next = now + TIME.probe; app.svc.act.probe(); return; }
        if (!hold.may(want) || (want === 'close' && app.car.get('rpm') >= RESUME_RPM)) return;
        this.busy = true;
        try {
            const r = await hold.start(want);
            if (!r) return;
            if (r.ok) { this.due = false; this.fails = 0; this.own = true; app.log.info('flap auto: ' + want + (this.mode === 'drive' ? ' for ' + this.driveName : ' after the start')); return; }
            this._later(this.fails++);
        } finally { this.busy = false; }
    }
}
module.exports = { FlapAuto, TIME };
