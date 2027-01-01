'use strict';
/**
 * xDrive off until the next ignition cycle, and back on where that was proven (from Engine Config: xdrive.js, which has the
 * sources). One write: 2E DBE1 00 / 01 to the brake unit (LMV_FUNKTION, "current terminal 15 cycle"), or 2E DB2F 00 to the
 * chassis unit of a G05. The transfer case says itself what came of it: the qualifier behind its requested torque (22 DB32).
 *
 *   probe()                   while the page is shown: can this car do it, and the transfer case's word (reads only)
 *   state()                   { key, nrc } as Activation.state()
 *   mode()                    'awd' | 'rwd' | 'asked' (accepted, not confirmed) | 'unknown'
 *   checks(), may(what), canOn
 *   run('off' | 'on') -> Promise({ state: 'confirmed' | 'accepted' | 'unsure' | 'failed', text })
 */
const { tr } = require('./strings');

const DSC = 0x29, VTG = 0x19, VIP = 0x39, TAG = 'xdrive';
// brake units with this job by the index they give; proven: the write was seen to work on a car
const TYPES = { '0F2510': 1, '0F2850': 1, '0F1970': 0, '0F1C50': 0, '0F1CE0': 0, '0F2100': 0, '0F2CE0': 0 };
const VIP_TYPE = '0F2520';                            // G05: the brake unit takes the write there and does nothing
const ON_TYPES = ['0F2850'];                          // 2E DBE1 01 brings it back at once
const RUN_TYPES = ['0F2850'];                         // takes it with the engine running
const MISSING = [0x11, 0x12, 0x13, 0x31], SESSION = [0x7E, 0x7F];
const LOOKS = 3, AGAIN_MS = 8000, TORQUE_MS = 1000, FRESH_MS = 5000, SESSION_MS = 5000, BACK_LOOKS = 4, BACK_MS = 400;
const OFF_RPM = 50;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const s16 = (b, i) => (((b[i] << 8) | b[i + 1]) << 16) >> 16;

class XDrive {
    constructor(app) { this.app = app; this.running = false; this.forget(); app.car.onIgnition.push(() => this._newCycle()); }
    forget() { this.turn = (this.turn || 0) + 1; this.found = null; this.torque = null; this.asked = null; this.looking = false; this.torqueAt = 0; }
    /** xDrive is back after the ignition was off */
    _newCycle() { this.asked = null; this.torque = null; this._old(); }
    /** what the brake unit said before does not count any more; it is read again */
    _old() { if (this.found) { this.found.on = null; this.found.triedAt = 0; } }
    leave() { if (this.app.link) this.app.link.drop(TAG); }

    _type(a) { const u = this.app.units.get(a); return (u && u.index) || null; }
    /** who takes the write: { addr, write, type, proven }, or null */
    get path() {
        const t = this._type(DSC);
        if (!t) return null;
        if (TYPES[t] !== undefined) return { addr: DSC, write: 'xdrive', type: t, proven: !!TYPES[t] };
        return this._type(VIP) === VIP_TYPE ? { addr: VIP, write: 'xdriveVip', type: VIP_TYPE, proven: true } : null;
    }
    get canOn() { const p = this.path; return !!p && ON_TYPES.indexOf(p.type) >= 0; }
    state() {
        const app = this.app, u = app.units, link = app.link;
        if (!link || !link.available) return { key: 'link' };
        if (link.parked) return { key: 'held' };
        if (!u.tried) return { key: u.busy ? 'wait' : 'unasked' };
        if (!u.get(DSC)) return { key: 'silent' };
        if (!u.get(VTG)) return { key: 'absent' };
        if (!this.path) return { key: 'closed' };
        if (app.manual) return { key: 'manual' };
        return this.path.addr === VIP ? { key: 'ok' } : this.found || { key: 'wait' };
    }

    /* ---------- reading ---------- */
    async probe() {
        const app = this.app, link = app.link, now = Date.now(), turn = this.turn;
        const c = app.car.get('condition');
        if (c != null && c < 7) this._newCycle();
        if (this.looking || this.running || !link || !link.available || link.parked || !app.units.tried || app.units.busy || !this.path || !app.units.get(VTG)) return;
        this.looking = true;
        try {
            if (this.path.addr === DSC && !link.resting(DSC) && (!this.found || (this.found.key !== 'absent' && Math.abs(now - this.found.triedAt) > AGAIN_MS))) {
                let r = null;
                // a refusal names no identifier, so it may be the answer to another app: asked again
                for (let i = 0; i < LOOKS; i++) { r = await link.ask(DSC, 0x22, [0xDB, 0xE1], { tag: TAG }); if (turn !== this.turn || r.why === 'link') return; if (r.ok || r.why !== 'refused') break; }
                // one that did answer stays usable when a later read is lost
                if (r.ok) this.found = { key: 'ok', on: r.uds.length > 3 ? r.uds[3] !== 0 : null, runs: app.car.get('rpm') > 400, at: Date.now(), triedAt: Date.now() };
                else if (!this.found || this.found.key !== 'ok') this.found = { key: r.why === 'refused' ? (MISSING.indexOf(r.nrc) >= 0 ? 'absent' : 'refused') : 'silent', nrc: r.nrc, triedAt: Date.now() };
                else this.found.triedAt = Date.now();
            }
            if (now - this.torqueAt >= TORQUE_MS) await this._torque(link, turn);
        } finally { if (turn === this.turn) this.looking = false; }
    }
    async _torque(link, turn, urgent) {
        this.torqueAt = Date.now();
        const r = await link.ask(VTG, 0x22, [0xDB, 0x32], { tag: TAG, urgent: !!urgent });
        if (turn !== this.turn) return;
        const b = r.ok ? r.uds.slice(3) : [];
        if (b.length < 8) return;
        const q = (b[6] << 8) | b[7];
        this.torque = { is: s16(b, 0) / 4, want: s16(b, 4) / 4, on: q === 0x20 || q === 0x21 ? true : (q & 0xC0) === 0xC0 && (q & 0xFF) !== 0xFF ? false : null, t: Date.now() };
        if (this.torque.on === true && this.asked === 'off' && this.path && this.path.addr === DSC) this.asked = null;
    }
    /** the transfer case's last word, while it is new */
    get now() { const t = this.torque; return t && Date.now() - t.t < FRESH_MS ? t : null; }
    mode() {
        const t = this.now, f = this.found;
        // whether the G05's transfer case says it this way is not known: an accepted write stands as asked
        if (t && t.on === false) return 'rwd';
        if (t && t.on === true && !(this.asked === 'off')) return 'awd';
        if (this.asked) return 'asked';
        // the brake unit's own flag means something with the engine running only
        return f && f.key === 'ok' && f.runs && f.on != null && Date.now() - f.at < 2 * AGAIN_MS ? (f.on ? 'awd' : 'rwd') : 'unknown';
    }

    /* ---------- switching ---------- */
    checks() {
        const p = this.path, out = this.app.car.checks(p && RUN_TYPES.indexOf(p.type) >= 0 ? ['ign', 'still', 'park'] : ['ign', 'engine', 'still', 'park']);
        // the brake unit wants it stopped, not only slow: no starter turning it either
        const e = out.find((x) => x.key === 'chk.engine'), c = this.app.car.get('condition'), n = this.app.car.get('rpm');
        if (e && c !== 7) e.ok = n == null ? null : n < OFF_RPM;
        if (this.app.occupied('xdrive')) out.push({ key: 'chk.free', ok: false });
        return out;
    }
    may(what) { return (what === 'off' || (what === 'on' && this.canOn)) && this.state().key === 'ok' && this.checks().every((c) => c.ok === true); }
    /** nothing is sent any more that has not left yet */
    cancel() { this.stopped = true; }
    _why(r) { return r.why === 'refused' && r.nrc === 0x33 ? tr(this.path && this.path.addr === VIP ? 'sw.x.nrc33vip' : 'sw.x.nrc33') : r.why === 'refused' && r.nrc === 0x22 ? tr('sw.x.nrc22') : this.app.why(r); }
    async run(what) {
        if (this.running) return { state: 'failed', text: this.app.why({ why: 'busy' }) };
        if (!this.may(what)) return { state: 'failed', text: tr('err.blocked') };
        const link = this.app.link, p = this.path, turn = this.turn, same = () => { const q = this.path; return !!q && q.addr === p.addr && q.type === p.type; };
        const guard = () => !this.stopped && turn === this.turn && link === this.app.link && same() && this.may(what);
        const send = () => link.write(p.write, p.addr, [what === 'on' ? 1 : 0], guard);
        this.running = true; this.stopped = false;
        try {
            let r = await send();
            // some versions take it in the extended session only; that one ends by itself when nobody asks the unit for a while
            if (r.why === 'refused' && SESSION.indexOf(r.nrc) >= 0) {
                const s = await link.write('session', p.addr, [0x03], guard);
                if (s.ok) r = await send();
                if (s.ok || s.why === 'silent') link.rest(p.addr, SESSION_MS + 1000);
                if (!s.ok) return { state: 'failed', text: tr('svc.a.session', this.app.why(s)) };
            }
            const sent = r.ok || r.why === 'silent' || r.why === 'transport', on = what === 'on';
            if (!sent) return { state: 'failed', text: this._why(r) };
            if (turn === this.turn) { this._old(); if (r.ok) this.asked = what; }
            for (let i = 0; i < BACK_LOOKS && turn === this.turn; i++) {
                await sleep(BACK_MS);
                this.torque = null;
                await this._torque(link, turn, true);
                if (this.torque && this.torque.on === on) { this.asked = null; return { state: 'confirmed', text: tr(on ? 'sw.x.isOn' : 'sw.x.isOff') }; }
            }
            return r.ok ? { state: 'accepted', text: tr(on ? 'sw.x.okOn' : 'sw.x.okOff') } : { state: 'unsure', text: tr('sw.x.lost', this.app.why(r)) };
        } finally { this.running = false; }
    }
}
module.exports = { XDrive, TYPES };
