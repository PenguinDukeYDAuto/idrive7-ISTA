'use strict';
/** Engineering functions: the page, what it reads with, the recorder, and its share of the demo car. */
const { tr } = require('./strings');
const { C } = require('./theme');
const { nameOf, unitOf } = require('./str_eng');
const { shown, History, Misfires } = require('./svc_engine');
const { HvBattery } = require('./eng_hv');
const { Recorder } = require('./svc_log');
const { Road } = require('./svc_road');
const { EngPage } = require('./page_eng');

const MAX_OWN = 16;

class Engineering {
    constructor(app) {
        this.app = app; this.version = 0; this.names = {}; this.reader = null;
        this.hist = new History(); this.misfires = new Misfires(app, (n) => { app.values.setCylinders(n); this._index(); }); this.hv = new HvBattery(app);
        this.rec = new Recorder({ base: app.dataDir, log: app.log, get: (id) => app.values.get(id), onStop: (why, info) => this._stopped(why, info) });
        this.byId = {};
        this._own(app.settings.get('logOwn'));
        app.settings.onChange((k, v) => { if (k === 'logOwn') this._own(v); });          // (Settings history goes back too)
        // another car: nothing of the old one stays
        app.onLink.push(() => { this.unwatch(); this.stopLog('car'); this.hist.clear(); this.misfires.reset(); this.hv.reset(); this._index(); });
        app.onUnits.push(() => this._index());
    }
    _own(v) { this.own = Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, MAX_OWN) : []; }
    /** the values each unit has, by their catalogue name */
    _index() {
        this.version++; this.names = {}; this.byId = {};
        this.app.units.list.forEach((u) => {
            const m = this.names[u.addr] = {};
            this.app.values.list(u.addr, true).forEach((v) => { if (v.group === 'Identification') return; m[v.name] = v; this.byId[v.id] = v; });
        });
    }
    /** 'xx:name' of a value the unit at addr has, or null */
    id(addr, name) { const m = this.names[addr], v = m && m[name]; return v ? v.id : null; }
    all(addr) { const m = this.names[addr] || {}; return Object.keys(m).map((k) => m[k]); }
    source(id) { const v = this.byId[id]; return '0x' + id.slice(0, 2) + ' · ' + (v ? v.source.replace(/([^-]) (?=[0-9A-F]{4}|OBD)/g, '$1 / ') : ''); }
    name(id) { return nameOf(id.slice(3)); }
    cylinderOf(id) { const m = /, cylinder (\d+)$/.exec(id); return m ? Number(m[1]) : 0; }
    /** a value for the screen (svc_engine.js shown) */
    value(id) { return id ? shown(this.app, this.app.values.get(id)) : { ok: false, word: 'eng.w.unknown' }; }
    valueOf(addr, name) { return this.value(this.id(addr, name)); }
    /**
     * What to read next out of ids: those of fast always, the others only when they were not read for ms. One that failed
     * (silent, refused, absent) goes along each time: values.js asks it again after its own pause.
     */
    due(ids, fast, ms) {
        if (!fast) return ids;
        const now = Date.now(), v = this.app.values;
        return fast.concat(ids.filter((id) => { if (fast.indexOf(id) >= 0) return false; const x = v.get(id); return !x.t || Math.abs(now - x.t) > ms; }));
    }
    watch(ids, fast, ms) { this.used = this.app.values; this.used.watch(this.due(ids, fast, ms || 1000), () => this.page.shown); }
    /** of the reader that was used: app.values is another one by the time the link has changed, and the old must end */
    unwatch() { if (this.used) this.used.watch([]); this.used = null; }

    /** why there is no unit to read, in words; none: the key for one that has not answered */
    missing(none) {
        const l = this.app.link, u = this.app.units;
        return tr(!l || !l.available ? 'eng.nolink' : l.parked ? 'eng.asleep' : u.busy ? 'eng.wait.unit' : !u.tried ? 'eng.unasked' : none || 'eng.none12');
    }

    /* ---------- the selection of one's own ---------- */
    isOwn(id) { return this.own.indexOf(id) >= 0; }
    /** all of these in, or out when the first is in already */
    toggle(ids, label) {
        const say = (key, bad) => this.app.shell.toast(tr(key, label), bad);
        if (!ids.length) { say('eng.log.no', true); return; }
        const out = this.isOwn(ids[0]), rest = this.own.filter((id) => ids.indexOf(id) < 0);
        if (!out && rest.length + ids.length > MAX_OWN) { this.app.shell.toast(tr('eng.log.full', MAX_OWN), true); return; }
        this.own = out ? rest : rest.concat(ids);
        this.app.settings.set('logOwn', this.own);            // (not the user's own entry in Settings history: that keeps ten)
        say(out ? 'eng.log.removed' : 'eng.log.added');
    }
    /** the tick of a line that is in the selection */
    check(cv, x, y, sel) { cv.polyline([[x - 9, y], [x - 2, y + 8], [x + 11, y - 9]], 4, sel ? C.white : C.tealDark); }

    /* ---------- recording ---------- */
    /** null when it runs, else the reason's string key */
    startLog(ids) {
        const app = this.app;
        if (!app.link || !app.link.available) return 'eng.err.link';
        const cols = ids.map((id) => { const v = app.values.get(id), x = this.byId[id]; return { id, name: this.name(id), u: unitOf((v.state === 'ok' && v.u) || (x && x.u) || ''), d: v.d == null ? 2 : v.d }; });
        const e = this.rec.start(cols, app.demo());
        if (e) return e;
        // a second reader over the same answers: the pages keep the first one, and no value is asked for twice
        const r = this.reader = Object.create(app.values);
        app.link.wake();
        r.want = []; r.on = false;
        r.watch(ids, () => this.rec.on);
        return null;
    }
    stopLog(why) { this.rec.stop(why); }
    _stopped(why, info) {
        if (this.reader) this.reader.watch([]);
        this.reader = null;
        const t = why === 'user' ? tr('eng.log.saved', info.rows) : tr(why === 'write' ? 'eng.err.write' : 'eng.end.' + why);
        this.app.shell.toast(t, why === 'write' || why === 'space');
    }
}

module.exports = {
    services(app) { app.svc.eng = new Engineering(app); app.svc.road = new Road(app); },
    create(app) {
        const eng = app.svc.eng;
        eng.page = new EngPage(app, eng);
        app.shell.add('eng', eng.page, () => ({ label: tr(eng.rec.on ? 'eng.tab.rec' : 'tab.eng'), state: eng.rec.on ? 'bad' : null }));
    },
    /** nothing here acts on the car; a recording ends with the app or with Stop all, and is on the disk either way */
    stop(app) {
        const eng = app.svc.eng;
        if (!app.shell.live) eng.stopLog('hidden');
        else if (app.panic()) eng.stopLog('panic');
        else eng.rec.save();
    },
    demo: require('./demo_eng'),
};
