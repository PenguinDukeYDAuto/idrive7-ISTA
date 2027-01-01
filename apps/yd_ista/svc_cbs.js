'use strict';
/**
 * Condition Based Service: what is due, and the reset of an item in the unit that keeps it: brake fluid and vehicle check in
 * the instrument cluster, engine oil in the engine unit, brake pads in the brake unit.
 *
 * Two sources. The car's own service list (cbsDataServiceList, over SOME/IP, held only while the page shows): distance and
 * date as finished texts; they win. The records of the control units (22 1001, 12 bytes an item): availability, count and
 * intervals. Of a record only the id, the availability and the count were checked on a car (G20); the other fields are
 * marked * on the page.
 *
 * Reset, in the unit that keeps the item, the bytes a workshop tool sent to a G20's cluster:
 *   22 1002 (reason 0 = may be reset) -> 22 1001 (before) -> 2E 1001 .. -> 22 1001 (after: 100 % and count + 1, or not confirmed)
 * Only for the types of unit whose descriptions have this request and the question before it (service records version 6);
 * newer ones (KOMBSP21, IB_I20, D94BX7A0) reset by a routine, older ones cannot say whether they allow it. Of two engine
 * units the first is asked and written to, as the workshop software does.
 */
const { tr } = require('./strings');
const { steady } = require('./steady');

const KOMBI = 0x60, DME = 0x12, DSC = 0x29;
const HMI = 'de.bmw.infotainment.KombiInterface_2';
const UNITS = [{ addr: KOMBI, name: 'KOMBI' }, { addr: DME, name: 'DME' }, { addr: DSC, name: 'DSC' }];
const READS = [[KOMBI, 0x1001], [DME, 0x1001], [DSC, 0x1001], [KOMBI, 0x1002], [DME, 0x1002], [DSC, 0x1002]];
const CLUSTERS = /^(KOMB_G11|KOMBSP18|KOMBRDCT|KOMB_J29)$/, ENGINES = /^(DME8FF_R|D83BX7C0)$/, BRAKES = /^(DSC_G11|DSC_G20|DSC_G30N|DSC_I1|IB_G05|IB_G2X)$/;
/** item -> the unit that keeps it, the types it is offered for, and the write (link.js) */
const RESET = {
    0x03: { addr: KOMBI, types: CLUSTERS, write: 'cbsReset' }, 0x64: { addr: KOMBI, types: CLUSTERS, write: 'cbsReset' }, 0x01: { addr: DME, types: ENGINES, write: 'cbsOil' },
    0x02: { addr: DSC, types: BRAKES, write: 'cbsPads', pads: true }, 0x06: { addr: DSC, types: BRAKES, write: 'cbsPads', pads: true },
};
const NEED = ['ign', 'engine', 'still'];
const REASONS = 8, MOST = 30;                        // the reasons against a reset that have words (str_service.js); the highest count a unit keeps
// the unit that keeps an item; a copy elsewhere may lag behind it. Not named: the cluster
const OWNER = { 0x01: DME, 0x07: DME, 0x0A: DME, 0x0D: DME, 0x23: DME, 0x02: DSC, 0x06: DSC };
const CORE = [0x01, 0x02, 0x06, 0x03, 0x64];        // always listed, as "not on this car" when no source has them
const ORDER = CORE.concat([0x11, 0x10, 0x0A, 0x07, 0x0D, 0x04, 0x12, 0x23, 0x09, 0x20, 0x21]);
const TECHNICAL = [0x00, 0xE0, 0xE1, 0xFF];         // records that are no service item
const REFRESH_MS = 60000, RETRY_MS = 10000, STALE_MS = 150000, READ_MS = 5000;
const LIST_LAG_MS = 120000;                         // after a reset the car's own list may keep its old texts for a while
const CHECK_MS = [0, 1200, 1200, 2000, 2500, 3000], CHECK_READ_MS = 1500, CHECK_MOST_MS = 13000;     // the pauses before each reading back: a unit may need some seconds
const BUSY = /TEMPORARILY_NOT_ACCEPTED|BUSY/i;       // the transport took nothing
const TAG = 'cbs';

const pad2 = (n) => (n < 10 ? '0' : '') + n;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** the data of 62 1001 -> records; null when it is not made of 12-byte records */
function decode(data, addr) {
    if (!data.length || data.length % 12) return null;
    const out = [];
    for (let i = 0; i < data.length; i += 12) {
        const b = data.slice(i, i + 12), unit = ['%', 'km', 'days'][b[3] & 15] || null, month = b[7] & 15;
        let left = (b[1] << 8) | b[2];
        if (!unit || left === 0x8000 || left === 0x7FFF) left = null;
        else { if (left > 0x7FFF) left -= 0x10000; if (unit === 'km') left *= 10; }
        out.push({
            id: b[0], addr, left, unit, status: b[3] >> 4, count: b[4] & 31, avail: b[5] <= 150 ? b[5] : null,
            everyKm: b[6] > 0 && b[6] < 255 ? b[6] * 1000 : null, everyMonths: b[9] > 0 && b[9] < 255 ? b[9] : null,
            date: month >= 1 && month <= 12 ? 2000 + (b[8] & 31) + '-' + pad2(month) : null,
        });
    }
    return out;
}
/** the data of 62 1002 -> { id: reason } (0 = may be reset); null when it is not made of 3-byte records */
function reasons(data) {
    if (!data.length || data.length % 3) return null;
    const out = {};
    for (let i = 0; i < data.length; i += 3) out[data[i]] = data[i + 1];
    return out;
}
/** the record that counts for an item: the owner's, else the only one there is */
function preferred(records, id) {
    const m = records.filter((r) => r.id === id), own = OWNER[id] || KOMBI;
    return m.find((r) => r.addr === own) || (m.length === 1 ? m[0] : null);
}

/* ---------- the car's own list ---------- */
/** the object that has key, however deep the union wraps it */
function find(v, key) {
    if (!v || typeof v !== 'object') return null;
    if (key in v) return v;
    for (const k of Object.keys(v)) { const r = find(v[k], key); if (r) return r; }
    return null;
}
const COLOURS = { RED: 1, YELLOW: 2, GREEN: 3, ORANGE: 4 };
const clean = (s) => String(s == null ? '' : s).replace(/[\u00a0\u2007\u2009\u202f]/g, ' ').trim();
/** "09/2027", "09.2027", "2027-09" -> "2027-09"; anything else (a full date can be read two ways) as the car words it */
function date(s) {
    s = clean(s);
    let m = /^(\d{1,2})[./-](\d{4})$/.exec(s), y, mo;
    if (m) { mo = +m[1]; y = +m[2]; } else if ((m = /^(\d{4})[./-](\d{1,2})$/.exec(s)) || (m = /^(\d{4})\s*年\s*(\d{1,2})\s*月$/.exec(s))) { y = +m[1]; mo = +m[2]; }
    return mo >= 1 && mo <= 12 ? y + '-' + pad2(mo) : s;
}
/** cbsDataServiceList -> [{ id, name, way, date, colour }], its empty slots left out */
function hmiList(v) {
    const a = Array.isArray(v) ? v : (v && (v.cbsDataServiceList || v.value)) || [];
    return (Array.isArray(a) ? a : []).map((e) => {
        const s = find(e, 'cBSIdentifier') || {}, c = s.cBSColor;
        return { id: s.cBSIdentifier, name: clean(s.cBSServcieName || s.cBSServiceName), way: clean(s.cBSServiceWay), date: date(s.cBSServiceDate), colour: typeof c === 'number' ? c : COLOURS[c] || 0 };
    }).filter((e) => typeof e.id === 'number' && e.id && e.name);
}
/** 216800 -> 216 800, as the car words its distances */
const grouped = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ' ');
/** a month like 2027-05 that has passed */
function overdue(ym, now) {
    const m = /^(\d{4})-(\d\d)$/.exec(ym || ''), d = now || new Date();
    return !!m && (+m[1] - d.getFullYear()) * 12 + (+m[2] - 1 - d.getMonth()) < 0;
}

class Cbs {
    /** demoList: () => the demo car's cbsDataServiceList */
    constructor(app, demoList) { this.app = app; this.demoList = demoList; this.running = false; this.forget(); }
    /** another car (or the demo car switched): nothing known any more */
    forget() { this.src = {}; this.hmi = null; this.hmiAt = 0; this.resetAt = {}; this.cancelled = true; if (this.timer) this._listen(); }

    /* ---------- reading, only while the page shows ---------- */
    enter() {
        if (this.timer) return;
        this._listen();
        this.timer = setInterval(() => this._tick(), 150);
    }
    leave() {
        clearInterval(this.timer); this.timer = null;
        if (this.unlisten) this.unlisten();
        this.unlisten = null; this.listening = false;
        this.app.link && this.app.link.drop(TAG);
    }
    _listen() {
        if (this.unlisten) this.unlisten();
        this.listening = true; this.unlisten = null;
        // the real cluster's list has no place beside the made-up records
        if (this.app.demo()) return;
        this.unlisten = this.app.car.hold(HMI, { cbsDataServiceList: (v) => { if (this.listening && !this.app.demo()) this._list(v); } }, REFRESH_MS);
    }
    _list(v) { this.hmi = hmiList(v); this.hmiAt = Date.now(); }
    /** the next read that is due; one at a time */
    async _tick() {
        const app = this.app, link = app.link;
        if (this.busy || this.running || !link || !link.available || link.parked || !app.units.tried) return;
        const now = Date.now(), next = READS.find((r) => {
            const s = this.src[r.join(':')];
            return !s || now - s.at > (s.state === 'ok' ? REFRESH_MS : RETRY_MS * Math.min(6, s.fails));
        });
        if (!next) return;
        this.busy = true;
        try { await this._read(next[0], next[1]); } finally { this.busy = false; }
    }
    async _read(addr, did, urgent, ms) {
        const app = this.app, link = app.link, key = addr + ':' + did, old = this.src[key];
        const r = await link.ask(addr, 0x22, [did >> 8, did & 255], urgent ? { ms: ms || READ_MS, urgent } : { tag: TAG, ms: READ_MS });
        if (link !== app.link || (r.why === 'link' && !r.uds)) return null;                 // dropped, or another car by now
        const v = r.ok ? (did === 0x1001 ? decode(r.uds.slice(3), addr) : reasons(r.uds.slice(3))) : null, at = Date.now();
        const s = this.src[key] = v ? { state: 'ok', at, t: at, v, fails: 0 } : { state: r.ok ? 'format' : r.why, nrc: r.nrc, at, fails: ((old && old.fails) || 0) + 1 };
        // one lost answer does not blank the page; a refusal does
        if (!v && old && old.v && r.why !== 'refused' && !r.ok) { s.v = old.v; s.t = old.t; }
        if (app.demo() && did === 0x1001) this._list(this.demoList());
        return v ? s : null;
    }
    /** what a read gave, while it still counts */
    get(addr, did) { const s = this.src[addr + ':' + did]; return s && s.v && Date.now() - s.t < STALE_MS ? s.v : null; }
    /** a unit's records in words: null = known, else why not */
    trouble(addr) {
        if (this.get(addr, 0x1001)) return null;
        const s = this.src[addr + ':' + 0x1001], link = this.app.link;
        if (!link || !link.available) return tr('err.link');
        if (link.parked) return tr('err.held');
        if (!s || s.state === 'ok') return tr(this.app.units.tried || this.app.units.busy ? 'svc.reading' : 'svc.unasked');
        return s.state === 'format' ? tr('svc.format') : this.app.why({ why: s.state, nrc: s.nrc });
    }
    get records() { return UNITS.reduce((a, u) => a.concat(this.get(u.addr, 0x1001) || []), []); }

    /* ---------- the list ---------- */
    /**
     * [{ id, unit, rec, copies, avail, count, est (the availability is an estimate), way, wayFrom, date, dateFrom, over, colour, carName, state }]
     * listed: the car's own list is known. state: 'ok' | 'none' (no source has it) | 'wait' (not known yet, or not readable). From: 'car' (its own text) | 'rec'.
     */
    items() {
        const recs = this.records, hmi = this.hmi && Date.now() - this.hmiAt < STALE_MS ? this.hmi : [], ids = CORE.slice(), now = Date.now();
        hmi.concat(recs).forEach((r) => { if (ids.indexOf(r.id) < 0 && TECHNICAL.indexOf(r.id) < 0) ids.push(r.id); });
        const rank = (id) => { const i = ORDER.indexOf(id); return i < 0 ? 1000 + id : i; };
        return ids.sort((a, b) => rank(a) - rank(b)).map((id) => {
            const rec = preferred(recs, id), own = OWNER[id] || KOMBI, h0 = hmi.find((x) => x.id === id);
            // what the list still says from before a reset does not count
            const z = this.resetAt[id];
            // (the list came for the first time after the reset: taken for the old one until it changes)
            if (z && z.way === undefined && h0) { z.way = h0.way; z.date = h0.date; }
            const old = z && h0 && (this.hmiAt < z.at || (now - z.at < LIST_LAG_MS && h0.way === z.way && h0.date === z.date)), h = h0 && !old ? h0 : null;
            const it = { id, unit: UNITS.find((u) => u.addr === (rec ? rec.addr : own)).name, rec, copies: recs.filter((r) => r.id === id && r !== rec).map((r) => UNITS.find((u) => u.addr === r.addr).name) };
            it.avail = rec ? rec.avail : null; it.count = rec ? rec.count : null;
            it.way = (h && h.way) || (rec && rec.left != null ? (rec.unit === 'days' ? tr('svc.days', rec.left) : grouped(rec.left) + ' ' + rec.unit) : null);
            // pads without an availability of their own: worked out from the distances
            if (rec && rec.avail == null && RESET[id] && RESET[id].pads) { const p = this.app.svc.pads.get(id === 0x06); if (p.state === 'ok' && p.est) { it.avail = p.n; it.est = true; } }
            it.wayFrom = h && h.way ? 'car' : 'rec';
            it.date = (h && h.date) || (rec && rec.date) || null; it.dateFrom = h && h.date ? 'car' : 'rec';
            it.over = { way: /^[-\u2212\u2013]/.test(it.way || ''), date: overdue(it.date) };
            it.colour = h ? h.colour : 0; it.carName = h0 ? h0.name : null; it.listed = hmi.length > 0;
            it.state = rec || h ? 'ok' : this.get(own, 0x1001) ? 'none' : 'wait';
            return it;
        });
    }
    /** may this item be reset (apart from the car's condition): { can, why } */
    reset(id) {
        const R = RESET[id];
        if (!R) return { can: false, never: true, why: tr('svc.no.item0') };
        const unit = this.app.units.get(R.addr), name = this.name(R.addr);
        if (unit && !R.types.test(unit.type || '')) return { can: false, never: true, why: tr('svc.no.type', name, unit.type || unit.index || tr('u.i.typeless')) };
        const list = this.get(R.addr, 0x1002), rec = (this.get(R.addr, 0x1001) || []).find((r) => r.id === id);
        if (!rec) { const t = this.trouble(R.addr); return { can: false, why: t ? tr('svc.no.unit', name, t) : tr('svc.no.record', name) }; }
        if (!list) { const s = this.src[R.addr + ':' + 0x1002]; return { can: false, why: !s || s.state === 'ok' ? tr('svc.no.asking', name) : tr('svc.no.asked', s.state === 'format' ? tr('svc.format') : this.app.why({ why: s.state, nrc: s.nrc })) }; }
        if (list[id] === undefined) return { can: false, why: tr('svc.no.listed', name) };
        if (list[id] !== 0) return { can: false, why: tr('svc.no.reason', name, list[id] <= REASONS ? tr('svc.rr.' + list[id]) : tr('svc.rr.x', list[id])) };
        return { can: true };
    }

    /** the short name the car's own unit has (a diesel's engine unit is the DDE) */
    name(addr) { return this.app.units.any(addr).abbr; }
    /** what has to be true besides the unit's own word; the pads: in P, as the parking brake has to be released (a manual has no P) */
    _need(id) { return RESET[id] && RESET[id].pads && !this.app.manual ? NEED.concat('park') : NEED; }

    /* ---------- resetting ---------- */
    checks(id) { return this.app.car.checks(this._need(id)).concat(this.app.occupied('cbs') ? [{ key: 'chk.free', ok: false }] : []); }
    may(id) { return this.app.car.may(this._need(id)) && !this.app.occupied('cbs'); }
    /** Stop all, the app hidden, service functions switched off: what has not been sent yet is not sent any more */
    cancel() { this.cancelled = true; }
    /** what the unit that keeps the item says now: { before } when it may be reset, else { why } */
    async prepare(id) {
        const first = this.reset(id), at = RESET[id] && RESET[id].addr;
        if (first.never) return { why: first.why };
        const a = await this._read(at, 0x1002, true), b = await this._read(at, 0x1001, true), r = this.reset(id);
        if (!a || !b) return { why: r.why || tr('svc.no.asked', tr('err.silent')) };
        return r.can ? { before: b.v.find((x) => x.id === id) } : { why: r.why };
    }
    /** -> { state: 'confirmed' | 'open' (sent, the reading back does not show it) | 'failed' (not sent, or refused), before, after, why } */
    async run(id) {
        if (this.running) return { state: 'failed', why: tr('svc.busy') };
        if (this.app.occupied('cbs')) return { state: 'failed', why: this.app.why({ why: 'busy' }) };
        this.running = true; this.cancelled = false;
        try { return await this._run(id); } finally { this.running = false; }
    }
    async _run(id) {
        const app = this.app, link = app.link, done = (x) => { app.log.info('cbs reset ' + id.toString(16) + ': ' + x.state + (x.after ? ', ' + x.after.avail + ' %, count ' + x.before.count + ' -> ' + x.after.count : '')); return x; };
        const R = RESET[id], guard = () => !this.cancelled && link === app.link && !!R && this.may(id) && R.types.test((app.units.get(R.addr) || {}).type || '');
        const no = this.reset(id);
        if (no.never) return done({ state: 'failed', why: no.why });
        if (!guard()) return done({ state: 'failed', why: tr('err.blocked') });
        const p = await this.prepare(id);
        if (!p.before) return done({ state: 'failed', why: p.why });
        const w = await link.write(R.write, R.addr, [id], guard);
        // no answer: it may still have arrived, only the reading back can tell
        if (!w.ok && w.why !== 'silent' && (w.why !== 'transport' || BUSY.test(w.detail || ''))) return done({ state: 'failed', before: p.before, why: app.why(w) });
        const said = (this.hmi || []).find((x) => x.id === id) || {};
        this.resetAt[id] = { at: Date.now(), way: said.way, date: said.date };
        const t0 = steady(), full = p.before.count >= MOST;
        let after = null;
        for (let i = 0; i < CHECK_MS.length && link === app.link && !this.cancelled && steady() - t0 < CHECK_MOST_MS; i++) {
            if (CHECK_MS[i]) await sleep(CHECK_MS[i]);
            const s = await this._read(R.addr, 0x1001, true, CHECK_READ_MS), r = s && s.v.find((x) => x.id === id);
            if (r) after = r;
            // (pads watched by a wear sensor alone have no availability: the count tells)
            if (r && (r.avail === 100 || (R.pads && r.avail == null && p.before.avail == null)) && (r.count === p.before.count + 1 || (full && (r.count !== p.before.count || p.before.avail !== 100)))) {
                if (this.listening) this._listen();                       // the car's own texts, read again
                return done({ state: 'confirmed', before: p.before, after });
            }
        }
        if (link === app.link) delete this.resetAt[id];
        return done({ state: 'open', before: p.before, after, why: w.ok ? null : app.why(w) });
    }
}
module.exports = { RESET, MOST, Cbs, decode, reasons, preferred, hmiList, date, overdue, grouped };
