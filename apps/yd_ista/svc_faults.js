'use strict';
/**
 * The fault memories of the car: reading (19 02, info memory 19 17), one fault's stored data (19 03 / 04 / 06), clearing
 * (14 FF FF FF, unit by unit), the texts, and what changed since the reading before. app.svc.faults:
 *
 *   count(addr) -> faults in the unit's fault memory | null (not read since the start, or refused)
 *   of(addr)    -> [{ code, status, text, label, sev: 'crit' | 'warn' | 'dim', mem: 'fault' | 'info' }] | null
 *   open(addr, code)        the page with this fault's details
 *   scan(), read(addr)      every unit / one unit; read() resolves with link.ask()'s result
 *   clear(addr | null)      asks first (a dialog with the conditions), then clears one unit / all units with faults
 *   busy                    null | 'scan' | 'read' | 'clear': only one of them at a time, and none beside another job on the car
 *
 * A reading of the real car is kept (last_scan.json) and shown after a start as saved until there is a new one. Only
 * readings of this session count for the other pages and for clearing.
 */
const fs = require('fs');
const path = require('path');
const { hex, parseDtcReply, ALL } = require('./kit/diag');
const CTX = require('./dtc_scanner/context');
const { diagnosticText } = require('./dtc_scanner/diagnostic-text');
const KNOWN = require('./dtc_scanner/known_texts');
const ignored = require('./dtc_scanner/ignored');
const S = require('./strings');
const { writesOff } = require('./page_settings');
const { tr } = S;
require('./str_faults');

const DB = require('./kit/pack').open(path.join(__dirname, 'dtc_scanner', 'dtc_db'));
const NOW = 0x0C, ALL_BITS = 0xFF;                  // pending and confirmed faults; with the history
const NEED = ['ign', 'still', 'engine'];             // what clearing asks of the car
const RETRY_NRC = [0x22, 0x31, 0x33, 0x7E, 0x7F];    // refused for the session or the conditions: once more in session 03
const PENDING = 0x78, SETTLE_MS = 1500, KEEP_FILES = 10, ASK_AGAIN = 6;
const FAILED = 0xAF;                                // the status bits that say it failed: without one of them the unit only has not tested it
const HEAD_UNIT = 0x63;
const SESSION_MS = 5000;                             // a unit leaves the extended session by itself after that long without a request
// faults seen on real cars whose text the tables lack
const FAMILY = { '23:D1C604': 'Assist sensors: Unexpected Ethernet communication/link', '61:03178A': 'Telematics: Mobile network connection limited' };

const two = (n) => (n < 10 ? '0' : '') + n;
const stamp = (t) => { const d = new Date(t); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()); };
// the tables hold umlauts and control characters; the translations are looked up without them
const UML = { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'ß': 'ss', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue' };
const ascii = (s) => String(s).replace(/[äöüßÄÖÜ]/g, (c) => UML[c]).replace(/[\x00-\x1f\x7f]/g, ' ').trim();
const keyOf = (addr, d) => addr + ':' + d.code + ':' + d.mem;
const answerTo = (sub) => (u) => (u[0] === 0x59 && u[1] === sub) || (u[0] === 0x7F && u[1] === 0x19);
/** the faults of a reply as they are kept; with mask FF a unit also lists what it never saw fail: no faults, left out */
const faultsIn = (p, mem) => p.dtcs.filter((d) => d.status & FAILED).map((d) => ({ code: d.code, status: d.status, mem }));
const inMemory = (e) => e.dtcs.filter((d) => d.mem === 'fault').length;

/**
 * The English text of a fault and how sure it is: { text, other: true when it is another unit type's } or { many: n }
 * (several texts, the type is not known) or {}. type: the unit's variant name or null.
 */
function describe(addr, code, type) {
    const A = hex(addr), own = KNOWN[A + ':' + code];
    const sure = own || (type && DB.get('tables/variant/' + type.toLowerCase() + '.json', code)) || DB.get('tables/addr/' + A + '.json', code) || FAMILY[A + ':' + code];
    if (sure) return { text: ascii(sure) };
    if (KNOWN['*:' + code]) return { text: ascii(KNOWN['*:' + code]) };
    // the code alone can be another fault in another type of unit: said so when the type is not known
    const any = DB.get('tables/codes.json', code);
    if (any) return { text: ascii(any), other: !type };
    const n = DB.get('tables/ambiguous.json', code);
    return n > 0 ? { many: n } : {};
}
/** the status byte as one word: { label (string key), sev } */
function state(b) {
    if (b & 0x01) return { label: 'flt.st.now', sev: 'crit' };
    if (b & 0x80) return { label: 'flt.st.lamp', sev: 'crit' };
    if (b & 0x04) return { label: 'flt.st.pending', sev: 'warn' };
    if (b & 0x08) return { label: 'flt.st.stored', sev: 'warn' };
    return { label: 'flt.st.past', sev: 'dim' };
}

/**
 * Answer times of requests to one unit. The answers to a call to all come one after the other over seconds: they say
 * nothing about how fast a unit is, so such a request is counted but not timed.
 */
class Times extends CTX.Timing {
    request(target, sid) { super.request(target, sid); if (target === ALL) this.open = []; }
}

class Faults {
    constructor(app) {
        this.app = app; this.dir = app.dataDir; this.info = false;
        this.version = 0; this.texts = new Map();
        this.reset();
    }
    /** another car (demo switched, the link opened anew): nothing read before counts */
    reset() {
        if (this.dlg) this.app.shell.closeDialog(this.dlg);      // it asked about the other car
        this.dlg = null;
        this.scanned = null;            // this session's reading
        this.saved = null;              // the kept one of the real car, until there is a new one
        this.base = null;               // the last complete reading, what the next one is compared with
        this.prev = null;               // the one before the shown one
        this.busy = null; this.replies = 0; this.expected = 0; this.problem = null; this.stopped = false; this.cut = false; this.job = null; this.picked = null; this.from = null;
        this.stored = new Map();        // what units kept about single faults
        const link = this.app.link;
        // (one per transport: the car's own stays the same when the demo car was on in between)
        this.timing = (link && link.diag.times) || new Times();
        if (link && !link.diag.times) { link.diag.times = this.timing; this.timing.watch(link.diag); }
        if (link && !link.demo) {
            this.saved = this.base = this._load('last_scan.json');
            this.prev = this._load('prev_scan.json');
        }
        this.changed();
    }
    changed() { this.version++; this.diffOf = null; }
    /** the reading a page shows: this session's, else the kept one */
    get view() { return this.scanned || this.saved; }
    get isSaved() { return !this.scanned && !!this.saved; }
    /** the main tab's square: green only when every unit there is was read, with the ignition on */
    get lamp() {
        if (this.busy) return 'wait';
        if (!this.scanned) return null;
        return this.scanned.ecus.some((e) => inMemory(e) > 0) ? 'bad' : this.scanned.partial ? 'wait' : this.unread || this.scanned.ign !== true ? 'warn' : 'ok';
    }
    /** units of the shown reading whose fault memory is not known: silent, refused, or found only later */
    get unread() {
        const s = this.view;
        if (!s) return 0;
        const read = s.ecus.filter((e) => e.nrc == null).map((e) => e.addr), all = new Set(s.silent.concat(s.ecus.map((e) => e.addr), this.scanned ? this.app.units.list.map((u) => u.addr) : []));
        return Array.from(all).filter((a) => read.indexOf(a) < 0).length;
    }
    /** a reading made without the ignition is made again once it is on: most units were asleep */
    get late() { return !!this.scanned && this.scanned.ign !== true && this.app.car.ignition === true; }

    /* ---------- files (the real car only) ---------- */
    _load(name) {
        try {
            const s = JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8'));
            const fault = (d) => d && /^[0-9A-F]{6}$/.test(d.code) && typeof d.status === 'number' && (d.mem === 'fault' || d.mem === 'info');
            return s && s.at > 0 && !s.demo && Array.isArray(s.silent) && Array.isArray(s.ecus) && s.ecus.every((e) => e && typeof e.addr === 'number' && Array.isArray(e.dtcs) && e.dtcs.every(fault)) ? s : null;
        } catch (e) { return null; }
    }
    _save(name, s) {
        try {
            const f = path.join(this.dir, name);
            fs.writeFileSync(f + '.new', JSON.stringify(s)); fs.renameSync(f + '.new', f);
            return true;
        } catch (e) { this.app.log.warn('faults: ' + name + ' not saved: ' + e.message); return false; }
    }
    /** the reading as it was before a clear, for later; the last few are kept */
    _keep(scan) {
        const name = 'clear_' + stamp(Date.now()).replace(/\D/g, '') + two(new Date().getSeconds()) + '.json';
        if (!this._save(name, scan)) return false;
        try { fs.readdirSync(this.dir).filter((f) => /^clear_\d+\.json$/.test(f)).sort().slice(0, -KEEP_FILES).forEach((f) => fs.unlinkSync(path.join(this.dir, f))); } catch (e) { this.app.log.warn('faults: old files stay: ' + e.message); }
        return true;
    }

    /* ---------- what the others ask ---------- */
    _unit(addr) { const s = this.scanned, e = s && s.ecus.find((x) => x.addr === addr); return e && e.nrc == null ? e : null; }
    count(addr) { const e = this._unit(addr); return e ? inMemory(e) : null; }
    of(addr) {
        const e = this._unit(addr);
        return e && e.dtcs.map((d) => { const s = state(d.status); return { code: d.code, status: d.status, text: this.text(addr, d.code), label: tr(s.label), sev: s.sev, mem: d.mem }; });
    }
    open(addr, code, mem) {
        const sh = this.app.shell;
        this.picked = { addr, code, mem: mem || null };
        // back leads to where it was opened from: a unit's own page, else the list of all
        this.from = sh.page && sh.sub === 'faults' ? { id: sh.page.id, sub: sh.sub } : null;
        sh.open('fault', 'info');
    }
    /** the picked fault as it is in the shown reading: { e, d } or null (gone, or none picked) */
    get pickedNow() {
        const p = this.picked, e = p && this.view && this.view.ecus.find((x) => x.addr === p.addr), d = e && e.dtcs.find((x) => x.code === p.code && (!p.mem || x.mem === p.mem));
        return d ? { e, d } : null;
    }
    /** the unit's type: as identified now, else as it was when the reading was kept */
    type(addr) {
        const u = this.app.units.get(addr), e = this.view && this.view.ecus.find((x) => x.addr === addr);
        return (u && u.type) || (e && e.index && this.app.units.index[hex(addr) + ' ' + e.index]) || null;
    }
    /** the text on the page, and original(): the English one of the database (null when there is none) */
    text(addr, code) {
        const type = this.type(addr), k = S.lang + addr + code + type;
        let t = this.texts.get(k);
        if (t === undefined) {
            const x = describe(addr, code, type), say = (s) => (S.lang === 'zh' ? diagnosticText(s) : s);
            t = x.text ? (x.other ? tr('flt.other') : '') + say(x.text) : x.many ? tr('flt.many', x.many) : tr('flt.notext');
            if (this.texts.size > 600) this.texts.clear();
            this.texts.set(k, t);
        }
        return t;
    }
    original(addr, code) {
        const type = this.type(addr), k = 'original' + addr + code + type;
        if (!this.texts.has(k)) this.texts.set(k, describe(addr, code, type).text || null);
        return this.texts.get(k);
    }
    ignored(code) { return ignored(code); }

    /* ---------- compared with the reading before ---------- */
    /** { at, fresh: Set of keys, gone: [{ addr, code, status, mem }] } or null. Only units read both times count. */
    get diff() {
        if (this.diffOf) return this.diffOf.d;
        const now = this.view, was = this.prev;
        let d = null;
        // a reading with the history holds more by itself: not comparable with one without
        if (now && was && now !== was && !now.partial && now.mask === was.mask) {
            const read = (s) => new Set(s.ecus.filter((e) => e.nrc == null).map((e) => e.addr)), a = read(was), b = read(now);
            const keys = (s) => { const k = new Set(); s.ecus.forEach((e) => e.dtcs.forEach((x) => k.add(keyOf(e.addr, x)))); return k; };
            const ka = keys(was), kb = keys(now), fresh = new Set(), gone = [], both = (e, x) => a.has(e.addr) && b.has(e.addr) && (x.mem === 'fault' || (now.info && was.info));
            now.ecus.forEach((e) => e.dtcs.forEach((x) => { if (both(e, x) && !ka.has(keyOf(e.addr, x))) fresh.add(keyOf(e.addr, x)); }));
            was.ecus.forEach((e) => e.dtcs.forEach((x) => { if (both(e, x) && !kb.has(keyOf(e.addr, x))) gone.push(Object.assign({ addr: e.addr }, x)); }));
            d = { at: was.at, fresh, gone };
        }
        this.diffOf = { d };
        return d;
    }
    isNew(addr, d) { const c = this.diff; return !!(c && c.fresh.has(keyOf(addr, d))); }

    /* ---------- reading ---------- */
    get mask() { return this.app.settings.get('history') === true ? ALL_BITS : NOW; }
    async scan() {
        const link = this.app.link;
        if (this.busy || this.app.occupied('faults')) return false;
        if (!link || !link.available) { this.problem = 'link'; return false; }
        this.busy = 'scan';
        try { return await this._scan(link); } finally { if (link === this.app.link) this.busy = null; }
    }
    /** true: a new reading is there; false: this.problem says why not, what was read before stays */
    async _scan(link) {
        const mask = this.mask, by = new Map(), known = this.app.units.list.map((u) => u.addr), mine = () => link === this.app.link, lit = this.app.car.ignition;
        this.replies = 0; this.cut = false; this.expected = known.length; this.problem = null;
        const take = (addr, uds, params, mem) => {
            const p = parseDtcReply(uds, params);
            // it never came to its answer, or its fault memory is not known: nothing to say about this unit
            if (p.nrc === PENDING || (mem === 'info' && !by.has(addr))) return;
            const e = by.get(addr) || { addr, index: (this.app.units.get(addr) || {}).index || null, nrc: null, dtcs: [] };
            faultsIn(p, mem).forEach((d) => e.dtcs.push(d));
            if (!p.ok && mem === 'fault') e.nrc = p.nrc == null ? 0x10 : p.nrc;
            by.set(addr, e);
        };
        const ask = async (params, mem) => {
            const m = await link.functional(0x19, params, { idleMs: link.demo ? 1200 : 4000, onReply: (a, n) => { this.replies = Math.max(this.replies, n); } });
            if (!mine()) return false;
            if (!m) throw new Error('given up');
            m.forEach((uds, addr) => take(addr, uds, params, mem));
            return m.size > 0;
        };
        let infoRead = false;
        try {
            await ask([0x02, mask], 'fault');
            if (!mine()) return false;
            if (!by.size) { this.problem = link.parked ? 'held' : 'none'; return false; }
            // who is on the bus but did not answer the call to all gets one of its own
            for (const a of known.filter((x) => !by.has(x)).slice(0, ASK_AGAIN)) {
                if (this.cut) break;
                const r = await link.ask(a, 0x19, [0x02, mask], { urgent: true, ms: 1500, accept: answerTo(0x02) });
                if (!mine()) return false;
                if (r.uds) take(a, r.uds, [0x02, mask], 'fault');
            }
            // the info memory is extra: without it the reading still counts
            if (this.info && !this.cut) {
                try { infoRead = await ask([0x17, mask, 0x01], 'info'); } catch (e) { this.app.log.warn('info memory: ' + e.message); }
                if (!mine()) return false;
            }
        } catch (e) {
            this.app.log.warn('fault scan: ' + e.message);
            if (mine()) this.problem = 'transport';
            return false;
        }
        const scan = { at: Date.now(), demo: link.demo, mask, info: infoRead, ign: lit === true ? this.app.car.ignition : lit, silent: known.filter((a) => !by.has(a)), ecus: Array.from(by.values()) };
        scan.ecus.sort((a, b) => b.dtcs.length - a.dtcs.length || a.addr - b.addr);
        this.saved = null; this.stored.clear();
        // broken off on the way: shown, but neither kept nor compared with, and read again
        if (this.cut) { this.scanned = Object.assign(scan, { partial: true }); this.changed(); return true; }
        this.prev = this.base; this.scanned = this.base = scan;
        if (!link.demo) { if (this.prev) this._save('prev_scan.json', this.prev); this._save('last_scan.json', scan); }
        this.changed();
        this.app.log.info('fault scan: ' + scan.ecus.length + ' units, ' + scan.ecus.reduce((n, e) => n + e.dtcs.length, 0) + ' faults');
        return true;
    }
    /** one unit's fault memory again, put into this session's reading (a partial one when there was none) */
    async read(addr) {
        const link = this.app.link;
        if (this.busy || this.app.occupied('faults')) return { ok: false, uds: null, why: 'busy' };
        if (!link || !link.available) return { ok: false, uds: null, why: 'link' };
        this.busy = 'read'; this.target = addr;
        try {
            const old = this.scanned || { at: Date.now(), demo: link.demo, mask: this.mask, info: this.info, ign: this.app.car.ignition, silent: [], ecus: [], partial: true };
            const r = await link.ask(addr, 0x19, [0x02, old.mask], { urgent: true, ms: 5000, accept: answerTo(0x02) });
            if (link !== this.app.link || r.why === 'held' || r.why === 'link' || r.why === 'transport') return r;
            const e = { addr, at: Date.now(), index: (this.app.units.get(addr) || {}).index || null, nrc: r.ok ? null : r.nrc, dtcs: r.ok ? faultsIn(parseDtcReply(r.uds, [0x02, old.mask]), 'fault') : [] };
            if (old.info && r.ok) {
                const i = await link.ask(addr, 0x19, [0x17, old.mask, 0x01], { urgent: true, ms: 5000, accept: answerTo(0x17) });
                if (link !== this.app.link) return i;
                if (i.ok) faultsIn(parseDtcReply(i.uds, [0x17, old.mask, 0x01]), 'info').forEach((d) => e.dtcs.push(d));
            }
            const rest = old.ecus.filter((x) => x.addr !== addr), quiet = old.silent.filter((a) => a !== addr);
            const scan = Object.assign({}, old, r.uds ? { ecus: rest.concat([e]), silent: quiet } : { ecus: rest, silent: quiet.concat([addr]) });
            scan.ecus.sort((a, b) => b.dtcs.length - a.dtcs.length || a.addr - b.addr);
            this.scanned = scan;
            if (!scan.partial) { this.base = scan; if (!link.demo) this._save('last_scan.json', scan); }
            Array.from(this.stored.keys()).forEach((k) => { if (k.indexOf(addr + ':') === 0) this.stored.delete(k); });
            this.changed();
            return r;
        } finally { if (link === this.app.link) this.busy = null; }
    }
    /** what the unit kept about one fault (context.js readContext), read once; going() false ends it between two requests */
    async details(addr, code, going) {
        const link = this.app.link, k = addr + ':' + code, was = this.stored.get(k);
        if (was) return was;
        const diag = { physical: (a, sid, data, ms, accept) => {
            if (!going() || link !== this.app.link) return Promise.reject(new Error('left'));
            return link.physical(a, sid, data, ms, accept, { urgent: true, tag: 'fault' }).then((u) => {
                // dropped, or held back as the car went to sleep: that is not a silent unit
                if (u === undefined || (!u && link.parked)) throw new Error('left');
                return u;
            });
        } };
        const c = await CTX.readContext(diag, addr, code, { timeoutMs: 3000 });
        if (!going() || link !== this.app.link) throw new Error('left');
        this.stored.set(k, c);
        return c;
    }
    forget(addr, code) { this.stored.delete(addr + ':' + code); }

    /* ---------- clearing ---------- */
    may() { return this.app.car.may(NEED) && !this.app.occupied('faults'); }
    checks() { return this.app.car.checks(NEED).concat(this.app.occupied('faults') ? [{ key: 'chk.free', ok: false }] : []); }
    /** the units a clear goes to: with faults in the fault memory, as read in this session */
    targets(addr) { return this.scanned ? this.scanned.ecus.filter((e) => (addr == null || e.addr === addr) && inMemory(e) > 0) : []; }
    clear(addr) {
        const { shell, units } = this.app;
        if (this.busy) { shell.toast(tr('flt.busy'), true); return; }
        if (this.app.occupied('faults')) { shell.toast(this.app.why({ why: 'busy' }), true); return; }
        if (!this.scanned) { shell.toast(tr('flt.clear.first'), true); return; }
        if (!this.targets(addr).length) { shell.toast(tr('flt.clear.empty')); return; }
        if (!this.app.allowed()) { writesOff(this.app, tr('flt.clear')); return; }
        const u = addr == null ? null : units.any(addr);
        this.dlg = {
            title: tr('flt.clear'), heading: u ? u.abbr + '  ' + u.name : tr('flt.clear.all'),
            checks: () => this.checks(),
            lines: () => { const t = this.targets(addr), n = t.reduce((k, e) => k + inMemory(e), 0); return [u ? tr('flt.clear.one', n) : tr('flt.clear.what', t.length, n)]; },
            warn: tr('flt.clear.warn'),
            buttons: [{ label: tr('cancel') }, { label: tr('flt.clear.go'), danger: true, off: () => !this.may() || !!this.busy || !this.targets(addr).length, run: () => { this._clear(this.targets(addr)).catch((e) => this.app.log.error('clear', e)); shell.open('faultclear', 'result'); } }],
        };
        shell.dialog(this.dlg);
    }
    /**
     * A clear: the unit under way is finished, no other one is started. A reading changes nothing in the car and goes on;
     * only a hidden app breaks it off.
     */
    stop() {
        if (this.busy === 'clear' && this.job && this.job.phase === 'clear') this.stopped = true;
        else if (this.busy && !this.app.shell.live) this.cut = true;
    }
    async _clear(list) {
        const link = this.app.link;
        if (this.busy || !list.length || !link || this.app.occupied('faults')) return;
        this.busy = 'clear'; this.stopped = false;
        // the head unit may restart after it, which ends this app: it comes last
        const inOrder = list.filter((e) => e.addr !== HEAD_UNIT).concat(list.filter((e) => e.addr === HEAD_UNIT));
        const job = this.job = { phase: 'clear', at: Date.now(), kept: null, units: inOrder.map((e) => ({ addr: e.addr, before: inMemory(e), state: 'wait', r: null, after: null, left: [] })) };
        const guard = () => !this.stopped && link === this.app.link && this.may();
        try {
            for (const u of job.units) {
                if (!guard()) { if (!this.stopped) job.blocked = true; break; }
                if (job.kept === null && !link.demo) job.kept = this._keep(this.scanned);
                u.state = 'run'; u.r = await this._one(link, u.addr, guard); u.state = u.r.ok ? 'ok' : u.r.why === 'blocked' ? 'skip' : 'bad';
                if (u.state === 'skip' && !this.stopped) job.blocked = true;
            }
            job.units.forEach((u) => { if (u.state === 'wait') u.state = 'skip'; });
            const done = job.units.filter((u) => u.state === 'ok').map((u) => u.addr);
            this.app.log.info('faults cleared in ' + done.length + ' of ' + job.units.length + ' units');
            // one that gave no answer may have cleared all the same
            const open = done.concat(job.units.filter((u) => u.state === 'bad' && u.r.why !== 'refused').map((u) => u.addr));
            if (!open.length || link !== this.app.link) return;
            // what was read of these units no longer holds, whatever comes next
            this.scanned = Object.assign({}, this.scanned, { partial: true, ecus: this.scanned.ecus.filter((e) => open.indexOf(e.addr) < 0) });
            this.stored.clear(); this.changed();
            if (!this.app.shell.live) return;
            job.phase = 'scan';                            // (a stop ended the clearing, the reading that shows its result is whole)
            // a session that could not be closed ends once nobody asks the unit any more
            await new Promise((r) => setTimeout(r, job.units.some((u) => u.r && u.r.sessionOpen) ? SESSION_MS + 1000 : SETTLE_MS));
            if (link !== this.app.link || !this.app.shell.live || !(await this._scan(link))) return;
            job.units.forEach((u) => { const e = this._unit(u.addr); if (e) { u.after = inMemory(e); u.left = e.dtcs.filter((d) => d.mem === 'fault').map((d) => d.code); } });
        } finally {
            job.phase = 'done';
            if (link === this.app.link) {
                this.busy = null;
                if (this.app.shell.live && this.app.shell.page.id !== 'faultclear') this.app.shell.toast(tr('flt.res.sum', job.units.filter((u) => u.state === 'ok').length, job.units.length));
            }
        }
    }
    /** one unit: silent, asked once more; refused for its session or conditions, again in the extended one, which always ends */
    async _one(link, addr, guard) {
        const ask = () => link.write('clearFaults', addr, [], guard);
        let r = await ask();
        // (blocked now, it is still a unit that was asked and did not answer)
        if (r.why === 'silent') { const again = await ask(); if (again.why !== 'blocked') r = again; }
        if (r.why !== 'refused' || RETRY_NRC.indexOf(r.nrc) < 0) return r;
        const s = await link.write('session', addr, [0x03], guard);
        // no answer, or none from the transport in time: the unit may be in that session all the same, so it ends too
        if (!s.ok && s.why !== 'silent' && s.why !== 'transport') return r;
        try {
            if (s.ok) { const again = await ask(); if (again.why !== 'silent' && again.why !== 'blocked') r = again; }
        } finally {
            const e = await link.giveBack('sessionEnd', addr, [], SESSION_MS);
            if (!e.ok) { r.sessionOpen = true; link.rest(addr, SESSION_MS + 1000); }
        }
        return r;
    }
}
module.exports = { Faults, describe, state, stamp, inMemory, NEED };
