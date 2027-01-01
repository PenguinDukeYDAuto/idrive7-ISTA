'use strict';
/**
 * What apps/yd_ista does while the car drives: the exhaust flap that works by itself (when it may, and that it is otherwise
 * silent, also with the app never opened), the test drives against runs whose result is known, and the plausibility checks.
 *   node kit/tools/test_ista_drive.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { start } = require('./ista_harness');
const { standIn } = require('./ista_car');

process.setMaxListeners(40);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms, what) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(10)) if (fn()) return; throw new Error('never: ' + what); };
const OPEN = '12: 2F 60 FD 03 03 E8', CLOSE = '12: 2F 60 FD 03 23 28', END = '12: 2F 60 FD 00';
const FES = 'de.bmw.infotainment.drivingexcitement.FES';
let n = 0;
const ok = (what) => { n++; if (process.env.VERBOSE) console.log('ok  ' + what); };
let starting = Promise.resolve();
const next = (o) => { const p = starting.then(() => start(o)); starting = p.catch(() => {}); return p; };

async function car(settings, hidden, before) {
    const c = standIn();
    if (before) before(c);
    const h = await next({ demo: 'off', hidden, signals: c.signals, settings: Object.assign({ allowWrites: true }, settings) });
    c.modules = { DemoCar: require(path.join(h.js, 'democar.js')).DemoCar, parts: require(path.join(h.js, 'parts.js')).demo };
    Object.assign(require(path.join(h.js, 'svc_flapauto.js')).TIME, { tick: 30, probe: 60, again: 80, most: 400 }); require(path.join(h.js, 'flapunits.js')).TIME.ask = 60;
    c.mode = (m) => c.say(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: m });
    const beat = setInterval(c.repeat, 2000), stop = h.stop; h.stop = () => { clearInterval(beat); stop(); };
    return { h, c, app: h.app, hold: h.app.svc.hold, auto: h.app.svc.auto };
}
const last = (c) => c.writes().slice(-1)[0];

async function follow() {
    const { h, c, app, hold, auto } = await car({ flapAuto: 'drive' });
    c.set({ cond: 10, rpm: 1500, speed: 60, stage: 'D' });
    await until(() => app.units.tried && !app.units.busy, 9000, 'units');
    await sleep(200); assert.deepStrictEqual(c.writes(), [], 'no driving mode heard: nothing');
    c.mode(1); await until(() => hold.mode === 'open' && hold.sure, 12000, 'Sport opens'); assert.deepStrictEqual(c.writes(), [OPEN]);
    c.mode(4); await until(() => !hold.active, 2000, 'Comfort gives it back'); assert.strictEqual(last(c), END); c.clear(); await sleep(300); assert.deepStrictEqual(c.writes(), []);
    c.mode(7); await until(() => hold.mode === 'close' && hold.sure, 2000, 'Eco Pro shuts'); assert.strictEqual(last(c), CLOSE);
    c.mode(0); await sleep(150); assert.strictEqual(hold.mode, 'close', 'a mode that says nothing changes nothing');
    c.mode('SPORT_EXPERT'); await until(() => hold.mode === 'open' && hold.sure, 2000, 'straight over'); assert.strictEqual(last(c), OPEN);
    h.show(false); c.mode(7); await until(() => hold.mode === 'close' && hold.sure, 2000, 'in the background too'); h.show(true); h.draw();
    // never against the conditions of the held flap
    c.set({ rpm: 4200 }); await until(() => hold.phase === 'pause', 2000, 'paused'); c.set({ rpm: null }); await until(() => !hold.active, 2000, 'no rpm: given back'); c.clear(); await sleep(400); assert.deepStrictEqual(c.writes(), [], 'not shut without rpm'); c.set({ rpm: 3800 }); await sleep(300); assert.deepStrictEqual(c.writes(), [], 'nor over 3500'); c.set({ rpm: 1500 }); await until(() => hold.mode === 'close' && hold.sure, 2000, 'again');
    h.panic(true); await until(() => !hold.active, 2000, 'Stop all'); c.clear(); c.mode(1); await sleep(300); assert.deepStrictEqual(c.writes(), [], 'Stop all: nothing'); h.panic(false); await until(() => hold.mode === 'open' && hold.sure, 2000, 'goes on after it');
    h.set('allowWrites', false); await until(() => !hold.active, 2000, 'off'); c.clear(); c.mode(7); await sleep(300); assert.deepStrictEqual(c.writes(), [], 'service functions off: nothing'); h.set('allowWrites', true);
    await until(() => hold.mode === 'close' && hold.sure, 2000, 'on again'); c.set({ cond: 5 }); await until(() => !hold.active, 2000, 'ignition off'); assert.strictEqual(last(c), END); c.clear(); await sleep(300); assert.deepStrictEqual(c.writes(), []);
    c.set({ cond: null }); await sleep(200); assert.deepStrictEqual(c.writes(), [], 'ignition unknown: nothing'); c.set({ cond: 10 }); await until(() => hold.mode === 'close' && hold.sure, 9000, 'the next drive');
    // a choice by hand ends it
    h.shell.open('service', 'flap'); await h.wait(60); assert(h.has(/^已启用$/) && h.has(/当前：节能/)); assert.deepStrictEqual(h.covered(), []); h.turn(-9); h.press(); await until(() => !hold.active, 2000, 'by hand'); assert.strictEqual(auto.mode, 'off'); c.clear(); c.mode(1); await sleep(300); assert.deepStrictEqual(c.writes(), [], 'not followed any more');
    app.stop(); h.stop(); ok('the flap follows the driving mode, and nothing else');
}

/** a V8 whose second engine unit starts late, and what one second without an ignition state does */
async function late() {
    const s = await car({ flapAuto: 'start' }, true); let up = false; const D = s.c.modules.DemoCar;
    s.c.modules.DemoCar = class extends D { get units() { const m = super.units; m.set(0x13, '0F26E8'); return m; } }; s.c.hook = (a) => (a === 0x13 && !up ? null : undefined);
    s.c.set({ cond: 5 }); await sleep(100); s.c.set({ cond: 10, rpm: 800 }); await sleep(1000); assert.deepStrictEqual(s.c.writes(), [], 'not before the units had their time'); await sleep(700); up = true; await sleep(7500); assert.deepStrictEqual(s.c.writes(), [], 'a V8 is never touched'); s.h.stop();
    // the scan misses it, the direct question does not
    const v = await car({ flapAuto: 'start' }, true); v.c.set({ cond: 10, rpm: 800 }); v.c.hook = (a, q, d) => (a === 0x13 && d[1] === 0x50 && v.c.log.filter((x) => x.addr === 0x13).length ? [0x7F, 0x22, 0x11] : undefined); await until(() => v.app.svc.act.flaps.odd, 12000, 'asked directly'); await sleep(300); assert.deepStrictEqual(v.c.writes(), []); assert.strictEqual(v.hold.state().key, 'v8'); v.h.stop();
    ok('a V8 whose second engine unit answers late');
}
async function gaps() {
    const s = await car({ flapAuto: 'start' }, true); s.c.set({ cond: 10, rpm: 800 }); await until(() => s.hold.sure, 12000, 'opened');
    s.c.set({ cond: null }); await sleep(900); assert.strictEqual(s.hold.mode, 'open', 'a moment without it'); s.c.set({ cond: 10 }); await sleep(100); assert.strictEqual(s.hold.mode, 'open');
    s.c.set({ cond: null }); await until(() => !s.hold.active, 5000, 'gone for good'); s.c.set({ cond: 10 }); await until(() => s.hold.mode === 'open' && s.hold.sure, 5000, 'its own hold: opened again');
    await s.hold.end('user'); s.auto.byHand(); s.c.clear(); s.c.set({ cond: 12 }); await sleep(150); s.c.set({ cond: 7, rpm: 0 }); await sleep(4500); assert.deepStrictEqual(s.c.writes(), [], 'the engine switched off is no new start');
    s.auto.set('start'); await until(() => s.hold.mode === 'open' && s.hold.sure, 5000, 'chosen again'); s.h.set('flapAuto', 'off'); await until(() => !s.hold.active, 2000, 'switched off anywhere: given back'); s.h.stop();
    const m = await car({ flapAuto: 'drive' }); m.c.set({ cond: 10, rpm: 900 }); m.c.mode(1); await until(() => m.hold.mode === 'open' && m.hold.sure, 12000, 'Sport'); m.h.shell.open('service', 'flap'); m.h.turn(-9); m.h.turn(1); m.h.press(); assert.strictEqual(m.auto.mode, 'off', 'Hold open by hand ends the following'); m.c.mode(4); await sleep(300); assert.strictEqual(m.hold.mode, 'open', 'and stays'); m.h.stop();
    // never chosen: started with the car, nothing is set up at all
    const c = standIn(), i = await next({ demo: 'off', hidden: true, boot: true, signals: c.signals, settings: { allowWrites: true } }); await sleep(200); assert.deepStrictEqual(Object.keys(c.watch), []); c.modules = { DemoCar: require(path.join(i.js, 'democar.js')).DemoCar, parts: require(path.join(i.js, 'parts.js')).demo }; i.show(true); await sleep(50); i.draw(); assert(Object.keys(c.watch).length > 3 && i.shell, 'set up when opened'); i.stop();
    ok('gaps in the ignition state, other ends, and idle at boot');
}

async function refused() {
    const { h, c, app, hold, auto } = await car({ flapAuto: 'drive' });
    c.set({ cond: 10, rpm: 900 }); c.hook = (a, s, d) => (s === 0x2F && d[2] === 3 ? [0x7F, 0x2F, 0x22] : undefined); c.mode(1);
    await until(() => c.writes().length >= 1, 9000, 'asked'); await sleep(1200); const k = c.writes().filter((w) => w === OPEN).length; assert(k >= 2 && k <= 7, 'asked again, less and less often: ' + k); c.hook = null; await until(() => hold.mode === 'open' && hold.sure, 2000, 'taken at last'); assert.strictEqual(auto.fails, 0);
    h.stop(); const v = await car({ flapAuto: 'drive' }); v.c.modules.DemoCar = class extends v.c.modules.DemoCar { get units() { const m = super.units; m.set(0x13, '0F26E8'); return m; } }; v.c.set({ cond: 10, rpm: 900 }); v.c.mode(1); await until(() => v.app.units.tried && !v.app.units.busy && v.app.svc.act.found.flap, 9000, 'V8 known'); await sleep(300); assert.deepStrictEqual(v.c.writes(), [], 'not on a V8'); v.h.stop();
    ok('the flap by itself: refused, and where it may not');
}

/** started by the platform, the app never opened */
async function unseen() {
    const s = await car({ flapAuto: 'start' }, true); s.c.set({ cond: 5, rpm: 0, speed: 0 }); await sleep(300); assert.strictEqual(s.c.log.length, 0, 'ignition off: not a request');
    s.c.set({ cond: 10, rpm: 800 }); await until(() => s.hold.mode === 'open' && s.hold.sure, 12000, 'opened after the start'); assert.deepStrictEqual(s.c.writes(), [OPEN]); assert(!s.h.shell.live, 'not shown');
    await s.hold.end('user'); s.auto.byHand(); s.c.clear(); await sleep(400); assert.deepStrictEqual(s.c.writes(), [], 'handed back by the driver: not again in this drive'); assert.strictEqual(s.auto.mode, 'start');
    s.c.set({ cond: 5 }); await sleep(120); s.c.set({ cond: 10 }); await until(() => s.hold.mode === 'open' && s.hold.sure, 9000, 'the next start'); s.h.stop();
    for (const [what, set] of [['off', {}], ['service functions off', { flapAuto: 'start', allowWrites: false }], ['off, mode heard', { flapAuto: 'off' }]]) { const q = await car(set, true); q.c.set({ cond: 10, rpm: 800, speed: 0 }); q.c.mode(1); await sleep(900); assert.strictEqual(q.c.log.length, 0, what + ': not a single request in the background'); assert(!q.app.link); q.h.stop(); }
    ok('started with the car: silent unless chosen');
}

async function road() {
    const h = await next({ demo: 'on' });
    const { Road, BrakeTimer, PullMeter, KINDS } = require(path.join(h.js, 'svc_road.js'));
    // 1 g from 120 km/h, speed 10 times a second, g 50 times: v2 / 2a from 100
    const stop = (hz, lag) => { let r = null; const b = new BrakeTimer((x) => { r = x; }); let t = 0, v = 120; b.feed(t, v, 0); for (let i = 1; i < 2000 && !r; i++) { t = i * 20; const g = i < 20 ? 0 : -1; v = i < 20 ? 120 : Math.max(0, 120 - 9.80665 * 3.6 * (i - 20) * 0.02); if (!(i % hz)) b.feed(t + lag, v, g); else b.feed(t + lag, b.prev.v, g); } return r; };
    for (const hz of [1, 5, 10]) { const r = stop(hz, 0), want = Math.pow(100 / 3.6, 2) / 2 / 9.80665; assert(Math.abs(r.m - want) < 0.6, hz + ': ' + r.m.toFixed(2) + ' for ' + want.toFixed(2)); assert(Math.abs(r.s - 100 / 3.6 / 9.80665) < 0.06); assert.strictEqual(r.peak, 1); }
    // coasting through 100, and a brake let go: no result
    let hits = 0; const b = new BrakeTimer(() => { hits++; }); for (let i = 0, v = 120; v > 0.1; i++) { v = Math.max(0, 120 - i * 0.2); b.feed(i * 100, v, -0.05); } for (let i = 0, v = 20; i < 400; i++) { v = i < 100 ? Math.min(120, 20 + i) : i < 115 ? 120 - (i - 100) * 3 : 75; b.feed(200000 + i * 100, v, i >= 100 && i < 115 ? -0.85 : 0); } assert.strictEqual(hits, 0);
    // a pull with a known power: 200 kW at the crank, 15 % lost, no slope
    let got = null; const p = new PullMeter(() => 1750, (r) => { got = r; }); { let v = 60 / 3.6, t = 0; const k = 3000 / 60; for (let i = 0; i < 150; i++) p.feed(t += 20, { rpm: v * 3.6 * k, speed: v * 3.6, gLong: 0 }); while (v * 3.6 * k < 6500) { const a = (200000 * 0.85 / v - 0.5 * 1.2 * 0.65 * v * v - 0.013 * 1750 * 9.80665) / 1750; v += a * 0.02; p.feed(t += 20, { rpm: v * 3.6 * k, speed: v * 3.6, gLong: a / 9.80665 }); } for (let i = 0; i < 40; i++) p.feed(t += 20, { rpm: 6000, speed: v * 3.6, gLong: -0.05 }); }
    assert(got && Math.abs(got.peakP / 1000 - 200) < 4, 'power ' + (got && got.peakP)); { let q = null; const s = new PullMeter(() => 1750, () => { q = 1; }); for (let i = 0; i < 100; i++) s.feed(i * 20, { rpm: 3000 + i * 5, speed: 60 + i / 10, gLong: 0.3 }); for (let i = 100; i < 140; i++) s.feed(i * 20, { rpm: 3000, speed: 60, gLong: 0 }); assert(!q && s.state === 'short'); }
    ok('braking distance and power of runs that are known');

    /** a car's speed as it is sent, on a change: results come at once, and a signal that was away makes none */
    const real = (road) => {
        const put = [], was = road._put; road._put = (id, v) => put.push(id + ' ' + v.toFixed(2)); road._reset();
        let t = 1e6; const sp = (v) => { t += 100; if (road._lost(t, v)) road._reset(); road.was = { t, v }; road.slope.speed(t, v); road.stand.feed(t, v); road.roll.feed(t, v); road._creep(t); road._done(); }, idle = (ms) => { for (const e = t + ms; t < e; t += 50) { road.stand.idle(t); road.roll.idle(t); road._creep(t); } };
        sp(0); idle(2000); assert.strictEqual(road.stand.state, 'ready'); sp(60); for (let v = 62; v < 130; v += 2) sp(v); assert.deepStrictEqual(put.filter((x) => /^a100/.test(x)), [], 'back at 60 km/h: no launch'); put.length = 0;
        road._reset(); sp(0); idle(2000); for (let v = 2; v <= 102; v += 2) sp(v); assert(put.length === 1 && Math.abs(Number(put[0].slice(5)) - 4.98) < 0.06, 'at 100, not at the end: ' + put); put.length = 0;
        road._reset(); sp(0); idle(2000); sp(3); idle(3000); for (let v = 5; v <= 102; v += 2) sp(v); assert.deepStrictEqual(put, [], 'rolled along first'); road._put = was; road._reset();
    };

    // the page with the demo car's drive, kept results, the reference and a file that is broken
    h.shell.open('eng', 'road'); const r = h.app.svc.road; await h.wait(200); assert(r.on && h.has(/还没有结果/)); assert.deepStrictEqual(h.covered(), []);
    const sim = r.feed; await until(() => { h.draw(); return r.of('a100').last && r.of('b100').last && r.of('power').last; }, 40000, 'results'); assert(Math.abs(r.of('a100').last.v - 4.2) < 0.6, String(r.of('a100').last.v)); assert(r.of('b100').last.v > 34 && r.of('b100').last.v < 42); assert(!fs.existsSync(path.join(h.dataDir, 'road.json')), 'made-up results are not kept'); assert(sim.on);
    h.press(); assert(h.shell.dlg && h.has(/维修前/)); assert.deepStrictEqual(h.covered(), []); h.turn(1); h.press(); assert(r.of('a100').base && !r.of('a100').best, 'a new series'); for (let i = 0; i < 7; i++) { await h.wait(40); assert.deepStrictEqual(h.covered(), [], 'row ' + i); h.turn(1); }
    h.shell.open('eng', 'log'); assert(!r.on && !r.feed.on && !r.timer && !r.feed.timer, 'nothing goes on after');
    const dir = fs.mkdtempSync(path.join(h.dataDir, 'x')), app = (demo) => ({ dataDir: dir, demo: () => demo, log: { info() {}, warn() {} }, onLink: [], settings: { get: () => 1750 }, car: { hold: () => () => {} } });
    const a = new Road(app(false)); a.start(); a._put('a100', 5.1, [[0, 0], [5.1, 100]]); a._put('a100', 5.6, [[0, 0], [5.6, 100]]); const K = KINDS[0], P = KINDS[5]; a._put('power', 200, [[1, 1], [2, 2]], { kg: 1750, k: 40 }); a._put('power', 210, [[1, 1], [2, 2]], { kg: 1750, k: 40 }); a._put('b100', NaN, []); a.setBase(); assert.strictEqual(a.of('a100').base.v, 5.1, 'the best, not the last'); assert(!a.change(K)); a._put('power', 240, [[1, 1], [2, 2]], { kg: 1900, k: 40 }); assert.strictEqual(a.change(P).why, 'kg'); a._put('power', 212, [[1, 1], [2, 2]], { kg: 1750, k: 40 }); assert(a.change(P).same && !a.change(P).why); a._put('power', 230, [[1, 1], [2, 2]], { kg: 1750, k: 60 }); assert.strictEqual(a.change(P).why, 'gear'); a._put('a100', 4.5, [[0, 0], [4.5, 100]], { pct: -3 }); assert(!a.of('a100').best, 'downhill: never the best'); a._put('a100', 4.9, [[0, 0], [4.9, 100]]); assert(!a.change(K).same); a.stop(); a._put('a100', 1, []);
    const b2 = new Road(app(false)); assert.deepStrictEqual(['last', 'best', 'base'].map((k) => b2.of('a100')[k].v), [4.9, 4.9, 5.1]); assert.strictEqual(b2.of('power').best.v, 230); real(b2); assert.strictEqual(b2.of('b100').last, undefined); b2.clear(); assert(!new Road(app(false)).any); fs.writeFileSync(path.join(dir, 'road.json'), '{"a100":{"last":{"v":"x"}},"power":3'); assert(!new Road(app(false)).any); fs.writeFileSync(path.join(dir, 'road.json'), '{"a100":{"last":{"v":"x"}},"power":3}'); assert(!new Road(app(false)).of('a100').last);
    ok('the road test page');

    /* ---------- plausibility ---------- */
    const { say } = require(path.join(h.js, 'svc_plaus.js')), { Sanity, IDS } = require(path.join(h.js, 'dtc_scanner', 'plausibility.js')), S = require(path.join(h.js, 'strings.js'));
    const heard = new Set(), s = new (h.app.svc.plaus.checks.constructor)(), G = [90, 60, 40]; let t = 1e9, v = 0;
    const W = h.app.svc.plaus.checks.constructor, step = (o) => { t += 200; Object.keys(o).forEach((k) => s.feed(k, o[k], t)); s.tick(t); IDS.forEach((id) => heard.add(s.checks[id].reason)); };
    step({}); for (let k = 0; k < 3; k++) for (let i = 0; i < 160; i++) step({ rpm: 50 * G[k], speed: 50, gLong: 0, oil: 90, coolant: 88, outside: 12 });
    for (let i = 0; i < 40; i++) step({ rpm: 50 * 75, speed: 50, gLong: 0.1 }); assert.strictEqual(s.checks.gear.state, 'NO DATA', 'the gearbox not known for long: not judged'); for (let i = 0; i < 20; i++) step({ rpm: 50 * 60, speed: 50, gLong: 0.1 }); s.calm = 6e5; for (let i = 0; i < 40; i++) step({ rpm: 50 * 110, speed: 50, gLong: 0.1 }); assert.strictEqual(s.checks.gear.state, 'NO DATA', 'a low gear never learned'); for (let i = 0; i < 20; i++) step({ rpm: 50 * 60, speed: 50, gLong: 0.1 });
    for (let i = 0; i < 40; i++) step({ rpm: 50 * 75, speed: 50, gLong: 0 }); assert.strictEqual(s.checks.gear.state, 'ODD');
    for (let i = 0; i < 20; i++) { v = 50 + i; step({ rpm: v * (70 - i * 2), speed: v, gLong: 0.5 }); } for (let i = 0; i < 60; i++) step({ rpm: 50 * 60, speed: 50, gLong: 0.5 }); assert.strictEqual(s.checks.gspeed.state, 'ODD');
    for (let i = 0; i < 3200; i++) step({ rpm: 2000, speed: 50, gLong: 0, oil: 50, coolant: 90, outside: 12 }); assert.strictEqual(s.checks.temps.state, 'ODD'); step({ oil: 95 }); step({ coolant: 130 }); step({ outside: 30 }); assert.strictEqual(s.checks.outside.state, 'ODD'); for (let i = 0; i < 400; i++) step({ rpm: 2000, speed: 50, oil: 95, coolant: 92, outside: 30 }); assert.strictEqual(s.checks.late.state, 'LATE'); for (let i = 0; i < 20; i++) step({ rpm: 800, speed: 0, gLong: 0 });
    { const q = new W(); let n = 1e9; const go = (o, k) => { for (let i = 0; i < k; i++) { n += 200; Object.keys(o).forEach((x) => q.feed(x, o[x], n)); q.tick(n); } }; go({ rpm: 0, speed: 50 }, 20); assert.strictEqual(q.checks.late.state, 'NO DATA', 'g was never heard'); q.feed('gLong', 0, n); go({ speed: 50, gLong: 0 }, 60); assert.strictEqual(q.checks.late.state, 'OK', 'electric driving is not late'); q.feed('outside', 12, n); go({}, 300); q.feed('outside', 30, n + 100); go({}, 2); assert.strictEqual(q.checks.outside.state, 'ODD', 'a jump after a minute without a change'); q.warmMs = 7e5; q.feed('coolant', 20, n); q.feed('oil', 20, n); go({}, 2); assert.strictEqual(q.warmMs, 0, 'cold again'); assert(Math.abs(q.events[0].t - Date.now()) < 5000, 'a time of day'); }
    assert(heard.size > 30); S.lang = 'zh'; heard.forEach((x) => { const q = say(x); assert(!/[a-z]{3,}/.test(q.replace(/km\/h/g, '')) && !/\{\d\}|undefined/.test(q), x + ' -> ' + q); }); S.lang = 'en'; heard.forEach((x) => assert(!/\{\d\}|undefined|[\u4e00-\u9fff]/.test(say(x)), say(x))); S.lang = 'zh';
    h.shell.open('faults', 'plaus'); const pl = h.app.svc.plaus; assert(pl.on); await h.wait(1500); for (let i = 0; i < 5; i++) { assert.deepStrictEqual(h.covered(), [], 'check ' + i); h.turn(1); await h.wait(30); } pl.cur.events.push({ t: Date.now(), id: 'gear', state: 'ODD', reason: '75.0 rpm per km/h is on no gear for 4 s: a slipping' }); await h.wait(60); assert(h.has(/对不上任何挡位，已持续 4 秒/)); h.press(); h.turn(1); h.press(); assert.strictEqual(pl.checks.events.length, 0); h.shell.open('faults', 'mem'); assert(!pl.on && !pl.timer && !pl.feed.on); assert(!fs.existsSync(path.join(h.dataDir, 'plausibility.json')));
    assert.deepStrictEqual(h.logs.filter((l) => /^error/.test(l)), []); h.stop();
    ok('plausibility: every reason in words, and the page');
}

(async () => { await Promise.all([road(), follow(), refused(), unseen(), late(), gaps()]); console.log('test_ista_drive: ' + n + ' groups passed'); process.exit(0); })().catch((e) => { console.error(e); process.exit(1); });
