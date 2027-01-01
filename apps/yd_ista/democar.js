'use strict';
/**
 * The made-up car of the demo mode: it stands in for the head unit's SOME/IP object behind the kit's Diag, so the real
 * link, parsers and time limits run. Files demo_*.js add what units answer: add({ units: [[addr, index]], reply(car, addr,
 * sid, data) -> bytes | null (silent) | undefined (not mine) }). Unanswered: 7F sid 31.
 */
class DemoCar {
    constructor(parts) { this.parts = parts || []; this.state = {}; this.entry = () => null; this.t0 = Date.now(); }
    get units() { const m = new Map(); this.parts.forEach((p) => (p.units || []).forEach((u) => m.set(u[0], u[1]))); return m; }
    _one(addr, sid, data) {
        for (const p of this.parts) { const r = p.reply && p.reply(this, addr, sid, data); if (r !== undefined) return r; }
        return [0x7F, sid, 0x31];
    }
    reply(addr, sid, data) {
        if (!this.units.has(addr)) return null;
        if (sid === 0x10) return [0x50, data[0], 0, 50, 1, 0xF4];
        if (sid === 0x3E) return [0x7E, 0];
        if (sid === 0x22 && data.length > 2) {              // several identifiers: the answers one after the other
            const out = [0x62];
            for (let i = 0; i + 1 < data.length; i += 2) {
                const r = this.reply(addr, sid, data.slice(i, i + 2));
                if (r && r[0] === 0x62) r.slice(1).forEach((b) => out.push(b));
            }
            return out.length > 1 ? out : [0x7F, sid, 0x31];
        }
        if (sid === 0x22 && data[0] === 0xF1 && data[1] === 0x50) {
            const x = this.units.get(addr);
            return [0x62, 0xF1, 0x50].concat([0, 2, 4].map((i) => parseInt(x.substr(i, 2), 16)));
        }
        return this._one(addr, sid, data);
    }
    /** what Diag takes for kit/signals.js */
    signals(ms) {
        let onFrame = null;
        const frame = (a, uds) => ({ errorCode: 'NO_ERROR', udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, a, 0, 0].concat(uds)) });
        return {
            holdPolls() {},
            watch: (iface) => Promise.resolve({ iface, available: false, proxy: null, error: 'demo', shutdown: () => Promise.resolve() }),
            proxy: () => Promise.resolve({}),
            on: (p, name, fn) => { onFrame = fn; return Promise.resolve(); },
            onAvailable: (p, fn) => { fn(true); return Promise.resolve(); },
            call: (p, method, q) => {
                const to = q.targetAddress === 0xDF ? Array.from(this.units.keys()) : [q.targetAddress];
                to.forEach((a, i) => setTimeout(() => {
                    const u = this.reply(a, q.serviceID, Array.from(q.udsData));
                    if (u && onFrame) onFrame(frame(a, u));
                }, (ms || 35) * (i + 1)));
                return Promise.resolve('NO_ERROR');
            },
        };
    }
}
module.exports = { DemoCar };
