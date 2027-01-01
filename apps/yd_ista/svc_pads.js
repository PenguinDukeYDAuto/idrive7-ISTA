'use strict';
/**
 * What is left of the brake pads, in per cent, front and rear. The brake unit's service record says it (22 1001, items 02 and
 * 06). Where that has no availability (pads watched by a wear sensor alone may have none) it is estimated from the unit's
 * own distances (22 D272) and the mileage: left / (driven since the last change + left). No unit knows the thickness.
 *   enter(), leave()     reads only while a page shows it
 *   get(rear)            { state: 'ok', n, u, t, est: true when estimated } or { state: 'unread' | 'silent' | 'refused' | 'bad', nrc }
 */
const { decode } = require('./svc_cbs');

const DSC = 0x29, KOMBI_IF = 'de.bmw.infotainment.KombiIF', TAG = 'pads';
const TYPES = /^(DSC_G11|DSC_G20|DSC_G30N|IB_G05|IB_G2X)$/;         // both identifiers checked in their descriptions
const AGAIN_MS = 60000, RETRY_MS = 10000, STALE_MS = 150000, KM_MS = 10000, KM_LATE_MS = 25000;
const NO_KM = 16777215, LENGTH = 62, AXLE = 31;

const num = (b, at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[at + i]; return v; };
/** 62 D272 .. -> [front, rear]: { left, change } in km, null where the unit has none */
function distances(uds) {
    const b = uds.slice(3);
    if (b.length !== LENGTH) return null;
    return [0, AXLE].map((at) => { const c = num(b, at + 3, 2), l = num(b, at + 11, 4); return { change: c === 0xFFFF ? null : c * 100, left: l > 1000000 ? null : l }; });
}
/** per cent left, or null where the distances do not fit together */
function estimate(d, km) {
    if (!d || d.left == null || d.change == null || km == null || km < d.change || d.left + km - d.change <= 0) return null;
    return Math.round(100 * d.left / (d.left + km - d.change));
}

class Pads {
    constructor(app) { this.app = app; this.forget(); }
    forget() { this.src = {}; this.km = null; this.turn = (this.turn || 0) + 1; this.busy = false; }
    enter() { if (this.timer) return; this.timer = setInterval(() => this._tick(), 250); this._tick(); }
    leave() {
        clearInterval(this.timer); this.timer = null;
        if (this.end) this.end();
        this.end = null;
        if (this.app.link) this.app.link.drop(TAG);
    }
    /** the brake unit is of a type whose records are known */
    get known() { const u = this.app.units.get(DSC); return !!u && TYPES.test(u.type || ''); }
    async _tick() {
        const app = this.app, link = app.link, now = Date.now();
        if (this.busy || !this.known || !link || !link.available || link.parked) return;
        const due = (k) => { const s = this.src[k]; return !s || now - s.at > (s.v ? AGAIN_MS : RETRY_MS); };
        const rec = this._records(), gap = rec && [2, 6].some((id) => { const r = rec.v.find((x) => x.id === id); return !r || r.avail == null; });
        if (gap && !this.end) this._mileage();
        const k = !rec && due('1001') ? '1001' : rec === this.src['1001'] && due('1001') ? '1001' : gap && due('D272') ? 'D272' : null;
        if (!k) return;
        const turn = this.turn;
        this.busy = true;
        try {
            const r = await link.ask(DSC, 0x22, [parseInt(k.slice(0, 2), 16), parseInt(k.slice(2), 16)], { tag: TAG });
            if (turn !== this.turn || (r.why === 'link' && !r.uds)) return;
            const v = !r.ok ? null : k === '1001' ? decode(r.uds.slice(3), DSC) : distances(r.uds), old = this.src[k];
            this.src[k] = { at: Date.now(), t: v ? Date.now() : old ? old.t : 0, v: v || (r.why === 'refused' || r.ok || !old ? null : old.v), state: v ? 'ok' : r.ok ? 'bad' : r.why, nrc: r.nrc };
        } finally { if (turn === this.turn) this.busy = false; }
    }
    /** the brake unit's service records: the service page's, where it has them, else our own */
    _records() {
        const c = this.app.svc.cbs, v = c && c.get(DSC, 0x1001), s = this.src['1001'];
        return v ? { v, t: c.src[DSC + ':' + 0x1001].t } : s && s.v ? s : null;
    }
    /** the mileage comes from the cluster, received only while it is needed */
    _mileage() {
        this.askedKm = Date.now();
        if (this.app.demo()) { this.km = require('./demo_unit').KOMBI.mileageKilometre; this.end = () => {}; return; }
        this.end = this.app.car.hold(KOMBI_IF, { statusRangeTankStatus: (v) => { const n = v && Number(v.mileageKilometre); if (n > 0 && n < NO_KM) this.km = n; } }, KM_MS);
    }
    get(rear) {
        const rec = this._records(), r = rec && Date.now() - rec.t < STALE_MS ? rec.v.find((x) => x.id === (rear ? 6 : 2)) : null;
        if (r && r.avail != null) return { state: 'ok', n: Math.min(100, r.avail), u: '%', t: rec.t };
        const d = this.src.D272, n = d && d.v && Date.now() - d.t < STALE_MS ? estimate(d.v[rear ? 1 : 0], this.km) : null;
        if (n != null) return { state: 'ok', n, u: '%', t: d.t, est: true };
        const s = rec ? d : this.src['1001'];
        if (!s || (s.state === 'ok' && this.km == null && Date.now() - this.askedKm < KM_LATE_MS)) return { state: 'unread' };
        return { state: s.state === 'ok' ? 'bad' : s.state === 'refused' ? 'refused' : s.state === 'bad' ? 'bad' : 'silent', nrc: s.nrc };
    }
}
module.exports = { Pads, distances, estimate };
