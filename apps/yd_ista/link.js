'use strict';
/**
 * The app's ONE diagnostic link: a single kit Diag behind one queue, as the transport takes one request at a time and
 * every app sees every reply. Reads are limited to the reading services; what writes to the car has to be on WRITES,
 * byte for byte, and passes its guard again right before it leaves.
 *
 *   read(addr, did, ms)            -> bytes | null (silent, or held: the car is asleep) | undefined (dropped)
 *   readMany(addr, dids, ms), physical(addr, sid, data, ms, accept), discover(), functional(sid, data, opts)
 *   ask(addr, sid, data, o)        -> { ok, uds, nrc, why }  (why: 'silent' | 'held' | 'link' | 'transport' | 'refused' | 'blocked')
 *   write(name, addr, args, guard) -> the same
 *   giveBack(name, addr, args, ms) -> the same: a write that ends something, again until it is confirmed or ms are over
 *   o.urgent: goes before the waiting background reads. drop(tag) forgets waiting requests of a page (o.tag).
 *   What ends something in the car goes before everything, and a read under way is given up for it.
 */
const { Diag, replyTo, ALL } = require('./kit/diag');

const READS = { 0x22: 1, 0x01: 1, 0x06: 1, 0x09: 1, 0x19: 1 };
const FAULT_READS = [0x02, 0x03, 0x04, 0x06, 0x17];        // of 0x19
// everything this app can ever change in the car. args -> bytes after the service id, or null (not allowed)
const byte = (n) => n >= 0 && n <= 0xFF && n === Math.floor(n);
const LIN = { 0: [0xDA, 0x5E], 1: [0xE3, 0xD1] }, HEAD = (a) => a === 0x43 || a === 0x44, ENGINE = (a) => a === 0x12 || a === 0x13;
const channels = (n, ch, cur) => { const d = [0x01, 0x30, 0x00]; for (let i = 1; i <= n; i++) d.push(i === ch ? cur : 0, i === ch && cur ? 100 : 0); return d; };
// one service item set to 100 %, its count one up, all else left to the unit: the description of every unit with service records of version 6
const service = (ids) => (id) => (ids.indexOf(id) >= 0 ? [0x10, 0x01, 0x01, id, 0x64, 0x1F, 0x80, 0x00, 0x0F, 0xFF, 0x0F, 0x3F, 0xFF, 0x00] : null);
const WRITES = {
    clearFaults: { sid: 0x14, unit: () => true, data: () => [0xFF, 0xFF, 0xFF], ms: 8000 },
    // the instrument cluster's service reset, as taken from a workshop tool on a G20: brake fluid and vehicle check only
    cbsReset: { sid: 0x2E, unit: (a) => a === 0x60, data: service([0x03, 0x64]), ms: 6000 },
    // the same request to the unit that keeps the record (svc_cbs.js asks it first): engine oil, brake pads front and rear
    cbsOil: { sid: 0x2E, unit: (a) => a === 0x12, data: service([0x01]), ms: 6000 },
    cbsPads: { sid: 0x2E, unit: (a) => a === 0x29, data: service([0x02, 0x06]), ms: 6000 },
    // the engine unit's exhaust flap (a V8 has two units, each with one: flapunits.js); it takes it back by itself after about 20 s. hard: not waited for longer, whatever the unit
    // says in between (its end could not go before)
    flapOpen: { sid: 0x2F, unit: ENGINE, data: () => [0x60, 0xFD, 0x03, 0x03, 0xE8], ms: 2500, hard: 2500 },
    flapClose: { sid: 0x2F, unit: ENGINE, data: () => [0x60, 0xFD, 0x03, 0x23, 0x28], ms: 2500, hard: 2500 },
    flapEnd: { sid: 0x2F, unit: ENGINE, data: () => [0x60, 0xFD, 0x00], ms: 3000, hard: 3000, ends: true },
    // the same by a V8's other function, GER_EL_AGK: 100 % (x 81.92) = open, 0 = shut
    flapGerOpen: { sid: 0x2F, unit: ENGINE, data: () => [0x61, 0x1E, 0x03, 0x20, 0x00], ms: 2500, hard: 2500 },
    flapGerClose: { sid: 0x2F, unit: ENGINE, data: () => [0x61, 0x1E, 0x03, 0x00, 0x00], ms: 2500, hard: 2500 },
    flapGerEnd: { sid: 0x2F, unit: ENGINE, data: () => [0x61, 0x1E, 0x00], ms: 3000, hard: 3000, ends: true },
    // all-wheel drive until the ignition goes off: the brake unit's job (1 on, 0 off), or a G05's chassis unit's (off only)
    xdrive: { sid: 0x2E, unit: (a) => a === 0x29, data: (on) => (on === 0 || on === 1 ? [0xDB, 0xE1, on] : null), ms: 3000 },
    xdriveVip: { sid: 0x2E, unit: (a) => a === 0x39, data: (on) => (on === 0 ? [0xDB, 0x2F, 0x00] : null), ms: 3000 },
    // the engine warning lamp: on, off, and back to the engine unit
    mil: { sid: 0x2F, unit: (a) => a === 0x12, data: (on) => (on === 0 || on === 1 ? [0x60, 0xD4, 0x03, 0x00, on] : null), ms: 2500, hard: 2500 },
    milEnd: { sid: 0x2F, unit: (a) => a === 0x12, data: () => [0x60, 0xD4, 0x00], ms: 3000, hard: 3000, ends: true },
    // the exterior mirrors' heating at its highest step for 60 s (the body controller ends it by itself), and off; the interior mirror dark for 10 s
    mirrorHeat: { sid: 0x2E, unit: (a) => a === 0x40, data: () => [0xD3, 0x2D, 0x00, 0x04, 0x00, 0x3C], ms: 2000, hard: 2500 },
    mirrorHeatEnd: { sid: 0x2E, unit: (a) => a === 0x40, data: () => [0xD3, 0x2D, 0x00, 0x00, 0x00, 0x00], ms: 2000, hard: 2500, ends: true },
    mirrorDim: { sid: 0x2E, unit: (a) => a === 0x40, data: () => [0xD3, 0x2F, 0x0A], ms: 2000, hard: 2500 },
    // one exterior lamp for t x 10 ms (the body controller ends it by itself), t = 0 ends it
    lamp: { sid: 0x2E, unit: (a) => a === 0x40 || a === 0x10, data: (fn, t) => (byte(fn) && t >= 1 && t <= 15 ? [0xD5, 0x42, 0x00, fn, 0x00, t] : null), ms: 1500 },
    lampEnd: { sid: 0x2E, unit: (a) => a === 0x40 || a === 0x10, data: (fn) => (byte(fn) ? [0xD5, 0x42, 0x00, fn, 0x00, 0x00] : null), ms: 1500, ends: true },
    // one ambient light (nad; 0: all of the bus) in a colour for secs; off: the car's own colour again
    ambient: { sid: 0x2E, unit: (a) => a === 0x40 || a === 0x10, data: (bus, nad, r, g, b, secs) => (LIN[bus] && byte(nad) && nad <= 26 && [r, g, b].every((c) => byte(c) && c <= 0xFE) && byte(secs) && secs >= 1 && secs <= 5 ? LIN[bus].concat([nad, 1, 100, r, g, b, secs]) : null), ms: 2000, hard: 2500 },
    ambientEnd: { sid: 0x2E, unit: (a) => a === 0x40 || a === 0x10, data: (bus, nad) => (LIN[bus] && byte(nad) && nad <= 26 ? LIN[bus].concat([nad, 0, 0, 0, 0, 0, 0]) : null), ms: 2000, hard: 2500, ends: true },
    // the headlights' LED channels: the unit's lamp test for all it has; all dark but channel ch at cur x 10 mA (12 or 7 of them);
    // one channel at a duty for 2 s; and, as the end, every channel as it was read before
    headAll: { sid: 0x31, unit: HEAD, data: () => [0x01, 0xA5, 0x43, 0xFF], ms: 3000, hard: 4000 },
    headSet: { sid: 0x31, unit: HEAD, data: (n, ch, cur) => ((n === 12 || n === 7) && ch >= 1 && ch <= n && ch === Math.floor(ch) && byte(cur) && cur <= 150 ? channels(n, ch, cur) : null), ms: 2000, hard: 4000 },
    headOne: { sid: 0x31, unit: HEAD, data: (ch, pwm) => (ch >= 1 && ch <= 15 && ch === Math.floor(ch) && (pwm === 0 || pwm === 100) ? [0x01, 0xA5, 0x4B, ch, pwm, 0x02] : null), ms: 2000, hard: 4000 },
    headBack: { sid: 0x31, unit: HEAD, data: (was) => ((was.length === 12 || was.length === 7) && was.every((c) => c.length === 2 && byte(c[0]) && byte(c[1])) ? was.reduce((a, c) => a.concat([Math.min(c[0], 150), Math.min(c[1], 100)]), [0x01, 0x30, 0x00]) : null), ms: 2000, hard: 4000, ends: true },
    session: { sid: 0x10, unit: () => true, data: (s) => (s === 0x03 ? [s] : null), ms: 3000 },
    sessionEnd: { sid: 0x10, unit: () => true, data: () => [0x01], ms: 3000, ends: true },
    present: { sid: 0x3E, unit: () => true, data: () => [0x00], ms: 1500 },
};
const GAP_MS = 25;
const SILENT_AFTER = 5, TRIAL_MS = 8000;        // misses in a row after which the background reads ask a unit only now and then
// the transport takes nothing while it works for another app, for seconds after a call to all units
const BUSY = /TEMPORARILY_NOT_ACCEPTED|BUSY/i, BUSY_ALL_MS = 10000, BUSY_END_MS = 10000, BUSY_WRITES = 1, BUSY_STEP_MS = 200;
const AGAIN = [100, 300, 1000, 2000, 4000, 8000];   // pauses of giveBack()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Link {
    /** o: { signals, log, demo: true for the made-up car, panic: () => bool, diag: the car's Diag of an earlier Link (it is made once) } */
    constructor(o) {
        this.log = o.log; this.demo = !!o.demo; this.panic = o.panic || (() => false); this.closing = o.closing || (() => false);
        this.diag = o.diag || new Diag(o.signals, o.log);
        this.diag.quiet = true; this.diag.busyLog = false; this.diag.busyMs = 150;
        this.queue = []; this.running = false; this.now = null; this.closed = false;
        this.misses = {}; this.missedAt = {}; this.rests = {}; this.stats = { sent: 0, silent: 0, refused: 0 };
    }
    async init() {
        if (!this.diag.opened) this.diag.opened = this.diag.init();
        await this.diag.opened;
        if (!this.diag.p) this.diag.opened = null;         // (it did not come up: the next Link tries again)
        return this;
    }
    get available() { return !this.closed && !!this.diag.p && !!this.diag.available; }
    get parked() { return this.diag.parked(); }
    /** no more requests; but for those that end something in the car (a flap or lamp given back): they still go */
    close() { this.closed = true; this.queue = this.queue.filter((j) => { if (j.ends) return true; j.done(undefined); return false; }); }

    /* ---------- queue ---------- */
    _run(fn, o) {
        return new Promise((resolve, reject) => {
            if (this.closed && !(o && o.ends)) { resolve(undefined); return; }
            const j = { fn, done: resolve, fail: reject, urgent: !!(o && o.urgent), tag: o && o.tag, ends: !!(o && o.ends), write: !!(o && o.write), gone: false };
            const before = (q) => q.ends || (j.urgent && !j.ends && q.urgent);
            if (j.urgent || j.ends) { let i = 0; while (i < this.queue.length && before(this.queue[i])) i++; this.queue.splice(i, 0, j); } else this.queue.push(j);
            // (the app is being ended, 200 ms are left: then the answer to a write is not waited for either)
            if (j.ends && this.now && (!this.now.write || (this.closing() && !this.now.ends))) this.now.cut();
            this._pump();
        });
    }
    drop(tag) { this.queue = this.queue.filter((j) => { if (j.tag !== tag) return true; j.done(undefined); return false; }); }
    /** as drop(), and a read of the page that is under way is given up too */
    cut(tag) { this.drop(tag); if (this.now && this.now.tag === tag && !this.now.write) this.now.cut(); }
    async _pump() {
        if (this.running) return;
        this.running = true;
        while (this.queue.length) {
            const j = this.now = this.queue.shift(), cut = new Promise((r) => { j.cut = () => { j.gone = true; r(undefined); }; }), work = j.fn(j);
            work.catch(() => {});                          // (given up: its end is nobody's any more)
            try { j.done(await Promise.race([work, cut])); } catch (e) { j.fail(e); }
            this.now = null;
            await sleep(GAP_MS);
        }
        this.running = false;
    }

    /* ---------- reading ---------- */
    _check(sid, data) {
        if (!READS[sid] || (sid === 0x19 && FAULT_READS.indexOf(data[0]) < 0)) throw new Error('ista: service ' + sid.toString(16) + ' is not a read');
    }
    physical(addr, sid, data, ms, accept, o) {
        this._check(sid, data);
        if (this.resting(addr) && !(o && o.urgent)) return sleep(250).then(() => undefined);
        return this._run(async (j) => {
            this.stats.sent++;
            const u = await this.diag.physical(addr, sid, data, ms || 1500, accept || replyTo(sid, data), Object.assign({ pendingTimeoutMs: 5000, callTimeoutMs: 4000, hardTimeoutMs: 20000 }, o && o.diag));
            if (u) { this.misses[addr] = 0; if (u[0] === 0x7F) this.stats.refused++; } else if (!this.parked && !j.gone) { this.misses[addr] = (this.misses[addr] || 0) + 1; this.missedAt[addr] = Date.now(); this.stats.silent++; }
            return u;
        }, o);
    }
    read(addr, did, ms, o) { return this.physical(addr, 0x22, [did >> 8, did & 0xFF], ms || 1500, null, o); }
    readMany(addr, dids, ms, o) {
        const data = []; dids.forEach((d) => data.push(d >> 8, d & 0xFF));
        return this.physical(addr, 0x22, data, ms || 1500, null, o);
    }
    /** a request to every unit: Map(addr -> bytes); empty also when the car is asleep (parked), undefined when it was given up */
    functional(sid, data, o) {
        this._check(sid, data);
        return this._run(async (j) => {
            for (const until = Date.now() + BUSY_ALL_MS; ;) {
                try { return await this.diag.functional(sid, data, o); } catch (e) { if (!BUSY.test(e.message) || j.gone || this.closed || Date.now() > until) throw e; }
                await sleep(2 * BUSY_STEP_MS);
            }
        }, Object.assign({ urgent: true }, o));
    }
    /** who is there: Map(addr -> type index 'XXXXXX', '' when it does not say) */
    async discover(onReply) {
        const m = await this.functional(0x22, [0xF1, 0x50], { idleMs: 3000, maxMs: 15000, onReply });
        const out = new Map();
        if (!m) throw new Error('given up');
        m.forEach((u, a) => out.set(a, u[0] === 0x62 && u.length >= 6 ? u.slice(3, 6).map((b) => (b + 256).toString(16).slice(1)).join('').toUpperCase() : ''));
        return out;
    }
    /** quiet: a unit that missed several times in a row; silent: it is left alone by the background reads until wake(), but for a try every TRIAL_MS */
    quiet(addr) { return (this.misses[addr] || 0) >= SILENT_AFTER; }
    silent(addr) { return this.resting(addr) || (this.quiet(addr) && Date.now() - this.missedAt[addr] < TRIAL_MS); }
    /** no background reads of a unit for ms: its session, which could not be ended, then ends by itself */
    rest(addr, ms) { this.rests[addr] = Date.now() + ms; }
    resting(addr) { return Date.now() < (this.rests[addr] || 0); }
    wake(addr) { if (addr == null) this.misses = {}; else this.misses[addr] = 0; }

    _result(u) {
        if (u === undefined) return { ok: false, uds: null, why: 'link' };
        if (!u) return { ok: false, uds: null, why: this.parked ? 'held' : 'silent' };
        if (u[0] === 0x7F) return { ok: false, uds: u, nrc: u[2], why: 'refused' };
        return { ok: true, uds: u };
    }
    async ask(addr, sid, data, o) {
        if (!this.available) return { ok: false, uds: null, why: 'link' };
        try { return this._result(await this.physical(addr, sid, data, o && o.ms, o && o.accept, o)); } catch (e) {
            if (/not a read/.test(e.message)) throw e;
            return { ok: false, uds: null, why: 'transport', detail: e.message };
        }
    }

    /* ---------- writing ---------- */
    /**
     * One of WRITES. guard() -> true when it may go: asked again when the request's turn has come, not only when the
     * button was pressed, and again before each new try when the transport was busy. Stop all, and a link that was closed,
     * let only the requests through that end something; these are tried for longer. again: one more of the same, not logged when it is taken.
     */
    async write(name, addr, args, guard, again) {
        const w = WRITES[name], data = w && w.unit(addr) ? w.data.apply(null, args || []) : null;
        if (!data) throw new Error('ista: write not allowed: ' + name + ' to ' + addr);
        if (typeof guard !== 'function' && !w.ends) throw new Error('ista: a write needs its guard: ' + name);
        if (!this.available && !(w.ends && this.diag.p && this.diag.available)) return { ok: false, uds: null, why: 'link' };
        try {
            let blocked = false;
            const u = await this._run(async () => {
                for (let k = 0, t0 = Date.now(); ; k++) {
                    if (!w.ends && (this.closed || this.panic() || !guard())) { blocked = true; return null; }
                    if (!k && !again) this.log.info('write ' + name + ' -> ' + addr.toString(16) + (this.demo ? ' (demo car)' : ''));
                    // (the transport's own new tries would not look at the guard)
                    try { return await this.diag.physical(addr, w.sid, data, w.ms, replyTo(w.sid, data), { maxRetries: 0, callTimeoutMs: 4000, hardTimeoutMs: w.hard || 20000 }); } catch (e) {
                        if (!BUSY.test(e.message) || (w.ends ? Date.now() - t0 > BUSY_END_MS : k >= BUSY_WRITES)) throw e;
                    }
                    await sleep(BUSY_STEP_MS);
                }
            }, { urgent: true, ends: !!w.ends, write: true });
            const r = blocked ? { ok: false, uds: null, why: 'blocked' } : this._result(u);
            if (!again || !r.ok) this.log.info('write ' + name + ': ' + (r.ok ? 'accepted' : r.why + (r.nrc ? ' ' + r.nrc.toString(16) : '')));
            return r;
        } catch (e) { this.log.warn('write ' + name + ': ' + e.message); return { ok: false, uds: null, why: 'transport', detail: e.message }; }
    }
    /** ms: how long it matters; after that the unit has ended it by itself. A link that is away for a moment is waited for. */
    async giveBack(name, addr, args, ms) {
        if (!WRITES[name] || !WRITES[name].ends) throw new Error('ista: ' + name + ' ends nothing');
        for (let n = 0, until = Date.now() + ms, r = { ok: false, uds: null, why: 'link' }; ;) {
            const up = this.diag.p && this.diag.available;
            if (up) { r = await this.write(name, addr, args); n++; }
            const wait = up ? AGAIN[n - 1] : BUSY_STEP_MS;
            if (r.ok || r.why === 'held' || !wait || Date.now() + wait > until) return r;
            await sleep(wait);
        }
    }
}
module.exports = { Link, WRITES, ALL };
