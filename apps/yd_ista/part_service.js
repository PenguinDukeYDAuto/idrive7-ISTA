'use strict';
/**
 * The service functions (main tab 服务功能): service items and their reset, component activation, the exhaust flap held open
 * or shut, xDrive off and on, the lamp tests, what is known about calibrations, and the 12 V battery. This file joins them to the app and reads the battery's values; nothing here writes.
 */
const { tr } = require('./strings');
require('./str_service');
const DEMO = require('./demo_service');
const { Cbs } = require('./svc_cbs');
const { Activation } = require('./svc_activation');
const { FlapHold } = require('./svc_flaphold');
const { FlapAuto } = require('./svc_flapauto');
const { XDrive } = require('./svc_xdrive');
const { Ambient } = require('./svc_ambient');
const { Headlamp } = require('./svc_headlamp');
const { Pads } = require('./svc_pads');
const { ServicePage } = require('./page_service');

const DME = 0x12, TAG = 'batt';
const SPAN_MS = 120000;                       // voltage and current are kept this long for their curves
const GAP_MS = 10000;                         // after a longer pause a curve starts anew, not with a line across it
const TRIES = 3;                              // misses of a source that worked before the others are asked, and refusals of a new one:
                                              // a refusal names no identifier, it may be the answer to another app
const u16 = (b, i) => (b.length > i + 1 ? (b[i] << 8) | b[i + 1] : NaN);
const s8 = (b, i) => (b[i] > 127 ? b[i] - 256 : b[i]);
const s16 = (b, i) => { const n = u16(b, i); return n > 32767 ? n - 65536 : n; };
const within = (n, lo, hi) => (n >= lo && n <= hi ? n : null);
const one = (key, fn) => (b) => { const n = fn(b); if (n == null) return null; const o = {}; o[key] = n; return o; };

const f442 = (addr, unit) => ({ addr, unit, did: 0xF442, get: one('volt', (b) => within(u16(b, 0) * 0.001, 5, 18)) });
const obd42 = (addr, unit) => ({ addr, unit, pid: 0x42, get: one('volt', (b) => within(u16(b, 0) * 0.001, 5, 18)) });
const dme = (did, get) => ({ addr: DME, unit: 'DME', did, get, own: true });
/**
 * What is asked, how often, and where: the first source that answers with a possible value stays. own: the identifier is
 * from the description of the B38 / B48 / B58 engine unit; another type uses the same number for something else.
 */
const READS = {
    volt: { every: 1000, again: 15000, from: [f442(DME, 'DME'), f442(0x07, 'SME'), obd42(DME, 'DME'), f442(0x13, 'DME2'), obd42(0x13, 'DME2'), f442(0x18, 'EGS'), obd42(0x18, 'EGS'),
        dme(0x402B, one('volt', (b) => within(u16(b, 2) * 0.00025 + 6, 5, 18))), dme(0x5853, one('volt', (b) => within(u16(b, 0) * 0.001, 5, 18))), f442(0x40, 'BDC')] },
    amp: { every: 1000, again: 60000, from: [dme(0x5852, one('amp', (b) => within(u16(b, 0) * 0.02 - 200, -200, 200))), dme(0x402B, one('amp', (b) => within(200 - u16(b, 4) * 0.08, -200, 200)))] },
    temp: { every: 10000, again: 60000, from: [dme(0x5854, one('temp', (b) => within(b[0] * 0.75 - 48, -40, 90)))] },
    alt: { every: 10000, again: 60000, from: [dme(0x4604, one('alt', (b) => (u16(b, 0) === 0xFFFF ? null : within(s16(b, 0) * 0.125, -50, 400))))] },
    soc: { every: 30000, again: 60000, from: [dme(0x40AD, history), dme(0x56F0, one('soc', (b) => within(s8(b, 0), 1, 100)))] },
    cap: { every: 300000, again: 60000, from: [dme(0x40A9, (b) => { const cap = within(b[0], 10, 250), capNew = within(b[2], 10, 250); return cap == null && capNew == null ? null : { cap, capNew }; })] },
    // the current of the last rest phases, and when the battery was replaced (values_battery.js has all of it on the engine unit's page)
    rest: { every: 300000, again: 60000, from: [dme(0x40AE, (b) => (b.length === 18 ? one('rest', (q) => within(q[0], 1, 255))(b) : null))] },
    changed: { every: 300000, again: 60000, from: [dme(0x40AA, (b) => { const km = b.length === 9 ? u16(b, 1) : 0xFFFF; return km > 0 && km < 0xFFFF ? { changed: km * 10 } : null; })] },
    soh: { every: 300000, again: 60000, from: [dme(0x59AA, one('soh', (b) => within(s8(b, 0), 1, 100)))] },
};
/** 40AD: the charge the engine unit keeps, the five values before it, the time spent per band of charge */
function history(b) {
    const soc = within(b[0], 0, 100);
    if (soc == null) return null;
    const hist = [2, 4, 6, 8, 10].map((i) => within(b[i], 0, 100)), bands = [12, 14, 16, 18, 20, 22].map((i) => u16(b, i));
    return { soc, hist: hist.every((n) => n != null) ? hist : null, bands: bands.every((n) => n >= 0 && n < 0xFFFF) && bands.some((n) => n > 0) ? bands : null };
}
/** the read a value comes from */
const OF = { volt: 'volt', amp: 'amp', temp: 'temp', alt: 'alt', soc: 'soc', hist: 'soc', bands: 'soc', cap: 'cap', capNew: 'cap', soh: 'soh', rest: 'rest', changed: 'changed' };
const hex = (n, w) => n.toString(16).toUpperCase().padStart(w, '0');

class Battery {
    constructor(app) { this.app = app; this.forget(); }
    forget() { this.r = {}; this.trend = { volt: [], amp: [] }; }
    enter() { if (!this.timer) this.timer = setInterval(() => this._tick(), 120); }
    leave() { clearInterval(this.timer); this.timer = null; if (this.app.link) this.app.link.drop(TAG); }
    /** the sources worth asking on this car */
    _from(k) {
        const units = this.app.units, type = (units.get(DME) || {}).type || '';
        return READS[k].from.filter((c) => units.get(c.addr) && (!c.own || /^DME8FF_/.test(type)));
    }
    async _tick() {
        const app = this.app, link = app.link;
        if (this.busy || !link || !link.available || link.parked || !app.units.tried || app.units.busy) return;
        const now = Date.now();
        // the one that has waited longest beyond its time
        let k = null, late = -1;
        Object.keys(READS).forEach((x) => { const s = this.r[x], d = s ? now - s.at - s.wait : 1e9; if (d > late) { late = d; k = x; } });
        if (!k) return;
        this.busy = true;
        try { await this._read(k, link); } finally { this.busy = false; }
    }
    async _read(k, link) {
        const s = this.r[k] || (this.r[k] = { i: 0, fails: 0, no: 0, at: 0, wait: 0, t: 0, v: null, state: 'wait' }), from = this._from(k), c = from[s.i], R = READS[k];
        s.at = Date.now();
        if (!c) { s.state = this.app.units.get(DME) ? 'type' : 'silent'; s.wait = R.again; s.i = 0; return; }
        const r = c.pid ? await link.ask(c.addr, 0x01, [c.pid], { tag: TAG, accept: (u) => (u[0] === 0x41 && u[1] === c.pid) || (u[0] === 0x7F && u[1] === 0x01) })
            : await link.ask(c.addr, 0x22, [c.did >> 8, c.did & 255], { tag: TAG });
        if (link !== this.app.link || r.why === 'link') return;
        const v = r.ok ? c.get(r.uds.slice(c.pid ? 2 : 3)) : null;
        s.at = Date.now();
        if (v) {
            Object.assign(s, { v, t: s.at, state: 'ok', fails: 0, no: 0, held: true, wait: R.every, from: c.unit + ' ' + (c.pid ? '01 42' : '22 ' + hex(c.did, 4)) });
            const line = this.trend[k];
            if (line) { if (line.length && s.at - line[line.length - 1][0] > GAP_MS) line.length = 0; line.push([s.at, v[k]]); while (line.length && s.at - line[0][0] > SPAN_MS) line.shift(); }
            return;
        }
        s.nrc = r.nrc; s.why = r.ok ? 'range' : r.why;
        // a source that worked is asked a few times more before the others are
        if (s.held && ++s.fails < TRIES) { s.wait = R.every; return; }
        if (!s.held && r.why === 'refused' && ++s.no < TRIES) { s.wait = 0; return; }
        s.held = false; s.fails = 0; s.no = 0;
        if (s.i + 1 < from.length) { s.i++; s.wait = 0; } else { s.i = 0; s.wait = R.again; s.state = s.why; s.v = null; }
    }
    /** a value now: { state: 'ok' | 'wait' | 'type' | 'range' | 'silent' | 'held' | 'refused' ..., n, from } */
    get(id) {
        const k = OF[id], s = this.r[k], link = this.app.link;
        if (!link || !link.available) return { state: 'link' };
        const fresh = s && s.v && Date.now() - s.t < READS[k].every * 3 + 5000;
        if (fresh && s.v[id] != null) return { state: 'ok', n: s.v[id], from: s.from };
        // the car's own signal says the charge as well
        if (id === 'soc') { const n = this.app.car.get('charge12'); if (n != null && s && s.state !== 'wait') return { state: 'ok', n, from: 'CDS' }; }
        if (link.parked) return { state: 'held' };
        if (fresh) return { state: 'range', from: s.from };
        return { state: !s || s.state === 'ok' ? (this.app.units.tried || this.app.units.busy ? 'wait' : 'unasked') : s.state, nrc: s && s.nrc };
    }
    /** why there is no value */
    why(v) { return v.state === 'type' ? tr('svc.b.type') : v.state === 'range' ? tr('svc.b.range') : v.state === 'wait' ? tr('svc.reading') : v.state === 'unasked' ? tr('svc.unasked') : this.app.why({ why: v.state, nrc: v.nrc }); }
    /** what the voltage and the current say: { key, level } or null. The limits are this app's, not BMW's. */
    verdict() {
        const v = this.get('volt'), a = this.get('amp'), off = this.app.car.engineOff;
        if (v.state !== 'ok') return null;
        if (a.state === 'ok' ? a.n > 1 : v.n >= 13.2) return { key: 'svc.b.charging', level: 'ok' };
        if (off !== true) return off === null ? null : { key: 'svc.b.supplying', level: 'ok' };
        return v.n >= 12.4 ? { key: 'svc.b.good', level: 'ok' } : v.n >= 12.1 ? { key: 'svc.b.half', level: 'ok' } : v.n >= 11.8 ? { key: 'svc.b.low', level: 'warn' } : { key: 'svc.b.veryLow', level: 'bad' };
    }
}

module.exports = {
    services(app) {
        const cbs = app.svc.cbs = new Cbs(app, DEMO.list), act = app.svc.act = new Activation(app), batt = app.svc.batt = new Battery(app), hold = app.svc.hold = new FlapHold(app), xdrive = app.svc.xdrive = new XDrive(app), ambient = app.svc.ambient = new Ambient(app), head = app.svc.head = new Headlamp(app), pads = app.svc.pads = new Pads(app);
        app.svc.auto = new FlapAuto(app);
        app.onLink.push(() => { act.stop('link'); hold.end('link'); ambient.stop('link'); head.stop('link'); [cbs, act, batt, xdrive, ambient, head, pads].forEach((s) => s.forget()); });
    },
    create(app) { app.svcPage = new ServicePage(app); app.shell.add('service', app.svcPage, () => ({ label: tr('tab.service') })); },
    /** the flap stays held while the app is only hidden: it is meant for driving, with the map on the screen */
    stop(app, hidden) { const s = app.svc; s.cbs.cancel(); s.act.stop('stop'); s.xdrive.cancel(); s.ambient.stop('stop'); s.head.stop('stop'); if (!hidden) s.hold.end('stop'); },
    demo: DEMO,
};
