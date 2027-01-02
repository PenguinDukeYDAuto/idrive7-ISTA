'use strict';
/** apps/yd_ista, the core: texts and glyphs, what may be written to the car and when, the link's queue, the way through the pages. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const harness = require('./ista_harness');

process.setMaxListeners(40);          // (each start of the app adds its exit handler)
// the parts run side by side (most of the time is waiting); a start loads the modules anew, so one start after the other
let starting = Promise.resolve();
const start = (o) => { const p = starting.then(() => harness.start(o)); starting = p.catch(() => {}); return p; };

const DIR = path.join(__dirname, '..', '..', 'apps', 'yd_ista');
const FILES = fs.readdirSync(DIR).filter((f) => f.endsWith('.js'));
let n = 0;
const ok = (name) => { n++; console.log('ok   ' + name); };

function texts() {
    const glyphs = require('../localization/fonts/diagnostic-zh-CN.json').sizes[0].glyphs, bad = {};
    FILES.forEach((f) => {
        const s = fs.readFileSync(path.join(DIR, f), 'utf8').replace(/\/\*[^]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        for (const c of s) if (/[\u3000-\u9fff\uff00-\uffef]/.test(c) && !glyphs[c.codePointAt(0)]) (bad[f] = bad[f] || new Set()).add(c);
    });
    assert.deepStrictEqual(Object.keys(bad).map((f) => f + ': ' + Array.from(bad[f]).join('')), []);
    ok('every Chinese character has a glyph in the packaged atlas');
}
function node8() {
    const bad = [];
    FILES.forEach((f) => {
        const s = fs.readFileSync(path.join(DIR, f), 'utf8').replace(/\/\*[^]*?\*\//g, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''").replace(/\/\/.*$/gm, '');
        [[/\?\.[a-zA-Z_([]/, '?.'], [/\?\?/, '??'], [/catch\s*\{/, 'catch {'], [/\.flat(Map)?\(/, 'flat'], [/fromEntries/, 'fromEntries'], [/matchAll/, 'matchAll'], [/\.finally\(/, 'finally()'], [/\\p\{/, '\\p{'], [/recursive:/, 'mkdir recursive'], [/replaceAll/, 'replaceAll'], [/\.at\(-/, 'at(-1)'], [/for await/, 'for await'], [/\(\?<[=!a-z]/, 'lookbehind / named group'], [/\d_\d{3}/, '1_000'], [/\.trim(Start|End)\(/, 'trimStart']]
            .forEach((r) => { if (r[0].test(s)) bad.push(f + ' uses ' + r[1]); });
    });
    assert.deepStrictEqual(bad, []);
    ok('nothing newer than the car\'s Node 8');
}
function oneLink() {
    const bad = FILES.filter((f) => f !== 'link.js' && /require\('\.\/kit\/(diag|readonly-diag)'\)/.test(fs.readFileSync(path.join(DIR, f), 'utf8')) && /new (Diag|ReadOnlyDiag)\b|sendTasuRequest/.test(fs.readFileSync(path.join(DIR, f), 'utf8')));
    assert.deepStrictEqual(bad, []);
    ok('only link.js opens the diagnostic link');
}

/** a head unit whose diagnostic calls are only noted; car: { signal field: value } can be pushed; verdict(call) = what the transport says, up(bool) = the link comes and goes */
function carSignals() {
    const calls = [], subs = {}, avail = [];
    let frame = null;
    const reply = (q) => { const u = s.answer && s.answer(q.targetAddress, q.serviceID, Array.from(q.udsData)); if (u) setImmediate(() => frame({ errorCode: 'NO_ERROR', udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, q.targetAddress === 0xDF ? 0x12 : q.targetAddress, 0, 0].concat(u)) })); };
    const s = {
        calls, holds: [], frames: 0, there: true, hasNative: () => true, holdPolls(fn) { s.holds.push(fn); },
        watch: (iface, inst, h) => { Object.keys(h).forEach((f) => { (subs[f] = subs[f] || []).push(h[f]); }); return Promise.resolve({ iface, available: true, proxy: {}, error: null, shutdown: () => Promise.resolve() }); },
        push: (f, v) => (subs[f] || []).forEach((fn) => fn(v)),
        proxy: () => Promise.resolve({}), on: (p, name, fn) => { frame = fn; s.frames++; return Promise.resolve(); }, onAvailable: (p, fn) => { avail.push(fn); fn(s.there); return Promise.resolve(); },
        up: (on) => { s.there = on; avail.forEach((fn) => fn(on)); },
        call: (p, m, q) => {
            const c = [q.targetAddress, q.serviceID].concat(Array.from(q.udsData)), no = s.verdict && s.verdict(c);
            calls.push(c); if (!no) reply(q);
            return Promise.resolve(no || 'NO_ERROR');
        }, set: () => Promise.reject(new Error('no')),
    };
    return s;
}
const ready = (s) => {
    s.push('vehicleConditionNoCrc', { statusConditionVehicle: 7 }); s.push('statusCarSpeed2', { speedVehicleCentreOfGravity: 0 });
    s.push('statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 0 }); s.push('DataPowerTrain2', { statusGearSelectionDrive: 3 });
};

async function writes() {
    const s = carSignals();
    s.answer = (a, sid, d) => (sid === 0x22 && d[0] === 0xF1 && d[1] === 0x50 ? [0x62, 0xF1, 0x50, 0x0F, 0x26, 0xE8] : sid === 0x2E ? [0x6E, d[0], d[1]] : sid === 0x2F ? [0x6F, d[0], d[1], d[2]] : [0x7F, sid, 0x31]);
    const h = await start({ demo: 'off', signals: s, settings: { allowWrites: true } });
    await h.wait(2600);
    const { app } = h, L = app.link, need = ['ign', 'engine', 'still', 'park'], may = () => app.car.may(need);
    assert.strictEqual(L.demo, false);
    assert.strictEqual(app.demo(), false);
    // nothing known: nothing goes
    assert.strictEqual(may(), false);
    app.car.checks(need).slice(2).forEach((c) => assert.strictEqual(c.ok, null));
    ready(s);
    assert.strictEqual(may(), true);
    const wrote = () => s.calls.filter((c) => [0x22, 0x19, 0x01, 0x06, 0x09].indexOf(c[1]) < 0);
    assert.deepStrictEqual(wrote(), [], 'opening the app writes nothing');
    ok('a real car: read only on opening, unknown conditions block');

    const one = async (f, v, back) => { s.push(f, v); const r = await L.write('cbsReset', 0x60, [3], may); assert.strictEqual(r.why, 'blocked', f); s.push(f, back); };
    await one('statusCarSpeed2', { speedVehicleCentreOfGravity: 640 }, { speedVehicleCentreOfGravity: 0 });
    await one('DataPowerTrain2', { statusGearSelectionDrive: 5 }, { statusGearSelectionDrive: 3 });
    await one('vehicleConditionNoCrc', { statusConditionVehicle: 5 }, { statusConditionVehicle: 7 });
    s.push('vehicleConditionNoCrc', { statusConditionVehicle: 10 });
    await one('statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 3200 }, { actualValueRPMEngineCrankshaft: 0 });
    h.set('allowWrites', false); assert.strictEqual((await L.write('cbsReset', 0x60, [3], may)).why, 'blocked'); h.set('allowWrites', true);
    h.panic(true); assert.strictEqual((await L.write('cbsReset', 0x60, [3], () => true)).why, 'blocked');
    assert.deepStrictEqual(wrote(), []);
    assert.strictEqual((await L.write('flapEnd', 0x12, [])).ok, true, 'Stop all still lets a hand-back through');
    h.panic(false);
    assert.deepStrictEqual(wrote(), [[0x12, 0x2F, 0x60, 0xFD, 0x00]]);
    ok('each condition alone blocks a write, so do Stop all and the setting; a hand-back always goes');

    s.push('statusCarSpeed2', { speedVehicleCentreOfGravity: 0 });
    // the guard is asked when the request's turn comes, not when it is queued
    const slow = L.read(0x12, 0x4807, 300), late = L.write('cbsReset', 0x60, [3], may);
    s.push('statusCarSpeed2', { speedVehicleCentreOfGravity: 6400 });
    await slow; assert.strictEqual((await late).why, 'blocked');
    s.push('statusCarSpeed2', { speedVehicleCentreOfGravity: 0 });
    assert.strictEqual((await L.write('cbsReset', 0x60, [3], may)).ok, true);
    assert.deepStrictEqual(wrote().pop(), [0x60, 0x2E, 0x10, 0x01, 0x01, 0x03, 0x64, 0x1F, 0x80, 0x00, 0x0F, 0xFF, 0x0F, 0x3F, 0xFF, 0x00]);
    ok('conditions are looked at again right before sending; the reset goes byte for byte');

    const no = async (...a) => { let e = null; try { await L.write(...a); } catch (x) { e = x; } assert(e, 'refused: ' + a.slice(0, 3)); };
    await no('cbsReset', 0x60, [1], may); await no('cbsReset', 0x12, [3], may); await no('cbsReset', 0x60, [3]); await no('flapOpen', 0x18, [], may);
    await no('lamp', 0x40, [5, 200], may); await no('lamp', 0x40, [300, 5], may); await no('session', 0x12, [2], may); await no('reset', 0x12, [], may);
    assert.throws(() => L._check(0x2E, [0x10, 0x01])); assert.throws(() => L._check(0x19, [0x05])); assert.throws(() => L._check(0x31, [1]));
    ok('anything not on the list is refused');

    // the old values are not trusted for ever
    app.car.v.speed.t -= 60000; assert.strictEqual(may(), false); ready(s);
    const before = wrote().length;
    h.show(false); await h.wait(300);
    assert.strictEqual(h.shell.live, false);
    assert.strictEqual(wrote().length, before);
    h.stop();
    assert.strictEqual((await L.write('cbsReset', 0x60, [3], () => true)).why, 'link');
    assert.strictEqual((await L.write('flapEnd', 0x12, [])).ok, true, 'a closed link still gives back');
    ok('stale speed blocks; a closed link takes hand-backs only');
}

const answers = (a, sid, d) => (sid === 0x22 && d[0] === 0xF1 && d[1] === 0x50 ? [0x62, 0xF1, 0x50, 0x0F, 0x26, 0xE8] : sid === 0x2E ? [0x6E, d[0], d[1]] : sid === 0x2F ? [0x6F, d[0], d[1], d[2]] : sid === 0x10 ? [0x50, d[0]] : [0x7F, sid, 0x31]);
const BUSY = 'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED';
const until = async (h, fn, ms, what) => { const end = Date.now() + ms; while (!fn()) { assert(Date.now() < end, 'in time: ' + what); await h.wait(50); } };

/** what goes out late, or has to come back: the transport busy, a read in the way, the link away, the app ended */
async function lateWrites() {
    const s = carSignals(), h = await start({ demo: 'off', signals: s, settings: { allowWrites: true } });
    s.answer = answers; await h.wait(2600); ready(s);
    const { app } = h, L = app.link, may = () => app.car.may(['ign', 'engine', 'still', 'park']), of = (sid) => s.calls.filter((c) => c[1] === sid).length;
    // the transport was busy at the first try: the guard and Stop all are asked again before the second
    for (const change of [() => s.push('statusCarSpeed2', { speedVehicleCentreOfGravity: 640 }), () => h.panic(true), () => h.set('allowWrites', false)]) {
        s.calls.length = 0; s.verdict = (c) => { if (c[1] !== 0x2E || s.calls.some((x) => x[1] === 0x2E)) return null; setTimeout(change, 30); return BUSY; };
        assert.strictEqual((await L.write('cbsReset', 0x60, [3], may)).why, 'blocked', String(change)); assert.strictEqual(of(0x2E), 1, 'sent once, turned away, not sent again');
        h.panic(false); h.set('allowWrites', true); ready(s);
    }
    s.calls.length = 0; s.verdict = (c) => (c[1] === 0x2E && !s.calls.some((x) => x[1] === 0x2E) ? BUSY : null);
    assert.strictEqual((await L.write('cbsReset', 0x60, [3], may)).ok, true, 'with the conditions still there the second try goes'); assert.strictEqual(of(0x2E), 2); s.verdict = null;
    ok('a write turned away by a busy transport passes its guard again');

    // a hand-back does not wait for a call to all units, or a unit that stays silent
    s.answer = (a, sid, d) => (sid === 0x2F ? answers(a, sid, d) : null); s.calls.length = 0;
    const slow = L.functional(0x19, [0x02, 0x0C], { idleMs: 4000 }), behind = L.read(0x12, 0x4807, 3000); await h.wait(60);
    let t = Date.now(); assert.strictEqual((await L.write('flapEnd', 0x12, [])).ok, true); assert(Date.now() - t < 300, 'at once: ' + (Date.now() - t)); assert.strictEqual(await slow, undefined, 'the call to all was given up'); assert.deepStrictEqual(s.calls.map((c) => c[1]).slice(0, 2), [0x19, 0x2F]);
    t = Date.now(); await h.wait(60); assert.strictEqual((await L.write('flapEnd', 0x12, [])).ok, true); assert(Date.now() - t < 400); await behind;
    // refused, rejected or without a link it is tried again, not for ever
    let k = 0; s.calls.length = 0; s.verdict = (c) => (c[1] === 0x10 && !k++ ? 'APP_REQUEST_REJECTED' : null); s.answer = answers;
    assert.strictEqual((await L.giveBack('sessionEnd', 0x12, [], 5000)).ok, true); assert.strictEqual(of(0x10), 2); s.verdict = null;
    s.calls.length = 0; s.up(false); const back = L.giveBack('flapEnd', 0x12, [], 5000); await h.wait(700); assert.strictEqual(of(0x2F), 0); s.up(true); assert.strictEqual((await back).ok, true, 'sent once the link is there again');
    s.up(false); t = Date.now(); assert.strictEqual((await L.giveBack('sessionEnd', 0x12, [], 600)).why, 'link'); assert(Date.now() - t < 1200); s.up(true);
    let e = null; try { await L.giveBack('cbsReset', 0x60, [3], 100); } catch (x) { e = x; } assert(e, 'only what ends something');
    ok('hand-backs go first, and again until they are taken');

    // a unit that was silent is tried again by itself; one at rest is left alone
    L.misses[0x18] = 5; L.missedAt[0x18] = Date.now(); assert(L.silent(0x18)); L.missedAt[0x18] -= 8100; assert(!L.silent(0x18), 'one try every few seconds');
    L.rest(0x29, 400); s.calls.length = 0; assert.strictEqual(await L.read(0x29, 0xF190), undefined); assert(L.silent(0x29) && !s.calls.length); assert((await L.ask(0x29, 0x22, [0xF1, 0x90], { urgent: true })).uds, 'one that was asked for goes'); await h.wait(400); assert(!L.silent(0x29));

    // the platform ends the app: what is held is given back within its 200 ms, and nothing new goes out
    s.answer = (a, sid, d) => (a === 0x13 ? null : sid === 0x22 && d[0] === 0x62 ? [0x62, 0x62, 0xFD, 3, 0xE8] : answers(a, sid, d)); h.shell.open('service', 'act'); await h.wait(700);
    const act = app.svc.act; for (let i = 0; i < 100 && (act.probing || !act.found.mirDim); i++) await h.wait(100);
    ready(s); const run = act.start(act.items[0]); await h.wait(200); assert(act.active && act.run.phase === 'active'); s.calls.length = 0; h.shutdown(); await new Promise((r) => setTimeout(r, 150));
    assert(s.calls.some((c) => c[1] === 0x2F && c[4] === 0), 'the flap'); await run; assert.strictEqual((await L.write('cbsReset', 0x60, [3], () => true)).why, 'blocked');
    h.stop();
    ok('the app ended: the flap is given back in time');
}

/** the car's own signals: P from two sources, a speed sent on a change only, a hybrid's engine, polls that wait, the ignition coming on */
async function carState() {
    const s = carSignals(); s.loadConfig = () => ({ fields: { statusCarSpeed2: { getter: null } } });
    const h = await start({ demo: 'off', signals: s, settings: { allowWrites: true } }), C = h.app.car, st = () => C.get('stage'), box = (n) => s.push('statusGearboxDrive', { statusActualStageDrive: n }), sel = (n) => s.push('DataPowerTrain2', { statusGearSelectionDrive: n });
    s.answer = answers; await h.wait(2300);
    sel('INITIALISIERUNG'); box('R'); assert.strictEqual(C.selector, false); box(1); assert.strictEqual(st(), 'P'); sel(4); assert.strictEqual(st(), 'P', 'N or P takes no P away'); sel('INITIALISIERUNG'); assert.strictEqual(st(), 'P');
    sel(6); assert.strictEqual(st(), 'D', 'where they differ it is not P'); sel(3); assert.strictEqual(st(), 'P'); box('SIGNAL_UNBEFUELLT'); assert.strictEqual(st(), 'P'); sel(4); assert.strictEqual(st(), null, 'neither knows'); assert(C.selector);
    box(1); sel(5); assert.strictEqual(st(), 'D'); sel(3);
    // no getter: the last 0 stands, with the ignition state or P behind it; any other speed gets old
    s.push('vehicleConditionNoCrc', { statusConditionVehicle: 10 }); s.push('statusCarSpeed2', { speedVehicleCentreOfGravity: 0 }); C.v.speed.t -= 60000; assert.strictEqual(C.still, true); sel(4); box(4); assert.strictEqual(C.still, null); s.push('vehicleConditionNoCrc', { statusConditionVehicle: 7 }); assert.strictEqual(C.still, true);
    s.push('statusCarSpeed2', { speedVehicleCentreOfGravity: 8 }); C.v.speed.t -= 60000; assert.strictEqual(C.still, null); s.push('statusCarSpeed2', { speedVehicleCentreOfGravity: 65535 }); assert.strictEqual(C.still, null);
    C.rereads = true; s.push('statusCarSpeed2', { speedVehicleCentreOfGravity: 0 }); C.v.speed.t -= 60000; assert.strictEqual(C.still, null, 'one that is asked every 2 s and says nothing is not known');
    s.push('vehicleConditionNoCrc', { statusConditionVehicle: 10 }); s.push('statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 640 }); assert.strictEqual(C.engineOff, true, '160 rpm is the rest of a run-down'); s.push('statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 2000 }); assert.strictEqual(C.engineOff, false);
    ok('selector, standstill and engine from what the car sends');

    // the ignition comes on: the units are asked again, although they had answered before
    await until(h, () => h.app.units.tried && !h.app.units.busy, 8000, 'units'); const all = () => s.calls.filter((c) => c[0] === 0xDF && c[1] === 0x22).length;
    s.push('vehicleConditionNoCrc', { statusConditionVehicle: 5 }); const n = all(); s.push('vehicleConditionNoCrc', { statusConditionVehicle: 7 }); assert(h.app.waking); await until(h, () => all() > n && !h.app.units.busy, 9000, 'asked again'); assert(!h.app.waking);
    // the re-reads of signals wait: hidden, or the car left (the head unit off)
    const held = () => s.holds.some((fn) => fn()), real = Date.now; assert(!held());
    h.show(false); assert(held(), 'hidden'); h.show(true); assert(!held());
    try { s.push('vehicleConditionNoCrc', { statusConditionVehicle: 2 }); Date.now = () => real() + 61000; assert(s.holds[0](), 'the car is left'); Date.now = real; s.push('vehicleConditionNoCrc', { statusConditionVehicle: 7 }); assert(!held()); s.push('vehicleConditionNoCrc', { statusConditionVehicle: 5 }); s.push('powerStateDetailed', 9); Date.now = () => real() + 61000; assert(s.holds[0](), 'the head unit is off'); } finally { Date.now = real; }
    h.stop();
    // demo data on the real car: no link of its own there, but the same rest for the signals, and one transport however often it is switched
    const s2 = carSignals(), d = await start({ demo: 'on', signals: s2 }); s2.answer = answers; await d.wait(1800); assert(d.app.demo() && s2.holds.length === 1 && s2.holds[0](), 'nothing is re-read behind the demo car');
    for (let i = 0; i < 3; i++) { d.set('demo', 'off'); await d.wait(80); d.set('demo', 'on'); await d.wait(80); } assert.strictEqual(s2.frames, 1); assert.strictEqual(s2.holds.length, 2);
    d.stop();
    ok('signals are not re-read while nobody is there, hidden, or behind the demo car; the transport is set up once');
}

/** the transport taken by another app when this one opens */
async function busyStart() {
    const s = carSignals(), h = await start({ demo: 'off', signals: s }); s.answer = answers; let free = false; s.verdict = () => (free ? null : 'APP_REQUEST_REJECTED');
    await h.wait(2600); const { app } = h; assert(!app.units.tried && !app.units.busy); assert(h.has(/^控制单元未识别$/) && !h.has(/^在线/), 'not called online');
    h.shell.open('service', 'cbs'); await h.wait(100); assert(h.has(/控制单元未识别/) && !h.has(/^正在读取$/)); h.shell.open('eng', 'mix'); assert(h.has(/自动重试/) && !h.has(/正在识别/)); h.shell.open('tree', 'all'); assert(h.has(/自动重试/) && !h.has(/没有控制单元应答/));
    free = true; await until(h, () => app.units.tried, 12000, 'asked again by itself'); assert(app.units.get(0x12)); h.stop();
    // busy for some seconds, as after a call to all units of another app: waited for
    const s2 = carSignals(), b = await start({ demo: 'off', signals: s2 }), till = Date.now() + 5000; s2.answer = answers; s2.verdict = () => (Date.now() < till ? BUSY : null);
    await until(b, () => b.app.units.tried, 9500, 'the first question goes through'); assert(b.logs.every((l) => !/unit scan:/.test(l))); b.stop();
    ok('a busy transport at the start: waited for, asked again, and said so');
}

function names() {
    const { Units } = require('../../apps/yd_ista/units'), index = {}, name = (a, type) => { index[(a + 256).toString(16).slice(1).toUpperCase() + ' X'] = type; return new Units({ index })._make(a, 'X', 'ok'); };
    [[0x3D, 'HUD_01', 'HUD'], [0x0F, 'GSD_F90', 'GSD'], [0x2A, 'EMF_10', 'EMF'], [0x20, 'RDC_03', 'RDC'], [0x02, 'SZL_01', 'SZL'], [0x02, 'BATT48', 'BATT48'], [0x63, 'HU_MGU', 'HU'], [0x18, 'GSZFBCE', 'EGS'], [0x12, 'S55', 'DME'], [0x6D, 'FAS_G11', 'FAS'], [0x6E, 'BFS_G11', 'BFS'], [0x12, 'D83BX7C0', 'DDE'], [0x13, 'DME8FF_L', 'DME2'], [0x10, 'BCP_SP21', 'ZGW'], [0x1A, 'RLM_1R', 'RLM'], [0x20, 'SRR40_VR', 'SRR']]
        .forEach((q) => assert.strictEqual(name(q[0], q[1]).abbr, q[2], q[1]));
    ok('a unit is called by its type; the address only names one of a kind that belongs there');
}

/** the hint bar and the knob say and do the same */
async function hints() {
    const h = await start({ demo: 'on' }), sh = h.shell, bar = () => h.texts().filter((q) => q.y > 690 && q.size === 28).map((q) => q.s); await until(h, () => h.app.units.list.length && !h.app.units.busy, 8000, 'units');
    sh.dialog({ title: 'x', buttons: [{ label: 'AAA' }, { label: 'BBB', primary: true }] }); assert.deepStrictEqual(bar().slice(0, 6), ['旋钮', '选择', '按下', 'AAA', 'BACK', '退出']); h.turn(1); assert(bar().indexOf('BBB') > 0 && bar().indexOf('左右') < 0); sh.closeDialog();
    sh.dialog({ title: 'x', busy: () => true, buttons: [] }); assert.deepStrictEqual(bar().slice(0, 2), ['BACK', '退出']); sh.closeDialog();
    sh.open('tree', 'bus'); h.turn(9); assert(bar().indexOf('重新识别') > 0); h.turn(-9); assert(bar().indexOf('进入') > 0);
    // a unit from the list of all: left leads back there
    sh.open('tree', 'all'); h.press(); assert.strictEqual(sh.page.id, 'unit'); assert(bar().indexOf('左推') > 0); h.tilt('E'); assert.strictEqual(sh.page.id, 'unit'); h.tilt('W'); h.tilt('W'); assert.deepStrictEqual([sh.page.id, sh.sub], ['tree', 'all']);
    h.stop();
    const n = await start({ demo: 'off' }); await n.wait(200); n.shell.open('tree', 'all'); assert(n.has(/尚未建立诊断连接/) && !n.has(/没有控制单元应答/) && !n.texts().some((q) => q.y > 690 && q.s === '按下')); n.press(); assert(n.has(/诊断连接不可用/), 'the press says why nothing happens'); n.stop();
    const s = carSignals(), e = await start({ demo: 'off', signals: s }); await until(e, () => e.app.units.tried && !e.app.units.busy, 12000, 'nobody answers'); e.shell.open('tree', 'all'); assert(e.has(/没有控制单元应答/) && e.has(/^重新识别$/)); s.calls.length = 0; e.press(); await e.wait(100); assert.strictEqual(s.calls.length, 1, 'the knob asks again'); e.stop();
    ok('hints name what the knob does, in dialogs and on empty pages too');
}

/** the bus picture: every wire runs from box to box, nothing lies on it and no two meet */
async function wires() {
    const { C } = require('../../apps/yd_ista/theme'), h = await start({ demo: 'on' });
    await until(h, () => h.app.units.list.length && !h.app.units.busy, 8000, 'units');
    const bus = [C.flexray, C.ptcan, C.kcan, C.eth], over = (a, b, m) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > m && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > m;
    const near = (a, b) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
    for (const lang of ['zh', 'en']) for (const sel of [0, 1, 2, 3, 4]) {
        h.set('uiLang', lang); h.shell.open('tree', 'bus'); h.turn(-9); h.turn(sel);
        const all = h.painted().filter((q) => q.y > 183 && q.y < 660), wire = all.filter((q) => q.what === 'fill' && bus.indexOf(q.c) >= 0 && Math.min(q.w, q.h) <= 4), tag = lang + ' ' + sel + ': ';
        const boxes = all.filter((q) => q.what === 'fill' && q.c === C.boxGreen);
        assert.strictEqual(boxes.length, 6, tag + 'gateway, head unit and four units');
        // a wire's pieces hang together; its two ends each touch a box
        const nets = []; wire.forEach((w) => { const last = nets[nets.length - 1]; if (last && last[0].c === w.c && near(last[last.length - 1], w)) last.push(w); else nets.push([w]); });
        assert.strictEqual(nets.length, 5, tag + 'five wires');
        nets.forEach((net, i) => {
            assert.strictEqual(boxes.filter((b) => net.some((w) => near(w, b))).length, 2, tag + 'wire ' + i + ' joins two boxes');
            net.forEach((w) => {
                assert([w.x, w.y, w.w, w.h].every(Number.isInteger), tag + 'wire ' + i + ' on whole pixels');
                assert(!boxes.some((b) => over(w, b, 0)), tag + 'wire ' + i + ' ends at the box');
                // on it only a name, on its own patch of the page's colour
                all.slice(all.indexOf(w) + 1).forEach((q, j, later) => { if (over(w, q, 0) && (q.what === 'text' || q.c === C.page)) { const patch = q.c === C.page ? q : later.slice(0, j).find((b) => b.c === C.page && over(w, b, 0) && b.x <= q.x && b.x + b.w >= q.x + q.w), text = q.what === 'text' ? q : later[j + 1]; assert(patch && text && text.what === 'text' && text.x >= patch.x && text.x + text.w <= patch.x + patch.w, tag + 'hides wire ' + i + ': ' + JSON.stringify(q)); } });
                all.slice(all.indexOf(w) + 1).forEach((q) => { if (q.what === 'fill' && q.c !== C.page && q.c !== C.teal && net.indexOf(q) < 0) assert(!over(w, q, 0), tag + 'on wire ' + i + ': ' + JSON.stringify(q)); });
                nets.forEach((other, k) => { if (k !== i) assert(!other.some((o) => near(w, o)), tag + 'wires ' + i + ' and ' + k + ' meet'); });
            });
            // straight down the middle of its unit
            const down = net[net.length - 1], u = boxes.find((b) => b.w > 400 && near(down, b));
            if (u) assert.strictEqual(down.x + down.w / 2, u.x + u.w / 2, tag + 'wire ' + i + ' in the middle');
        });
    }
    h.stop();
    ok('the bus picture: wires from box to box, none covered, none crossing');
}

async function demoSwitch() {
    const s = carSignals(), h = await start({ demo: 'auto', signals: s });
    await h.wait(2200);
    assert.strictEqual(h.app.demo(), false, 'no made-up data by itself in a car');
    h.set('demo', 'on'); await h.wait(60); h.set('demo', 'off'); await h.wait(2500);
    assert.strictEqual(h.app.demo(), false);
    assert.strictEqual(h.app.units.vin, null);
    assert(h.app.units.list.length <= 1, 'the demo car\'s units are not taken over');
    h.stop();
    ok('demo data never by itself, and none left after switching it off');
}

async function pages() {
    const h = await start({ demo: 'on' });
    await h.wait(4500);
    assert(h.app.units.list.length >= 8);
    assert(h.has(/^WBS0+$/));
    const all = [], tabs = [];           // (a page under another one is not on the way of the knob)
    h.shell.pages.forEach((p) => { if (p.tab) p.page.subs().forEach((x) => { all.push([p.id, x.id]); if (!x.under) tabs.push(x); }); });
    for (const lang of ['zh', 'en']) {
        h.set('uiLang', lang);
        for (const [id, sub] of all) {
            h.shell.open(id, sub); await h.wait(250);
            assert.deepStrictEqual(h.overflow().map((q) => q.s), [], lang + ' ' + id + '/' + sub);
            assert.deepStrictEqual(h.covered(), [], lang + ' ' + id + '/' + sub + ': something drawn over a text');
            assert(!h.texts().some((q) => /undefined|NaN|\[object|^[a-z]+\.[a-zA-Z]+$/.test(q.s)), lang + ' ' + id + '/' + sub + ': ' + JSON.stringify(h.texts().filter((q) => /undefined|NaN|\[object|^[a-z]+\.[a-zA-Z]+$/.test(q.s)).map((q) => q.s)));
            assert(!h.shell.page.failed, id + '/' + sub);
        }
    }
    h.set('uiLang', 'zh');
    ok(all.length + ' pages draw in both languages inside the screen');

    h.shell.open('tree', 'bus');
    // right through every page with the knob pushed right, and back
    let seen = 1; for (let i = 0; i < 60; i++) { const was = h.shell.page.id + '/' + h.shell.sub; h.tilt('E'); if (h.shell.page.id + '/' + h.shell.sub === was) break; seen++; }
    assert.strictEqual(seen, tabs.length);
    for (let i = 0; i < 60; i++) h.tilt('W');
    assert.strictEqual(h.shell.page.id + '/' + h.shell.sub, 'tree/bus');
    h.tilt('N'); assert.strictEqual(h.shell.focus, 'tabs'); h.turn(2); h.press(); assert.strictEqual(h.shell.page.id, h.shell.tabs[2].id);
    h.shell.open('tree', 'bus'); h.turn(-9); h.press(); assert.strictEqual(h.shell.page.id, 'dme');
    // a knob counter that starts anew moves nothing
    h.shell.controller({ frontRotaryEncoderOperation: 5, frontRotaryEncoderPushButton: 0, frontRotaryEncoderDeflection: 0 });
    h.tap(100, 100); assert.strictEqual(h.shell.page.id, 'tree');
    // the first word after the app came up: a push counts, a press (perhaps the one that opened it) does not
    const first = (k, pb, df) => { h.show(false); h.show(true); h.shell.focus = 'body'; h.shell.controller({ frontRotaryEncoderOperation: k, frontRotaryEncoderPushButton: pb, frontRotaryEncoderDeflection: df }); };
    first(900, 0, 1); assert.strictEqual(h.shell.focus, 'tabs');
    first(40, 1, 0); assert(h.shell.page.id === 'tree' && !h.shell.dlg && h.shell.focus === 'body');
    ok('every page is reached with the knob alone and with touch');
    assert.deepStrictEqual(h.logs.filter((l) => /^error/.test(l)), []);
    h.stop();
}

(async () => { texts(); node8(); oneLink(); names(); await Promise.all([writes(), lateWrites(), carState(), busyStart(), hints(), wires(), demoSwitch(), pages()]); console.log('ista: ' + n + ' ok'); process.exit(0); })()
    .catch((e) => { console.error(e); process.exit(1); });
