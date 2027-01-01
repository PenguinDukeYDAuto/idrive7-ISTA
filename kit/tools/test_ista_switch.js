'use strict';
/**
 * The two switches of apps/yd_ista that last: the exhaust flap held open or shut, and xDrive off / on. Which bytes go out, what
 * keeps them from going, that the flap is always given back, and that a switched xDrive is only called so when the transfer
 * case says it. Against the stand-in car.
 *   node kit/tools/test_ista_switch.js
 */
const assert = require('assert');
const path = require('path');
const { start } = require('./ista_harness');
const { standIn } = require('./ista_car');

process.setMaxListeners(40);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms, what) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(10)) if (fn()) return; throw new Error('never: ' + what); };
const OPEN = '12: 2F 60 FD 03 03 E8', CLOSE = '12: 2F 60 FD 03 23 28', END = '12: 2F 60 FD 00', OFF = '29: 2E DB E1 00', ON = '29: 2E DB E1 01', VIP = '39: 2E DB 2F 00';
let n = 0;
const ok = (what) => { n++; if (process.env.VERBOSE) console.log('ok  ' + what); };
let starting = Promise.resolve();

/** the app with a car; units: { addr: index or null (not there) } changes who answers */
async function car(units) {
    const c = standIn(), p = starting.then(() => start({ demo: 'off', signals: c.signals, settings: { allowWrites: true } }));
    starting = p.catch(() => {});
    const h = await p, parts = require(path.join(h.js, 'parts.js')).demo, { DemoCar } = require(path.join(h.js, 'democar.js')), { TIME } = require(path.join(h.js, 'svc_flaphold.js'));
    class Car extends DemoCar { get units() { const m = super.units; Object.keys(units || {}).forEach((a) => { if (units[a] === null) m.delete(Number(a)); else m.set(Number(a), units[a]); }); return m; } }
    c.modules = { DemoCar: Car, parts };
    Object.assign(TIME, { again: 300, retry: 60, tick: 20, start: 50, away: 400, dark: 300, twin: 300, up: 0 }); require(path.join(h.js, 'flapunits.js')).TIME.ask = 120;
    c.good();
    await until(() => h.app.units.tried && !h.app.units.busy, 9000, 'units');
    await until(() => { if (!h.app.svc.act.found.flap || !h.app.svc.act.found.lamp) h.app.svc.act.probe(); return h.app.svc.act.found.lamp; }, 3000, 'flap known');
    c.clear();
    return { h, c, app: h.app, hold: h.app.svc.hold, x: h.app.svc.xdrive, act: h.app.svc.act };
}

async function flap() {
    const { h, c, app, hold, act } = await car();
    // (after the ignition came on the units are asked again first)
    const awake = () => until(() => !app.waking && app.units.tried && !app.units.busy, 12000, 'units again');
    const idle = () => until(() => !hold.active, 2000, 'given back'), last = () => c.writes().slice(-1)[0];
    /* never without its conditions */
    const never = async (mode, what) => { c.clear(); const r = await hold.start(mode); assert(!r.ok, what); assert.deepStrictEqual(c.writes(), [], what); assert.strictEqual(hold.mode, null, what); c.good(); await awake(); };
    c.set({ cond: 5 }); await never('open', 'ignition off'); c.set({ cond: null }); await never('open', 'ignition unknown');
    h.set('allowWrites', false); await never('open', 'switched off'); h.set('allowWrites', true); h.panic(true); await never('close', 'Stop all'); h.panic(false);
    c.set({ cond: 10, rpm: 4000 }); await never('close', '4000 rpm'); c.set({ rpm: null }); await never('close', 'rpm unknown');
    await assert.rejects(app.link.write('flapOpen', 0x18, [], () => true), /not allowed/); assert.deepStrictEqual(c.writes(), []);
    ok('flap: conditions');

    /* held while driving, sent again, and behind other screens */
    c.set({ cond: 10, rpm: 1500, speed: 80, stage: 'D' }); c.clear();
    assert((await hold.start('open')).ok); assert.strictEqual(hold.phase, 'hold'); assert(/阀门强制打开/.test(app.state().text));
    await sleep(700); assert(c.writes().length >= 3 && c.writes().every((w) => w === OPEN), 'sent again: ' + c.writes());
    h.show(false); c.clear(); await sleep(500); assert(c.writes().length >= 1 && c.writes().every((w) => w === OPEN), 'goes on while hidden'); assert(app.car.live(), 'the car is still listened to'); h.show(true); h.draw();
    h.shell.open('tree', 'bus'); c.clear(); await sleep(400); assert(c.writes().length >= 1, 'goes on behind another page');
    const p = await act.start(act.items[0]); assert(!p.ok, 'no activation test meanwhile'); assert.strictEqual(hold.mode, 'open');
    c.clear(); assert((await hold.start('close')).ok); assert.deepStrictEqual(c.writes().slice(0, 1), [CLOSE], 'from open to shut at once');
    await hold.end('user'); assert.strictEqual(last(), END); assert(!hold.active && hold.said.bad === false); c.clear(); await sleep(500); assert.deepStrictEqual(c.writes(), [], 'nothing after it ended'); assert(!/阀门/.test(app.state().text));
    ok('flap: held, and handed back');

    /* every end gives it back */
    const ends = async (mode, why, what) => {
        c.set({ cond: 10, rpm: 1500, speed: 80, stage: 'D' }); assert((await hold.start(mode)).ok, what); c.clear(); why(); await until(() => hold.mode === null, 1500, what); await idle();
        assert.strictEqual(c.writes().filter((w) => w === END).length, 1, what); assert.strictEqual(last(), END, what); c.clear(); await sleep(400); assert.deepStrictEqual(c.writes(), [], what + ': quiet after');
    };
    await ends('open', () => c.set({ cond: 5 }), 'ignition off'); c.set({ cond: 7 }); await sleep(400); assert.deepStrictEqual(c.writes(), [], 'never again by itself');
    // the ignition just came on: who is there is asked again first (a second engine unit may start late), and not while the flap is held
    assert.strictEqual(hold.state().key, 'wait'); assert(!(await hold.start('open')).ok); assert.deepStrictEqual(c.writes(), []); await until(() => c.log.some((q) => q.addr === 0xDF), 5000, 'asked again'); await awake(); assert((await hold.start('open')).ok); c.clear(); await sleep(1500); assert(c.writes().length > 3 && !c.log.some((q) => q.addr === 0xDF), 'no call to all units meanwhile'); await hold.end('user');
    await ends('open', () => h.panic(true), 'Stop all'); h.panic(false);
    await ends('open', () => h.set('allowWrites', false), 'switched off'); h.set('allowWrites', true);
    await ends('close', () => c.set({ rpm: null }), 'no engine speed'); assert(/转速/.test(hold.said.text));
    await ends('open', () => app.stop(), 'the app ends');
    ok('flap: every end gives it back');

    /* shut: the guard over 4000 rpm */
    c.set({ cond: 10, rpm: 1500 }); assert((await hold.start('close')).ok); c.clear(); c.set({ rpm: 4200 }); await until(() => hold.phase === 'pause' && !hold.back, 1000, 'paused'); assert.strictEqual(last(), END);
    c.clear(); c.set({ rpm: 3700 }); await sleep(400); assert.deepStrictEqual(c.writes(), [], 'between 3500 and 4000: still paused'); c.set({ rpm: 3300 }); await until(() => c.writes().length, 1000, 'shut again'); assert.strictEqual(c.writes()[0], CLOSE);
    await hold.end('user'); assert((await hold.start('open')).ok); c.clear(); c.set({ rpm: 6000 }); await sleep(400); assert(c.writes().length && c.writes().every((w) => w === OPEN), 'open has no such limit'); await hold.end('user');
    ok('flap: shut is paused at high rpm');

    /* answers that are missing or negative */
    c.hook = (a, s, d) => (s === 0x2F && d[2] === 3 ? [0x7F, 0x2F, 0x22] : undefined); c.clear(); let r = await hold.start('open'); assert(!r.ok && /条件不满足/.test(r.text)); assert.deepStrictEqual(c.writes(), [OPEN], 'refused: nothing to give back'); assert(!hold.active);
    c.hook = null; assert((await hold.start('open')).ok); c.hook = (a, s, d) => (s === 0x2F && d[2] === 3 ? [0x7F, 0x2F, 0x22] : undefined); await until(() => hold.mode === null, 3000, 'refused again and again'); await idle(); assert.strictEqual(last(), END);
    c.hook = (a, s, d) => (s === 0x2F && d[2] === 3 ? null : undefined); c.clear(); r = await hold.start('open'); assert(!r.ok); assert.deepStrictEqual(c.writes(), [OPEN, END], 'no answer: it may have arrived'); c.hook = null;
    // the end goes after a request that is still under way, and nothing follows it
    c.hook = (a, s, d) => { if (s === 0x2F && d[2] === 3) { setTimeout(() => c.frame({ errorCode: 'NO_ERROR', udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, 0x12, 0, 0, 0x6F, 0x60, 0xFD, 3, 3, 0xE8]) }), 150); return null; } return undefined; };
    c.clear(); const going = hold.start('open'); await sleep(40); hold.end('user'); assert.strictEqual(await going, null); await idle(); c.hook = null; await sleep(400); assert.deepStrictEqual(c.writes(), [OPEN, END]);
    ok('flap: refused, silent, late');

    /* from one way to the other: what is still held from before is given back too */
    const no = (a, s, d) => (s === 0x2F && d[2] === 3 ? [0x7F, 0x2F, 0x22] : undefined);
    c.set({ cond: 10, rpm: 1500 }); assert((await hold.start('close')).ok); c.hook = no; r = await hold.start('open'); assert(!r.ok && hold.mode === null); assert.strictEqual(last(), END, 'refused: the flap shut before goes back at once'); await idle(); c.hook = null;
    assert((await hold.start('open')).ok); c.verdict = (a, s, d) => { if (s === 0x2F && d[2] === 3) { c.set({ cond: 5 }); return 'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED'; } return null; }; r = await hold.start('close'); c.verdict = null; await idle(); assert(!r || !r.ok); assert.strictEqual(last(), END, 'not sent: the flap opened before goes back'); c.good(); await awake();
    // given back once only, however often it ends, and never after the next start
    c.set({ cond: 10, rpm: 1500 }); assert((await hold.start('close')).ok); let deaf = true; c.hook = (a, s, d) => (s === 0x2F && d[2] === 0 && deaf ? [0x7F, 0x2F, 0x21] : undefined); c.set({ rpm: 4500 }); await until(() => hold.phase === 'pause', 1000, 'paused'); assert(/暂停/.test(app.state().text), 'the title says so');
    hold.end('user'); const next = hold.start('open'); await sleep(350); deaf = false; assert((await next).ok); c.clear(); await sleep(1500); assert(c.writes().length && c.writes().every((w) => w === OPEN), 'no late hand-back: ' + c.writes()); c.hook = null; await hold.end('user');
    // the words are those of what is so
    c.set({ cond: 10, rpm: 1500 }); assert((await hold.start('open')).ok); c.set({ cond: null }); await until(() => !hold.active, 1500, 'ended'); assert(/没有收到点火开关状态/.test(hold.said.text)); c.good();
    c.set({ cond: 10, rpm: 1500 }); assert((await hold.start('close')).ok); c.set({ rpm: 4500 }); await until(() => hold.phase === 'pause' && !hold.back, 1000, 'paused'); c.hook = no; c.set({ rpm: 2000 }); await until(() => hold.phase === 'hold', 1000, 'again'); assert(!hold.sure && /发送中/.test(app.state().text), 'not called held before it is taken'); c.hook = null; await until(() => hold.sure, 1500, 'held'); assert(/强制关闭/.test(app.state().text)); await hold.end('user');
    const real = Date.now; assert((await hold.start('open')).ok); c.clear(); Date.now = () => real() - 3600000; await sleep(600); Date.now = real; assert(c.writes().length, 'the clock set back holds nothing up'); await hold.end('user');
    ok('flap: changed over, ended twice, and the words for it');
    h.stop();
}

/** two engine units: never */
/** the two engine units of a G-series V8, each with its flap; say(addr, kind) may answer instead: 'el' (60FD) | 'ger' (611E) */
async function eight(o) {
    const q = await car(Object.assign({ 0x12: '0F26B8', 0x13: '0F26B8' }, o)), flap = { 0x12: {}, 0x13: {} }, ctl = { say: null, flap };
    q.c.hook = (a, s, d) => {
        if (!flap[a]) return undefined;
        const id = (d[0] << 8) | d[1], kind = { 0x60FD: 'el', 0x62FD: 'el', 0x64FD: 'el', 0x611E: 'ger', 0x631E: 'ger' }[id];
        if (!kind || (s !== 0x2F && s !== 0x22)) return undefined;
        const own = s === 0x2F && ctl.say && ctl.say(a, kind, d[2]); if (own !== undefined && own !== false && ctl.say && s === 0x2F) return own;
        if (s === 0x2F) { flap[a][kind] = d[2] === 3 ? (d[3] << 8) | d[4] : null; return [0x6F].concat(d); }
        const n = flap[a][kind] == null ? (kind === 'el' ? 9000 : 0) : flap[a][kind]; return [0x62, d[0], d[1], n >> 8, n & 255];
    };
    q.c.set({ cond: 10, rpm: 900 }); q.c.clear(); q.free = () => until(() => !q.hold.active, 3000, 'given back');
    q.flaps = () => [0x12, 0x13].map((a) => (flap[a].ger != null ? 'ger' + flap[a].ger : flap[a].el != null ? 'el' + flap[a].el : 'car')).join(' ');
    return Object.assign(q, { ctl });
}
async function v8() {
    const two = (x) => x.replace(/^12/, '13'), NO = (sid) => [0x7F, sid, 0x31], GO = '13: 2F 61 1E 03 20 00', GE = '13: 2F 61 1E 00';
    const { h, c, app, hold, act, ctl, flaps, free } = await eight();
    assert.strictEqual(hold.state().key, 'ok'); let r = await hold.start('open'); assert(r.ok, r.text); assert.deepStrictEqual(c.writes(), [OPEN, two(OPEN)], 'both'); assert.strictEqual(flaps(), 'el1000 el1000');
    await sleep(1000); const w = c.writes(); assert(w.length >= 6 && w.filter((x) => x === OPEN).length - w.filter((x) => x === two(OPEN)).length <= 1, 'both again: ' + w);
    h.shell.open('service', 'flap'); await h.wait(2600); assert.deepStrictEqual(hold.pcts, [10, 10]); assert(h.has(/^10 \/ 10 % 打开$/), 'both are shown'); assert.deepStrictEqual(h.covered(), []); assert.deepStrictEqual(h.overflow(), []); if (process.env.V8_PNG) h.png(process.env.V8_PNG);
    assert((await hold.start('close')).ok); assert.strictEqual(flaps(), 'el9000 el9000'); c.clear(); c.set({ rpm: 4200 }); await until(() => hold.phase === 'pause' && !hold.back, 2000, 'paused'); assert.strictEqual(flaps(), 'car car'); assert.deepStrictEqual(c.writes().sort(), [END, two(END)]); c.set({ rpm: 3000 }); await until(() => hold.sure, 2000, 'shut again'); assert.strictEqual(flaps(), 'el9000 el9000');
    h.panic(true); await free(); assert.strictEqual(flaps(), 'car car'); c.clear(); await sleep(400); assert.deepStrictEqual(c.writes(), []); h.panic(false);
    // one of them does not take it: never one open and one not
    ctl.say = (a, k, x) => (a === 0x13 && x === 3 ? NO(0x2F) : undefined); r = await hold.start('open'); assert(!r.ok); await free(); assert.strictEqual(flaps(), 'car car', 'the second refused'); assert(c.writes().indexOf(END) > 0);
    ctl.say = (a, k, x) => (a === 0x12 && x === 3 ? NO(0x2F) : undefined); c.clear(); r = await hold.start('open'); assert(!r.ok); await free(); assert(!c.writes().some((x) => /^13/.test(x)), 'the first refused: the second is not asked at all');
    ctl.say = (a, k, x) => { if (a === 0x13 && x === 3) { ctl.flap[a][k] = 1000; return null; } return undefined; }; r = await hold.start('open'); assert(!r.ok); await free(); assert.strictEqual(flaps(), 'car car', 'taken, but no answer came'); ctl.say = null;
    assert((await hold.start('open')).ok); ctl.say = (a, k, x) => (a === 0x13 && x === 3 ? [0x7F, 0x2F, 0x22] : undefined); const t = Date.now(); await until(() => hold.mode === null, 3000, 'not any more'); assert(Date.now() - t < 900, 'after two tries'); await free(); assert.strictEqual(flaps(), 'car car'); ctl.say = null; c.clear(); await sleep(400); assert.deepStrictEqual(c.writes(), []);
    // ended while the second one's request is under way
    ctl.say = (a, k, x) => { if (a === 0x13 && x === 3) { ctl.flap[a][k] = 1000; setTimeout(() => c.frame({ errorCode: 'NO_ERROR', udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, 0x13, 0, 0, 0x6F, 0x60, 0xFD, 3, 3, 0xE8]) }), 150); return null; } return undefined; };
    const going = hold.start('open'); await until(() => c.writes().indexOf(two(OPEN)) >= 0, 2000, 'on its way'); hold.end('user'); assert.strictEqual(await going, null); await free(); ctl.say = null; assert.strictEqual(flaps(), 'car car');
    // chosen again at once, in every moment of the first choice: what the second unit took is always ended on it
    for (const ms of [0, 5, 15, 30, 45, 60, 80]) { const a = hold.start('open'); await sleep(ms); const b = hold.start('close'); await Promise.all([a, b]); assert.strictEqual(flaps(), 'el9000 el9000', 'after ' + ms); await sleep(20); hold.end('user'); await free(); assert.strictEqual(flaps(), 'car car', 'ended after ' + ms); }
    // the 20 s activation
    c.good(); c.set({ rpm: 800 }); c.clear(); const p = act.start(act.items[0]); await sleep(700); assert.strictEqual(flaps(), 'el1000 el1000'); assert.strictEqual(act.run.pct, 10); act.stop('user'); await p; assert.strictEqual(flaps(), 'car car'); assert.deepStrictEqual(c.writes().slice(0, 2), [OPEN, two(OPEN)]);
    assert((await hold.start('open')).ok); h.shutdown(); await sleep(150); assert.strictEqual(flaps(), 'car car', 'the platform ends the app'); h.stop();
    ok('flap: both of a V8, or none');

    // the other function of some V8s
    const g = await eight(); g.ctl.say = (a, k) => (a === 0x13 && k === 'el' ? [0x7F, 0x2F, 0x22] : undefined); assert((await g.hold.start('open')).ok); assert.strictEqual(g.flaps(), 'el1000 ger8192'); assert(g.c.writes().indexOf(GO) > 0); g.c.clear(); await sleep(500); assert(g.c.writes().indexOf(two(OPEN)) < 0, 'the one it takes is used from then on');
    g.h.shell.open('service', 'flap'); await g.h.wait(2600); assert.deepStrictEqual(g.hold.pcts, [10, 0], 'open, both ways of counting'); await g.hold.end('user'); assert.strictEqual(g.flaps(), 'car car'); assert(g.c.writes().indexOf(GE) > 0); g.h.stop();
    ok('flap: a V8 with the other command');

    // not known as a V8 at first (no type, the second one late): nothing until the units were identified again, then both
    const u = await eight(), all = new Map(u.app.units.list.map((x) => [x.addr, x.index])), set = (m) => { u.app.units.set(new Map(m)); u.app.units.askedAt += 1; };
    assert((await u.hold.start('open')).ok); await u.hold.end('user'); u.c.clear();
    const few = new Map(all); few.delete(0x13); few.set(0x12, ''); set(few); assert.strictEqual(u.hold.state().key, 'silent'); assert(!(await u.hold.start('open')).ok); assert.deepStrictEqual(u.c.writes(), []);
    few.set(0x12, '0F0000'); set(few); await u.act.probe(); assert(!(await u.hold.start('open')).ok, 'the second one answers'); assert.strictEqual(u.hold.state().key, 'v8'); assert.deepStrictEqual(u.c.writes(), []);
    set(all); await u.act.probe(); assert.strictEqual(u.hold.state().key, 'ok', 'not locked for ever'); assert((await u.hold.start('open')).ok); assert.strictEqual(u.flaps(), 'el1000 el1000'); await u.hold.end('user'); u.h.stop();
    ok('flap: a V8 that is only known later');

    // two units that are no known pair, and one of a pair missing
    for (const [units, key] of [[{ 0x12: '0F0000', 0x13: '0F26E8' }, 'v8'], [{ 0x13: null }, 'silent']]) { const q = await eight(units); assert.strictEqual(q.hold.state().key, key); assert(!(await q.hold.start('open')).ok); const a = await q.act.start(q.act.items[0]); assert(!a.ok || key === ''); assert.deepStrictEqual(q.c.writes(), [], key); q.h.stop(); }
    ok('flap: no pair, nothing is sent');
}

async function off() {
    const { h, c, app, x } = await car();
    const look = async () => { x.torqueAt = 0; await until(() => { x.probe(); return x.now && !x.looking; }, 2000, 'transfer case'); };
    await look(); assert.deepStrictEqual([x.state().key, x.mode(), x.canOn], ['ok', 'awd', false]);
    const never = async (what, want) => { c.clear(); const r = await x.run(want || 'off'); assert.strictEqual(r.state, 'failed', what); assert.deepStrictEqual(c.writes(), [], what); c.good(); };
    c.set({ cond: 5 }); await never('ignition off'); c.set({ cond: null }); await never('ignition unknown'); c.set({ cond: 10, rpm: 800 }); await never('engine running'); c.set({ cond: 10, rpm: null }); await never('engine unknown');
    c.set({ speed: 3 }); await never('moving'); c.set({ speed: null }); await never('speed unknown'); c.set({ stage: 'D' }); await never('not in P');
    h.set('allowWrites', false); await never('switched off'); h.set('allowWrites', true); h.panic(true); await never('Stop all'); h.panic(false);
    await never('on is not proven here', 'on'); await never('no such thing', 'both');
    await assert.rejects(app.link.write('xdrive', 0x29, [2], () => true)); await assert.rejects(app.link.write('xdrive', 0x39, [0], () => true)); await assert.rejects(app.link.write('xdriveVip', 0x39, [1], () => true)); assert.deepStrictEqual(c.writes(), []);
    ok('xDrive: conditions');

    c.clear(); let r = await x.run('off'); assert.strictEqual(r.state, 'confirmed'); assert.deepStrictEqual(c.writes(), [OFF], 'once'); assert.strictEqual(x.mode(), 'rwd');
    c.set({ cond: 5 }); c.car.state.rwd = false; c.set({ cond: 7 }); assert.strictEqual(x.mode(), 'unknown', 'a new ignition cycle: nothing is assumed'); await look(); assert.strictEqual(x.mode(), 'awd');
    // accepted, but the transfer case says all-wheel drive
    c.hook = (a, s) => (s === 0x2E ? [0x6E, 0xDB, 0xE1] : undefined); r = await x.run('off'); assert.strictEqual(r.state, 'accepted'); assert.notStrictEqual(x.mode(), 'rwd');
    c.hook = (a, s, d) => (s === 0x2E ? [0x6E, 0xDB, 0xE1] : a === 0x19 && d[1] === 0x32 ? null : undefined); const ask = app.link.ask; app.link.ask = function (a, s, d, o) { return ask.call(this, a, s, d, Object.assign({}, o, { ms: 60 })); };
    x.forget(); await until(() => { x.probe(); return x.found && !x.looking; }, 2000, 'found'); r = await x.run('off'); assert.strictEqual(r.state, 'accepted'); assert.strictEqual(x.mode(), 'asked'); app.link.ask = ask;
    c.hook = (a, s) => (s === 0x2E ? [0x7F, 0x2E, 0x33] : undefined); c.clear(); r = await x.run('off'); assert(r.state === 'failed' && /诊断模式/.test(r.text)); assert.deepStrictEqual(c.writes(), [OFF], 'a refusal is not repeated');
    // not in this session: the extended one, and once more
    let k = 0; c.hook = (a, s) => (s === 0x2E && !k++ ? [0x7F, 0x2E, 0x7F] : undefined); c.clear(); r = await x.run('off'); assert.strictEqual(r.state, 'confirmed'); assert.deepStrictEqual(c.writes(), [OFF, '29: 10 03', OFF]); assert(app.link.resting(0x29), 'left alone: its session ends by itself');
    c.hook = null; c.car.state.rwd = false;
    // the starter turning the engine is not an engine that stands
    c.set({ cond: 8, rpm: 250 }); await never('starter'); c.set({ cond: 10, rpm: 60 }); await never('running down');
    // a transfer case without a value says nothing
    c.hook = (a, s, d) => (a === 0x19 && s === 0x22 && d[1] === 0x32 ? [0x62, 0xDB, 0x32].concat(new Array(8).fill(0xFF)) : undefined); r = await x.run('off'); assert.strictEqual(r.state, 'accepted'); c.hook = null; c.car.state.rwd = false; x._newCycle();
    // one at a time
    await app.svc.act.probe(); c.clear(); const a = app.svc.act.start(app.svc.act.items[0]); await sleep(60); r = await x.run('off'); assert.strictEqual(r.state, 'failed'); app.svc.act.stop('user'); await a; assert(c.writes().indexOf(OFF) < 0);
    ok('xDrive: off, and only said when it is so');
    h.stop();
}

async function types() {
    const G01 = await car({ 0x29: '0F2850' }), w = G01.x, c = G01.c;
    await until(() => { w.probe(); return w.found && w.now && !w.looking; }, 2000, 'G01'); assert(w.canOn && w.state().key === 'ok');
    c.set({ cond: 10, rpm: 700 }); c.clear(); assert.strictEqual((await w.run('off')).state, 'confirmed', 'with the engine running'); assert.strictEqual((await w.run('on')).state, 'confirmed'); assert.deepStrictEqual(c.writes(), [OFF, ON]); assert.strictEqual(w.mode(), 'awd');
    // what the brake unit said before the write, or before the ignition was off, counts no more
    const say = setInterval(() => c.set({ rpm: 700 }), 500); w.found.triedAt = 0; await until(() => { w.probe(); return w.found.on === true && w.found.runs; }, 2000, 'flag read');
    assert.strictEqual((await w.run('off')).state, 'confirmed'); w.torque = null; assert.notStrictEqual(w.mode(), 'awd'); w.found.triedAt = 0; await until(() => { w.probe(); return w.found.on === false; }, 2000, 'flag read again'); w.torque = null; assert.strictEqual(w.mode(), 'rwd');
    c.car.state.rwd = false; c.set({ cond: 12 }); w.probe(); w.torque = null; assert.strictEqual(w.mode(), 'rwd', 'switching off: not off yet'); c.set({ cond: 5 }); w.probe(); w.torque = null; assert.strictEqual(w.mode(), 'unknown'); c.set({ cond: 10 }); clearInterval(say);
    c.set({ stage: 'D' }); c.clear(); assert.strictEqual((await w.run('off')).state, 'failed'); assert.deepStrictEqual(c.writes(), []); G01.h.stop();
    const G05 = await car({ 0x29: '0F2500', 0x39: '0F2520' }), v = G05.x; G05.c.hook = (a, s) => (a === 0x39 && s === 0x2E ? ((G05.c.car.state.rwd = true), [0x6E, 0xDB, 0x2F]) : undefined);
    assert(v.state().key === 'ok' && !v.canOn); assert.strictEqual((await v.run('off')).state, 'confirmed'); assert.deepStrictEqual(G05.c.writes(), [VIP]); G05.h.stop();
    for (const [units, key] of [[{ 0x19: null }, 'absent'], [{ 0x29: '0F2500' }, 'closed'], [{ 0x29: '0F2500', 0x39: '0F2860' }, 'closed'], [{ 0x29: null }, 'silent']]) {
        const o = await car(units); o.c.clear(); assert.strictEqual(o.x.state().key, key, JSON.stringify(units)); assert.strictEqual((await o.x.run('off')).state, 'failed'); assert.deepStrictEqual(o.c.writes(), []); o.h.stop();
    }
    ok('xDrive: by the type of the units');
}

/** the pages with the knob */
async function pages() {
    const { h, c, app, hold, x } = await car();
    h.shell.open('service', 'flap'); await h.wait(300); h.turn(1); h.press(); assert(h.shell.dlg && h.has(/强制打开排气阀门并保持/)); assert.deepStrictEqual(h.covered(), []); c.clear(); h.press(); assert(!h.shell.dlg, 'Cancel comes first'); assert.deepStrictEqual(c.writes(), []);
    h.press(); h.turn(1); h.press(); await until(() => hold.mode === 'open' && hold.phase === 'hold', 1500, 'held'); await h.wait(100); assert(!h.shell.dlg && h.has(/保持中/)); h.turn(-5); h.press(); await until(() => !hold.active, 1500, 'back');
    h.shell.open('service', 'drive'); await h.wait(600); h.press(); assert(h.shell.dlg && h.has(/480724/)); assert.deepStrictEqual(h.covered(), []); c.clear(); h.turn(1); h.press(); await until(() => !x.running && h.has(/分动箱已确认/), 4000, 'done'); assert.deepStrictEqual(c.writes(), [OFF]); h.press();
    h.turn(1); h.press(); assert(h.has(/没有验证过直接恢复/)); h.press();
    // the longest box, in both languages: nothing reaches the buttons
    const occupied = app.occupied; app.occupied = () => 'faults'; Object.defineProperty(x, 'path', { configurable: true, get: () => ({ addr: 0x29, write: 'xdrive', type: '0F1970', proven: false }) });
    for (const lang of ['zh', 'en']) { h.set('uiLang', lang); c.good(); h.turn(-5); h.press(); await h.wait(50); assert(h.shell.dlg); assert(h.shell.dlg.checks().length >= 7); assert.deepStrictEqual(h.covered(), [], lang); const D = 188 + 448 - 81, low = h.painted().filter((q) => q.what === 'text' && q.y > 300 && q.y < D && q.y + q.h > D - 6); assert.deepStrictEqual(low.map((q) => q.s), [], lang); h.shell.closeDialog(); }
    h.set('uiLang', 'zh'); app.occupied = occupied; delete x.path;
    h.set('allowWrites', false); h.shell.open('service', 'flap'); h.turn(5); h.press(); assert(h.shell.dlg && !hold.mode); c.clear(); h.press(); await sleep(50); assert.deepStrictEqual(c.writes(), []);
    assert.deepStrictEqual(h.logs.filter((l) => /^error/.test(l)), []); h.stop();
    ok('the pages');
}

(async () => { await Promise.all([flap(), v8(), off(), types(), pages()]); console.log('test_ista_switch: ' + n + ' groups passed'); process.exit(0); })().catch((e) => { console.error(e); process.exit(1); });
