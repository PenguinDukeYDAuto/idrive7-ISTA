'use strict';
/**
 * The engine units that move an exhaust flap, for FlapHold and the 20 s activation (from Engine Config: diaglink.js,
 * real_adapters.js). One unit, or the two of a G-series V8 (N63TU2/3, S63TU4), each with the flap of its bank: proven on a
 * G30 M550i (idrive7-apps issue 214). Both are always told the same, and both are given back.
 *
 *   state()                 null, or { key } why the flap is not offered: 'v8' (two units, not known as a pair) | 'silent'
 *   find(link)              -> { ok, list } or why not. Asks the second unit itself, as it may start later than the first;
 *                           kept until the ignition comes on again or the units were identified again
 *   send(link, list, mode, guard, again)  -> the first answer that is no yes, else the last one. Stops at the first no
 *   back(link, list, ms)    -> { ok }: every request that arrived, or may have, is ended; again until it is confirmed
 *   read(link, list, o)     -> [what each unit says it was told, % (10 = open, 90 = shut) or null]
 *
 * Some V8s run their flap by another function (611E, GER_EL_AGK) and refuse the usual command (60FD): it is used on a pair
 * only, and only for a unit that refused the usual one or has no other.
 */
const { isTwinIndex } = require('./kit/twin_dme');

const DME = 0x12, DME2 = 0x13, LOOKS = 3;
const TIME = { ask: 1000 };                     // (ms; the tests shorten it)
const WRITE = { el: { open: 'flapOpen', close: 'flapClose', end: 'flapEnd' }, ger: { open: 'flapGerOpen', close: 'flapGerClose', end: 'flapGerEnd' } };
const MISSING = [0x11, 0x12, 0x13, 0x31];
const lost = (r) => r.why === 'silent' || r.why === 'transport';
const unit = (addr, el, ger) => ({ addr, el, ger, via: el ? 'el' : 'ger', sent: {} });

class FlapUnits {
    constructor(app) { this.app = app; this.known = null; this.odd = null; }
    /** the first unit is one of a pair, by its type */
    get twin() { const u = this.app.units.get(DME); return !!u && isTwinIndex(u.index); }
    /** what was found holds for this link, this drive and this list of units */
    _now(link) { return { link, at: this.app.car.onAt, asked: this.app.units.askedAt }; }
    _same(k, link) { const n = this._now(link); return !!k && k.link === n.link && k.at === n.at && k.asked === n.asked; }
    state() {
        const two = !!this.app.units.get(DME2);
        // the first unit did not say its type: it may be one of two
        const one = this.app.units.get(DME);
        if (one && !one.index) return { key: 'silent' };
        if (this._same(this.odd, this.app.link)) return { key: 'v8' };
        return this.twin === two ? null : { key: two ? 'v8' : 'silent' };
    }
    async _look(link, addr, did) {
        let r = null;
        // a refusal names no identifier, so it may be the answer to another app: asked again
        for (let i = 0; i < LOOKS; i++) { r = await link.ask(addr, 0x22, [did >> 8, did & 255], { urgent: true, ms: TIME.ask }); if (r.ok || r.why !== 'refused') break; }
        return r;
    }
    async find(link) {
        const now = this._now(link), k = this.known, no = this.state();
        if (this._same(k, link)) return { ok: true, list: k.list };
        if (no) return { ok: false, why: no.key === 'v8' ? 'two' : 'silent' };
        const keep = (list) => {
            // (the units changed while it was asked: asked again next time)
            if (!this._same(now, link)) return { ok: false, why: 'silent' };
            if (k && k.link === link) list.forEach((u) => { const o = k.list.find((x) => x.addr === u.addr); if (o) u.sent = o.sent; });
            this.known = Object.assign(now, { list });
            this.app.log.info('flap: engine units ' + list.map((u) => u.addr.toString(16) + (u.el ? ' el' : '') + (u.ger ? ' ger' : '')).join(', ')); return { ok: true, list };
        };
        const odd = (why) => { this.odd = now; this.app.log.info('flap: not offered, ' + why); return { ok: false, why: 'two' }; };
        const q = await link.ask(DME2, 0x22, [0xF1, 0x50], { urgent: true, ms: TIME.ask }), there = q.ok || q.why === 'refused';
        if (!there && q.why !== 'silent') return q;
        if (!this.twin) return there ? odd('a second engine unit, type not known') : keep([unit(DME, true, false)]);
        if (!there) return q;
        const list = [];
        for (const addr of [DME, DME2]) {
            const has = { el: false, ger: false };
            for (const [did, kind] of [[0x62FD, 'el'], [0x64FD, 'el'], [0x631E, 'ger']]) {
                if (has[kind]) continue;
                const r = await this._look(link, addr, did);
                if (r.ok) has[kind] = true; else if (!(kind === 'ger' && has.el) && (r.why !== 'refused' || MISSING.indexOf(r.nrc) < 0)) return r;
            }
            if (!has.el && !has.ger) return odd('no flap at ' + addr.toString(16));
            list.push(unit(addr, has.el, has.ger));
        }
        return keep(list);
    }
    async send(link, list, mode, guard, again) {
        let r = null;
        for (const u of list) {
            const one = async (kind) => {
                // marked as it leaves, not before (one still waiting may be overtaken by a newer choice, and is then not sent) and
                // not after: an end that comes meanwhile must not miss it
                let went = false, had = false;
                const q = await link.write(WRITE[kind][mode], u.addr, [], () => { if (!guard()) return false; if (!went) { went = true; had = !!u.sent[kind]; } u.sent[kind] = true; return true; }, again);
                if (q.ok) u.via = kind; else if (went && !lost(q)) u.sent[kind] = had;
                return q;
            };
            const first = u.via, other = first === 'el' ? 'ger' : 'el';
            r = await one(first);
            if (!r.ok && r.why === 'refused' && u[other]) { const q = await one(other); if (q.ok || lost(q)) r = q; }
            if (!r.ok) return r;
        }
        return r;
    }
    out(list) { return !!list && list.some((u) => u.sent.el || u.sent.ger); }
    async back(link, list, ms) {
        const all = [];
        (list || []).forEach((u) => Object.keys(u.sent).filter((k) => u.sent[k]).forEach((k) => all.push([u, k])));
        const r = await Promise.all(all.map((x) => link.giveBack(WRITE[x[1]].end, x[0].addr, [], ms).then((q) => q, () => ({ ok: false }))));
        // (what was not confirmed is ended again by the next end)
        all.forEach((x, i) => { if (r[i].ok) x[0].sent[x[1]] = false; });
        return { ok: r.every((q) => q.ok) };
    }
    read(link, list, o) {
        return Promise.all((list || []).map((u) => link.ask(u.addr, 0x22, u.via === 'ger' ? [0x63, 0x1E] : [0x62, 0xFD], Object.assign({ ms: TIME.ask }, o)).then((q) => {
            if (!q.ok || q.uds.length < 5) return null;
            const n = (q.uds[3] << 8) | q.uds[4];
            // (611E counts the other way round: 100 % = open)
            return u.via === 'ger' ? Math.round(100 - (n > 0x7FFF ? n - 0x10000 : n) / 81.92) : n / 100;
        }, () => null)));
    }
    /** both as one value: what the units agree on, else null */
    static same(pcts) { return pcts.length && pcts.every((n) => n !== null && Math.abs(n - pcts[0]) < 5) ? pcts[0] : null; }
}
module.exports = { FlapUnits, TIME };
