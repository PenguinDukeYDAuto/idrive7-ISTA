'use strict';
/**
 * The lamp tests of apps/yd_ista and the report for a phone: which bytes go to the lamps and under which conditions, that the
 * lamps are always the car's again, what the page says of a fault, and what is in the QR codes. Against the stand-in car.
 *   node kit/tools/test_ista_lights.js
 */
const assert = require('assert');
const path = require('path');
const { start } = require('./ista_harness');
const { standIn } = require('./ista_car');

process.setMaxListeners(40);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms, what) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(10)) if (fn()) return; throw new Error('never: ' + what); };
const hex = (a) => a.map((b) => (b + 256).toString(16).slice(1).toUpperCase()).join(' ');
let n = 0;
const ok = (what) => { n++; if (process.env.VERBOSE) console.log('ok  ' + what); };
let starting = Promise.resolve();
/** one start after the other: each loads the modules anew */
const next = (o) => { const p = starting.then(() => start(o)); starting = p.catch(() => {}); return p; };

async function car(units, hook) {
    const c = standIn(), h = await next({ demo: 'off', signals: c.signals, settings: { allowWrites: true } }), parts = require(path.join(h.js, 'parts.js')).demo, { DemoCar } = require(path.join(h.js, 'democar.js')), A = require(path.join(h.js, 'svc_ambient.js')), H = require(path.join(h.js, 'svc_headlamp.js'));
    class Car extends DemoCar { get units() { const m = super.units; Object.keys(units || {}).forEach((a) => { if (units[a] === null) m.delete(Number(a)); else m.set(Number(a), units[a]); }); return m; } }
    c.modules = { DemoCar: Car, parts };
    Object.assign(A.TIME, { step: 60, busy: 10, tick: 10 }); Object.assign(H.TIME, { lit: 200, look: 30, most: 1500, tick: 10, rest: 0 });
    c.hook = hook || null; c.good(); setInterval(c.repeat, 2000);
    await until(() => h.app.units.tried && !h.app.units.busy, 9000, 'units');
    c.clear();
    return { h, c, app: h.app, amb: h.app.svc.ambient, head: h.app.svc.head, A, H };
}
/** what no lamp test may start with */
const bad = (h, c, engine) => [['ignition off', () => c.set({ cond: 5 })], ['ignition unknown', () => c.set({ cond: null })], ['moving', () => c.set({ speed: 4 })], ['speed unknown', () => c.set({ speed: null })], ['switched off', () => h.set('allowWrites', false)], ['Stop all', () => h.panic(true)]]
    .concat(engine ? [['engine running', () => c.set({ cond: 10, rpm: 800 })], ['not in P', () => c.set({ stage: 'D' })]] : []);
const good = (h, c) => { h.set('allowWrites', true); h.panic(false); c.good(); };

async function ambient() {
    const { h, c, app, amb } = await car();
    assert.strictEqual(amb.state, 'none'); assert(!c.log.some((q) => q.addr === 0x40 && /DA 5F|E3 D1/.test(q.s)), 'not read by itself');
    assert.strictEqual((await amb.test(null)).state, 'not'); assert.deepStrictEqual(c.writes(), []);
    await amb.read(); assert.deepStrictEqual([amb.state, amb.lights.length], ['ok', 19]); assert.deepStrictEqual(amb.lights.filter((l) => l.faults.length).map((l) => [l.bus, l.nad, l.loc, l.faults.join()]), [[0, 7, 4, 'open']]); assert.deepStrictEqual(c.writes(), [], 'reading writes nothing');
    for (const [what, fn] of bad(h, c, false)) { c.clear(); fn(); const r = await amb.test(amb.lights[6]); assert.strictEqual(r.state, 'not', what); assert.deepStrictEqual(c.writes(), [], what); good(h, c); }
    ok('ambient: read, conditions');
    c.clear(); let r = await amb.test(amb.lights[6]); assert.strictEqual(r.state, 'done', r.lines.join());
    assert.deepStrictEqual(c.writes(), ['FE 00 00', '00 FE 00', '00 00 FE', 'FE FE FE'].map((x) => '40: 2E DA 5E 07 01 64 ' + x + ' 04').concat(['40: 2E DA 5E 07 00 00 00 00 00 00']));
    c.clear(); r = await amb.test(null); assert.strictEqual(r.state, 'done'); const w = c.writes(); assert.strictEqual(w.length, 10); assert(w.slice(0, 8).every((x, i) => x.indexOf(i % 2 ? '40: 2E E3 D1 00 01' : '40: 2E DA 5E 00 01') === 0)); assert.deepStrictEqual(w.slice(8), ['40: 2E DA 5E 00 00 00 00 00 00 00', '40: 2E E3 D1 00 00 00 00 00 00 00']);
    ok('ambient: bytes');
    const ends = async (what, fn) => { good(h, c); c.clear(); const p = amb.test(amb.lights[1]); await until(() => amb.run && amb.run.colour, 1000, what); fn(); const q = await p; assert.strictEqual(q.state, 'stopped', what); const x = c.writes(); assert(/2E DA 5E 02 00 00 00 00 00 00$/.test(x[x.length - 1]) && x.length <= 3, what + ': ' + x); await sleep(120); assert.strictEqual(c.writes().length, x.length, what + ': quiet after'); };
    h.shell.open('service', 'ambient');
    await ends('stopped', () => amb.stop('user')); await ends('moves', () => c.set({ speed: 9 })); await ends('ignition off', () => c.set({ cond: 5 })); await ends('Stop all', () => h.panic(true)); await ends('switched off', () => h.set('allowWrites', false));
    await ends('hidden', () => h.show(false)); h.show(true); h.draw(); await ends('page left', () => h.shell.open('service', 'batt')); await ends('the app ends', () => app.stop()); good(h, c);
    c.hook = (a, s, d) => (a === 0x40 && s === 0x2E && d[3] === 1 ? null : undefined); const ms = app.link.write; c.clear(); r = await amb.test(amb.lights[1]); assert.strictEqual(r.state, 'not'); assert(/2E DA 5E 02 00/.test(c.writes().slice(-1)[0]), 'no answer: it may have arrived'); app.link.write = ms;
    c.hook = (a, s) => (a === 0x40 && s === 0x2E ? [0x7F, 0x2E, 0x22] : undefined); c.clear(); r = await amb.test(amb.lights[1]); assert(r.state === 'not' && /条件不满足/.test(r.lines.join())); assert.strictEqual(c.writes().length, 1, 'refused: nothing to give back');
    ok('ambient: always the car\'s again');
    // one at a time
    c.hook = null; const act = app.svc.act; await act.probe(); let p = amb.test(amb.lights[1]); await sleep(30); const other = await act.start(act.items[2]); assert(!other.ok); await p; p = act.start(act.items[0]); await sleep(60); assert.strictEqual((await amb.test(amb.lights[1])).state, 'not'); act.stop('user'); await p;
    // (the ignition was off and on above: the units are identified again first, and nothing is read meanwhile)
    good(h, c); await until(() => !app.waking && !app.units.busy, 20000, 'identified again');
    // records of 11 bytes, a busy unit, one bus alone, a strange answer
    const rec = (locs, size, f) => { const out = []; for (let i = 0; i < 26; i++) { const q = i < locs.length ? [locs[i], 1, 2, 3, 50, 0].concat(f(i)) : [0xFF, 0, 0, 0, 0, 0, 0, 0, 0, 0]; while (q.length < size) q.push(3); out.push.apply(out, q); } return out; };
    let busy = 2; c.hook = (a, s, d) => (a === 0x40 && s === 0x22 && d[0] === 0xDA && d[1] === 0x5F ? (busy-- > 0 ? [0x7F, 0x22, 0x21] : [0x62, 0xDA, 0x5F].concat(rec([1, 2, 3], 11, (i) => [i === 0 ? 1 : 0, i === 1 ? 1 : 0, 0, i === 1 ? 1 : 0]))) : a === 0x40 && s === 0x22 && d[0] === 0xE3 && d[1] === 0xD1 ? [0x7F, 0x22, 0x31] : undefined);
    await amb.read(); assert.strictEqual(amb.state, 'part'); assert.deepStrictEqual(amb.lights.map((l) => l.faults.join('+')), ['short', 'temp+internal', '']); assert.deepStrictEqual(amb.lights[0].rgb, [3, 2, 1]);
    c.hook = (a, s, d) => (s === 0x22 && /^(DA 5F|E3 D1)/.test(hex(d)) ? [0x7F, 0x22, 0x31] : undefined); await amb.read(); assert(amb.failed && amb.state === 'part' && amb.lights.length === 3, 'the read before stays, and it is said so'); h.shell.open('service', 'ambient'); assert(h.has(/重新读取失败/) && h.has(/只读到一条/)); assert.deepStrictEqual(h.covered(), []); amb.forget(); await amb.read(); assert(amb.failed && amb.state === 'none' && !amb.may());
    // a long read is given up when the page is left, and when something must end
    c.hook = (a, s, d) => (a === 0x40 && s === 0x22 && /^(DA 5F|E3 D1)/.test(hex(d)) ? null : undefined); c.clear(); amb.failed = null; amb.read(); await sleep(50); assert(amb.reading && !amb.may()); h.shell.open('service', 'batt'); await until(() => !amb.reading, 300, 'given up'); await sleep(200); assert.strictEqual(c.log.filter((q) => /22 (DA 5F|E3 D1)/.test(q.s)).length, 1); assert(!amb.failed);
    // a BCP has them at the gateway's address; not known to take one request for all
    const sp = await car({ 0x10: '0F28B0', 0x40: null }, (a, s, d) => (a === 0x10 && s === 0x22 && d[0] === 0xDA && d[1] === 0x5F ? [0x62, 0xDA, 0x5F].concat(rec([1, 2], 10, () => [0, 0, 0, 0])) : a === 0x10 && s === 0x22 && d[0] === 0xE3 && d[1] === 0xD1 ? [0x62, 0xE3, 0xD1].concat(rec([3], 10, () => [0, 0, 0, 0])) : undefined));
    for (let k = 0; k < 2; k++) { await sp.amb.read(); assert.deepStrictEqual([sp.amb.addr, sp.amb.state, sp.amb.together], [0x10, 'ok', false]); } sp.c.clear(); assert.strictEqual((await sp.amb.test(null)).state, 'not'); assert.deepStrictEqual(sp.c.writes(), []); assert(!sp.c.log.some((q) => q.addr === 0x40)); sp.h.stop();
    ok('ambient: other answers'); h.stop();
}

/** an FLM01: 12 channels of [10 mA, %] a side, its lamp test, what is set; fit: coded currents */
function flm(o) {
    const s = o.s = { 0x43: null, 0x44: null }, live = [[0, 0], [100, 88], [100, 88], [100, 88], [0, 30], [0, 0], [0, 0], [0, 0], [0, 0], [0, 35], [0, 0], [20, 100]], fit = o.fit || { 0x43: [100, 100, 100, 100, 50, 0, 0, 0, 100, 60, 0, 20], 0x44: [100, 100, 100, 100, 50, 0, 0, 0, 0, 60, 0, 20] };
    return (a, sid, d) => {
        if (a !== 0x43 && a !== 0x44) return undefined;
        if (sid === 0x22 && hex(d) === 'D6 DB') return [0x7F, 0x22, 0x31];
        if (sid === 0x22 && hex(d) === 'D6 67') return o.gone === a || (o.mute === a && s[a]) ? null : [0x62, 0xD6, 0x67].concat.apply([0x62, 0xD6, 0x67], o.dark ? live.map(() => [0, 0]) : o.deaf && s[a] ? live : (s[a] || live).map((q, i) => (o.odd && i === 9 && !s[a] ? [0, o.odd] : q)));
        if (sid === 0x22 && hex(d) === 'D6 30') return [0x62, 0xD6, 0x30].concat(new Array(8).fill(0), new Array(12).fill((o.temp || 30) + 40));
        if (sid === 0x10) { if (d[0] === 1) s[a] = null; return [0x50, d[0], 0, 0, 0, 0]; }
        if (sid === 0x31 && d[1] === 0xA5) { s[a] = (o.unfit ? fit[a].map(() => 0) : fit[a]).map((c) => [c, c ? 100 : 0]); return [0x71, 1, 0xA5, 0x43]; }
        if (sid === 0x31 && d[1] === 0x30) { s[a] = []; for (let i = 3; i < d.length; i += 2) s[a].push([d[i], d[i + 1]]); return [0x71, 1, 0x30, 0]; }
        return undefined;
    };
}
const BACK = '31 01 30 00 00 00 64 58 64 58 64 58 00 1E 00 00 00 00 00 00 00 00 00 23 00 00 14 64';
async function head1() {
    const o = {}, { h, c, head } = await car(null, flm(o));
    await until(() => { head.probe(); return head.found; }, 3000, 'kind'); assert.deepStrictEqual([head.kind, head.n, head.state().key], ['flm', 12, 'ok']); assert.deepStrictEqual(c.writes(), []);
    for (const [what, fn] of bad(h, c, true)) { c.clear(); fn(); const r = await head.test([1]); assert.strictEqual(r.state, 'not', what); assert.deepStrictEqual(c.writes(), [], what); good(h, c); }
    ok('FLM01: conditions');
    c.clear(); let r = await head.test([9]); assert.strictEqual(r.state, 'done', r.lines.join()); let w = c.writes();
    const one = (cur) => '31 01 30 00' + ' 00 00'.repeat(8) + (cur ? ' 64 64' : ' 00 00') + ' 00 00'.repeat(3);
    assert.deepStrictEqual(w, ['43: 10 03', '44: 10 03', '43: 31 01 A5 43 FF', '44: 31 01 A5 43 FF', '43: 10 01', '43: 10 03', '44: 10 01', '44: 10 03', '43: ' + one(1), '44: ' + one(0), '43: ' + BACK, '44: ' + BACK, '43: 10 01', '44: 10 01']);
    assert.strictEqual(head.verdict(9), 'right'); assert(h.app.svc.act !== null);
    c.clear(); r = await head.test([1, 6, 9]); assert.strictEqual(r.state, 'done'); assert(!c.writes().some((x) => /A5 43/.test(x)), 'the lamp test is asked once'); assert.deepStrictEqual([1, 6, 9, 2].map((k) => head.verdict(k)), ['ok', 'none', 'right', null]);
    assert(c.writes().filter((x) => /31 01 30 00/.test(x)).every((x) => { const b = x.slice(4).split(' ').slice(4).map((y) => parseInt(y, 16)); return x.slice(4) === BACK || b.filter((y, i) => !(i % 2) && y > 0).length <= 1; }), 'one channel at a time');
    ok('FLM01: bytes, one channel at its own current, back as it was');
    const ends = async (what, fn) => { good(h, c); c.clear(); const p = head.test([1, 2, 3]); await until(() => head.run && head.run.ch, 2000, what); fn(); await p; const x = c.writes().slice(-4); assert.deepStrictEqual(x, ['43: ' + BACK, '44: ' + BACK, '43: 10 01', '44: 10 01'], what); assert.deepStrictEqual([o.s[0x43], o.s[0x44]], [null, null]); const k = c.writes().length; await sleep(120); assert.strictEqual(c.writes().length, k, what + ': quiet after'); };
    h.shell.open('service', 'head');
    await ends('stopped', () => head.stop('user')); await ends('moves', () => c.set({ speed: 9 })); await ends('engine', () => c.set({ cond: 10, rpm: 900 })); await ends('Stop all', () => h.panic(true)); await ends('switched off', () => h.set('allowWrites', false)); await ends('hidden', () => h.show(false)); h.show(true); h.draw(); await ends('page left', () => h.shell.open('service', 'batt')); await ends('the app ends', () => h.app.stop()); good(h, c);
    // (the ignition came on again: the units are asked once more by itself)
    await sleep(3600); await until(() => !h.app.units.busy && !h.app.occupied(), 9000, 'free');
    o.temp = 95; c.clear(); r = await head.test([1]); assert(r.state === 'not' && /95/.test(r.lines.join()), r.lines.join()); assert(!c.writes().some((x) => /: 31/.test(x)), 'too hot: nothing lit'); assert.deepStrictEqual(c.writes().slice(-2), ['43: 10 01', '44: 10 01']); o.temp = 30;
    head.restUntil = Date.now() + 5000; c.clear(); assert.strictEqual((await head.test([1])).state, 'not'); assert.deepStrictEqual(c.writes(), [], 'they rest'); head.restUntil = 0;
    head.fitted = null; o.unfit = true; c.clear(); r = await head.test([1]); assert.strictEqual(r.state, 'broke'); assert(!c.writes().some((x) => /31 01 30 00( 00 00)* 64 64/.test(x)), 'a lamp test that lights nothing: nothing driven');
    ok('FLM01: always the car\'s again');

    // a duty over 100 before the test: given back all the same, both sides
    o.unfit = false; o.odd = 255; head.fitted = null; c.clear(); r = await head.test([1]); assert.strictEqual(r.state, 'done'); assert.strictEqual(c.writes().filter((x) => /31 01 30 00/.test(x)).length, 4); assert.deepStrictEqual(c.writes().slice(-2), ['43: 10 01', '44: 10 01']); assert(!head.active); o.odd = 0;
    // one that takes the request and does not follow: no verdict
    o.deaf = true; head.seen = {}; r = await head.test([2, 9]); assert.strictEqual(r.state, 'broke'); assert(/没有按指令/.test(r.lines.join())); assert.deepStrictEqual([head.verdict(2), head.verdict(9)], [null, null]); o.deaf = false;
    // an old verdict goes when the new reading does not come
    r = await head.test([9]); assert.strictEqual(head.verdict(9), 'right'); o.mute = 0x43; r = await head.test([9]); assert.strictEqual(head.verdict(9), null); assert(r.state === 'broke' || /没有读到/.test(r.lines.join()), r.state + r.lines); o.mute = 0;
    // the ignition goes between the two readings, seen later: nothing is called broken
    for (let k = 0; k < 12; k++) { good(h, c); head.seen = {}; const p = head.test([2]); await until(() => head.run && head.run.ch, 2000, 'lit'); await sleep(20 + k * 12); o.dark = true; await sleep(25); c.set({ cond: 5 }); await p; o.dark = false; assert(['ok', null].indexOf(head.verdict(2)) >= 0, 'a false ' + head.verdict(2) + ' at ' + k); }
    good(h, c); ok('FLM01: only readings that count'); h.stop();
    // another layout than any known: nothing else is tried on it
    const u = await car(null, (a, s, d) => ((a === 0x43 || a === 0x44) && s === 0x22 && hex(d) === 'D6 67' ? [0x62, 0xD6, 0x67].concat(new Array(32).fill(0)) : undefined)); await until(() => { u.head.probe(); return u.head.found; }, 3000, 'unknown'); assert.strictEqual(u.head.state().key, 'absent'); u.h.stop();
}
async function head2() {
    const { h, c, head, app } = await car();
    await until(() => { head.probe(); return head.found; }, 3000, 'kind'); assert.deepStrictEqual([head.kind, head.n], ['flm2', 15]);
    c.clear(); let r = await head.test([6]); assert.strictEqual(r.state, 'done', r.lines.join()); assert.deepStrictEqual(c.writes(), ['43: 10 03', '44: 10 03', '43: 31 01 A5 4B 06 64 02', '44: 31 01 A5 4B 06 64 02', '43: 31 01 A5 4B 06 00 02', '44: 31 01 A5 4B 06 00 02', '43: 10 01', '44: 10 01']); assert.strictEqual(head.verdict(6), 'left');
    r = await head.test([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]); assert.strictEqual(r.state, 'done'); assert.deepStrictEqual([1, 4, 6, 15].map((k) => head.verdict(k)), ['ok', 'none', 'left', 'none']);
    c.clear(); const p = head.test([1, 2]); await until(() => head.run && head.run.ch === 1, 1000, 'lit'); c.set({ stage: 'D' }); await p; assert.deepStrictEqual(c.writes().slice(-2), ['43: 10 01', '44: 10 01']); assert(!c.writes().some((x) => /4B 02/.test(x))); c.good();
    // what is not on the list cannot be sent
    for (const [name, a, args] of [['headOne', 0x43, [16, 100]], ['headOne', 0x43, [1, 50]], ['headOne', 0x12, [1, 100]], ['headSet', 0x43, [12, 1, 151]], ['headSet', 0x43, [12, 13, 1]], ['headSet', 0x43, [15, 1, 1]], ['headAll', 0x40, []], ['ambient', 0x40, [2, 1, 1, 1, 1, 1]], ['ambient', 0x40, [0, 27, 1, 1, 1, 1]], ['ambient', 0x40, [0, 1, 255, 1, 1, 1]], ['ambient', 0x40, [0, 1, 1, 1, 1, 60]], ['ambient', 0x12, [0, 1, 1, 1, 1, 1]]]) await assert.rejects(app.link.write(name, a, args, () => true), /not allowed/, name + ' ' + args);
    // slow answers: an FLM02 channel is dark after 2 s, and what is read then is no fault
    const call = c.signals.call; c.signals.call = function (p0, m, q) { const wait = q.targetAddress === 0x44 ? 450 : 200; return new Promise((res) => setTimeout(() => res(call.call(c.signals, p0, m, q)), wait)); };
    head.seen = {}; r = await head.test([1]); assert(['ok', null].indexOf(head.verdict(1)) >= 0, 'slow: ' + head.verdict(1)); c.signals.call = call;
    // the demo car comes on in the middle: what was measured is not taken over
    const g = head.test([6]); await until(() => head.run && head.run.ch, 2000, 'lit'); h.set('demo', 'on'); await g; assert.strictEqual(head.verdict(6), null);
    ok('FLM02, and the list of what may be sent'); h.stop();
    const o = { gone: 0x44 }, one = await car(null, flm(o)); await until(() => { one.head.probe(); return one.head.found; }, 9000, 'one side'); assert.deepStrictEqual([one.head.state().key, one.head.state().side], ['side', 0x44]); one.c.clear(); assert.strictEqual((await one.head.test([1])).state, 'not'); assert.deepStrictEqual(one.c.writes(), []); one.h.shell.open('service', 'head'); assert(one.h.has(/右大灯/)); assert.deepStrictEqual(one.h.covered(), []); one.h.stop();
    const none = await car(null, (a, s, d) => ((a === 0x43 || a === 0x44) && s === 0x22 && d[0] === 0xD6 ? [0x7F, 0x22, 0x31] : undefined)); await until(() => { none.head.probe(); return none.head.found; }, 3000, 'none'); assert.strictEqual(none.head.state().key, 'absent'); none.h.shell.open('service', 'head'); none.h.press(); assert(none.h.shell.dlg); none.h.stop();
    ok('headlights: one side, or none');
}

async function report() {
    const h = await next({ demo: 'on' }); await h.wait(4000);
    const { codes, clean } = require(path.join(h.js, 'svc_report.js')), qr = require(path.join(h.js, 'kit', 'qr.js'));
    ['a WBA5U000000DEMO00 b', 'a wba5u000000demo00 b', 'a WBA 5U00 0000 DEMO00 b', 'a WBA_5U000000DEMO00 b'].forEach((t) => assert.strictEqual(clean(t, 'WBA5U000000DEMO00'), 'a - b')); assert.strictEqual(clean('a_WBA5U000000DEM100_b'), 'a_-_b'); assert.strictEqual(clean('Unexpected12 abcdefghijklmnopq'), 'Unexpected12 abcdefghijklmnopq');
    const big = codes(Array.from({ length: 400 }, (x, i) => '· ' + i + ' 发动机控制单元故障说明文字发动机控制单元故障说明文字')); assert(big.pages.length <= 7); const sent = [].concat.apply([], big.pages.map((p) => p.text)), left = Number(/(\d+)/.exec(sent[sent.length - 1])[1]); assert.strictEqual(sent.length - 1 + left, 400, 'complete, or how much was left out'); const hd = codes(Array.from({ length: 120 }, (x, i) => (i % 5 ? 'x'.repeat(40) : '== ' + i + ' =='))); hd.pages.forEach((p) => assert(!/^== /.test(p.text[p.text.length - 1]), 'a heading stays with its first line')); assert(/未显示/.test(big.pages[big.pages.length - 1].text.slice(-1)[0])); assert.strictEqual(codes(['x']).pages.length, 1);
    h.shell.open('faults', 'report'); const v = h.shell.page.report; await until(() => { h.draw(); return v.made; }, 40000, 'made'); await h.wait(50);
    const all = v.made.pages.map((p) => p.text.join('\n')).join('\n'); [/演示数据/, /故障存储器/, /102A5A/, /检查控制信息/, /蓄电池/, /保养/, /里程/].forEach((re) => assert(re.test(all), String(re))); assert(!/[A-Z0-9]{17}/.test(all), 'no VIN'); assert(!/undefined|NaN|\[object/.test(all));
    v.made.pages.forEach((p) => assert(p.qr.size * 3 < 438)); assert(qr.capacity(20, 'L') > 800);
    const was = v.made; await h.wait(1500); assert.strictEqual(v.made, was, 'the codes stand still'); h.turn(1); assert(h.has(/第 2/)); assert.deepStrictEqual(h.covered(), []); h.press(); assert(!v.made); h.shell.open('faults', 'mem'); assert(!v.timer && !h.app.svc.batt.timer, 'nothing goes on after');
    assert.deepStrictEqual(h.logs.filter((l) => /^error/.test(l)), []); h.stop();
    const c = standIn(), e = await next({ demo: 'off', signals: c.signals }); c.modules = { DemoCar: require(path.join(e.js, 'democar.js')).DemoCar, parts: [] }; e.shell.open('faults', 'report'); const q = e.shell.page.report; await until(() => { e.draw(); return q.made || q.failed; }, 50000, 'a car that says nothing'); assert(q.made && /没有读到|未读取/.test(q.made.pages[0].text.join())); e.stop();
    ok('the report');
}

(async () => { await Promise.all([report(), ambient(), head1(), head2()]); console.log('test_ista_lights: ' + n + ' groups passed'); process.exit(0); })().catch((e) => { console.error(e); process.exit(1); });
