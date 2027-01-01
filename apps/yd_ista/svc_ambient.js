'use strict';
/**
 * The ambient lights, one by one (from Ambient config: lin.js has the bytes, lights.js what cars do with them). The body
 * controller has them on two LIN buses; its record of each names the place, the colour it shows, and four kinds of fault.
 *
 *   read()             both buses, on request only: on some cars (G21, G22) this read hangs for the rest of the drive.
 *                      Leaving the page, or anything that stops, gives it up
 *   lights             [{ bus, nad, loc, rgb, bright, faults: ['short' | 'temp' | 'open' | 'internal'] }], null: not read yet
 *   state              of those: 'none' | 'ok' | 'part' (one bus only, why) | 'empty';  reading: a read is under way
 *   failed             why the last read gave nothing, or null (the lights are then those of the read before)
 *   checks(), may()    what the test asks of the car
 *   test(light | null) -> Promise({ state: 'done' | 'stopped' | 'broke' | 'not', lines })   red, green, blue, white on one
 *                      light, or on all; then the car's own colour
 *   stop(why)          safe at any time: every light it touched goes back to the car. It does by itself after STEP_S too
 */
const LIN = require('./ambient_config/lin');
const { tr } = require('./strings');

const BDC = 0x40, ZGW = 0x10, TAG = 'ambient', ALL = 0;
const BUSY = 0x21, SP21 = '0F28B0';                                  // answers at the gateway's address; not known to take NAD 0
const COLOURS = [['red', [254, 0, 0]], ['green', [0, 254, 0]], ['blue', [0, 0, 254]], ['white', [254, 254, 254]]];
const TIME = { step: 2000, busy: 400, tick: 100 };      // (ms; the tests shorten them)
const STEP_S = 4, READ_MS = 15000, BUSY_TRIES = 4;
const KINDS = ['short', 'temp', 'open', 'internal'];
const lost = (r) => r.why === 'silent' || r.why === 'transport';

/** the records of a status reply, each fault by itself (lin.js only says that there is one); null: not such a reply */
function parse(bus, uds) {
    const list = LIN.parseStatus(bus, uds), size = LIN.recordSize(uds);
    return list && list.map((l) => { const at = 3 + (l.nad - 1) * size; return { bus, nad: l.nad, loc: l.loc, rgb: l.rgb, bright: l.bright, faults: KINDS.filter((k, i) => uds[at + 6 + i]) }; });
}

class Ambient {
    constructor(app) { this.app = app; this.run = null; this.turn = 0; this.forget(); }
    forget() { this.turn++; this.lights = null; this.state = 'none'; this.why = null; this.failed = null; this.addr = BDC; this.reading = false; this.given = true; }
    get active() { return !!this.run; }
    _type(a) { const u = this.app.units.get(a); return (u && u.index) || null; }
    /** all lights of a bus at once; not where it is not known to be taken */
    get together() { const t = this._type(this.addr); return this.addr === BDC || (!!t && t !== SP21); }
    /** an old body controller has other names for the same places */
    get g11() { return this._type(this.addr) === LIN.BDC_G11; }

    async read() {
        const app = this.app, link = app.link, turn = this.turn;
        if (this.reading || this.active || !app.shell.live || !link || !link.available || link.parked || app.occupied('lights')) return;
        this.reading = true; this.given = false;
        // given up, or something that must not wait for a read of seconds
        const off = () => turn !== this.turn || this.given || !!app.occupied('lights') || app.svc.hold.active;
        const from = this._type(ZGW) === SP21 || !app.units.get(BDC) ? [ZGW] : [BDC, ZGW];
        let out = [], good = 0, why = null, at = null;
        try {
            for (const addr of from) {
                out = []; good = 0;
                for (let bus = 0; bus < 2 && !off(); bus++) {
                    let r = null;
                    for (let i = 0; i < BUSY_TRIES && !off(); i++) {
                        r = await link.ask(addr, 0x22, LIN.BUSES[bus].read, { tag: TAG, ms: READ_MS, diag: { pendingTimeoutMs: READ_MS, hardTimeoutMs: 2 * READ_MS } });
                        if (r.why !== 'refused' || r.nrc !== BUSY) break;
                        await new Promise((res) => setTimeout(res, TIME.busy * (i + 1)));
                    }
                    if (off() || !r || r.why === 'link' || r.why === 'held') return;
                    const got = r.ok ? parse(bus, r.uds) : null;
                    if (got) { good++; out = out.concat(got); } else why = r.ok ? { why: 'format' } : r;
                    // silent for so long: the second bus would only keep the unit from everybody else
                    if (r.why === 'silent') break;
                }
                if (off()) return;
                if (good) { at = addr; break; }
                // it is there, and busy or hung: nobody else has the lights
                if (why && (why.why === 'silent' || why.nrc === BUSY)) break;
            }
            if (good) { this.lights = out; this.addr = at; this.state = !out.length ? 'empty' : good < 2 ? 'part' : 'ok'; this.why = why; this.failed = null; } else this.failed = why || { why: 'silent' };
            app.log.info('ambient lights: ' + (good ? this.state + ', ' + out.length + ' at ' + at.toString(16) + ', with faults: ' + out.filter((l) => l.faults.length).length : 'not read, ' + this.failed.why));
        } finally { if (turn === this.turn) this.reading = false; }
    }
    /** a read is given up */
    leave() { this.given = true; if (this.app.link) this.app.link.cut(TAG); }

    /* ---------- the test ---------- */
    checks() { return this.app.car.checks(['ign', 'still']).concat(this.app.occupied('lights') || this.reading ? [{ key: 'chk.free', ok: false }] : []); }
    may() { return this.app.shell.live && !!this.lights && this.lights.length > 0 && this.checks().every((c) => c.ok === true); }
    stop(why) { if (this.reading) this.leave(); const r = this.run; if (r && !r.stopped) { r.stopped = why || 'user'; if (r.wake) r.wake(); } }
    _sleep(run, ms) { return new Promise((res) => { if (run.stopped) { res(); return; } const t = setTimeout(res, ms); run.wake = () => { clearTimeout(t); res(); }; }); }
    async test(light) {
        if (this.active || !this.may() || (!light && !this.together)) return { state: 'not', lines: [tr('err.blocked')] };
        const link = this.app.link, turn = this.turn, addr = this.addr, run = this.run = { light, colour: null, stopped: null, ok: 0 };
        const to = light ? [[light.bus, light.nad]] : Array.from(new Set(this.lights.map((l) => l.bus))).map((b) => [b, ALL]), touched = new Map();
        const guard = () => !run.stopped && turn === this.turn && link === this.app.link && this.may();
        let bad = null, back = true;
        try {
            for (const [name, rgb] of COLOURS) {
                for (const t of to) {
                    if (!guard()) break;
                    const r = await link.write('ambient', addr, t.concat(rgb, [STEP_S]), guard);
                    if (r.ok || lost(r)) touched.set(t.join(), t);
                    if (!r.ok) { bad = r; break; }
                    run.ok++;
                }
                if (bad || run.stopped) break;
                run.colour = name;
                for (const until = Date.now() + TIME.step; Date.now() < until && !run.stopped;) { if (!guard()) { run.stopped = 'cond'; break; } await this._sleep(run, Math.min(TIME.tick, until - Date.now())); }
                if (run.stopped) break;
            }
        } finally {
            run.colour = null; run.ending = true;
            for (const t of touched.values()) back = (await link.giveBack('ambientEnd', addr, t, STEP_S * 1000)).ok && back;
            this.run = null;
        }
        this.app.log.info('ambient test: ' + (bad ? bad.why : run.stopped || 'done'));
        // stopped while a request was on its way: that is no failure
        const why = bad && !(run.stopped && bad.why === 'blocked') ? bad : null, cond = run.stopped === 'cond' || (why && why.why === 'blocked' && run.ok);
        const lines = [cond ? tr('lt.a.endCond') : why ? this.app.why(why) : tr(run.stopped ? 'lt.a.endStop' : 'lt.a.endDone')];
        if (touched.size) lines.push(tr(back ? 'lt.a.back' : 'lt.a.backOpen'));
        return { state: !run.ok ? 'not' : why ? 'broke' : run.stopped ? 'stopped' : 'done', lines };
    }
}
module.exports = { Ambient, parse, TIME };
