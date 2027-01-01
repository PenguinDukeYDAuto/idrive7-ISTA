'use strict';
/**
 * The LED channels of the headlights, one by one (from Ambient config: strobe.js, which has the sources). The two headlight
 * units answer with one of three layouts; how a channel is lit differs:
 *   flm   FLM01, 22 D667, 12 channels   the unit's own lamp test (31 01 A543 FF) lights all it has at their coded current: read
 *   fle   FLE,   22 D631, 7 channels    back, it says what is fitted; then 31 01 3000 sets every channel, all dark but one
 *   flm2  FLM02, 22 D6DB, 15 channels   31 01 A54B <channel> <%> 2: one channel for 2 s, by itself dark again after that
 * A channel never gets more than its coded current, and one that is not fitted none. Both units go back to the car at the end
 * (the channels as they were, default session); they do so by themselves 5 s after the last request. They rest after a run, and
 * light at most 2 min in 10 (an FLM01 also says how hot its LEDs are).
 *
 *   probe()            which kind (reads only), once per car;  kind, n, state() as Activation.state(), also 'side': one
 *                      headlight does not answer as the other ({ side, how: 'silent' | 'refused' | 'other' })
 *   now                { 0x43: [{ cur, pwm }], 0x44: ... } what the channels do now (mA, %)
 *   seen[ch]           what the lit channel read: { 0x43: { cur }, 0x44: ... }; only from readings made while it was lit
 *   verdict(ch)        'ok' | 'none' (neither side) | 'left' | 'right' (that side alone has no current) | null (not known)
 *   test([channels]) -> Promise({ state: 'done' | 'stopped' | 'broke' | 'not', lines });  stop(why)
 */
const { tr } = require('./strings');

const L = 0x43, R = 0x44, SIDES = [L, R], TAG = 'head';
const KIND = {
    flm: { did: [0xD6, 0x67], n: 12, stride: 2 },
    fle: { did: [0xD6, 0x31], n: 7, stride: 2 },
    flm2: { did: [0xD6, 0xDB], n: 15, stride: 5 },
};
const MISSING = [0x11, 0x12, 0x13, 0x31];
const TIME = { lit: 2500, look: 300, most: 9000, tick: 100, rest: 10000 };      // (ms; the tests shorten them)
const AGAIN_MS = 10000, SHOW_MS = 1500, KEEP_MS = 2000, SESSION_MS = 5000, HOT_C = 90, HOT_MS = 5000;
const RENEW_MS = 1000, DARK_MS = 1800, TRIES = 6;                     // an FLM02 channel: lit again, and too old to be read
const BUDGET_MS = 120000, WINDOW_MS = 600000;
const MAX_CUR = 150;                                                 // x 10 mA: the most the units' description allows
const lost = (r) => r.why === 'silent' || r.why === 'transport';
const broke = (r) => { const e = new Error('headlight: ' + r.why); e.r = r; return e; };

/** a channel report: [{ cur (mA), pwm, raw: [cur, pwm] as sent }] or null */
function parse(kind, u) {
    const k = KIND[kind];
    if (!u || u.length !== 3 + k.n * k.stride) return null;
    const out = [];
    for (let i = 0; i < k.n; i++) {
        const b = u.slice(3 + i * k.stride, 3 + (i + 1) * k.stride);
        out.push(k.stride === 5 ? { pwm: b[0], cur: (b[1] << 8) | b[2] } : { cur: b[0] * 10, pwm: b[1], raw: [b[0], b[1]] });
    }
    return out;
}

class Headlamp {
    constructor(app) { this.app = app; this.run = null; this.turn = 0; this.restUntil = 0; this.runs = []; this.forget(); }
    /** another car, or the demo car switched; what the lamps have behind them stays */
    forget() { this.turn++; this.found = null; this.kind = null; this.now = {}; this.seen = {}; this.fitted = null; this.looking = false; this.hot = null; }
    get active() { return !!this.run; }
    get n() { return this.kind ? KIND[this.kind].n : 0; }
    state() {
        const link = this.app.link, u = this.app.units;
        if (!link || !link.available) return { key: 'link' };
        if (link.parked) return { key: 'held' };
        if (!this.found) return { key: u.tried || u.busy ? 'wait' : 'unasked' };
        return this.app.manual && this.found.key === 'ok' ? { key: 'manual' } : this.found;
    }
    leave() { if (this.app.link) this.app.link.drop(TAG); }

    /* ---------- reading ---------- */
    async _channels(link, a, kind, urgent) { const r = await link.ask(a, 0x22, KIND[kind].did, { tag: TAG, urgent: !!urgent, ms: 1500 }); return { r, list: r.ok ? parse(kind, r.uds) : null }; }
    async probe() {
        const app = this.app, link = app.link, turn = this.turn, now = Date.now();
        if (this.looking || this.active || !link || !link.available || link.parked || !app.units.tried || app.units.busy) return;
        const due = !this.found || ((this.found.key === 'silent' || this.found.key === 'refused' || this.found.key === 'side') && now - this.found.at > AGAIN_MS);
        if (!due && !(this.kind && now - this.readAt > SHOW_MS)) return;
        this.looking = true;
        try {
            if (this.kind && !due) {
                for (const a of SIDES) { const x = await this._channels(link, a, this.kind); if (turn !== this.turn || x.r.why === 'link') return; this.now[a] = x.list; }
                this.readAt = Date.now(); return;
            }
            let found = null, refused = null, any = false;
            for (const kind of Object.keys(KIND)) {
                const got = {}, how = {};
                for (const a of SIDES) {
                    const x = await this._channels(link, a, kind);
                    if (turn !== this.turn || x.r.why === 'link') return;
                    got[a] = x.list; how[a] = x.r.ok ? 'other' : x.r.uds ? 'refused' : 'silent';
                    if (x.r.uds) any = true;
                    if (x.r.why === 'refused' && MISSING.indexOf(x.r.nrc) < 0) refused = x.r.nrc;
                }
                // a report of another length: a unit not known here, and no other layout is tried on it
                if (!got[L] && !got[R]) { if (how[L] === 'other' || how[R] === 'other') { refused = null; break; } continue; }
                // one headlight that does not answer like the other is a finding by itself; nothing is lit then
                found = got[L] && got[R] ? { key: 'ok' } : { key: 'side', side: got[L] ? R : L, how: how[got[L] ? R : L] };
                this.kind = kind; this.now = got; this.readAt = Date.now();
                break;
            }
            this.found = Object.assign(found || (refused !== null ? { key: 'refused', nrc: refused } : { key: any ? 'absent' : 'silent' }), { at: Date.now() });
            app.log.info('headlights: ' + this.found.key + (this.kind ? ' ' + this.kind : ''));
        } finally { if (turn === this.turn) this.looking = false; }
    }
    /** the hottest LED as an FLM01 works it out, in deg C, or null */
    async _heat(link) {
        if (this.kind !== 'flm') return null;
        let max = null;
        for (const a of SIDES) {
            const r = await link.ask(a, 0x22, [0xD6, 0x30], { tag: TAG, urgent: true, ms: 1000 });
            if (r.ok && r.uds.length >= 23) r.uds.slice(11, 23).forEach((b) => { if (b > 0 && b < 0xFF) max = Math.max(max === null ? -99 : max, b - 40); });
        }
        return (this.hot = max);
    }
    verdict(ch) {
        const s = this.seen[ch];
        if (!s || !s[L] || !s[R]) return null;
        const l = s[L].cur > 0, r = s[R].cur > 0;
        return l && r ? 'ok' : !l && !r ? 'none' : l ? 'right' : 'left';
    }

    /* ---------- the test ---------- */
    get rest() { return Math.max(0, this.restUntil - Date.now()); }
    checks() {
        const out = this.app.car.checks(['ign', 'engine', 'still', 'park']);
        if (this.app.occupied('lights')) out.push({ key: 'chk.free', ok: false });
        if (this.rest > 0 && !this.active) out.push({ key: 'lt.chk.rest', ok: false });
        return out;
    }
    may() { return this.app.shell.live && this.state().key === 'ok' && this.checks().every((c) => c.ok === true); }
    stop(why) { const r = this.run; if (r && !r.stopped) { r.stopped = why || 'user'; if (this.app.link) this.app.link.cut(TAG); if (r.wake) r.wake(); } }
    _sleep(run, ms) { return new Promise((res) => { if (run.stopped) { res(); return; } const t = setTimeout(res, ms); run.wake = () => { clearTimeout(t); res(); }; }); }
    async test(channels) {
        const want = channels.filter((c) => c >= 1 && c <= this.n);
        if (this.active || !this.may() || !want.length) return { state: 'not', lines: [tr('err.blocked')] };
        const app = this.app, link = app.link, turn = this.turn, kind = this.kind, t0 = Date.now(), before = {}, open = [];
        const run = this.run = { channels: want, ch: null, done: 0, missed: 0, lit: false, stopped: null };
        const T = { run, link, kind, turn, heat: Date.now(), kept: Date.now(), before, set: false };
        T.guard = () => !run.stopped && turn === this.turn && link === app.link && this.may();
        let bad = null, back = true;
        try {
            for (const a of SIDES) { const r = await link.write('session', a, [0x03], T.guard); if (r.ok || lost(r)) open.push(a); if (!r.ok) throw broke(r); }
            await this._cool(T);
            if (kind !== 'flm2') {
                for (const a of SIDES) { const x = await this._channels(link, a, kind, true); if (!x.list) throw broke(x.r.ok ? { why: 'silent' } : x.r); before[a] = x.list.map((c) => c.raw); }
                if (!this.fitted) { const fit = await this._fit(T); if (turn === this.turn) this.fitted = fit; }
            }
            T.fit = this.fitted;
            for (const ch of want) {
                if (!T.guard()) { run.stopped = run.stopped || 'cond'; break; }
                delete this.seen[ch];
                let got = null;
                if (T.fit && SIDES.every((a) => !T.fit[a][ch - 1])) got = { [L]: { cur: 0 }, [R]: { cur: 0 } };
                else { run.ch = ch; got = await this._one(T, ch); }
                if (got && T.guard()) { this.seen[ch] = got; run.done++; }
                if (run.stopped) break;
                if (!got) run.missed++;
            }
        } catch (e) { if (!e.r) { app.log.error('headlight test', e); bad = { why: 'fault' }; } else bad = e.r; }
        run.ch = null; run.ending = true;
        // whatever goes wrong on one side, the other one is given back as well
        const end = async (fn) => { try { const r = await fn(); return r.ok; } catch (e) { app.log.error('headlight end', e); return false; } };
        try {
            if (T.set) for (const a of SIDES) if (before[a]) await end(() => link.write('headBack', a, [before[a]]));
            for (const a of open) if (!(await end(() => link.giveBack('sessionEnd', a, [], SESSION_MS)))) { back = false; link.rest(a, SESSION_MS + 1000); }
        } finally { if (run.lit) this._rest(t0); this.run = null; }
        app.log.info('headlight test: ' + run.done + ' of ' + want.length + (bad ? ', ' + bad.why : run.stopped ? ', ' + run.stopped : ''));
        return this._result(run, bad, back);
    }
    _result(run, bad, back) {
        // stopped while a request was on its way: that is no failure
        const why = bad && !(run.stopped && (bad.why === 'blocked' || bad.why === 'link')) ? bad : null, lines = [];
        if (why) lines.push(why.why === 'hot' ? tr('lt.h.hot', this.hot) : why.why === 'fault' ? tr('svc.fault') : why.why === 'nofit' ? tr('lt.h.nofit') : why.why === 'deaf' ? tr('lt.h.deaf') : why.why === 'blocked' ? tr('lt.a.endCond') : this.app.why(why));
        else if (run.stopped) lines.push(tr(run.stopped === 'cond' ? 'lt.a.endCond' : 'lt.a.endStop'));
        if (run.done || run.missed) lines.push(tr('lt.h.endDone', run.done) + (run.missed ? tr('lt.h.missed', run.missed) : ''));
        lines.push(tr(back ? 'lt.h.back' : 'lt.h.backOpen'));
        return { state: !run.lit && !run.done ? 'not' : why || !(run.done || run.stopped) ? 'broke' : run.stopped ? 'stopped' : 'done', lines };
    }
    async _must(T, name, a, args) { const r = await T.link.write(name, a, args || [], T.guard); if (r.ok || lost(r)) { if (name !== 'session') T.run.lit = true; } if (!r.ok) throw broke(r); return r; }
    async _cool(T) { T.heat = Date.now(); const c = await this._heat(T.link); if (c !== null && c >= HOT_C) throw broke({ why: 'hot' }); }
    async _light(T, ch, a) {
        T.sent[a] = Date.now();
        if (T.kind === 'flm2') await this._must(T, 'headOne', a, [ch, 100]); else { T.set = true; await this._must(T, 'headSet', a, [KIND[T.kind].n, ch, T.fit[a][ch - 1]]); }
    }
    /** one channel on both sides, for as long as one can see it -> what each read, or null: no reading that counts */
    async _one(T, ch) {
        const run = T.run, each = T.kind === 'flm2', k = ch - 1, t0 = Date.now();
        let got = {}, sure = false, tries = 0;
        T.sent = {};
        for (const a of SIDES) await this._light(T, ch, a);
        /** the channel as it is now; null unless it surely was lit, and the others dark, when this was read */
        const look = async (a) => {
            const x = await this._channels(T.link, a, T.kind, true);
            if (!x.list || run.stopped) return null;
            if (each) return x.list[k].pwm > 0 && Date.now() - T.sent[a] < DARK_MS ? { cur: x.list[k].cur } : null;
            if (x.list.some((c, i) => i !== k && c.cur > 0)) { T.deaf = (T.deaf || 0) + 1; if (T.deaf >= 3) throw broke({ why: 'deaf' }); return null; }
            return { cur: x.list[k].cur };
        };
        while (!run.stopped) {
            const age = Date.now() - t0;
            if (!T.guard()) { run.stopped = run.stopped || 'cond'; break; }
            if (age >= TIME.lit && (sure || tries >= TRIES || age >= TIME.most)) break;
            for (const a of SIDES) {
                if (each && Date.now() - T.sent[a] > RENEW_MS) await this._light(T, ch, a);
                if (!sure && !got[a] && tries < TRIES && Date.now() - T.sent[a] >= TIME.look && !run.stopped) { got[a] = await look(a); if (!got[a]) tries++; }
            }
            // the first side once more: the units may have gone dark between the two readings
            if (!sure && got[L] && got[R] && !run.stopped) {
                if (each && Date.now() - T.sent[L] > RENEW_MS) await this._light(T, ch, L);
                const again = await look(L);
                if (again && (again.cur > 0) === (got[L].cur > 0) && T.guard()) sure = true; else { got = {}; tries++; }
            }
            if (Date.now() - T.kept >= KEEP_MS) { T.kept = Date.now(); for (const a of SIDES) await T.link.write('present', a, [], T.guard); }
            if (Date.now() - T.heat > HOT_MS) await this._cool(T);
            await this._sleep(run, TIME.tick);
        }
        if (each && !run.stopped) for (const a of SIDES) await this._must(T, 'headOne', a, [ch, 0]);
        if (!sure) return null;
        // both have it, and neither drives it: what was asked for did not happen
        if (T.fit && T.fit[L][k] && T.fit[R][k] && !got[L].cur && !got[R].cur) throw broke({ why: 'deaf' });
        return got;
    }
    /** what is fitted, and how much current each channel may have: the unit's own lamp test, read back, and ended */
    async _fit(T) {
        const out = {};
        for (const a of SIDES) await this._must(T, 'headAll', a);
        await this._sleep(T.run, 2 * TIME.look);
        for (const a of SIDES) {
            if (!T.guard()) throw broke({ why: 'blocked' });
            const x = await this._channels(T.link, a, T.kind, true);
            if (!x.list) throw broke(x.r.ok ? { why: 'silent' } : x.r);
            out[a] = x.list.map((c) => Math.min(MAX_CUR, c.raw[0]));
        }
        // the lamp test ends with its session
        for (const a of SIDES) { await T.link.write('sessionEnd', a, []); await this._must(T, 'session', a, [0x03]); }
        if (SIDES.every((a) => out[a].every((c) => !c))) throw broke({ why: 'nofit' });
        return out;
    }
    /** they rest as long as they were lit, 10 s at least, and until the 2 min in 10 allow more */
    _rest(t0) {
        const t1 = Date.now();
        if (!TIME.rest) return;
        this.runs = this.runs.filter((r) => r[1] > t1 - WINDOW_MS).concat([[t0, t1]]);
        this.restUntil = t1 + Math.max(TIME.rest, Math.min(60000, t1 - t0));
        for (let sum = this.runs.reduce((n, r) => n + r[1] - r[0], 0), i = 0; sum >= BUDGET_MS && i < this.runs.length; i++) { sum -= this.runs[i][1] - this.runs[i][0]; this.restUntil = Math.max(this.restUntil, this.runs[i][1] + WINDOW_MS); }
    }
}
module.exports = { Headlamp, parse, KIND, TIME, LEFT: L, RIGHT: R };
