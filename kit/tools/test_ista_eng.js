'use strict';
// ISTA's engineering part: misfire monitors, high-voltage battery, comparison of cylinders, recordings, settings, and the
// pages in the demo car and in cars of other kinds:   node kit/tools/test_ista_eng.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('./ista_harness');

const quiet = { info() {}, warn() {}, error() {} };
const later = (ms) => new Promise((r) => setTimeout(r, ms));
const be = (v, n) => { const out = []; let x = Math.round(v); if (x < 0) x += Math.pow(256, n); for (let i = n - 1; i >= 0; i--) out.push(Math.floor(x / Math.pow(256, i)) & 255); return out; };
async function until(fn, ms, what) { const end = Date.now() + ms; while (!fn()) { assert(Date.now() < end, 'in time: ' + what); await later(20); } }

/** a stand-in for the app: answers(addr, sid, data) -> bytes, null (silent) */
function fakeApp(units, answers) {
    const sent = [];
    const result = (u) => (!u ? { ok: false, why: 'silent' } : u[0] === 0x7F ? { ok: false, why: 'refused', nrc: u[2], uds: u } : { ok: true, uds: u });
    const app = {
        log: quiet, sent, units: { busy: false, get: (a) => (units[a] ? { addr: a, index: units[a] } : null) },
        link: {
            available: true, parked: false, drop() {},
            ask(a, sid, d, o) { sent.push([a, sid].concat(d)); const u = answers(a, sid, d); assert(!u || !o.accept || o.accept(u), 'its own reply is accepted'); return Promise.resolve(result(u)); },
            functional(sid, d) { sent.push([0xDF, sid].concat(d)); const m = new Map(); Object.keys(units).forEach((a) => { const u = answers(Number(a), sid, d, true); if (u) m.set(Number(a), u); }); return Promise.resolve(m); },
        },
    };
    return app;
}
const rec9 = (mid, n) => [0x46, mid, 0x0B, 0x24, 0, 99, 0, 0, 255, 255, mid, 0x0C, 0x24].concat(be(n, 2), [0, 0, 255, 255]);

async function misfires(js) {
    const { Misfires, monitorList } = require(path.join(js, 'svc_engine.js'));
    const run = async (app, done) => { const m = new Misfires(app); m.start(0); await until(() => done(m), 3000, 'misfires'); m.stop(); return m; };
    assert.deepStrictEqual(monitorList([0x78, 0, 0, 0]), [0xA2, 0xA3, 0xA4, 0xA5], 'first bit = A1');
    const full = (m) => m.known && m.counts.every((c) => c.state !== 'unread');

    // a four-cylinder: service 06, this cycle's count (0C), not the ten-cycle mean (0B)
    let app = fakeApp({ 0x12: '0F26E8' }, (a, sid, d) => (sid !== 6 ? [0x7F, sid, 0x31] : d[0] === 0xA0 ? [0x46, 0xA0, 0x78, 0, 0, 0] : rec9(d[0], d[0] === 0xA4 ? 300 : 0)));
    let m = await run(app, full);
    assert.strictEqual(m.cylinders, 4);
    assert.deepStrictEqual(m.counts.map((c) => c.n), [0, 0, 300, 0]);
    assert.deepStrictEqual(app.sent[0], [0x12, 0x06, 0xA2], 'asks the engine unit first');

    // only UDS: 22 F6 A2, records without the monitor id; 65535 = none; no list: counted until a refusal
    app = fakeApp({ 0x12: '0F26E8' }, (a, sid, d) => {
        if (sid === 6) return [0x7F, 6, 0x11];
        const c = d[1] - 0xA2;
        return d[1] === 0xA0 || c >= 6 ? [0x7F, 0x22, 0x31] : [0x62, 0xF6, d[1], 0x0C, 0x24].concat(be(c === 5 ? 65535 : c, 2), [0, 0, 255, 255]);
    });
    m = await run(app, full);
    assert.strictEqual(m.cylinders, 6);
    assert.deepStrictEqual(m.counts.map((c) => c.state), ['ok', 'ok', 'ok', 'ok', 'ok', 'bad'], '65535 is no count');

    // a V8 whose master has its bank only; and one whose second unit has all eight
    app = fakeApp({ 0x12: '0F242C', 0x13: '0F242C' }, (a, sid, d) => (d[0] === 0xA0 ? [0x46, 0xA0, 0x78, 0, 0, 0] : rec9(d[0], a === 0x13 ? 2 : 1)));
    m = await run(app, full);
    assert.deepStrictEqual(m.counts.map((c) => c.n), [1, 1, 1, 1, 2, 2, 2, 2], 'bank 2 after bank 1');
    app = fakeApp({ 0x12: '0F242C', 0x13: '0F242C' }, (a, sid, d) => (a === 0x12 ? [0x7F, sid, 0x11] : d[0] === 0xA0 ? [0x46, 0xA0, 0x7F, 0x80, 0, 0] : rec9(d[0], d[0] - 0xA2)));
    m = await run(app, full);
    assert.deepStrictEqual(m.counts.map((c) => c.n), [0, 1, 2, 3, 4, 5, 6, 7]);

    // only requests to all units are answered
    app = fakeApp({ 0x12: '0F26E8' }, (a, sid, d, all) => (!all ? null : d[0] === 0xA0 ? [0x46, 0xA0, 0x70, 0, 0, 0] : rec9(d[0], 5)));
    m = await run(app, full);
    assert.deepStrictEqual(m.counts.map((c) => c.n), [5, 5, 5]);

    // a V8's second unit without a list: asked for its own four, which then say why they are empty; one with all eight: only that
    app = fakeApp({ 0x12: '0F242C', 0x13: '0F242C' }, (a, sid, d) => (a === 0x13 ? [0x7F, sid, 0x31] : d[0] === 0xA0 ? [0x46, 0xA0, 0x78, 0, 0, 0] : rec9(d[0], 1)));
    m = await run(app, full);
    assert.deepStrictEqual(m.counts.map((c) => c.state), ['ok', 'ok', 'ok', 'ok', 'refused', 'refused', 'refused', 'refused']);
    app = fakeApp({ 0x12: '0F242C', 0x13: '0F242C' }, (a, sid, d) => (d[0] === 0xA0 ? [0x46, 0xA0, a === 0x13 ? 0x7F : 0x78, 0x80, 0, 0] : rec9(d[0], a)));
    m = await run(app, full);
    assert.deepStrictEqual(m.counts.map((c) => c.n), [0x13, 0x13, 0x13, 0x13, 0x13, 0x13, 0x13, 0x13], 'eight, not twelve');

    // the page left, or the transport busy, while it searches: says nothing about the car, and it searches again soon
    for (const lost of ['dropped', 'busy']) {
        app = fakeApp({ 0x12: '0F26E8' }, (a, sid) => [0x7F, sid, 0x11]);
        app.link.functional = () => (lost === 'dropped' ? Promise.resolve(undefined) : Promise.reject(new Error('transport refused: BUSY')));
        m = await run(app, (x) => x.triedAt > 0);
        assert.strictEqual(m.state, 'unread', lost); assert(m.pause <= 5000, lost + ': not five minutes');
    }
    // another car while it searches: the answer about the old one is dropped
    let free = null;
    app = fakeApp({ 0x12: '0F26E8' }, (a, sid) => [0x7F, sid, 0x11]); app.link.functional = () => new Promise((r) => { free = r; });
    m = new Misfires(app); m.start(0); await until(() => free, 2000, 'search'); m.reset(); m.stop(); free(new Map()); await later(60);
    assert.strictEqual(m.state, 'unread', 'nothing of the old car');

    // refused everywhere: the car has none; silent: not the same word; neither gives a cylinder count
    m = await run(fakeApp({ 0x12: '0F2670' }, (a, sid, d, all) => (all ? null : [0x7F, sid, 0x11])), (x) => x.state !== 'unread');
    assert.strictEqual(m.state, 'absent'); assert.strictEqual(m.cylinders, null);
    m = await run(fakeApp({ 0x12: '0F2670' }, () => null), (x) => x.state !== 'unread');
    assert.strictEqual(m.state, 'silent');
    // asleep: nothing is sent
    app = fakeApp({ 0x12: '0F26E8' }, () => { throw new Error('asked'); }); app.link.parked = true;
    m = new Misfires(app); m.start(0); await later(150); m.stop();
    assert.strictEqual(app.sent.length, 0, 'an asleep car is not asked');
}

function compared(js) {
    const { compare, shown, History } = require(path.join(js, 'svc_engine.js'));
    let c = compare([1, 1, 4, null], 0.5);
    assert.strictEqual(c.out, 2); assert.strictEqual(c.mean, 2); assert.strictEqual(c.range, 3); assert.strictEqual(c.dev[3], null);
    assert.strictEqual(compare([1, 1.1, 1], 0.5).out, null, 'within the jitter nobody stands out');
    assert.strictEqual(compare([1, 9, null], 0.5).out, null, 'two values have no odd one');
    assert.strictEqual(compare([null, null], 0), null);
    const app = { link: { available: true, parked: false } }, now = Date.now();
    assert.strictEqual(shown(app, { state: 'ok', n: 1, t: now }).ok, true);
    assert.strictEqual(shown(app, { state: 'ok', n: 1, t: now - 7000 }).word, 'eng.w.old', 'an old number is not shown');
    assert.strictEqual(shown(app, { state: 'ok', n: 1, t: now + 3600000 }).word, 'eng.w.old', 'the clock was set back: its age is not known');
    ['unread', 'silent', 'refused', 'absent', 'bad'].forEach((s) => { const v = shown(app, { state: s, n: 5 }); assert(!v.ok && v.word === 'eng.w.' + s && v.n === undefined); });
    app.link.parked = true; assert.strictEqual(shown(app, { state: 'silent' }).word, 'eng.w.parked');
    app.link.available = false; assert.strictEqual(shown(app, { state: 'ok', n: 1, t: now }).word, 'eng.w.link', 'nothing is shown without the link');
    const h = new History();
    h.note('a', { state: 'ok', n: 1, t: now - 80000 }); h.note('a', { state: 'ok', n: 2, t: now }); h.note('a', { state: 'ok', n: 2, t: now }); h.note('a', { state: 'bad', t: now + 1 });
    assert.deepStrictEqual(h.points('a'), [[now, 2]], 'one point a reading, a minute kept');
}

async function highVoltage(js) {
    const { HvBattery, field, cellList } = require(path.join(js, 'eng_hv.js'));
    assert.strictEqual(field([0x89, 0xB6], { at: 0, bytes: 2, k: 0.01, min: 150, max: 500 }).toFixed(2), '352.54');
    assert.strictEqual(field([0xFF, 0xFF, 0xF6, 0x3C], { at: 0, bytes: 4, k: 0.01, min: -800, max: 800, signed: true }).toFixed(2), '-25.00');
    assert.strictEqual(field([0, 0], { at: 0, bytes: 2, k: 0.1, min: 0.5, max: 100 }), null, 'zeros of an electric car are no charge');
    assert.strictEqual(field([1], { at: 0, bytes: 2, k: 1, min: 0, max: 999 }), null, 'too short');
    const c = [3700, 3712, 3690].reduce((a, v) => a.concat(be(v, 2)), []);
    assert.deepStrictEqual(cellList(c.concat([0x7F, 0xFF, 0x7F, 0xFF])), [3.7, 3.712, 3.69], 'empty slots cut off');
    assert.strictEqual(cellList([0x7F, 0xFF, 0x0E, 0x74, 0x7F, 0xFF, 0x7F, 0xFF, 0x7F, 0xFF, 0x7F, 0xFF]), null, 'mostly empty: not a cell list');

    const data = { DDBC: be(0, 2), E5CE: be(2422, 2).concat(be(2384, 2), be(2469, 2)), E54D: be(35000, 2), E561: be(-10000, 4), E554: c.concat([0x7F, 0xFF]), DDC0: be(2510, 2).concat(be(2830, 2), be(2660, 2)) };
    const app = fakeApp({ 0x07: '0F2890' }, (a, sid, d) => { const k = be(d[0] * 256 + d[1], 2).map((b) => (b + 256).toString(16).slice(1)).join('').toUpperCase(); return data[k] ? [0x62, d[0], d[1]].concat(data[k]) : [0x7F, 0x22, 0x31]; });
    const hv = new HvBattery(app); hv.start();
    await until(() => ['soc', 'kw', 'cells', 'tmax'].every((k) => hv.get(k).state === 'ok') && hv.get('soh').state === 'absent', 4000, 'battery'); hv.stop();
    assert.strictEqual(hv.get('soc').n.toFixed(2), '24.22', "the second identifier when the first one's answer is not plausible");
    assert.strictEqual(hv.get('kw').n.toFixed(1), '35.0', 'current out of the battery is negative, power out positive');
    assert.strictEqual(hv.get('cells').n.toFixed(0), '22'); assert.strictEqual(hv.list.lo, 2); assert.strictEqual(hv.list.hi, 1);
    assert.strictEqual(app.sent.filter((s) => s[2] === 0xDD && s[3] === 0xB4).length, 3, 'refused as missing three times running (one may be another app\'s answer): then left alone');
    // one refusal among answers takes nothing away
    let heard = 0; const app2 = fakeApp({ 0x07: '0F2890' }, (a, sid, d) => (d[0] === 0xDD && d[1] === 0xB4 ? (heard++ % 2 ? [0x62, 0xDD, 0xB4].concat(be(35000, 2)) : [0x7F, 0x22, 0x31]) : null)), hv2 = new HvBattery(app2); for (let i = 0; i < 3; i++) await hv2._read(0);
    assert.strictEqual(hv2.get('v').n, 350); assert.strictEqual(hv2.st[0].pick, 0); assert.deepStrictEqual(hv2.st[0].gone, {});
    assert(app.sent.every((s) => s[0] === 7 && s[1] === 0x22), 'reads only');
    assert(hv.take({ cmin: { at: 0, bytes: 2, k: 0.001, min: 2.5, max: 4.4 }, cmax: { at: 2, bytes: 2, k: 0.001, min: 2.5, max: 4.4 } }, be(3650, 2).concat(be(3700, 2)))); assert.strictEqual(hv.list, null, 'no old cells beside newer limits');
}

/** the reader of measured values: refusals of other apps, a unit silent for a while, requests for several values */
async function reader(js) {
    const { UnitValues } = require(path.join(js, 'values.js')), { Link } = require(path.join(js, 'link.js')), cat = require(path.join(js, 'kit', 'pack.js')).open(path.join(js, 'live_data', 'builtin'));
    const car = { sent: [], silent: false, many: true, refuse: 0 }; let frame = null, real = Date.now, skip = 0;
    const one = (d) => { const e = v.entryOf(0x12, 0x22, d[0] * 256 + d[1]); return [d[0], d[1]].concat(new Array(e ? e.f.reduce((m, f) => Math.max(m, f.at + (f.len || { u8: 1, s8: 1, u16: 2, s16: 2, u32: 4, s32: 4, f32: 4 }[f.t] || 1)), 0) : 2).fill(1)); };
    const signals = { holdPolls() {}, watch: () => Promise.resolve({}), proxy: () => Promise.resolve({}), on: (p, n, fn) => { frame = fn; return Promise.resolve(); }, onAvailable: (p, fn) => { fn(true); return Promise.resolve(); }, call: (p, m, q) => {
        const d = Array.from(q.udsData); car.sent.push(d); if (car.silent || (car.deaf && q.serviceID === 1) || (d.length > 2 && !car.many)) return Promise.resolve('NO_ERROR');
        const u = q.serviceID !== 0x22 || car.refuse-- > 0 ? [0x7F, q.serviceID, 0x31] : [0x62].concat.apply([0x62], d.reduce((a, b, i) => (i % 2 ? a : a.concat([one([b, d[i + 1]])])), []));
        setImmediate(() => frame({ errorCode: 'NO_ERROR', udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, 0x12, 0, 0].concat(u)) })); return Promise.resolve('NO_ERROR');
    } };
    const link = await new Link({ signals, log: quiet }).init(), v = new UnitValues({ link, log: quiet, cat }), ids = ['Engine speed', 'Engine torque', 'Oil pressure', 'Lambda target', 'Boost target (absolute)', 'High pressure fuel target'].map((n) => '12:' + n);
    v.setUnits(new Map([[0x12, '0F26E8']])); let u = v.units[0x12]; const id = ids[0], key = v.list(0x12, true).find((x) => x.id === id).source.split(' ')[0], phys = link.diag.physical.bind(link.diag);
    link.diag.physical = (a, s, d, ms, x, o) => phys(a, s, d, 40, x, o);               // (time limits cut short)
    Date.now = () => real() + skip;
    try {
        v.want = [id]; const step = async (n) => { for (let i = 0; i < n; i++) { skip += 200; await v.step(); } };
        await step(1); assert(v.get(id).state !== 'unread', 'read'); assert.strictEqual(u.res[key].ok, 1);
        car.refuse = 2; await step(2); assert.strictEqual(u.res[key].ok, 1, 'the number stays while it is asked again'); await step(1); assert.strictEqual(u.no[key], 0);
        u.res = {}; car.refuse = 2; await step(2); assert.strictEqual(v.get(id).state, 'unread', 'two refusals are not "the car has none"'); await step(1); assert.strictEqual(u.res[key].ok, 1);
        u.res = {}; car.refuse = 3; await step(3); assert(u.res[key].nrc === 0x31, 'three in a row are'); await step(3); skip += 31000; await step(1); assert.strictEqual(u.res[key].ok, 1, 'and that is asked again too');
        // silent through an ignition cycle: not the end of requests for several values, and read again without anybody's help
        v.want = ids; await step(ids.length + 3); const several = () => car.sent.slice(-6).some((d) => d.length > 2); assert(several(), 'several in one request'); assert.strictEqual(u.multi, true);
        car.silent = true; await step(30); assert(link.misses[0x12] >= 5 && u.multi !== false); const n = car.sent.length; await step(3); assert.strictEqual(car.sent.length, n, 'left alone for some seconds'); skip += 8500; await step(1); assert.strictEqual(car.sent.length, n + 1, 'then one try'); await step(2); assert.strictEqual(car.sent.length, n + 1);
        car.silent = false; skip += 8500; await step(ids.length + 6); assert(ids.every((q) => u.res[v.list(0x12, true).find((x) => x.id === q).source.split(' ')[0]].ok), 'all of them again'); assert(several()); assert.strictEqual(link.misses[0x12], 0);
        // the services of OBD: silence is not "has none" while the unit is silent altogether, but is when it answers all else
        const load = '12:Time since engine start'; v.setUnits(new Map([[0x12, '']])); v.setUnits(new Map([[0x12, '0F26E8']])); const w = v.units[0x12]; v.want = [id, load]; car.silent = true; for (let i = 0; i < 40; i++) { skip += 1000; await v.step(); } assert.strictEqual(w.obd, null); assert(v.get(load).state !== 'absent');
        car.silent = false; car.deaf = true; for (let i = 0; i < 40 && !w.obd; i++) { skip += 1000; await v.step(); } assert.deepStrictEqual(w.obd, []); assert.strictEqual(w.res[key].ok, 1); car.deaf = false; v.setUnits(new Map([[0x12, '']])); v.setUnits(new Map([[0x12, '0F26E8']])); u = v.units[0x12]; v.want = ids; await step(ids.length + 4); assert(several());
        // a unit that never answers several at once is asked for one at a time, and now and then again; identifying starts afresh
        car.many = false; await step(40); assert.strictEqual(u.multi, false); assert(!several()); car.many = true; await step(3); assert(!several()); skip += 61000; await step(3); assert(several());
        car.many = false; await step(40); assert.strictEqual(u.multi, false); v.setUnits(new Map([[0x12, '0F26E8']])); assert(v.units[0x12] === u && u.multi === null);
    } finally { Date.now = real; }
}
/** the same value has the same name on every page, and a target is a target everywhere */
function sameNames(js) {
    const E = require(path.join(js, 'str_eng.js')), U = require(path.join(js, 'str_unit.js')), S = require(path.join(js, 'strings.js')), was = S.lang;
    ['zh', 'en'].forEach((l) => { S.lang = l; Object.keys(E.NAMES).concat(Object.keys(E.CYLINDER).map((k) => k + ', cylinder 3')).forEach((k) => assert.strictEqual(E.nameOf(k), U.name(k))); Object.keys(E.WORDS).forEach((k) => assert.strictEqual(E.wordOf(k), U.word(k))); });
    S.lang = was;
    const zh = Object.keys(S.table).map((k) => S.table[k][0]).concat(Object.keys(E.NAMES).map((k) => E.NAMES[k][0]), Object.keys(E.CYLINDER).map((k) => E.CYLINDER[k][0]));
    [/目标值/, /自适应/, /断火/, /电池芯/, /荷电/, /电瓶/, /捕集/].forEach((re) => assert.deepStrictEqual(zh.filter((q) => re.test(q)), [], 'a second word for the same thing'));
    assert.strictEqual(E.WORDS.Open, '分离');
}

async function recordings(js) {
    const { Recorder, usbStick } = require(path.join(js, 'svc_log.js'));
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ista-log-')), dir = path.join(base, 'logs');
    let t = 1000, free = 5000, v = {}, ended = [];
    const r = new Recorder({ base, log: quiet, get: (id) => v[id] || { state: 'unread' }, now: () => t, space: (cb) => cb(free), onStop: (why) => ended.push(why) });
    const cols = [{ id: 'a', name: 'Engine speed', u: 'rpm', d: 0 }, { id: 'b', name: 'Oil "sump"', u: '°C', d: 1 }];
    const begin = (demo) => { const e = r.start(cols, demo); clearInterval(r.timer); return e; };
    const read = () => fs.readFileSync(path.join(dir, r.cur ? r.cur.file : r.last.file), 'utf8');
    assert.strictEqual(r.start([], false), 'eng.err.none');
    assert.strictEqual(begin(false), null);
    const wall = Date.now();
    v = { a: { state: 'ok', n: 812.4, d: 0, t: wall }, b: { state: 'refused' } };
    r.tick(); t += 50; r.tick();                                                        // the second time nothing is new
    v.b = { state: 'ok', n: 90, d: 1, t: wall + 5 }; t += 50; r.tick();
    v.a = { state: 'ok', text: 'D, "sport"', t: wall + 9 }; v.b.t = wall - 9000; t += 50; r.tick();      // a text, and a value that is too old
    r.stop('user');
    assert.strictEqual(read(), '\ufeff"Time (s)","Engine speed (rpm)","Oil ""sump"" (°C)"\n0.000,812,\n0.100,812,90.0\n0.150,"D, ""sport""",\n');
    assert.deepStrictEqual([r.list()[0].rows, r.list()[0].ms, r.list()[0].demo, r.last.why], [3, 150, false, 'user']);
    const fresh = () => { v = { a: { state: 'ok', n: 1, d: 0, t: Date.now() } }; };
    const again = async (demo) => { assert.strictEqual(begin(demo), null); };             // (all within a second: each has its own name)
    // the limits
    await again(true); assert(/^DEMO-/.test(r.cur.file) && /DEMO DATA/.test(read()), 'made-up data says so in name and header');
    fresh(); t += 30 * 60000; r.tick(); assert.strictEqual(ended.pop(), 'time');
    await again(); fresh(); r.cur.size = 8 * 1024 * 1024; r.tick(); assert.strictEqual(ended.pop(), 'size');
    await again(); fresh(); free = 50; t += 15001; r.tick(); assert.strictEqual(ended.pop(), 'space'); assert.strictEqual(r.start(cols), 'eng.err.space'); free = 5000; r._look();
    await again(); v = {}; t += 60001; r.tick(); assert.strictEqual(ended.pop(), 'data', 'a minute without data ends it');
    await again(); fresh(); r.tick(); r.save(); assert(r.on && read().split('\n').length === 3, 'save() leaves it running'); fs.unlinkSync(path.join(dir, r.cur.file)); fs.mkdirSync(path.join(dir, r.cur.file)); v.a.t++; t += 1001; r.tick();
    assert(!r.on && ended.pop() === 'write', 'a file that cannot be written ends it'); fs.rmdirSync(path.join(dir, r.last.file));
    // ten are kept, made-up ones go first, nothing foreign is touched
    fs.readdirSync(dir).forEach((f) => fs.unlinkSync(path.join(dir, f)));
    for (let i = 0; i < 11; i++) fs.writeFileSync(path.join(dir, (i === 8 ? 'DEMO-' : '') + '20260101-0000' + (10 + i) + '.csv'), 'x');
    fs.writeFileSync(path.join(dir, 'mine.csv'), 'x'); r.files = null;
    await again(); r.stop('user');
    const names = r.list().map((f) => f.file);
    assert.strictEqual(names.length, 10); assert(!names.some((f) => /^DEMO/.test(f)) && names.indexOf('20260101-000010.csv') < 0 && names.indexOf('20260101-000012.csv') >= 0, 'the oldest go');
    assert.strictEqual(r.list()[9].ms, null, 'one without its notes is still listed');
    await again(true); r.stop('user'); await again(true); r.stop('user');
    assert.deepStrictEqual([r.list().filter((f) => f.demo).length, r.list().filter((f) => !f.demo).length], [1, 10], 'made-up data never pushes a real recording out');
    r.remove(r.list().find((f) => f.demo).file);
    assert.strictEqual(r.remove('mine.csv'), false); assert.strictEqual(r.remove('../x.csv'), false); assert(fs.existsSync(path.join(dir, 'mine.csv')));
    // the stick
    assert.strictEqual(usbStick('/dev/sda1 /media/usb0 vfat rw,nosuid 0 0\n'), '/media/usb0'); assert.strictEqual(usbStick('/dev/sda1 /media/usb0 vfat ro 0 0\n/dev/x / ext4 rw 0 0'), null);
    r.usb = () => null; assert.strictEqual((await r.toUsb(names[0])).key, 'eng.log.nousb');
    const stick = path.join(base, 'usb'); fs.mkdirSync(stick); r.usb = () => stick;
    for (let i = 0; i < 2; i++) assert.deepStrictEqual(await r.toUsb(names[0]), { ok: true, key: 'eng.log.copied', arg: 'ISTA' });
    assert.strictEqual(fs.readFileSync(path.join(stick, 'ISTA', names[0]), 'utf8'), fs.readFileSync(path.join(dir, names[0]), 'utf8'));
    r.usb = () => path.join(base, 'gone'); assert.strictEqual((await r.toUsb(names[0])).key, 'eng.err.usb');
    require('child_process').execFileSync('rm', ['-rf', base]);
}

/** every Chinese character has its glyph, both languages are there, no key is used that does not exist */
function texts(js) {
    const S = require(path.join(js, 'strings.js')), N = require(path.join(js, 'str_eng.js'));
    const glyphs = JSON.parse(fs.readFileSync(path.join(__dirname, '../localization/fonts/diagnostic-zh-CN.json'), 'utf8')).sizes[0].glyphs;
    const label = JSON.parse(fs.readFileSync(path.join(__dirname, '../runtime/fonts/label.json'), 'utf8')).sizes[0].glyphs;
    const check = (s, set) => Array.from(s).forEach((c) => assert(c === '\n' || set[c.charCodeAt(0)], 'no glyph for ' + c + ' in: ' + s));
    Object.keys(S.table).filter((k) => /^eng\./.test(k)).forEach((k) => { check(S.table[k][0], glyphs); check(S.table[k][1], label); });
    Object.keys(N.NAMES).forEach((k) => { check(N.NAMES[k][0], glyphs); check(N.NAMES[k][1] || k, label); });
    Object.keys(N.WORDS).forEach((k) => check(N.WORDS[k], glyphs));
    const src = fs.readdirSync(js).filter((f) => /^(eng_|page_eng|page_settings|part_eng|svc_engine|svc_log)/.test(f)).map((f) => fs.readFileSync(path.join(js, f), 'utf8')).join('\n');
    (src.match(/'(eng|h|k|err|tab)\.[A-Za-z0-9.]+'/g) || []).map((s) => s.slice(1, -1)).filter((k) => !/\.$/.test(k)).forEach((k) => assert(S.table[k], 'text missing: ' + k));
    assert(!/\?\.[a-z(\[]|\?\?|catch \{|\.(flat|flatMap|matchAll|finally|fromEntries|replaceAll|at)\(|\\p\{|\d_\d/.test(src.replace(/^.*this\.at\(.*$/gm, '')), 'Node 8 syntax');
}

/** the pages; h: demo car */
async function pages(h) {
    const eng = h.app.svc.eng, car = h.app.link.diag, sent = [], phys = car.physical.bind(car);
    car.physical = (a, sid, d, ...x) => { sent.push([a, sid].concat(d)); return phys(a, sid, d, ...x); };
    const fits = (what) => {
        assert.deepStrictEqual(h.overflow(), [], what + ' runs off the screen');
        h.texts().filter((q) => q.y > 190 && q.y < 660).forEach((q) => { assert(q.x >= 12 && q.x + q.w <= 1908 && q.y <= 630, what + ' leaves its box: ' + JSON.stringify(q)); assert(q.size >= 22, what + ' too small: ' + q.s); });
    };
    h.shell.open('eng', 'cyl');
    await until(() => eng.misfires.known, 6000, 'cylinders');
    await h.wait(1500);
    assert.strictEqual(eng.misfires.cylinders, 6); assert.strictEqual(h.app.values.cylinders, 6, 'the other pages know it too');
    assert(h.has(/气缸 4 偏离平均值最多/), 'cylinder 4 stands out');
    for (let i = 0; i < 7; i++) { fits('cylinders ' + i); if (i === 1) h.press(); h.turn(1); }
    assert.strictEqual(eng.own.length, 6, 'the knob puts a quantity of every cylinder on the selection');
    h.tap(100, 231 + 57 + 20); assert.strictEqual(h.shell.page.list('cyl').sel, 1); h.tap(100, 231 + 57 + 20); assert.strictEqual(eng.own.length, 0, 'tapped twice: off again');

    h.tilt('E'); assert.strictEqual(h.shell.sub, 'mix'); await h.wait(1500);
    for (let i = 0; i < 25; i += 4) { fits('mixture ' + i); h.turn(4); }
    h.tilt('E'); assert.strictEqual(h.shell.sub, 'road'); await h.wait(200); fits('road test');
    h.tilt('E'); assert.strictEqual(h.shell.sub, 'log'); await h.wait(300);

    // what fails goes along each time, without holding up the others or being forgotten
    const all = ['a', 'b', 'c', 'd'], st = { a: { state: 'ok', t: Date.now() }, b: { state: 'refused' }, c: { state: 'silent' }, d: { state: 'ok', t: Date.now() } }, V = h.app.values, get0 = V.get;
    V.get = (id) => st[id]; assert.deepStrictEqual(eng.due(all, null, 600), all); assert.deepStrictEqual(eng.due(all, ['a'], 600), ['a', 'b', 'c']); st.d.t -= 700; assert.deepStrictEqual(eng.due(all, ['a'], 600), ['a', 'b', 'c', 'd']); V.get = get0;

    // a recording goes on over the other pages, survives the service functions being switched off, and ends with the app
    h.press(); assert(eng.rec.on); await h.wait(700); fits('log');
    h.press(); assert(!eng.rec.on);
    h.turn(1); h.press(); assert.strictEqual(h.settings.get('logPreset'), 'boost'); h.turn(-1); h.press(); assert(eng.rec.on);
    h.turn(1); h.press(); assert.strictEqual(h.settings.get('logPreset'), 'boost', 'the signals stay while it records'); h.turn(-1);
    h.shell.open('tree', 'all'); const before = eng.rec.rows; await h.wait(900); assert(eng.rec.rows > before + 3, 'records on another page: ' + (eng.rec.rows - before));
    h.set('allowWrites', true); h.set('allowWrites', false); assert(eng.rec.on, 'a recording does not act on the car');
    h.show(false); assert(!eng.rec.on && eng.rec.last.why === 'hidden', 'ends when hidden');
    await later(500); const n = sent.length; await later(700); assert.strictEqual(sent.length, n, 'nothing is read while hidden');
    h.show(true); h.shell.open('eng', 'log'); h.press(); assert(eng.rec.on); h.panic(true); assert(!eng.rec.on, 'Stop all ends it'); h.panic(false);
    assert.strictEqual(eng.rec.list().length, 3); assert(eng.rec.list().every((f) => f.demo));
    // by touch: the first tap selects, the second acts
    const row = (i) => h.tap(300, 231 + 57 * i + 28), L = h.shell.page.list('log');
    row(1); assert.strictEqual(L.sel, 1); assert.strictEqual(h.settings.get('logPreset'), 'boost'); row(1); assert.strictEqual(h.settings.get('logPreset'), 'ign');
    row(0); assert(!eng.rec.on); row(0); assert(eng.rec.on); await h.wait(300); row(0); assert(!eng.rec.on);
    row(2); assert(/^DEMO-/.test(eng.rec.list()[0].file)); h.tap(1700, 590); assert(h.shell.dlg, 'Delete in the panel asks'); h.tap(1260, 570); assert.strictEqual(eng.rec.list().length, 3); row(0);
    // a selection kept from another car: only what this one has
    h.set('logOwn', ['12:Lambda', '13:Lambda', '77:x']); h.set('logPreset', 'own'); assert.deepStrictEqual(eng.page.view('log').ids(), ['12:Lambda']); h.set('logPreset', 'engine');
    // delete: the dialog, then the question, cancel by default
    h.turn(2); h.press(); fits('file'); h.turn(2); h.press(); h.press(); assert.strictEqual(eng.rec.list().length, 3, 'cancel is the first choice');
    h.press(); h.turn(2); h.press(); h.turn(1); h.press(); assert.strictEqual(eng.rec.list().length, 2);

    h.shell.open('eng', 'hv'); assert.strictEqual(h.shell.sub, 'hv', '48 V answered'); await h.wait(900); assert(h.has(/^48 V 电池$/)); fits('48 V');
    // settings
    h.shell.open('eng', 'settings');
    h.turn(1); h.press(); assert(h.shell.dlg && h.settings.get('allowWrites') === false, 'asks first'); h.press(); assert.strictEqual(h.settings.get('allowWrites'), false, 'cancel is the first choice');
    h.press(); h.turn(1); h.press(); assert.strictEqual(h.settings.get('allowWrites'), true); h.press(); assert.strictEqual(h.settings.get('allowWrites'), false, 'off at once');
    h.turn(1); h.press(); assert.strictEqual(h.settings.get('history'), true); h.press();
    h.turn(1); h.press(); h.turn(1); h.press(); assert.strictEqual(h.settings.get('roadWeight'), 1800, 'the weight a step at a time'); assert(h.has(/^1800 kg$/)); fits('weight'); h.turn(1); h.press(); assert(!h.shell.dlg);
    h.turn(1); h.press(); assert.strictEqual(h.settings.get('calPage'), true, 'the calibration page'); h.press(); assert.strictEqual(h.settings.get('calPage'), false);
    const at = (key) => { const v = eng.page.view('settings'); h.shell.page.list('settings').select(v.rows().findIndex((x) => x.key === key)); };
    let armed = 0, on = 0; h.ctx.kitFirstRows = () => [{ value: () => (armed ? 'Press again to stop every app' : "Stops every app's work on the car"), open: () => { if (armed) { on++; armed = 0; } else armed = 1; } }];
    at('stop'); h.press(); assert(h.has(/请再按一次/)); h.press(); assert.strictEqual(on, 1, 'Stop all after the second press');
    delete h.ctx.kitFirstRows; assert(h.has(/此环境中不可用/));
    h.turn(1); h.press(); assert(h.has(/实车验证情况/)); h.press();
    h.turn(-9);
    h.press(); assert.strictEqual(h.settings.get('uiLang'), 'en'); h.shell.note = null;
    for (const s of ['cyl', 'mix', 'road', 'log', 'hv', 'settings']) { h.shell.open('eng', s); await h.wait(120); fits('English ' + s); for (let i = 0; i < 6; i++) { h.turn(1); fits('English ' + s + ' ' + i); } assert(!h.texts().some((q) => /[\u4e00-\u9fff]/.test(q.s) && q.s !== '中文'), 'English only: ' + s); }
    h.shell.open('eng', 'cyl'); h.turn(-6); h.turn(2); await h.wait(500); fits('English knock');
    // the tab shown goes with its unit (another car): the first one takes over and reads
    h.shell.open('eng', 'hv'); await h.wait(300); h.app.units.map.delete(2); h.app.units.map.delete(0x54); await h.wait(500);
    assert.strictEqual(h.shell.sub, 'cyl'); assert.strictEqual(h.shell.page.cur.id, 'cyl', 'the tab that shows is the one that reads');
    assert(sent.every((s) => [0x22, 0x01, 0x06].indexOf(s[1]) >= 0), 'the engineering part only reads');
    assert.deepStrictEqual(h.logs.filter((l) => /^error/.test(l)), []);
}

/** a diesel without a table: no numbers, no per-cylinder values, and it says so */
async function diesel(js) {
    const { DemoCar } = require(path.join(js, 'democar.js'));
    const car = new DemoCar([{ units: [[0x12, '0F2670']], reply: (c, a, sid, d) => (sid === 0x22 && d[0] === 0xF1 ? undefined : [0x7F, sid, sid === 0x22 ? 0x31 : 0x11]) }]);
    const h = await start({ demo: 'off', signals: car.signals(5) });
    await until(() => h.app.units.tried && !h.app.units.busy, 7000, 'units');
    h.shell.open('eng', 'cyl'); await h.wait(400);
    assert.deepStrictEqual(h.shell.page.subs().map((s) => s.id), ['cyl', 'mix', 'road', 'log', 'settings'], 'no high-voltage page');
    assert(h.has(/没有已验证的逐缸测量值/));
    h.turn(5); await h.wait(1500); assert(h.has(/不提供失火监测/));
    assert(!h.texts().some((q) => q.x > 560 && q.y > 240 && q.y < 640 && /^[-+]?\d+(\.\d+)?$/.test(q.s)), 'no number');
    h.shell.open('eng', 'log'); await h.wait(100); h.press(); h.show(false); h.stop();
}

(async () => {
    const h = await start({ demo: 'on' }), js = h.js;
    texts(js); sameNames(js); compared(js);
    await Promise.all([misfires(js), highVoltage(js), recordings(js)]);
    await reader(js);                                       // (it moves the clock: by itself)
    await until(() => h.app.units.list.length && !h.app.units.busy, 8000, 'demo car');
    await pages(h); h.show(false); h.stop();
    await diesel(js);
    console.log('test_ista_eng: ok');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
