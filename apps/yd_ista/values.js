'use strict';
// UnitValues: "list the values of unit X" and "poll these values, give me number + unit". Read only.
const { decode, split, SIZE } = require('./kit/sgbd');
const { MAX_DIDS } = require('./kit/readonly-diag');
const { hex } = require('./kit/diag');
const STD = require('./live_data/std'), USEFUL = require('./live_data/useful');
const TwinDme = require('./kit/twin_dme');
const EXTRA = require('./extra_values');       // the units no catalogue covers, same entry format
const ABSENT = [0x11, 0x12, 0x31];
const AGE = { ok: 100, bad: 1000, refused: 5000, silent: 5000, absent: 30000 };   // ms before the same thing is asked again
const REFUSALS = 3;                            // a refusal names no identifier, every app hears it: it counts after so many in a row
const BATCH_AGAIN_MS = 60000, OBD_TRIES = 3, OBD_PAUSE_MS = 3000;
const TAG = { tag: 'values' };
const need = (e) => e.f.reduce((m, f) => Math.max(m, f.at + (f.len || SIZE[f.t] || 1)), 0);
const be = (v, n) => { const o = []; for (let i = n - 1; i >= 0; i--) o.push(Math.floor(v / Math.pow(256, i)) & 255); return o; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function convert(n, from, to) {
    if (!to || !from || from === to) return { n, u: to || from || '' };
    const k = USEFUL.CONVERT[from] && USEFUL.CONVERT[from][to];
    return k ? { n: n * k, u: to } : { n, u: from };
}

class UnitValues {
    /** o: { link: Link (link.js), log, cat: kit/pack open(live_data's builtin folder), twin: TwinDme or null } */
    constructor(o) {
        this.link = o.link; this.log = o.log; this.cat = o.cat; this.twin = o.twin || null;
        this.index = o.cat.json('sgbd_index.json');
        this.units = {}; this.cylinders = 0; this.want = []; this.on = false;
    }
    /** found: Map(addr -> SGBD index 'XXXXXX' or ''), as link.discover() gives; answers of a unit that stayed are kept */
    setUnits(found) {
        const was = this.units; this.units = {};
        found.forEach((index, addr) => {
            const old = was[addr], u = this.units[addr] = old && old.index === (index || null) ? old : this._unit(addr, index);
            Object.assign(u, { multi: null, fails: 0, alone: false, solo: {}, obdTries: 0, obdAt: 0 });     // how it is asked is found out anew
        });
    }
    /** res: the last answers; no: refusals in a row; multi: takes several identifiers in one request; alone: the next one is for one */
    _unit(addr, index) { return { addr, index: index || null, type: (index && this.index[hex(addr) + ' ' + index]) || null, res: {}, no: {}, len: {}, multi: null, multiAt: 0, fails: 0, alone: false, solo: {}, obd: null, obdTries: 0, obdAt: 0, items: null }; }

    /** what this unit can be asked: key -> { key, e, enums, src } */
    _entries(u) {
        const out = {}, add = (set, enums, src) => Object.keys(set).forEach((k) => { out[k] = { key: k, e: set[k], enums, src }; });
        add(STD.IDENT, STD.ENUMS, 'ident');
        const engine = u.addr === 0x12 || u.addr === 0x13;
        if (u.addr === 0x12) { add(STD.OBD, STD.ENUMS, 'obd'); add(STD.MON, STD.ENUMS, 'obd'); }
        // DME8FF_R's table is right for DME8FF_R / _L only; a diesel (DDE) or an older DME uses the same numbers for other values
        const cat = engine ? (/^DME8FF_/.test(u.type || '') ? 'DME8FF_R' : null) : this.cat.has(u.type + '.json') ? u.type : null;
        if (cat) {
            const set = this.cat.json(cat + '.json'), meta = this.cat.json(cat + '.meta.json');
            Object.keys(set).forEach((k) => { const e = set[k]; if (e.sid === undefined) { e.sid = 0x22; e.id = parseInt(k, 16); } });
            add(set, meta.enums || {}, 'catalogue');
        }
        const x = EXTRA.of(u.addr, u.index);
        if (x) add(x.entries, x.enums || {}, 'extra');
        return out;
    }
    _items(u) {
        if (u.items) return u.items;
        const entries = this._entries(u), two = !!(this.twin && this.twin.twin) || TwinDme.isTwinIndex(u.index), x = EXTRA.of(u.addr, u.index), out = [];
        const row = (c) => { const [key, f] = c.split('/'); return entries[key] && entries[key].e.f[+(f || 0)] ? { key, field: +(f || 0) } : null; };
        const groups = (u.addr === 0x13 ? USEFUL.BANK2(4) : USEFUL[u.addr] || USEFUL.bySgbd[u.type] || []).concat(x ? x.groups : []);
        groups.forEach((g) => g.items.forEach((it) => {
            if (it.all || it.count) return;                                                // (sums and drive totals: not a value of the unit)
            if (it.only && (it.only === 'twin') !== two) return;
            if (it.sgbd && it.sgbd.indexOf(u.type) < 0) return;
            if (u.addr === 0x12 && !two && this.cylinders && it.cyl > this.cylinders) return;
            const c = (it.c || []).map(row).filter(Boolean), minus = it.minus ? it.minus.map(row) : null;
            if (minus ? !minus.every(Boolean) : !c.length) return;
            out.push({ id: hex(u.addr) + ':' + it.name, group: g.group, name: it.name, it, c, minus });
        }));
        Object.keys(STD.IDENT).forEach((k) => out.push({ id: hex(u.addr) + ':' + k, group: 'Identification', name: STD.IDENT[k].d, it: {}, c: [{ key: k, field: 0 }], minus: null }));
        u.entries = entries;
        return (u.items = out);
    }
    /** the values of a unit: [{ id, group, name, u, d, source, proven }] (those the unit refused as missing are left out) */
    list(addr, all) {
        const u = this.units[addr];
        if (!u) return [];
        return this._items(u).filter((v) => all || (v.minus || []).every((r) => this._may(u, r)) && (v.minus || v.c.some((r) => this._may(u, r))))
            .map((v) => ({ id: v.id, group: v.group, name: v.name, u: v.it.u || '', d: v.it.d, source: (v.minus || v.c).map((r) => r.key + (r.field ? '/' + r.field : '')).join(v.minus ? ' - ' : ' '), proven: !!v.it.proven }));
    }
    /** the engine's cylinders, once the car has said: values of the others are not listed */
    setCylinders(n) { if (n === this.cylinders) return; this.cylinders = n; Object.keys(this.units).forEach((a) => { this.units[a].items = null; }); }
    /** how many values a unit has to offer (without its identification) */
    count(addr) { const u = this.units[addr]; return u ? this._items(u).filter((v) => v.group !== 'Identification' && (v.minus || v.c.some((r) => this._may(u, r)))).length : 0; }
    /** the catalogue entry of an identifier (the demo car makes its reply from it) */
    entryOf(addr, sid, id) { const u = this.units[addr]; if (!u) return null; const e = u.entries || (this._items(u), u.entries), k = Object.keys(e).find((x) => e[x].e.sid === sid && e[x].e.id === id); return k ? e[k].e : null; }
    _state(r) { return !r || r.wait ? 'unread' : r.ok ? 'ok' : r.nrc === undefined ? 'silent' : ABSENT.indexOf(r.nrc) >= 0 ? 'absent' : 'refused'; }
    _may(u, r) { const x = u.entries[r.key]; return this._state(u.res[r.key]) !== 'absent' && !(x.src === 'obd' && x.e.sid === 1 && u.obd && u.obd.indexOf(x.e.id) < 0); }
    _one(u, v, r) {
        const it = v.it, res = u.res[r.key], s = this._state(res), x = u.entries[r.key];
        if (s !== 'ok') return { state: s, nrc: res && res.nrc };
        if (!res.vals) res.vals = decode(x.e, res.b, x.enums);
        const y = res.vals && res.vals[r.field], f = x.e.f[r.field];
        if (!y || y.why) return { state: 'bad', why: y ? y.why : 'not a reply', t: res.t };
        if (it.bad && it.bad.indexOf(y.raw) >= 0) return { state: 'bad', t: res.t };
        if (it.map && it.map[y.raw] !== undefined) return { state: 'ok', text: it.map[y.raw], n: y.raw, t: res.t };
        if (y.text) return { state: 'ok', text: y.text, n: y.raw, t: res.t };
        if (typeof y.value !== 'number') return { state: 'ok', text: String(y.value), t: res.t };
        const c = convert(y.value, f.u, it.u);
        if ((c.u === '°C' && c.n < -45) || (f.min != null && y.value < f.min) || (f.max != null && y.value > f.max)) return { state: 'bad', t: res.t };
        if (it.lin) c.n = it.lin[0] + it.lin[1] * c.n;
        return { state: 'ok', n: c.n, u: c.u, t: res.t };
    }
    _quiet(u) { return !!this.link.quiet && this.link.quiet(u.addr); }
    /** needs the list of the unit's OBD services, which is not known yet */
    _unlisted(u, key) { const x = u.entries[key]; return x.src === 'obd' && x.e.sid === 1 && !u.obd; }
    /** the source to use: the first that has a value or was not tried; not one that needs a list a quiet unit will not give now */
    _active(u, v) {
        const m = v.c.filter((r) => this._may(u, r)), open = (r) => { const s = this._one(u, v, r).state; return s === 'ok' || (s === 'unread' && !(this._unlisted(u, r.key) && this._quiet(u))); };
        return m.find(open) || m[0] || v.c[0];
    }
    _find(id) { const u = this.units[parseInt(id, 16)], v = u && this._items(u).find((x) => x.id === id); return v ? { u, v } : null; }

    /** a value now: { id, state: ok|unread|absent|refused|silent|bad|unknown, n, u, d, text, t (when read) } */
    get(id) {
        const x = this._find(id);
        if (!x) return { id, state: 'unknown' };
        const { u, v } = x, d = v.it.d == null ? 2 : v.it.d;
        if (!v.minus) {
            const r = this._one(u, v, this._active(u, v));
            // nothing is being read of a unit that has stopped answering, also where another source would be next
            return Object.assign({ id, d }, r.state === 'unread' && this._quiet(u) ? { state: 'silent' } : r);
        }
        const a = this._one(u, v, v.minus[0]), b = this._one(u, v, v.minus[1]);
        return Object.assign({ id, d }, a.state !== 'ok' ? a : b.state !== 'ok' ? b : { state: 'ok', n: a.n - b.n, u: a.u, t: Math.min(a.t, b.t) });
    }

    /* ---------- reading ---------- */
    _record(u, key, reply) {
        const r = { t: Date.now() }, e = u.entries[key].e, old = u.res[key];
        if (reply && reply[0] === 0x7F) {
            u.no[key] = (u.no[key] || 0) + 1;
            // not believed yet: the number before it goes on ageing, and it is asked again at once
            if (u.no[key] < REFUSALS) { if (!old || !old.ok) u.res[key] = { t: r.t, wait: true }; return; }
            r.nrc = reply[2];
        } else if (reply && !(e.exact && reply.length - 3 !== need(e))) { r.ok = 1; r.b = reply; u.no[key] = 0; if (reply[0] === 0x62) u.len[e.id] = reply.length - 3; }
        else if (reply) r.nrc = 0x31;                         // another length than the table's: this unit has another layout
        u.res[key] = r;
    }
    async _ask(u, sid, id) {
        return sid === 0x22 ? this.link.read(u.addr, id, 1500, TAG)
            : this.link.physical(u.addr, sid, [id], sid === 6 ? 4000 : 1500, (r) => (r[0] === sid + 0x40 && r[1] === id) || (r[0] === 0x7F && r[1] === sid), TAG);
    }
    async _obd(u) {
        const have = [];
        // no answer the last time, but other requests had one since: it is this service the unit does not answer
        if (u.obdAt && !this.link.misses[u.addr]) u.obdTries++;
        for (let base = 0; base <= 0xC0; base += 0x20) {
            if (!this.want.length) return false;               // (the page was left)
            const r = await this._ask(u, 1, base, null);
            if (r === undefined) return false;
            // silent now is not "has none"; meanwhile the others have their turn
            if (!r && u.obdTries < OBD_TRIES) { u.obdAt = Date.now(); return true; }
            if (!r || r[0] !== 0x41 || r.length < 6) break;
            for (let i = 0; i < 32; i++) if (r[2 + (i >> 3)] & (0x80 >> (i & 7))) have.push(base + 1 + i);
            if (have.indexOf(base + 0x20) < 0) break;
        }
        u.obd = have; return true;
    }
    /** a request for several identifiers did not work: after three in a row one at a time, for a while */
    _noBatch(u) { if (++u.fails >= 3) { u.multi = false; u.multiAt = Date.now(); } }
    /** one request for what is wanted and due: true when something was sent */
    async step() {
        const todo = [], last = [], seen = {}, now = Date.now();
        this.want.forEach((id) => {
            const x = this._find(id);
            if (!x || this.link.silent(x.u.addr)) return;
            (x.v.minus || [this._active(x.u, x.v)]).forEach((r) => {
                const k = x.u.addr + ':' + r.key, res = x.u.res[r.key];
                const list = this._unlisted(x.u, r.key);
                if (list && Math.abs(now - x.u.obdAt) < OBD_PAUSE_MS) return;
                if (seen[k] || (res && Math.abs(now - res.t) < AGE[this._state(res)])) return;
                // the one try a quiet unit gets goes to what it is known to answer, not to the list of OBD services
                seen[k] = 1; (list && this._quiet(x.u) ? last : todo).push({ u: x.u, key: r.key });
            });
        });
        if (!todo.length) todo.push.apply(todo, last);
        if (!todo.length) return false;
        // what waits longest first (never read: at once), so that no value starves
        const age = (x) => { const r = x.u.res[x.key]; return r ? r.t : 0; };
        const at = todo.reduce((m, x, i) => (age(x) < age(todo[m]) ? i : m), 0), u = todo[at].u, first = u.entries[todo[at].key], keys = [first.key];
        if (this._unlisted(u, first.key)) return this._obd(u);
        if (u.multi === false && Math.abs(now - u.multiAt) > BATCH_AGAIN_MS) { u.multi = null; u.fails--; }
        const batch = (k) => u.multi !== false && !u.alone && u.entries[k].e.sid === 0x22 && u.len[u.entries[k].e.id] != null && !u.solo[k] && this._state(u.res[k]) === 'ok';
        for (let k = 1; k < todo.length && keys.length < MAX_DIDS && batch(first.key); k++) { const x = todo[(at + k) % todo.length]; if (x.u === u && batch(x.key)) keys.push(x.key); }
        if (keys.length === 1) {
            const r = await this._ask(u, first.e.sid, first.e.id, first.e);
            if (r === undefined) return true;
            // the request for several had no answer, this one has: it is the kind of request, not the unit
            if (r && u.alone) { u.alone = false; this._noBatch(u); }
            this._record(u, first.key, r);
            return true;
        }
        const reply = await this.link.readMany(u.addr, keys.map((k) => u.entries[k].e.id), 1500, TAG);
        if (reply === undefined) return true;
        if (!reply) { u.alone = true; return true; }
        const parts = split(reply, u.len);
        if (!parts) { this._noBatch(u); return true; }
        u.fails = 0; u.multi = true;
        keys.forEach((k) => { const p = parts[u.entries[k].e.id]; if (p) this._record(u, k, p); else u.solo[k] = 1; });
        return true;
    }
    /** keep reading ids while active() is true (the page shown); watch([]) stops */
    watch(ids, active) {
        this.want = ids.slice(); this.active = active || (() => true);
        if (!ids.length || this.on) return;
        this.on = true;
        (async () => {
            while (this.want.length) {
                try { if (this.link.closed || !this.active() || !(await this.step())) await sleep(40); } catch (e) {
                    if (!/transport refused/.test(e && e.message)) this.log.warn('values: ' + e);
                    await sleep(/transport refused/.test(e && e.message) ? 100 : 500);
                }
            }
            this.on = false;
        })();
    }
}
module.exports = { UnitValues, convert, need, be };
