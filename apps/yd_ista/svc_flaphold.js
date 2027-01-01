'use strict';
/**
 * The exhaust flap held open or shut, also while driving and with the app in the background (from Engine Config: auto.js,
 * real_adapters.js). The engine unit takes the flap back about 20 s after a request, so it is sent again every 15 s; when
 * this app ends, whatever the reason, the flap goes back by itself.
 *
 *   state()            { key } as Activation.state(); 'v8': two engine units that are not known as a pair
 *   checks(mode), may(mode), start(mode) -> Promise({ ok, text } | null: another choice came meanwhile)
 *   end(why)           gives it back; safe at any time. why: 'user' | 'mode' | 'stop' | 'ign' | 'noign' | 'rpm' | 'link' | 'lost'
 *   mode               'open' | 'close' | null; phase: 'idle' | 'send' | 'hold' | 'pause' | 'end'
 *   over               why it last ended
 *   pcts               what each engine unit says it was told, %; pct: what they agree on
 *   sure               the engine unit took the last request, and its 20 s are not over
 *
 * Shut, it is given back above 4000 rpm (back pressure under load) and shut again under 3500; without an engine speed it
 * is given back for good. It ends with the ignition: nothing is ever held again by itself. An ignition state that is
 * missing for a moment (3 s, as the link's sleep guard) only holds the next request back.
 *
 * A V8 has two engine units, each with the flap of its bank (flapunits.js): both are told the same, sooner again (12 s), and
 * when one does not take it, twice in a row, both are given back before the other would be on its own.
 */
const { steady } = require('./steady');
const { tr } = require('./strings');
const { FlapUnits } = require('./flapunits');

const TAG = 'hold';
const TIME = { again: 15000, twin: 12000, retry: 3000, tick: 250, start: 2000, away: 20000, dark: 3000, up: 6000 };     // (ms; the tests shorten them)
const TRIES = 5, TWIN_TRIES = 2, READ_MS = 2000, TAKEN_MS = 20000;
const PAUSE_RPM = 4000, RESUME_RPM = 3500, RUNS_RPM = 400;
const lost = (r) => r.why === 'silent' || r.why === 'transport';

class FlapHold {
    constructor(app) { this.app = app; this.mode = null; this.phase = 'idle'; this.turn = 0; this.said = null; this.back = null; this.pcts = []; this.list = null; this.reading = false; this.readAt = 0; this.okAt = 0; }
    get flaps() { return this.app.svc.act.flaps; }
    get pct() { return FlapUnits.same(this.pcts); }
    get twin() { return !!this.list && this.list.length > 1; }
    get every() { return this.twin ? TIME.twin : TIME.again; }
    /** the flap is this app's, or on its way back */
    get active() { return this.mode !== null || this.phase === 'end'; }
    get sure() { return this.phase === 'hold' && Math.abs(Date.now() - this.okAt) < TAKEN_MS; }
    state() {
        const link = this.app.link, f = this.app.svc.act.found.flap;
        if (!link || !link.available) return { key: 'link' };
        if (link.parked) return { key: 'held' };
        // (who is there is asked again in a moment; a second engine unit may take some seconds to answer at all)
        if (this.mode === null && (this.app.waking || (!this.app.demo() && steady() - this.app.car.onAt < TIME.up))) return { key: 'wait' };
        if (!f) return { key: this.app.units.tried || this.app.units.busy ? 'wait' : 'unasked' };
        return (f.key === 'ok' && this.flaps.state()) || f;
    }
    /** what the title bar says of it, on every page */
    get word() { return this.phase === 'pause' ? 'state.flapPause' : !this.sure ? 'state.flapSend' : this.mode === 'open' ? 'state.flapOpen' : 'state.flapClose'; }
    _rpm() { return this.app.car.get('rpm'); }
    checks(mode) {
        const out = this.app.car.checks(['ign']), n = this._rpm();
        if (this.app.occupied('hold')) out.push({ key: 'chk.free', ok: false });
        if (mode === 'close') out.push({ key: 'svc.chk.rpm', ok: n == null ? null : n < PAUSE_RPM });
        return out;
    }
    may(mode) { return this.state().key === 'ok' && this.checks(mode).every((c) => c.ok === true); }
    /** what has to be true each time it is sent again */
    _still() { const n = this._rpm(); return this.app.car.may(['ign']) && (this.mode !== 'close' || (n != null && n < PAUSE_RPM)); }

    async _send(turn, again) {
        const link = this.link, r = await this.flaps.send(link, this.list, this.mode, () => turn === this.turn && link === this.app.link && this._still(), again);
        if (r.ok && turn === this.turn) this.okAt = Date.now();
        return r;
    }
    async start(mode) {
        if (mode !== 'open' && mode !== 'close') throw new Error('ista: flap ' + mode);
        if (!this.may(mode)) return { ok: false, text: tr('err.blocked') };
        const turn = ++this.turn;
        Object.assign(this, { mode, phase: 'send', link: this.app.link, said: null, pcts: [], okAt: 0, fails: 0, away: 0, dark: 0, ran: this._rpm() > RUNS_RPM });
        if (!this.timer) this.timer = setInterval(() => this._tick(), TIME.tick);
        // a flap on its way back: its request must not arrive after this one
        while (this.back) await this.back;
        if (turn !== this.turn) return null;
        const link = this.link, one = await this.flaps.find(link);
        if (turn !== this.turn) return null;
        if (one.ok) this.list = one.list;
        const r = one.ok ? await this._send(turn) : one;
        if (turn !== this.turn) return null;
        if (r.ok) { this.phase = 'hold'; this.next = Date.now() + this.every; this.app.log.info('flap held: ' + mode); return { ok: true, text: '' }; }
        const text = r.why === 'two' ? tr('sw.f.v8') : one.ok && lost(r) ? tr('svc.a.lost', this.app.why(r)) : this.app.why(r);
        // it may have arrived without its answer coming back; or the flap is still held the other way from before
        if (this.flaps.out(this.list)) await this.end('lost'); else this._idle();
        if (this.turn === turn + 1) this.said = { text, bad: true };          // (else there is a newer word)
        return { ok: false, text };
    }
    _idle() { this.turn++; this.mode = null; this.phase = 'idle'; this.pcts = []; clearInterval(this.timer); this.timer = null; if (this.link) this.link.drop(TAG); }
    /** until the engine unit confirms it, or has taken the flap back by itself; one at a time: nothing is sent before it is over */
    _giveBack() {
        if (!this.back) this.back = this.flaps.back(this.link, this.list, TAKEN_MS).then((r) => { this.back = null; return r; });
        return this.back;
    }
    async end(why) {
        if (this.mode === null) return;
        this._idle(); this.phase = 'end'; this.over = why;
        const turn = this.turn;
        this.app.log.info('flap given back: ' + why);
        const r = await this._giveBack();
        if (turn !== this.turn) return;
        this.phase = 'idle';
        this.said = { text: tr('sw.f.end.' + why) + tr(r.ok ? 'svc.a.back' : 'svc.a.backOpen'), bad: why !== 'user' && why !== 'mode' };
    }
    _tick() {
        const now = Date.now(), car = this.app.car, n = this._rpm();
        if (this.mode === null || this.phase === 'send') return;
        if (this.link !== this.app.link) { this.end('link'); return; }
        if (!this.app.allowed() || this.app.panic()) { this.end('stop'); return; }
        const ign = car.ignition;
        if (ign === false) { this.end('ign'); return; }
        if (ign !== null) this.dark = 0; else if (!this.dark) this.dark = steady(); else if (steady() - this.dark > TIME.dark) { this.end('noign'); return; }
        if (!this.link.available || this.link.parked) { this.away = this.away || now; if (now - this.away > TIME.away) this.end('link'); return; }
        this.away = 0;
        if (this.mode === 'close') {
            if (n == null) { this.end('rpm'); return; }
            if (this.phase === 'hold' && n >= PAUSE_RPM) { this.turn++; this.phase = 'pause'; this.pcts = []; this.okAt = 0; this._giveBack(); return; }
            if (this.phase === 'pause') { if (n >= RESUME_RPM || this.back) return; this.phase = 'hold'; this.next = now; this.fails = 0; }
        }
        if (this.dark) return;
        // the engine unit starts on its own strategy
        const runs = n > RUNS_RPM;
        if (runs !== this.ran) { this.ran = runs; this.next = Math.min(this.next, now + TIME.start); }
        // (the clock was set back: not waited for)
        if ((now >= this.next || this.next - now > TIME.again + 1000) && !this.busy) this._again();
    }
    async _again() {
        const turn = this.turn;
        this.busy = true;
        try {
            const r = await this._send(turn, true);
            if (turn !== this.turn) return;
            if (r.ok) { this.fails = 0; this.next = Date.now() + this.every; return; }
            this.next = Date.now() + TIME.retry;
            if (r.why !== 'blocked' && ++this.fails >= (this.twin ? TWIN_TRIES : TRIES)) this.end('lost');
        } finally { this.busy = false; }
    }
    /** while its page is shown: what the engine unit says it was told */
    read() {
        const link = this.app.link;
        if (this.reading || Date.now() - this.readAt < READ_MS || this.state().key !== 'ok') return;
        this.reading = true; this.readAt = Date.now();
        const turn = this.turn, over = (l) => { this.reading = false; if (turn === this.turn) this.pcts = l; };
        this.flaps.read(link, this.list || [{ addr: 0x12, via: 'el' }], { tag: TAG }).then(over, () => over([]));
    }
    leave() { if (this.app.link) this.app.link.drop(TAG); }
}
module.exports = { FlapHold, TIME };
