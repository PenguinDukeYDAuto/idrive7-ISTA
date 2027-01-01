'use strict';
/**
 * apps/yd_ista, the control unit pages: names, decoding (the notes' vectors), the gearbox reader, tyres, transfer case,
 * cluster, and the pages worked with knob and finger. A stand-in car (the app's own DemoCar behind a transport that counts)
 * takes the place of the real one, so "demo off" runs too.   node kit/tools/test_ista_unit.js
 */
const assert = require('assert');
const path = require('path');
const { fork } = require('child_process');
const H = require('./ista_harness');

const READS = [0x22, 0x01, 0x06, 0x09, 0x19];
let done = 0;
const ok = (name) => { done++; if (process.env.VERBOSE) console.log('ok ' + name); };
const s16 = (n) => { const x = n < 0 ? n + 65536 : n; return [x & 255, x >> 8]; };

/** a car for "demo off": parts as in the demo; kombi: what KombiIF sends; log of every request */
function car(js, parts, o) {
    const { DemoCar } = require(path.join(js, 'democar.js')), c = new DemoCar(parts), s = c.signals(4), call = s.call;
    s.requests = []; s.kombi = 0; s.up = true;
    s.call = (p, m, q) => { s.requests.push({ to: q.targetAddress, sid: q.serviceID, data: Array.from(q.udsData), t: Date.now() }); return s.up ? call(p, m, q) : Promise.resolve('NO_ERROR'); };
    s.watch = (iface, inst, fns) => {
        if (iface === 'de.bmw.infotainment.KombiIF') { s.kombi++; s.send = fns.statusRangeTankStatus; if (o && o.kombi) fns.statusRangeTankStatus(o.kombi); return Promise.resolve({ available: true, shutdown: () => { s.kombi--; return Promise.resolve(); } }); }
        return Promise.resolve({ iface, available: false, proxy: null, error: 'none', shutdown: () => Promise.resolve() });
    };
    s.hasNative = () => true;                  // "auto" is not the demo here
    s.car = c;
    return s;
}
const until = async (h, fn, ms, what) => { const end = Date.now() + (ms || 6000); while (!fn()) { if (Date.now() > end) throw new Error('waited in vain: ' + what); await h.wait(50); } };
/** the texts of the content stay in their box: the frame, and nothing drawn left of its table */
function tidy(h, what) {
    assert.deepStrictEqual(h.overflow(), [], what);
    h.texts().filter((q) => q.y > 185 && q.y < 645).forEach((q) => assert(q.x >= 14 && q.x + q.w <= 1906, what + ': ' + q.s + ' ' + q.x + ' + ' + q.w));
    assert(!h.shell.page.failed, what + ' was drawn');
    assert(!h.has(/undefined|NaN|\[object|^u\./), what + ': ' + JSON.stringify(h.texts().filter((q) => /undefined|NaN|\[object|^u\./.test(q.s))));
}

/* ---------- names ---------- */
function names(js) {
    const at = (f) => require(path.join(js, f)), { UnitValues } = at('values.js'), N = at('str_unit.js'), S = at('strings.js');
    const v = new UnitValues({ link: {}, log: console, cat: at('kit/pack.js').open(path.join(js, 'live_data', 'builtin')) }), index = v.index, seen = {}, groups = {}, words = {};
    Object.keys(index).forEach((k) => {
        const addr = parseInt(k, 16);
        v.setUnits(new Map([[addr, k.split(' ')[1]]]));
        v.list(addr, true).forEach((x) => { seen[x.name] = 1; groups[x.group] = 1; });
        const u = v.units[addr];
        v._items(u).forEach((x) => {
            Object.keys(x.it.map || {}).forEach((q) => { words[x.it.map[q]] = 1; });
            (x.minus || x.c).forEach((r) => { const e = u.entries[r.key], f = e.e.f[r.field], t = f.e && e.enums[f.e]; Object.keys(t || {}).forEach((q) => { words[t[q]] = 1; }); });
        });
    });
    assert(Object.keys(seen).length > 180);
    Object.keys(seen).forEach((n) => assert(N.chinese(n), 'no Chinese name: ' + n));
    Object.keys(groups).forEach((n) => assert(N.GROUPS[n], 'no Chinese group: ' + n));
    Object.keys(words).filter((n) => !/^\d+$|^[PRNDM]$/.test(n)).forEach((n) => assert(N.WORDS[n], 'no Chinese word: ' + n));
    // no two values of a unit under one name
    [[0x12, '0F26E8'], [0x12, '0F242C'], [0x13, '0F242C'], [0x18, '0F25D0']].forEach((q) => { v.setUnits(new Map([q])); const all = v.list(q[0], true).map((x) => N.chinese(x.name)); assert.strictEqual(new Set(all).size, all.length); });
    ok('names');
    const glyphs = require('../localization/fonts/diagnostic-zh-CN.json').sizes[0].glyphs, all = Object.keys(S.table).filter((k) => /^u\./.test(k)).map((k) => S.table[k][0]).concat(Object.keys(seen).map(N.chinese), Object.keys(N.GROUPS).map((k) => N.GROUPS[k]), Object.keys(N.WORDS).map((k) => N.WORDS[k]));
    all.join('').split('').forEach((c) => assert(c.charCodeAt(0) < 128 || glyphs[c.charCodeAt(0)], 'not in the atlas: ' + c));
    ok('glyphs');
}

/* ---------- gearbox reader ---------- */
async function gearbox(js) {
    const { Gearbox, VARIANTS } = require(path.join(js, 'svc_gearbox.js')), Z = require(path.join(js, 'zf8hp', 'catalog.js'));
    const make = (index, answer) => {
        const asked = [], app = { units: { get: () => ({ index }) }, link: { drop() {}, ask: (a, sid, d) => { assert.strictEqual(a, 0x18); assert.strictEqual(sid, 0x22); const did = ((d[0] << 8) | d[1]).toString(16).toUpperCase(); asked.push(did); return Promise.resolve(answer(did, d)); } } };
        return { g: new Gearbox(app), asked, app };
    };
    const good = (d, data) => ({ ok: true, uds: [0x62].concat(d, data) });
    let x = make('0F25D0', (did, d) => good(d, did === '413A' ? [].concat.apply([], [-70, 35, -90, -125, 45].map(s16)) : did === '4130' ? [1, 0, 2, 0, 3, 0, 4, 0] : did === '4441' ? [].concat.apply([], Z.ranges.map((r, i) => [0, 0, 14, 16 + i])) : did === '4110' ? new Array(64).fill(0).map((z, i) => (i ? 5 : 0xF6)) : did === '41B6' ? new Array(448).fill(0).map((z, i) => (i >= 64 && i < 128 ? 0xFE : 1)) : did === '4133' ? [9, 0, 8, 0, 7, 0, 6, 0, 5, 0, 4, 0, 3, 1] : [0]));
    await x.g.load(['413A', '4130', '4441', '4110', '41B6', '4133']);
    assert.deepStrictEqual(x.g.get('413A').values, [-70, 35, -90, -125, 45]);                  // s16, little endian
    assert.strictEqual(x.g.get('4130').state, 'error'); assert.strictEqual(x.g.get('4130').why, 'length');         // 8 bytes, not 10
    assert.strictEqual(x.g.get('4441').values[1], 0x0E11);                                                         // u32, big endian
    const m = x.g.maps, up = m.find((q) => q.did === '4110'), cold = m.find((q) => q.id === '41B6:2');
    assert.strictEqual(m.length, 39 + 14);
    assert.deepStrictEqual(x.g.cells(up).values.slice(0, 2), [-100, 50]);                                          // x 0.01 bar, in mbar
    assert.deepStrictEqual([cold.label, x.g.cells(cold).values.length, x.g.cells(cold).sum.min, x.g.cells(cold).sum.max], ['2 > 3', 64, -20, -20]);
    assert.strictEqual(x.g.count(up), 9); assert.strictEqual(x.g.count(m.find((q) => q.did === '4116')), 259);
    m.filter((q) => q.group === 'down' || q.group === 'skip').forEach((q) => assert.strictEqual(q.counter, null));  // an unproven order is not shown
    const n = x.asked.length;
    await x.g.load(['413A', '4441']); assert.strictEqual(x.asked.length, n);                                       // once read is enough
    await x.g.load(['413A'], { again: true }); assert.strictEqual(x.asked.length, n + 1);
    // the hybrid's: what it lacks or lays out differently is not asked for and has no numbers
    x = make('0F21E0', (did, d) => good(d, new Array(36).fill(0)));
    await x.g.load(['41A0', '4441', '6090', '4137']);
    assert.deepStrictEqual(x.asked, ['4137']); assert.strictEqual(x.g.get('4137').values.length, 18); assert.strictEqual(x.g.get('41A0').state, 'absent'); assert.strictEqual(x.g.get('4441').state, 'raw');
    // another gearbox: nothing is sent
    x = make('0F2D60', () => { throw new Error('asked'); });
    assert.strictEqual(await x.g.load(['413A']), false); assert.strictEqual(x.g.variant, null); assert.deepStrictEqual(Object.keys(VARIANTS), ['0F25D0', '0F21E0']);
    // silent: gives up after three; a good read is not lost to a later failure; leaving ends it
    x = make('0F25D0', () => ({ ok: false, uds: null, why: 'silent' }));
    await x.g.load(['413A', '4140', '4130', '4131', '418A']); assert.strictEqual(x.asked.length, 3); assert.strictEqual(x.g.progress, null);
    let bad = false;
    x = make('0F25D0', (did, d) => (bad ? { ok: false, uds: [0x7F, 0x22, 0x22], nrc: 0x22, why: 'refused' } : good(d, new Array(10).fill(0))));
    await x.g.load(['413A']); bad = true; await x.g.load(['413A'], { again: true }); assert.strictEqual(x.g.get('413A').state, 'ok');
    const p = x.g.load(['4140', '4130']); x.g.halt(); assert.strictEqual(await p, false); assert.strictEqual(x.g.get('4130').state, 'unread');
    // a second try that fails is remembered beside the good data, a good one clears it
    x = make('0F25D0', (did, d) => (bad ? { ok: false, uds: null, why: 'silent' } : good(d, new Array(10).fill(0)))); bad = false;
    await x.g.load(['413A']); assert.strictEqual(x.g.get('413A').failed, undefined); bad = true; await x.g.load(['413A'], { again: true }); assert.strictEqual(x.g.get('413A').failed, 'silent');
    bad = false; await x.g.load(['413A'], { again: true }); assert.strictEqual(x.g.get('413A').failed, undefined);
    // the job takes what is looked at first
    x = make('0F25D0', (did, d) => good(d, [])); await x.g.load(['4110', '4111', '4112'], { first: () => '4112' }); assert.strictEqual(x.asked[0], '4112');
    ok('gearbox reader');
}

/** the values that are not UDS catalogue ones, with the clock in hand */
function extra(js) {
    const { extras } = require(path.join(js, 'unit_extras.js')), real = Date.now;
    let now = real(), take = null, held = 0, link = { available: true, parked: false };
    Date.now = () => now;
    try {
        const loads = [], recs = {}, G = { variant: {}, progress: null, get: (d) => recs[d] || { state: 'unread', values: [] }, load: (l) => { loads.push(l); return Promise.resolve(true); }, halt() {} };
        const app = { demo: () => false, car: { hold: (i, h) => { held++; take = h.statusRangeTankStatus; return () => { held--; }; } }, svc: { gearbox: G }, values: { get: () => ({ state: 'unknown' }), units: {} }, get link() { return link; } };
        const k = extras(app, 0x60), km = k.items[0]; k.start(); assert.strictEqual(held, 1);
        assert.strictEqual(km.get().state, 'unread'); now += 21000; assert.strictEqual(km.get().state, 'silent');                          // "reading" is not for ever
        take({ mileageKilometre: 27511, fluidLevelFuelTank: 255, range: 4095 }); assert.deepStrictEqual(k.items.map((x) => x.get().state), ['ok', 'bad', 'bad']);
        k.stop(); assert.strictEqual(held, 0); assert.strictEqual(extras(app, 0x12), null);
        // the oil level window: what was silent is asked for again, what was refused is not, and nothing without a link
        const o = extras(app, 0x18); o.start(); assert.strictEqual(loads.length, 1);
        recs.DB03 = { state: 'error', why: 'silent', values: [] }; recs.DB04 = { state: 'error', why: 'refused', nrc: 0x31, values: [] }; recs['6090'] = { state: 'ok', values: [2], at: now };
        o.tick(now + 5000); assert.strictEqual(loads.length, 1); link = { available: true, parked: true }; o.tick(now + 11000); assert.strictEqual(loads.length, 1);
        link = { available: true, parked: false }; o.tick(now + 11000); assert.deepStrictEqual(loads[1], ['DB03']);
    } finally { Date.now = real; }
    ok('values without a catalogue');
}

function small(js) {
    const { date } = require(path.join(js, 'unit_info.js')), V = require(path.join(js, 'unit_view.js')), { parts, wire } = require(path.join(js, 'unit_values.js'));
    assert.strictEqual(date([0x20, 0x19, 0x05, 0x06]), '2019-05-06'); assert.strictEqual(date([0x19, 0x12, 0x31]), '2019-12-31');
    assert.strictEqual(date([0x44, 0x45, 0x4D, 0x4F]), null); assert.strictEqual(date([0x20, 0x19, 0x13, 0x01]), null);
    assert.strictEqual(V.fixed(-0.04, 1), '0.0'); assert.strictEqual(V.fixed(3), '3'); assert.strictEqual(V.fixed(1.005, 2).length, 4);
    assert.deepStrictEqual(parts('4163/1 5489 OBD 0C').map(wire), ['22 4163', '22 5489', '01 0C']); assert.deepStrictEqual(parts('4436 - 4201'), ['4436', '4201']);
    ok('small things');
}

/* ---------- pages ---------- */
async function pages() {
    const h = await H.start({ demo: 'on' }), js = h.js, app = h.app, sh = h.shell;
    let writes = 0; const link0 = app.link; if (link0) { const w = link0.write; link0.write = function () { writes++; return w.apply(this, arguments); }; }
    assert.deepStrictEqual(sh.tabs.map((t) => t.id).slice(0, 5), ['tree', 'dme', 'egs', 'dsc', 'kombi']);
    assert.strictEqual(sh.tabs.find((t) => t.id === 'dme').tab().state, 'wait');
    sh.open('dme'); h.draw(); assert.deepStrictEqual(sh.page.subs(), []); assert(h.has(/正在识别/));
    await until(h, () => !app.units.busy && app.units.list.length, 8000, 'units');
    await until(h, () => sh.sub === 'values', 2000, 'the values come first');
    assert.strictEqual(sh.tabs.find((t) => t.id === 'dme').tab().state, 'ok');
    const v = sh.page.view('values');
    await until(h, () => v.acc.row && v.shown(v.acc.row.item).ok, 5000, 'engine speed');
    assert.strictEqual(v.acc.row.item.name, 'Engine speed'); assert(h.has(/^发动机转速$/)); assert(h.has(/^冻结$/));
    // hold and go on, with the knob
    await until(h, () => app.values.units[0x12].obd, 3000, 'the list of OBD services');           // (its eight questions run to their end)
    h.press(); assert(v.held); const at = v.shown(v.acc.row.item).s, sent = app.link.stats.sent;
    await h.wait(700); assert.strictEqual(v.shown(v.acc.row.item).s, at); assert(app.link.stats.sent - sent <= 1, 'a hold reads nothing'); assert(h.has(/已冻结/));
    h.press(); assert(!v.held); await h.wait(500); assert(app.link.stats.sent > sent + 1);
    // every group opens, all of its rows can be read, one group at a time
    h.turn(-50); assert(!v.acc.row.item);
    const count = v.acc.groups.length; assert(count >= 12);
    for (let i = 0; i < count; i++) {
        const g = v.acc.groups[i]; v.lst.select(v.acc.rows.findIndex((r) => r.group === g && !r.item));
        if (!v.acc.open[g.key]) h.press();
        assert(v.acc.open[g.key]); assert.strictEqual(v.acc.rows.length, count + g.items.length);
        h.turn(1); assert(v.acc.row.item);
        if (i % 4 === 1) { await until(h, () => v.acc.seen().every((r) => !r.item || v.raw(r.item).state !== 'unread'), 4000, 'rows of ' + g.key); tidy(h, 'group ' + g.key); }
    }
    // touch: a value selects, a second tap holds, a group's row flips at once, the button of the panel works
    v.lst.select(0); h.tap(400, 259); const open = v.acc.open[v.acc.groups[0].key]; h.tap(400, 259); assert.strictEqual(v.acc.open[v.acc.groups[0].key], !open);
    if (!v.acc.open[v.acc.groups[0].key]) h.tap(400, 259);
    h.tap(400, 373); assert.strictEqual(v.lst.sel, 2); assert(!v.held); h.tap(400, 373); assert(v.held); h.tap(1580, 595); assert(!v.held);
    ok('measured values');

    // leaving: the reading ends; hidden: nothing is sent
    sh.open('egs', 'values'); assert.deepStrictEqual(v.app.values.want.filter((id) => /^12/.test(id)), []);
    const e = sh.page.view('values'); await until(h, () => e.shown(e.acc.row.item).ok, 4000, 'gearbox oil');
    h.show(false); await h.wait(250); const quiet = app.link.stats.sent; await h.wait(500); assert.strictEqual(app.link.stats.sent, quiet); assert.strictEqual(sh.page.timer, null);
    h.show(true); await until(h, () => app.link.stats.sent > quiet, 2000, 'reads again');
    assert.strictEqual(e.source(e.acc.row.item).basis, '已在实车上验证');                      // 6000; of the other records only the layout was checked
    const speed = e.acc.rows.find((r) => r.item && r.item.name === 'Engine speed').item; assert.deepStrictEqual(e.source(speed), { id: '22 DA34', basis: '控制单元描述文件，长度已核对' });
    // the engine unit's own list of OBD services decides what is asked for: without 1F there is no such row to wait for
    const dv = sh.pages.find((q) => q.id === 'dme').page.view('values'), run = dv.acc.groups[0].items.find((x) => x.name === 'Time since engine start'), had = app.values.units[0x12].obd;
    app.values.units[0x12].obd = [4]; assert.strictEqual(dv.shown(run).s, '本车不支持'); assert(!dv._unlisted(dv.acc.groups[0].items[0]) && !dv._unlisted(dv.acc.groups[0].items[1])); app.values.units[0x12].obd = had;
    ok('polling only while shown');

    // the oil level window comes from the gearbox service, once
    await until(h, () => app.svc.gearbox.get('6090').state === 'ok', 4000, 'oil level window');
    e.lst.select(e.acc.rows.findIndex((r) => r.group.key === 'x.window' && !r.item)); if (!e.acc.open['x.window']) h.press(); h.turn(1); assert.deepStrictEqual([e.shown(e.acc.row.item).s, e.shown(e.acc.row.item).u], ['30', '°C']);
    sh.open('egs', 'clutch'); assert(app.svc.gearbox.progress); await until(h, () => !app.svc.gearbox.progress, 5000, 'clutches');
    assert(h.has(/^-125$/) && h.has(/^制动器 A$/) && h.has(/^离合器 E$/)); assert(!h.has(/合格$|正常|异常/)); tidy(h, 'clutch');
    h.turn(6); assert(h.has(/\+35 \/ -20 \/ \+50 mbar/) && h.has(/未经证实/)); tidy(h, 'engagement');
    h.press(); assert(app.svc.gearbox.progress, 'a press reads again'); await h.wait(150); const far = app.svc.gearbox.progress.done; assert(far > 0); h.press(); assert(app.svc.gearbox.progress.done >= far, 'a second press does not start it over'); sh.open('egs', 'heat'); await until(h, () => !app.svc.gearbox.progress, 3000, 'histograms');
    assert(h.has(/81 \.\. 90/)); h.turn(2); assert(h.has(/96 \.\. 100/)); h.tap(600, 400); tidy(h, 'heat');
    sh.open('egs', 'shift'); h.turn(6); assert.strictEqual(sh.page.cur.acc.row.item.label, '7 > 8'); await until(h, () => app.svc.gearbox.cells(sh.page.cur.acc.row.item).sum, 1500, 'the selected map comes first'); assert(app.svc.gearbox.progress); const total = app.svc.gearbox.progress.total; h.press(); assert.strictEqual(app.svc.gearbox.progress.total, total, 'a press does not end the load of the others');
    tidy(h, 'shift map'); h.tilt('E'); assert.strictEqual(sh.sub, 'heat'); assert.strictEqual(app.svc.gearbox.progress === null || app.svc.gearbox.progress.total < 5, true);
    ok('gearbox pages');

    // tyres by the position they give, not by the order of the identifiers
    sh.open('dsc'); assert.strictEqual(sh.sub, 'tyres'); const t = sh.page.view('tyres');
    await until(h, () => ['FL', 'FR', 'RL', 'RR'].every((p) => t.wheels[p].pressureBar != null), 3000, 'four wheels');
    assert.deepStrictEqual(['FL', 'FR', 'RL', 'RR'].map((p) => t.wheels[p].idText), ['4A1C8F07', '4A1C90D4', '4A1C91B5', '4A1C93E2']);
    assert.strictEqual(t.wheels.FR.targetBar, 2.4); assert.strictEqual(t.wheels.FR.tempC, 25); assert.strictEqual(t.wheels.FR.batteryLife.pct, 20); tidy(h, 'tyres');
    h.turn(1); assert(h.has(/^4A1C90D4$/)); h.tap(900, 520); assert.strictEqual(t.lst.sel, 3);
    h.tilt('E'); assert.strictEqual(sh.sub, 'xdrive'); const d = sh.page.view('xdrive'); await until(h, () => d.shown(d.acc.rows[3].item).ok, 3000, 'torque'); assert.strictEqual(d.shown(d.acc.rows[3].item).s, '接通'); tidy(h, 'xDrive');
    sh.open('kombi'); assert(h.has(/^27510$/)); tidy(h, 'cluster');
    // a brake unit that refuses all of the table's identifiers keeps its page of them
    const br = app.values.units[0x29]; app.values.list(0x29, true).forEach((q) => { const k = q.source.split('/')[0]; if (!/^F1/.test(k)) br.res[k] = { t: Date.now() + 60000, nrc: 0x31 }; });
    sh.open('dsc', 'values'); h.draw(); assert.strictEqual(app.valueCount(0x29), 0); assert.strictEqual(sh.sub, 'values'); assert(h.has(/^本车不支持$/)); br.res = {};
    sh.open('dsc', 'xdrive'); await h.wait(100); assert(h.has(/不是 DSC 的数值/), 'whose values these are');
    ok('brakes and cluster');

    // any other unit has its page under the unit list's tab, named in the first sub tab
    app.openUnit(0x40); assert.strictEqual(sh.page.id, 'unit'); assert.strictEqual(sh.page.tabId, 'tree'); assert(h.has(/^BDC · /));
    await until(h, () => h.has(/冷媒压力|洗涤液|蓄电池传感器/), 4000, 'its values come first'); tidy(h, 'body controller values'); sh.open('unit', 'ident');
    await until(h, () => h.has(/^0F2680$/) && !h.has(/^读取中$/), 5000, 'identification'); h.turn(3); assert(h.has(/^22 F150$/)); tidy(h, 'identification');
    h.press(); assert(h.has(/^读取中$/)); await until(h, () => h.has(/^0F2680$/) && !h.has(/^读取中$/), 2000, 'read again');
    // refused as missing (by another app's refusals perhaps): not for ever, without a press
    app.values.units[0x40].res.F150 = { t: Date.now() - 31000, nrc: 0x31 }; assert(h.has(/^本车不支持$/)); await until(h, () => h.has(/^0F2680$/), 3000, 'asked again by itself');
    h.turn(-9); assert(!h.has(/^重新读取$/), 'what is not read cannot be read again'); h.press();
    app.openUnit(0x19); assert(h.has(/^VTG · /)); app.openUnit(0x12); assert.strictEqual(sh.page.id, 'dme');
    // the faults of the unit, as the other part has them
    if (app.svc.faults) {
        const real = app.svc.faults, calls = [];
        app.svc.faults = { of: () => null, read: (a) => { calls.push(a); return Promise.resolve({ ok: false, why: 'silent' }); }, open: (a, c) => calls.push([a, c]), count: () => 0 };
        sh.open('dme', 'faults'); await h.wait(450); h.press(); await h.wait(100); assert.deepStrictEqual(calls, [0x12]); assert(h.has(/读取失败/) && h.has(/^无响应$/));
        app.svc.faults.of = () => [{ code: '102A5A', status: 9, text: 'x', label: 'y', sev: 'crit', mem: 'info' }]; await h.wait(450); h.press(); assert.deepStrictEqual(calls[1], [0x12, '102A5A']); assert(h.has(/^信息 · y$/) && h.has(/^信息存储器$/)); tidy(h, 'faults');
        app.svc.faults.of = () => []; await h.wait(450); assert(h.has(/没有故障/)); tidy(h, 'no faults');
        app.svc.faults = real;
    }
    ok('other units and faults');

    // a wheel's own record too old: the list of all sensors gives the pressure, with its own age; that one too old: none
    sh.open('dsc', 'tyres'); await until(h, () => ['DC98', 'DC99', 'DC9A', 'DC9B'].every((d) => t.t.blocks[d]) && t.t.hasData(), 3000, 'tyres again'); t.lst.select(0); await t.t.read('life');
    const wheel = t.t.blocks[Object.keys(t.t.blocks).find((d) => t.t.blocks[d].data.position === 0)]; wheel.t -= 20000; t.t.life.t = Date.now() - 9000;
    const w = t.wheels.FL; assert.strictEqual(w.state, 'UNKNOWN'); assert(w.pressureBar > 2); assert.strictEqual(w.tempC, null); assert.strictEqual(t._read(w, wheel), t.t.life.t);
    t.t.life.t = Date.now() - 46000; assert.strictEqual(t.wheels.FL.pressureBar, null);
    // Stop all and the switch of the service functions do not disturb reading; English; the link made anew
    sh.open('dme', 'values'); h.panic(true); h.set('allowWrites', true); h.set('allowWrites', false); await h.wait(300); await until(h, () => v.shown(v.acc.rows[1].item).ok, 3000, 'reads on'); h.panic(false);
    h.set('uiLang', 'en');
    for (const id of ['dme', 'egs', 'dsc', 'kombi']) { const p = sh.pages.find((q) => q.id === id).page; for (const s of p.subs()) { sh.open(id, s.id); await h.wait(150); tidy(h, 'en ' + id + '/' + s.id); assert(!h.texts().some((q) => q.y > 135 && q.y < 645 && /[\u4e00-\u9fff]/.test(q.s)), 'Chinese in ' + id + '/' + s.id); } }
    assert.strictEqual(writes, 0);
    assert.deepStrictEqual(h.logs.filter((l) => /^error/.test(l)), []);
    ok('English, Stop all');
    h.stop();
    return js;
}

/* ---------- the real car's side: demo off ---------- */
async function road() {
    const js = H.stage();
    const base = require(path.join(js, 'demo_base.js')), unit = require(path.join(js, 'demo_unit.js'));
    // no link at all: said so, and a press does no harm
    const none = await H.start({ demo: 'off' }), lost = []; process.on('unhandledRejection', (e) => lost.push(e));
    none.shell.open('dme'); none.press(); await none.wait(300); assert(none.has(/发动机控制单元：无诊断连接/) && !none.has(/正在询问|重新识别/)); none.press(); none.app.openUnit(0x40); await none.wait(50); assert(none.has(/无诊断连接/)); tidy(none, 'no link');
    assert.deepStrictEqual(lost, []); none.stop();
    let torque = [0x00, 0x9E, 0x00, 0x02, 0x00, 0x98, 0x00, 0x20], egs = '0F2D60', mute = null;
    const mine = {
        get units() { return [[0x18, egs]]; },
        reply(c, addr, sid, data) {
            if (addr === mute) return null;
            if (addr === 0x12 && sid === 0x22 && data[0] === 0xF6 && data[1] === 0xA0) return [0x62, 0xF6, 0xA0, 0x7C, 0, 0, 0];       // A2 .. A6: five cylinders
            if (addr === 0x19 && data[0] === 0xDB) return [0x62, 0xDB, 0x32].concat(torque);
            if (addr === 0x29 && (data[0] === 0xDC || data[0] === 0xDA)) return [0x7F, 0x22, 0x31];
            return undefined;
        },
    };
    const s = car(js, [mine, unit, base, { get units() { return [[0x18, egs]]; } }], { kombi: { mileageKilometre: 27511, fluidLevelFuelTank: 255, range: 480 } });
    const h = await H.start({ demo: 'off', signals: s }), app = h.app, sh = h.shell;
    await until(h, () => app.units.list.length && !app.units.busy, 12000, 'units on the road'); assert(!app.demo());
    sh.open('dme', 'values'); await until(h, () => app.values.cylinders, 3000, 'cylinder count'); assert.strictEqual(app.values.cylinders, 5);
    const cyl = sh.page.cur.acc.groups.find((g) => g.key === 'Ignition and knock').items.map((x) => x.name); assert(cyl.indexOf('Misfires, cylinder 5') >= 0 && cyl.indexOf('Misfires, cylinder 6') < 0);
    // a gearbox whose records nobody checked: it says so, and only identification is asked of it
    sh.open('egs', 'values'); await h.wait(500); assert(h.has(/没有可用的测量值/)); assert.deepStrictEqual(sh.page.subs().map((q) => q.id).filter((q) => /clutch|shift|heat/.test(q)), []); tidy(h, 'unknown gearbox');
    assert(s.requests.filter((q) => q.to === 0x18).every((q) => q.data[0] === 0xF1));
    // 00 9E 00 02 00 98 00 20 = 39.5 / 38 Nm, on; 00 E8 = off
    sh.open('dsc', 'xdrive'); const d = sh.page.cur, of = (i) => d.shown(d.acc.rows[i].item).s;
    await until(h, () => d.shown(d.acc.rows[1].item).ok, 3000, 'torque'); assert.strictEqual(d.raw(d.acc.rows[1].item).n, 39.5); assert.strictEqual(d.raw(d.acc.rows[2].item).n, 38); assert.strictEqual(of(3), '接通');
    torque = [0, 0, 0, 2, 0, 0, 0x00, 0xE8]; await until(h, () => of(3) === '关闭', 2000, 'xDrive off');
    // the unit falls silent: the last number does not stay
    mute = 0x19; await until(h, () => of(1) === '无响应', 9000, 'silence in words'); mute = null;
    // asleep, or never identified: neither is "no answer"
    const gone = app.units.map.get(0x60), parked = app.link.diag.parked; app.units.map.delete(0x60); sh.open('kombi'); h.draw(); assert(h.has(/KOMBI 组合仪表 无响应/) && h.has(/^重新识别$/));
    app.link.diag.parked = () => true; assert(h.has(/KOMBI 组合仪表：车辆休眠/)); tidy(h, 'asleep'); app.link.diag.parked = parked;
    app.units.tried = false; assert(h.has(/尚未识别/)); app.units.tried = true; app.units.map.set(0x60, gone);
    // no tyre data: the reason in words
    sh.open('dsc', 'tyres'); await until(h, () => h.has(/超出范围/), 4000, 'refused tyres'); tidy(h, 'no tyres');
    // the cluster's interface is held only while its page is shown; 255 l is no fuel level
    assert.strictEqual(s.kombi, 0); sh.open('kombi', 'values'); await h.wait(50); assert.strictEqual(s.kombi, 1); assert(h.has(/^27511$/) && h.has(/^480$/) && h.has(/无有效数据/) && !h.has(/^255$/));
    sh.open('kombi', 'ident'); await h.wait(50); assert.strictEqual(s.kombi, 0); sh.open('kombi', 'values'); await h.wait(50); h.show(false); await h.wait(50); assert.strictEqual(s.kombi, 0); h.show(true);
    // the demo switched on under an open page: the old link is let go, the page reads the other car
    sh.open('dme', 'values'); await h.wait(300); h.set('demo', 'on'); await until(h, () => app.demo() && app.units.list.length && !app.units.busy, 9000, 'demo car');
    const n = s.requests.length; await until(h, () => { const v = sh.page.cur; return v && v.acc && v.acc.rows[1] && v.shown(v.acc.rows[1].item).ok; }, 4000, 'values of the demo car'); assert.strictEqual(s.requests.length, n);
    // this part only ever read
    s.requests.forEach((q) => assert(READS.indexOf(q.sid) >= 0, 'service ' + q.sid));
    assert.deepStrictEqual(h.logs.filter((l) => /^error/.test(l)), []);
    ok('demo off');
    h.stop();
}

// the two halves are two processes at once: each builds and starts an app of its own
(async () => {
    setTimeout(() => { console.error('test_ista_unit: took too long'); process.exit(1); }, 29000).unref();
    if (process.argv[2] === 'road') { await road(); process.exit(0); }
    const other = new Promise((r) => fork(__filename, ['road']).on('exit', r)), js = await pages();
    names(js); await gearbox(js); extra(js); small(js);
    assert.strictEqual(await other, 0, 'demo off');
    console.log('test_ista_unit: ' + (done + 1) + ' groups ok'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
