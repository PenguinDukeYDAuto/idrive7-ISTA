'use strict';
/**
 * ISTA on the centre screen: one app over the parts of the others. This file wires the car (or the demo car), the one
 * diagnostic link, the pages and the input together; see README.md for the map of the files.
 */
const path = require('path');
const mgu = require('./kit/mgu');
const { Link } = require('./link');
const { DemoCar } = require('./democar');
const { CarState } = require('./carstate');
const { Units } = require('./units');
const { UnitValues } = require('./values');
const { Shell } = require('./shell');
const { steady } = require('./steady');
const S = require('./strings');
const { tr } = S;

const PARTS = require('./parts');           // the pages and services, and what each adds to the demo car
const SEEN_MS = 1500;                       // the link is opened this long after the first show, as the transport comes up
const AGAIN_MS = 8000, WAKE_MS = 3000;      // an identification that did not come through is made again; the units' start after the ignition
const SCAN_MOST_MS = 300000;                // in the background an identification that fails is made again less and less often

const impl = {
    async start(ctx) {
        const { log, settings, ui } = ctx;
        const native = !!(ctx.signals.hasNative && ctx.signals.hasNative());
        const cat = require('./kit/pack').open(path.join(__dirname, 'live_data', 'builtin'));
        let panicOn = false, link = null, opened = false, real = null, lit = 0, misses = 0, closing = false;
        // made-up data only when asked for, or where there is no car at all (a PC): never by itself in a car
        const wantDemo = () => settings.get('demo') === 'on' || (settings.get('demo') === 'auto' && !native);
        S.lang = settings.get('uiLang');

        const app = {
            ctx, log, settings, cat, dataDir: ctx.dataDir, svc: {},
            get link() { return link; },
            demo: () => !!(link && link.demo),
            panic: () => panicOn,
            allowed: () => settings.get('allowWrites') === true,
            openUnit(addr) { app.unitPage.show(addr); },
            /**
             * Who has the car now, but for me: 'act' | 'cbs' (services that change something), 'faults' (reading or clearing),
             * 'units' (identifying), 'xdrive', 'lights' (their tests), or null. A flap that is held ('hold') only keeps the other activations away. One at a time: a part that is given back must not wait behind a call to all units,
             * and two of them would end each other's sessions.
             */
            occupied(me) {
                const s = app.svc, on = { act: s.act && s.act.active, cbs: s.cbs && s.cbs.running, faults: s.faults && s.faults.busy, units: app.units.busy, xdrive: s.xdrive && s.xdrive.running, lights: (s.ambient && s.ambient.active) || (s.head && s.head.active), hold: me === 'act' && s.hold && s.hold.active };
                return Object.keys(on).find((k) => k !== me && on[k]) || null;
            },
            /** who is there, asked again; quiet: by itself, not on request */
            rescan(quiet) {
                const no = !link || !link.available ? 'link' : app.occupied('units') ? 'busy' : null;
                if (no) { if (quiet !== true) app.shell.toast(app.why({ why: no }), true); return; }
                lit = 0;
                app.units.scan(link, () => app.onUnits.forEach((fn) => fn()), () => app.values.setUnits(new Map(app.units.list.map((u) => [u.addr, u.index || '']))));
            },
            /** the ignition came on a moment ago: who is there is asked again first, then everything else */
            get waking() { return lit > 0; },
            /**
             * The list of units was asked for late enough after the ignition came on to be believed (the second engine unit of a
             * V8 may start later than the first); else it is asked for again. For what happens by itself.
             */
            get settled() {
                const u = app.units;
                if (u.busy || !u.tried || lit) return false;
                if (!app.demo() && !(u.askedAt - app.car.onAt >= WAKE_MS)) { lit = app.car.onAt || steady(); return false; }
                return !!u.get(0x12);
            },
            /** no gearbox unit answers and nobody ever said P, N or D: most likely a manual */
            get manual() { const u = app.units; return u.tried && !u.busy && !!u.get(0x12) && !u.get(0x18) && !app.car.selector && !app.demo(); },
            onUnits: [], onLink: [],
            valueCount: (addr) => (app.units.get(addr) ? app.values.count(addr) : 0),
            faultCount: (addr) => (app.svc.faults ? app.svc.faults.count(addr) : null),
            /** the link, also before the app was ever shown: for the flap that works by itself */
            wake() { if (!opened) { opened = true; openLink().catch((e) => log.error('link', e)); } },
            get closing() { return closing; },
            quit() { app.shell.show(false); Promise.resolve(ui.close('MAIN')).catch((e) => log.warn('close: ' + e)); },
            state() {
                if (!link || !link.available) return { state: 'warn', text: tr('state.offline') };
                if (link.parked) return { state: 'wait', text: tr('state.parked') };
                if (app.units.busy) return { state: 'wait', text: tr('state.scan') };
                if (!app.units.tried) return { state: 'warn', text: tr('state.unasked') };
                return { state: 'ok', text: tr('state.online') + ' · ' + tr(app.svc.hold.mode ? app.svc.hold.word : app.allowed() ? 'state.write' : 'state.read') };
            },
            /** a write's or read's failure in words */
            why(r) {
                if (r.why === 'refused') { const k = 'nrc.' + (r.nrc + 256).toString(16).slice(1).toUpperCase(); return tr('err.refused', S.table[k] ? tr(k) : '0x' + k.slice(4)); }
                return tr('err.' + r.why);
            },
        };
        app.units = new Units({ index: cat.json('sgbd_index.json'), log });
        app.car = new CarState({ signals: ctx.signals, log, demo: app.demo, live: () => (!!app.shell && app.shell.live) || (!!app.svc.hold && app.svc.hold.active) || (!!app.svc.auto && app.svc.auto.on), ready: () => !!(link && link.available && !link.parked), allowed: app.allowed, panic: app.panic });
        app.shell = new Shell(app);

        // by itself the units are only asked while the app is shown, or for the flap that works by itself, with the ignition on
        const mayScan = () => app.shell.live || (app.svc.auto.on && (app.demo() || app.car.ignition === true));

        async function openLink() {
            const demo = wantDemo(), old = link;
            if (old) old.close();
            let signals = ctx.signals, car = null;
            if (demo) { car = new DemoCar(PARTS.demo); signals = car.signals(); }
            // the car's own transport and sleep guard are set up once, however often the demo car is switched on and off
            const mine = link = new Link({ signals, log, demo, panic: () => panicOn || closing, closing: () => closing, diag: demo ? null : real });
            if (!demo && !real) { real = mine.diag; real.on('available', (a) => { if (a && link && link.diag === real && !app.units.tried && mayScan()) { misses = 0; app.rescan(true); } }); }
            app.units.forget(); lit = 0;
            app.values.watch([]);
            app.values = new UnitValues({ link: mine, log, cat });
            if (car) car.entry = (a, sid, id) => app.values.entryOf(a, sid, id);
            app.onLink.forEach((fn) => fn());
            await mine.init();
            if (mine !== link) return;
            if (mine.available && !app.units.busy && mayScan()) app.rescan(true);
            log.info('ista: ' + (demo ? 'demo car' : 'diagnostic link') + (mine.available ? ' ready' : ' not available yet'));
        }

        app.values = new UnitValues({ link: { available: false, silent: () => true }, log, cat });
        PARTS.create(app);
        app.shell.open('tree');
        app.car.start();
        // most units only answer with the ignition on: who is there is asked again then
        app.car.onIgnition.push(() => { misses = 0; if (!app.demo()) lit = steady(); });
        setInterval(() => {
            // (a call to all units takes seconds: not by itself while the flap is held, whose request must go out in time)
            if (!mayScan() || !link || !link.available || link.parked || app.units.busy || app.svc.hold.active) return;
            const now = steady(), shown = app.shell.live;
            if (lit) { if (now - lit > WAKE_MS) app.rescan(true); return; }
            if (app.units.tried && (shown || app.units.get(0x12))) { misses = 0; return; }
            if (now - app.units.triedAt > (shown ? AGAIN_MS : Math.min(SCAN_MOST_MS, AGAIN_MS * Math.pow(2, misses)))) { misses++; app.rescan(true); }
        }, 1000);

        if (ctx.onPanic) ctx.onPanic((on) => { panicOn = on; if (on) app.shell.closeDialog(); PARTS.stop(app, on); });
        settings.onChange((k, v) => {
            if (k === 'uiLang') S.lang = v;
            if (k === 'demo' && opened && link && link.demo !== wantDemo()) openLink().catch((e) => log.error('link', e));
            if (k === 'allowWrites' && v !== true) PARTS.stop(app, true);
            if (k === 'flapAuto') app.svc.auto.changed();
        });
        const visible = () => {
            const on = ui.isVisible('MAIN') && (!ui.hasFocus || ui.hasFocus('MAIN'));
            app.shell.show(on);
            if (!on) PARTS.stop(app, true, true);
            if (on && !opened) setTimeout(() => app.wake(), native ? SEEN_MS : 0);
        };
        ui.onVisible((name) => { if (name === 'MAIN') visible(); });
        if (ui.onFocus) ui.onFocus((name) => { if (name === 'MAIN') visible(); });
        ui.onClick('BTN_BACK', () => app.quit());
        ctx.controller.onInput((v) => app.shell.controller(v));
        ctx.onTouch((phase, x, y) => app.shell.touch(phase, x, y));

        ctx.loop('MAIN', 5, () => {
            if (!app.shell.live) visible();
            const cv = ctx.canvas(1920, 720);
            app.shell.draw(cv);
            return ui.image('MAIN_GFX', cv);
        });
        app.stop = () => PARTS.stop(app, true);
        // the platform ends the app 200 ms after it said so: enough to give back what is held, too late once the process exits
        if (ctx.app && typeof ctx.app.on === 'function') ctx.app.on('shutdown', () => { closing = true; app.stop(); });
        process.on('exit', () => { try { app.stop(); } catch (e) { /* going anyway */ } });
    },
};
/**
 * The platform starts the app with the car, for the flap that works by itself. While that is off nothing is set up: no
 * watch, no timer, no link, until the app is shown or it is switched on (as Engine Config does).
 */
mgu.run({
    start(ctx) {
        const { ui, settings, log } = ctx, wanted = () => settings.get('flapAuto') !== 'off' && settings.get('allowWrites') === true;
        if (!ctx.app || String(ctx.app.startReason) !== 'AUTOSTART' || wanted() || ui.isVisible('MAIN')) return impl.start(ctx);
        let done = false;
        const go = () => { if (done) return; done = true; impl.start(ctx).catch((e) => log.error('start', e)); };
        log.info('started with the car: idle until opened');
        ui.onVisible((name, on) => { if (name === 'MAIN' && on !== false) go(); });
        settings.onChange(() => { if (wanted()) go(); });
        return Promise.resolve();
    },
});
