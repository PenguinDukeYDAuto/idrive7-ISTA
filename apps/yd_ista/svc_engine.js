'use strict';
/**
 * What the engineering pages know about the car: readings with their age (never an old or a refused one as a number),
 * their last minute, and the engine's misfire monitors, which also tell how many cylinders it has.
 */
const { DidReader } = require('./kit/dids');
const TwinDme = require('./kit/twin_dme');

const FRESH_MS = 6000, KEEP_MS = 65000;
const TAG = 'eng';
const DME = 0x12, DME2 = 0x13;

/**
 * One value for the screen: { ok: true, n, text, u, d, t } or { ok: false, word: string key }.
 * v is what values.js or a reader here gives: { state, n, text, u, d, t }; fresh: how old it may be (slow rounds: longer).
 */
function shown(app, v, fresh) {
    const l = app.link;
    if (!l || !l.available) return { ok: false, word: 'eng.w.link' };
    // (a time to come: the head unit's clock was set back, the age is not known)
    if (v.state === 'ok') return Math.abs(Date.now() - v.t) <= (fresh || FRESH_MS) ? { ok: true, n: v.n, text: v.text, u: v.u, d: v.d, t: v.t } : { ok: false, word: l.parked ? 'eng.w.parked' : 'eng.w.old' };
    if (l.parked) return { ok: false, word: 'eng.w.parked' };
    return { ok: false, word: 'eng.w.' + v.state, nrc: v.nrc };
}

/** the last minute of some values: note() a reading once, points() for a trend */
class History {
    constructor() { this.m = {}; }
    note(id, v) {
        if (v.state !== 'ok' || typeof v.n !== 'number' || !v.t) return;
        const h = this.m[id] || (this.m[id] = []);
        if (h.length && h[h.length - 1][0] >= v.t) return;
        h.push([v.t, v.n]);
        let k = 0;
        while (h.length - k > 1 && v.t - h[k][0] > KEEP_MS) k++;
        if (k) h.splice(0, k);
    }
    points(id) { return this.m[id] || []; }
    /** mean of the readings of the last ms, or null */
    mean(id, ms) {
        const h = this.points(id), from = Date.now() - ms;
        let n = 0, sum = 0;
        for (let i = h.length - 1; i >= 0 && h[i][0] >= from; i--) { n++; sum += h[i][1]; }
        return n ? sum / n : null;
    }
    clear() { this.m = {}; }
}

/**
 * How cylinders compare: v = [number | null] -> { mean, range, out, dev: [v - mean], sum }. out: the one furthest from the
 * mean, null while fewer than three have a value or none is further than least.
 */
function compare(v, least) {
    const have = v.filter((n) => n != null);
    if (!have.length) return null;
    const sum = have.reduce((a, b) => a + b, 0), mean = sum / have.length, dev = v.map((n) => (n == null ? null : n - mean));
    let out = null;
    dev.forEach((d, i) => { if (d != null && Math.abs(d) > least && (out == null || Math.abs(d) > Math.abs(dev[out]))) out = i; });
    return { mean, sum, range: Math.max.apply(null, have) - Math.min.apply(null, have), dev, out: have.length > 2 ? out : null };
}

const CYCLE = 0x0C, FIRST = 0xA2, MOST = 12, BANK = 4;
// not sent, or not taken by the transport: says nothing about the car
const UNSENT = ['link', 'held', 'transport'];
const RETRY_MS = 300000, SOON_MS = 3000, GAP_MS = 250;
/** the ids of a monitor list's reply (data after the head): A1 .. C0 */
function monitorList(b) { const out = []; for (let i = 0; i < 32; i++) if (b[i >> 3] & (0x80 >> (i & 7))) out.push(0xA1 + i); return out; }

/**
 * The misfire monitors (OBD service 06, or 22 F6xx on units that only speak UDS): one id per cylinder from A2 on, test 0C =
 * counted this driving cycle. Asked of the engine unit, then of a V8's second one, then in the UDS form, then of all units.
 */
class Misfires {
    /** onFound(n): the number of cylinders, once the car has said */
    constructor(app, onFound) { this.app = app; this.onFound = onFound || (() => {}); this.on = false; this.pace = null; this.reset(); }
    reset() { this.gen = (this.gen || 0) + 1; this.src = null; this.state = 'unread'; this.counts = []; this.known = false; this.t = 0; this.triedAt = 0; this.pause = 0; }
    /** 4 / 6 / 8 ..., or null while the car has not said */
    get cylinders() {
        if (this.known) return this.counts.length;
        const u = this.app.units.get(DME);
        if (u && this.app.units.get(DME2) && TwinDme.isTwinIndex(u.index)) return 2 * BANK;
        return (this.app.values && this.app.values.cylinders) || null;         // (another page has read the same list)
    }
    /** how old a count may be: a round's pace and the round itself */
    get fresh() { return (this.pace || 0) + 2 * FRESH_MS; }
    get twin() { const u = this.app.units.get(DME); return !!(u && TwinDme.isTwinIndex(u.index)); }
    /** cylinder i's count as values.js gives a value */
    get(i) { return this.state === 'ok' && this.counts[i] ? this.counts[i] : { state: this.state === 'ok' ? 'unread' : this.state }; }

    /** service 06 to every unit: Map(address -> reply), null when it was not sent */
    async _all(mid, idleMs, maxMs) {
        const l = this.app.link;
        if (l.parked) return null;
        try { return (await l.functional(0x06, [mid], { idleMs, maxMs, tag: TAG })) || null; } catch (e) { return null; }
    }
    async _ask(q, mid) {
        const l = this.app.link, did = q.mode === 'did';
        if (q.mode === 'all') {
            const m = await this._all(mid, 600, 2500), u = m && m.get(q.ecu);
            if (!m) return { ok: false, why: 'link' };
            return u && u[0] === 0x46 && u[1] === mid ? { ok: true, uds: u } : { ok: false, why: 'silent' };
        }
        return l.ask(q.ecu, did ? 0x22 : 0x06, did ? [0xF6, mid] : [mid], { ms: 4000, tag: TAG,
            accept: (u) => (did ? u[0] === 0x62 && u[1] === 0xF6 && u[2] === mid : u[0] === 0x46 && u[1] === mid) || (u[0] === 0x7F && u[1] === (did ? 0x22 : 0x06)) });
    }
    async _count(q, mid) {
        const r = await this._ask(q, mid);
        if (!r.ok) return r;
        const x = DidReader.records06(r.uds, mid, q.mode === 'did'), one = x && x.find((y) => y.tid === CYCLE);
        return one ? { ok: true, n: one.value >= 0xFFFF ? null : one.value } : { ok: false, why: 'layout' };
    }
    /** the ids a unit lists: [] when it gives no list, null when it was not asked */
    async _list(q) {
        const r = await this._ask(q, 0xA0), at = q.mode === 'did' ? 3 : 2;
        if (UNSENT.indexOf(r.why) >= 0) return null;
        return r.ok && r.uds.length >= at + 4 ? monitorList(r.uds.slice(at, at + 4)) : [];
    }
    /** consecutive ids from cylinder 1's on */
    static run(ids) { const out = []; while (out.length < MOST && ids.indexOf(FIRST + out.length) >= 0) out.push(FIRST + out.length); return out; }

    /** { src } | { state: why there is none } | null: not known, ask again soon */
    async _find() {
        const app = this.app, tries = [{ ecu: DME, mode: 'obd' }], why = [];
        if (app.units.get(DME2)) tries.push({ ecu: DME2, mode: 'obd' });
        tries.push({ ecu: DME, mode: 'did' });
        for (const q of tries) {
            const r = await this._count(q, FIRST);
            if (UNSENT.indexOf(r.why) >= 0) return null;
            if (r.ok) return this._cylinders(q);
            why.push(r.why);
        }
        const m = await this._all(0xA0, 800, 3000);
        if (!m) return null;
        for (const e of Array.from(m)) {
            const u = e[1];
            if (u[0] === 0x46 && u[1] === 0xA0 && u.length >= 6 && (u[2] & 0x40)) return { src: [{ ecu: e[0], mode: 'all', ids: Misfires.run(monitorList(u.slice(2, 6))) }] };
        }
        return { state: why.every((w) => w === 'refused' || w === 'layout') ? 'absent' : 'silent' };
    }
    /**
     * Which ids there are; a V8's master may list its own bank only: then the second unit's follow (all of them there: only
     * those). A second unit without a list is asked for a bank in its own numbering, so its cylinders say why they are empty.
     */
    async _cylinders(q) {
        const list = await this._list(q);
        if (!list) return null;
        const src = [Object.assign({ ids: Misfires.run(list) }, q)];
        if (!src[0].ids.length) {                           // no list: counted until a refusal (no answer is not the end)
            for (let i = 0; i < MOST; i++) {
                const r = await this._count(q, FIRST + i);
                if (r.ok) src[0].ids.push(FIRST + i); else if (r.why === 'refused') break; else return null;
            }
            if (!src[0].ids.length) return null;
        }
        if (this.twin && q.ecu === DME && src[0].ids.length <= BANK && this.app.units.get(DME2)) {
            const q2 = { ecu: DME2, mode: q.mode }, l2 = await this._list(q2);
            if (!l2) return null;
            const more = l2.filter((id) => id >= FIRST && id < FIRST + MOST), second = Object.assign({ ids: more.length ? more : src[0].ids }, q2);
            if (more.length >= 2 * BANK) return { src: [second] };
            src.push(second);
        }
        return { src };
    }
    /** one count of the round; false when there was nothing to do */
    async _step() {
        const app = this.app, gen = this.gen, now = Date.now();
        if (!app.link || !app.link.available || app.link.parked || !app.units.get(DME) || app.units.busy) return false;
        if (!this.src) {
            if (Math.abs(now - this.triedAt) < this.pause) return false;
            const found = await this._find();
            if (gen !== this.gen) return true;
            if (!found || !found.src) {
                this.triedAt = Date.now(); this.pause = found ? RETRY_MS : SOON_MS;
                if (found) this.state = found.state;
                return true;
            }
            const src = this.src = found.src; this.at = 0; this.state = 'ok'; this.known = true;
            this.slots = src.reduce((a, q) => a.concat(q.ids.map((id) => ({ q, id }))), []);
            this.counts = this.slots.map(() => ({ state: 'unread' }));
            app.log.info('misfire monitors: ' + this.slots.length + ' cylinders at ' + src.map((q) => q.ecu.toString(16) + ' ' + q.mode).join(', '));
            this.onFound(this.slots.length);
        }
        if (this.at === 0 && Math.abs(now - this.t) < this.pace) return false;
        if (this.at === 0) this.t = now;
        const i = this.at, s = this.slots[i], r = await this._count(s.q, s.id);
        if (gen !== this.gen) return true;
        this.at = (i + 1) % this.slots.length;
        if (UNSENT.indexOf(r.why) >= 0) return true;                // (the count before it gets old)
        this.counts[i] = r.ok ? (r.n == null ? { state: 'bad' } : { state: 'ok', n: r.n, u: '', d: 0, t: Date.now() }) : { state: r.why === 'refused' ? 'refused' : 'silent' };
        return true;
    }
    /** read on, a round every pace ms, until stop() */
    start(pace) {
        this.pace = pace;
        if (this.on) return;
        this.on = true;
        const run = this.run = {};
        (async () => {
            while (this.on && this.run === run) {
                let did = false;
                try { did = await this._step(); } catch (e) { this.app.log.warn('misfires: ' + e.message); }
                await new Promise((r) => setTimeout(r, did ? 40 : GAP_MS));
            }
        })();
    }
    stop() { this.on = false; this.run = null; if (this.app.link) this.app.link.drop(TAG); }
}

module.exports = { shown, History, compare, Misfires, monitorList, TAG };
