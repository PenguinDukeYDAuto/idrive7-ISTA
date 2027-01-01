'use strict';
/**
 * Component activation: the exhaust flap (engine unit, 2F 60FD) and the exterior lamps (body controller, 2E D542). One at
 * a time; each ends by itself in the car as well: the engine unit takes the flap back after about 20 s, a lamp request
 * lasts 150 ms and is repeated once a second for a lamp test one can see.
 *
 *   probe()                     which of them this car has (reads only), once per car
 *   state(item)                 { key: 'ok' | 'wait' | 'closed' | 'absent' | 'refused' | 'silent' | 'link' | 'held', nrc }
 *   known(item)                 this car's unit has it (a lamp refused once may be tried again)
 *   checks(item), may(item)     the conditions, as app.car.checks(), and that nothing else works on the car (app.occupied())
 *   start(item) -> Promise(run) run: { item, phase: 'start' | 'active' | 'end' | 'done', left(), pct, flashes, ok, unsure, text }
 *                               unsure: sent, but no answer came back
 *   stop(why)                   safe at any time: ends a running activation and gives the part back to its unit
 */
const { steady } = require('./steady');
const { tr } = require('./strings');
const { FlapUnits } = require('./flapunits');

const DME = 0x12, BDC = 0x40, ZGW = 0x10;
const FLAP_MS = 20000, LAMP_MS = 5000, LAMP_EVERY_MS = 1000, PRESENT_MS = 2000, ON_10MS = 15, WATCH_MS = 100;
const CLOSE_RPM = 4000;                              // above it a closed flap means back pressure under load
const PROBE_AGAIN_MS = 10000, LOOKS = 3;
const SESSION_MS = 5000;                             // a unit leaves the extended session by itself after that long without a request
const MISSING = [0x11, 0x12, 0x13, 0x31];            // the unit does not know the identifier
const TAG = 'act';

const flap = (id, write) => ({ id, unit: 'DME', kind: 'flap', write, need: ['ign', 'still', 'park'] });
const lamp = (id, fn) => ({ id, unit: 'BDC', kind: 'lamp', fn, need: ['ign', 'engine', 'still', 'park'] });
const closed = (id, unit) => ({ id, unit, kind: 'closed', need: [] });
const ITEMS = [
    flap('flapOpen', 'flapOpen'), flap('flapClose', 'flapClose'),
    lamp('high', 0x05), lamp('indL', 0x06), lamp('indR', 0x07), lamp('fog', 0x08), lamp('cornL', 0x09), lamp('cornR', 0x0A), lamp('brake', 0x0C), lamp('rearFog', 0x0E),
    lamp('reverse', 0x0F), lamp('parkL', 0x10), lamp('parkR', 0x11),
    closed('mil', 'DME'), closed('power', 'DME'), closed('fanRelay', 'DME'), closed('fan', 'DME'), closed('throttle', 'DME'), closed('wastegate', 'DME'), closed('tankVent', 'DME'),
    closed('injector', 'DME'), closed('fuelPump', 'DME'), closed('blower', 'IHKA'), closed('window', 'BDC'),
];

/** which lamp functions a 62 D542 of this length stands for: 'all', 'high' or null (another layout: not used) */
function lampSet(u) {
    const reserve = u.length > 5 && u.slice(-3).every((b) => b === 0xFD);
    if (u.length === 22 || u.length === 23 || (u.length === 35 && reserve)) return 'all';
    return u.length === 33 && reserve ? 'high' : null;
}

/** sent, perhaps: the answer is missing, not negative */
const lost = (r) => r.why === 'silent' || r.why === 'transport';

class Activation {
    constructor(app) { this.app = app; this.items = ITEMS; this.run = null; this.said = ''; this.flaps = new FlapUnits(app); this.forget(); }
    forget() { this.found = {}; this.refusedBy = {}; this.probing = false; }
    leave() { if (this.app.link) this.app.link.drop(TAG); }
    get active() { return !!this.run && this.run.phase !== 'done'; }

    /* ---------- what the car has ---------- */
    async _look(addr, did) {
        let r = null;
        // a refusal names no identifier, so it may be the answer to another app: asked again
        for (let i = 0; i < LOOKS; i++) { r = await this.app.link.ask(addr, 0x22, [did >> 8, did & 255], { tag: TAG }); if (r.ok || r.why !== 'refused') break; }
        return r;
    }
    _word(r) { return r.ok ? { key: 'ok' } : r.why === 'refused' ? { key: MISSING.indexOf(r.nrc) >= 0 ? 'absent' : 'refused', nrc: r.nrc } : { key: 'silent' }; }
    async probe() {
        const app = this.app, link = app.link, now = Date.now(), due = (f) => !f || ((f.key === 'silent' || f.key === 'refused') && Math.abs(now - f.at) > PROBE_AGAIN_MS);
        if (this.probing || this.active || !link || !link.available || link.parked || !app.units.tried) return;
        // (one of two engine units after all, or not: looked at again)
        const twin = this.flaps.twin, dueFlap = due(this.found.flap) || this.found.flap.twin !== twin;
        if (!dueFlap && !due(this.found.lamp)) return;
        const dropped = (r) => link !== app.link || r.why === 'link';
        this.probing = true;
        try {
            if (dueFlap) {
                const r = await this._look(DME, 0x62FD);
                if (dropped(r)) return;
                let f = this._word(r);
                if (f.key === 'absent') { const q = await this._look(DME, 0x64FD); if (dropped(q)) return; f = this._word(q); }
                // another kind of flap (611E): known of V8s only
                if (f.key === 'absent') { const q = await this._look(DME, 0x631E); if (dropped(q)) return; f = q.ok ? { key: twin ? 'ok' : 'closed' } : this._word(q); }
                this.found.flap = Object.assign(f, { at: Date.now(), twin });
            }
            if (due(this.found.lamp)) {
                let at = BDC, r = await this._look(BDC, 0xD542);
                if (dropped(r)) return;
                // some cars answer at the gateway address; a refusal by the body controller itself is final
                if (r.why === 'silent') { at = ZGW; r = await this._look(ZGW, 0xD542); if (dropped(r)) return; }
                const f = this._word(r), set = r.ok ? lampSet(r.uds) : null;
                if (r.ok && !set) f.key = 'closed';
                this.found.lamp = Object.assign(f, { set, addr: at, at: Date.now() });
            }
            const say = 'activation: flap ' + this.found.flap.key + ', lamps ' + this.found.lamp.key + (this.found.lamp.set ? ' (' + this.found.lamp.set + ')' : '');
            if (say !== this.said) app.log.info(this.said = say);
        } finally { if (link === app.link) this.probing = false; }
    }
    known(it) { const f = this.found[it.kind]; return !!f && f.key === 'ok' && (f.set !== 'high' || it.id === 'high'); }
    state(it) {
        if (it.kind === 'closed') return { key: 'closed' };
        const f = this.found[it.kind], link = this.app.link;
        if (!link || !link.available) return { key: 'link' };
        if (link.parked) return { key: 'held' };
        if (!f) return { key: this.app.units.tried || this.app.units.busy ? 'wait' : 'unasked' };
        // no P to wait for: said here, not by a Start that never comes on
        if (f.key === 'ok' && this.app.manual) return { key: 'manual' };
        if (f.key === 'ok' && !this.known(it)) return { key: 'closed' };
        if (f.key === 'ok' && it.kind === 'flap' && this.flaps.state()) return { key: this.flaps.state().key === 'v8' ? 'closed' : 'silent' };
        if (f.key === 'ok' && this.refusedBy[it.id]) return { key: 'refused', nrc: this.refusedBy[it.id] };
        return f;
    }

    /** why a part of this kind cannot be started, in words; null when it can */
    why(kind, st) {
        const flap = kind === 'flap';
        if (st.key === 'closed') return tr(flap ? 'svc.x.otherFlap' : 'svc.x.otherLamp');
        if (st.key === 'absent') return tr(flap ? 'svc.x.noFlap' : 'svc.x.noLamp');
        if (st.key === 'silent') return tr('svc.x.silent');
        if (st.key === 'wait') return tr('svc.x.wait');
        if (st.key === 'unasked') return tr('svc.x.unasked');
        if (st.key === 'manual') return tr('svc.x.manual');
        if (st.key === 'link' || st.key === 'held') return tr('svc.x.link');
        if (st.key === 'refused') return tr('svc.x.refused', this.app.why({ why: 'refused', nrc: st.nrc }));
        return null;
    }

    /* ---------- conditions ---------- */
    checks(it) {
        const out = this.app.car.checks(it.need);
        if (this.app.occupied('act')) out.push({ key: 'chk.free', ok: false });
        if (it.id === 'flapClose') { const n = this.app.car.get('rpm'); out.push({ key: 'svc.chk.rpm', ok: n == null ? null : n < CLOSE_RPM }); }
        return out;
    }
    may(it) { return this.checks(it).every((c) => c.ok === true); }

    /* ---------- running ---------- */
    stop(why) {
        const r = this.run;
        if (!r || r.phase === 'done' || r.stopped) return;
        r.stopped = why || 'user';
        if (r.wake) r.wake();
    }
    _sleep(run, ms) { return new Promise((res) => { if (run.stopped) { res(); return; } const t = setTimeout(res, ms); run.wake = () => { clearTimeout(t); res(); }; }); }
    async start(it) {
        if (this.active) return null;
        const link = this.app.link;
        const run = this.run = { item: it, phase: 'start', until: 0, total: it.kind === 'flap' ? FLAP_MS : LAMP_MS, pct: null, flashes: 0, ok: false, unsure: false, text: '', stopped: null, left() { return this.phase === 'active' ? Math.max(0, this.until - steady()) : 0; } };
        // asked again by the link when the request's turn has come
        const guard = () => !run.stopped && link === this.app.link && this.may(it);
        try {
            if (!this.known(it)) run.text = tr('svc.a.notHere');
            else if (this.app.occupied('act')) run.text = this.app.why({ why: 'busy' });
            else if (!guard()) run.text = tr('err.blocked');
            else if (it.kind === 'flap') await this._flap(run, link, guard);
            else await this._lamp(run, link, guard);
        } catch (e) {
            this.app.log.error('activation', e); run.ok = false; run.unsure = true; run.text = tr('svc.fault');
            // whatever broke, the flap is not left to its time limit (the lamps end in their own finally)
            if (it.kind === 'flap') await this._flapBack(run, link);
        }
        run.phase = 'done';
        this.app.log.info('activation ' + it.id + ': ' + (run.ok ? 'done' : 'failed') + (run.stopped ? ' (' + run.stopped + ')' : '') + (run.flashes ? ', ' + run.flashes + ' flashes' : ''));
        return run;
    }
    /** the last word of a run that did act */
    _ended(run) { return run.stopped === 'cond' ? tr('svc.a.endCond') : run.stopped ? tr('svc.a.endStop') : tr('svc.a.endTime'); }
    _refused(run, r) { if (run.stopped && r.why === 'blocked') { run.text = this._ended(run); return; } if (r.why === 'refused') this.refusedBy[run.item.id] = r.nrc; run.unsure = lost(r); run.text = run.unsure ? tr('svc.a.lost', this.app.why(r)) : this.app.why(r); }

    /** until the unit confirms it or has taken the flap back by itself; a link that is away for a moment is waited for */
    _flapBack(run, link) { run.phase = 'end'; return this.flaps.back(link, run.list, Math.max(3000, (run.until || steady() + FLAP_MS) - steady())); }
    async _flap(run, link, guard) {
        const it = run.item, flaps = this.flaps, f = await flaps.find(link);
        if (!f.ok) { run.text = f.why === 'two' ? tr('svc.x.otherFlap') : this.app.why(f); return; }
        run.list = f.list;
        const r = await flaps.send(link, run.list, it.write === 'flapOpen' ? 'open' : 'close', guard);
        if (!r.ok) {
            this._refused(run, r);
            // it may have arrived without its answer coming back, or only one of two units took it
            if (flaps.out(run.list)) await this._flapBack(run, link);
            return;
        }
        delete this.refusedBy[it.id];
        run.ok = true; run.phase = 'active'; run.until = steady() + FLAP_MS;
        // what the unit reports is read beside the watch over the conditions: an answer that is late must not hold a stop up
        let reading = false, next = 0;
        const read = () => {
            reading = true;
            const over = (pct) => { reading = false; next = steady() + 1000; if (!run.stopped) run.pct = pct; };
            flaps.read(link, run.list, { urgent: true, tag: TAG }).then((l) => over(FlapUnits.same(l)), () => over(null));
        };
        while (!run.stopped && steady() < run.until && link === this.app.link) {
            if (!this.may(it)) { run.stopped = 'cond'; break; }
            if (!reading && steady() >= next) read();
            await this._sleep(run, WATCH_MS);
        }
        const e = await this._flapBack(run, link);
        run.text = this._ended(run) + (e.ok ? tr('svc.a.back') : tr('svc.a.backOpen'));
    }

    async _lamp(run, link, guard) {
        const it = run.item, at = this.found.lamp.addr, s = await link.write('session', at, [0x03], guard);
        let last = null, r = null, talked = steady(), shut = true;
        try {
            if (!s.ok) { run.text = tr('svc.a.session', this.app.why(s)); return; }
            const until = run.until = steady() + LAMP_MS;
            run.phase = 'active';
            while (!run.stopped && steady() < until && link === this.app.link) {
                if (!this.may(it)) { run.stopped = 'cond'; break; }
                const t0 = steady();
                // one request lost among other apps' is asked again, twice at most
                for (let k = 0; k < 3; k++) { r = last = await link.write('lamp', at, [it.fn, ON_10MS], guard); if (r.ok || !lost(r) || run.stopped) break; }
                if (!r.ok) break;
                run.flashes++;
                if (steady() - talked >= PRESENT_MS) { await link.write('present', at, [], guard); talked = steady(); }
                await this._sleep(run, Math.max(0, LAMP_EVERY_MS - (steady() - t0)));
            }
        } finally {
            run.phase = 'end';
            if (last) await link.write('lampEnd', at, [it.fn]);
            if (s.ok || lost(s)) shut = (await link.giveBack('sessionEnd', at, [], SESSION_MS)).ok;
            // it ends by itself once nobody asks the unit for a while
            if (!shut) link.rest(at, SESSION_MS + 1000);
        }
        run.ok = run.flashes > 0;
        const broke = r && !r.ok && !run.stopped;                 // ended by an answer, not by the clock
        if (run.ok) { delete this.refusedBy[it.id]; run.text = tr('svc.a.flashes', run.flashes) + (broke ? tr('svc.a.endAnswer', this.app.why(r)) : this._ended(run)); } else if (run.stopped) run.text = this._ended(run); else this._refused(run, r);
        if (!shut) run.text += tr('svc.a.sessionOpen');
    }
}
module.exports = { Activation, lampSet };
