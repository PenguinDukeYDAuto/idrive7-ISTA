'use strict';
/**
 * The service functions of apps/yd_ista: record decoding, what each write needs and the exact bytes it sends, the reset's
 * honest result, activations that always end, and the pages. A stand-in car (its replies from the demo car's parts, its
 * SOME/IP state set by the test) logs every request.
 *   node kit/tools/test_ista_service.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { start } = require('./ista_harness');
const { standIn } = require('./ista_car');

const bytes = (s) => s.replace(/\s+/g, '').match(/../g).map((x) => parseInt(x, 16));
const text = (a) => a.map((b) => (b + 256).toString(16).slice(1)).join(' ').toUpperCase();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const COND = 'de.bmw.infrastructure.VehicleCondition', CDS = 'de.bmw.infotainment.vehicle.CDS', V2 = 'de.bmw.infotainment.vehicle.Vehicle2', INFO = 'de.bmw.infrastructure.VehicleInformation', KOMBI = 'de.bmw.infotainment.KombiInterface_2';
const RESET = (id) => '2E 10 01 01 ' + id + ' 64 1F 80 00 0F FF 0F 3F FF 00';
let n = 0;
const ok = (what) => { n++; if (process.env.VERBOSE) console.log('ok  ' + what); };

function parsing(js) {
    const C = require(path.join(js, 'svc_cbs.js')), A = require(path.join(js, 'svc_activation.js'));
    const k = C.decode(bytes('010ABF01035321361C180000 03800001E23A003BDB18FFFF 6417A301E25B4236DE30FFFF'), 0x60), d = C.decode(bytes('0754B00101FDBD0000000000'), 0x12);
    const pick = (r) => [r.id, r.left, r.unit, r.status, r.count, r.avail, r.everyKm, r.everyMonths, r.date];
    assert.deepStrictEqual(k.map(pick), [[1, 27510, 'km', 0, 3, 83, 33000, 24, '2028-06'], [3, null, 'km', 0, 2, 58, null, 24, '2027-11'], [0x64, 60510, 'km', 0, 2, 91, 66000, 48, '2030-06']]);
    assert.deepStrictEqual(pick(d[0]), [7, 216800, 'km', 0, 1, null, 189000, null, null]);
    assert.strictEqual(C.decode(bytes('01 FF 9C 01 00 00 00 00 00 00 00 00'), 0x12)[0].left, -1000);
    assert.strictEqual(C.decode(bytes('01 00 1E 42 00 32 00 00 00 00 00 00'), 0x12)[0].unit, 'days');
    assert.strictEqual(C.decode(bytes('01 00 1E 42 00 32 00 00 00 00 00 00'), 0x12)[0].status, 4);
    assert.strictEqual(C.decode([1, 2, 3], 0x60), null); assert.strictEqual(C.decode([], 0x60), null);
    ok('service records');
    assert.deepStrictEqual(C.reasons(bytes('03 00 00 64 02 00')), { 3: 0, 100: 2 }); assert.strictEqual(C.reasons([3, 0]), null);
    const copy = Object.assign({}, k[0], { avail: 10 }), own = Object.assign({}, k[0], { addr: 0x12 });
    assert.strictEqual(C.preferred([copy, own], 1), own); assert.strictEqual(C.preferred([copy], 1), copy);
    assert.strictEqual(C.preferred([copy, Object.assign({}, copy, { addr: 0x29 })], 1), null);
    ok('reset reasons, preferred record');
    const l = C.hmiList([{ cBSDataServiceListEntry: { cBSIdentifier: 3, cBSColor: 'YELLOW', cBSServcieName: 'Brake fluid', cBSServiceWay: '12\u00a0300 km', cBSServiceDate: '09/2027' } }, { cBSDataServiceListEntry: { cBSIdentifier: 0, cBSServcieName: '' } }]);
    assert.deepStrictEqual(l, [{ id: 3, name: 'Brake fluid', way: '12 300 km', date: '2027-09', colour: 2 }]);
    assert.strictEqual(C.date('2027年9月'), '2027-09'); assert.strictEqual(C.date('03/04/2027'), '03/04/2027'); assert.strictEqual(C.date('13/2027'), '13/2027');
    assert(C.overdue('2027-04', new Date(2027, 4, 1)) && !C.overdue('2027-05', new Date(2027, 4, 1)));
    ok("the car's own list");
    const reply = (len, end) => [0x62, 0xD5, 0x42].concat(new Array(len - 3 - end.length).fill(0), end), FD = [0xFD, 0xFD, 0xFD];
    assert.deepStrictEqual([22, 23].map((x) => A.lampSet(reply(x, []))), ['all', 'all']);
    assert.deepStrictEqual([A.lampSet(reply(35, FD)), A.lampSet(reply(35, [])), A.lampSet(reply(33, FD)), A.lampSet(reply(33, [])), A.lampSet(reply(30, FD))], ['all', null, 'high', null, null]);
    ok('lamp functions by reply length');
}

function texts() {
    const S = require('../../apps/yd_ista/strings'), g = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'localization', 'fonts', 'diagnostic-zh-CN.json'), 'utf8')).sizes[0].glyphs;
    require('../../apps/yd_ista/str_service');
    Object.keys(S.table).filter((k) => /^svc\./.test(k)).forEach((k) => {
        const [zh, en] = S.table[k];
        if (/[\u3000-\u9fff\uff00-\uffef]/.test(zh)) Array.from(zh).forEach((c) => assert(g[c.codePointAt(0)], k + ': no glyph for ' + c));
        assert(!/[\u3000-\u9fff\uff00-\uffef]/.test(en), k + ': Chinese in the English text');
    });
    ok('glyphs');
}
/** the English texts and the big numbers have only signs their fonts can draw */
function latin(js) {
    const fonts = require(path.join(js, 'kit', 'fonts.js')), S = require(path.join(js, 'strings.js'));
    Object.keys(S.table).filter((k) => /^svc\./.test(k)).forEach((k) => {
        const en = S.table[k][1], f = fonts.get('label', 26, en);
        Array.from(en).forEach((c) => assert(f.glyphs[c.codePointAt(0)], k + ': no glyph for ' + c));
    });
    ok('English glyphs');
}

/** no text leaves the frame, runs into the next one on its line, or (dialog) reaches the buttons */
function layout(h, where) {
    const t = h.texts().filter((q) => q.s.trim() && q.y > 183 && q.y < 645);
    t.forEach((q) => assert(q.x >= 12 && q.x + q.w <= 1908, where + ': out of the frame: ' + q.s));
    if (h.shell.dlg) { t.filter((q) => q.x > 500 && q.x < 1420 && q.y > 480 && q.y < 530 && q.size === 26).forEach((q) => assert(q.y < 520, where + ': dialog text at the buttons: ' + q.s)); return; }
    t.forEach((a, i) => t.slice(i + 1).forEach((b) => {
        const [l, r] = a.x <= b.x ? [a, b] : [b, a];
        assert(!(Math.abs(a.y - b.y) < Math.min(a.size, b.size) * 0.6 && l.x + l.w > r.x + 1), where + ': overlap: ' + l.s + ' | ' + r.s);
    }));
    t.filter((q) => q.x >= 1290).forEach((q) => assert(q.x + q.w <= 1899, where + ': wider than the panel: ' + q.s));
}

async function pages(h, lang) {
    h.set('uiLang', lang);
    for (let i = 0; i < 40 && !h.app.units.tried; i++) await h.wait(200);
    for (const sub of ['cbs', 'act', 'batt']) {
        h.shell.open('service', sub); await h.wait(sub === 'batt' ? 1500 : 700);
        const count = h.shell.page.list(sub).n;
        for (let i = 0; i < count; i++) { h.shell.page.list(sub).select(i); layout(h, lang + ' ' + sub + ' ' + i); }
        if (sub === 'act') for (const i of [2, 3, 4, 5]) { h.shell.page.list(sub).select(i); h.press(); assert(h.shell.dlg); layout(h, lang + ' dialog ' + i); h.shell.closeDialog(); }
    }
    assert.deepStrictEqual(h.overflow(), []);
    ok('layout ' + lang);
    if (lang === 'zh') {
        // the whole reset with the knob, in the demo car; it stays reset
        h.shell.open('service', 'cbs'); h.shell.page.at('cbs').select(0); h.turn(3); h.press();
        await h.wait(500); assert(h.has(/当前可用度 6 %，服务次数 2/), 'before values'); layout(h, 'reset dialog');
        h.press(); assert(!h.shell.dlg, 'the first button is Cancel');
        h.press(); await h.wait(500); h.turn(1); h.press(); await h.wait(700);
        assert(h.has(/复位已确认/)); assert(h.has(/6 % → 100 %，服务次数 2 → 3/));
        h.press(); assert.strictEqual(h.app.svc.cbs.items().find((x) => x.id === 3).avail, 100);
        // touch: the first tap selects, the second presses; the particulate filter has no reset
        const pf = h.app.svc.cbs.items().findIndex((x) => x.id === 7), y = 192 + 39 + 57 * pf + 28;
        h.tap(200, y); assert.strictEqual(h.shell.page.at('cbs').sel, pf); h.tap(200, y);
        assert(h.shell.dlg && h.shell.dlg.buttons.length === 1 && h.has(/未经核对/)); h.press();
        // the dialogs of the oil and the pads
        for (const i of [0, 1, 2]) { h.shell.page.at('cbs').select(i); layout(h, 'item ' + i); h.press(); await h.wait(500); layout(h, 'reset dialog ' + i); assert(h.has(i ? /松开驻车制动/ : /保养已经实际完成/)); h.shell.closeDialog(); }
        ok('reset with the knob, touch');
        h.set('allowWrites', false); h.shell.page.at('cbs').select(3); h.press();
        assert(h.has(/服务功能已关闭（只读）/)); h.shell.closeDialog();
        ok('service functions off: says so');
    }
    assert(!h.logs.some((l) => /^error/.test(l)), h.logs.filter((l) => /^error/.test(l)).join('\n'));
}

async function realCar(c, h) {
    c.modules = { DemoCar: require(path.join(h.js, 'democar.js')).DemoCar, parts: require(path.join(h.js, 'parts.js')).demo };
    for (let i = 0; i < 60 && !(h.app.units.tried && !h.app.units.busy); i++) await h.wait(100);
    assert(!h.app.demo() && h.app.units.get(0x60), 'stand-in car identified');
    const { cbs, act, batt } = h.app.svc, open = async (sub, ms) => { h.shell.open('service', sub); await h.wait(ms); }, it = (id) => act.items.find((x) => x.id === id);

    // the ignition switched off and on has the units identified again: that is over before the next part begins
    const settled = async () => { c.good(); while (h.app.waking || h.app.units.busy) await h.wait(100); };

    /* ---------- the car's own list wins, and only while shown ---------- */
    c.say(KOMBI, 'cbsDataServiceList', [{ cBSDataServiceListEntry: { cBSIdentifier: 3, cBSColor: 1, cBSServcieName: 'Bremsfluessigkeit', cBSServiceWay: '', cBSServiceDate: '02/2031' } }]);
    await open('cbs', 1800);
    const bf = cbs.items().find((x) => x.id === 3), oil = cbs.items().find((x) => x.id === 1);
    assert.deepStrictEqual([bf.date, bf.dateFrom, bf.avail, bf.colour], ['2031-02', 'car', 6, 1]);
    assert.deepStrictEqual([oil.unit, oil.wayFrom, oil.copies], ['DME', 'rec', ['KOMBI']]);
    await open('ambient', 50); assert(c.shut.indexOf(KOMBI) >= 0, 'the list is let go with the page');
    ok('list and records merged');

    /* ---------- the reset: nothing without every condition ---------- */
    const tryReset = async (why) => { c.clear(); const r = await cbs.run(3); assert.strictEqual(r.state, 'failed', why); assert.deepStrictEqual(c.writes(), [], why); };
    await tryReset('nothing known');
    c.good(); c.set({ cond: null }); await tryReset('ignition unknown');
    c.good(); c.set({ cond: 5 }); await tryReset('ignition off');
    c.good(); c.set({ speed: null }); await tryReset('speed unknown');
    c.good(); c.set({ speed: 3 }); await tryReset('moving');
    c.good(); c.set({ cond: 10, rpm: 800 }); await tryReset('engine running');
    c.good(); c.set({ cond: 10, rpm: null }); await tryReset('engine speed unknown');
    c.good(); h.set('allowWrites', false); await tryReset('switched off'); h.set('allowWrites', true);
    h.panic(true); await tryReset('Stop all'); h.panic(false);
    c.hook = (a, s, d) => (s === 0x22 && d[1] === 0x02 && d[0] === 0x10 ? [0x62, 0x10, 0x02, 3, 4, 0, 0x64, 0, 0] : undefined); await tryReset('the cluster has a reason against it');
    c.hook = (a, s, d) => (s === 0x22 && d[1] === 0x02 && d[0] === 0x10 ? null : undefined);
    const link0 = h.app.link.ask; h.app.link.ask = function (a, s, d, o) { return link0.call(this, a, s, d, Object.assign({}, o, { ms: 60 })); };
    await tryReset('the cluster does not say'); h.app.link.ask = link0;
    c.hook = null; c.clear();
    for (const id of [7, 0x23, 0x11, 99]) { const no = await cbs.run(id); assert.strictEqual(no.state, 'failed'); assert(/未经核对/.test(no.why), no.why); }
    assert.deepStrictEqual(c.writes(), [], 'an item without a checked reset is never sent');
    await settled(); ok('reset guards');

    /* ---------- the reset: bytes and honest result ---------- */
    c.clear(); let r = await cbs.run(3);
    assert.deepStrictEqual([r.state, r.before.avail, r.before.count, r.after.avail, r.after.count], ['confirmed', 6, 2, 100, 3]);
    assert.deepStrictEqual(c.writes(), ['60: ' + RESET('03')]);
    const seq = c.log.filter((x) => x.addr === 0x60).map((x) => x.s.slice(0, 8)); assert.deepStrictEqual(seq, ['22 10 02', '22 10 01', '2E 10 01', '22 10 01']);
    c.clear(); r = await cbs.run(0x64); assert.strictEqual(r.state, 'confirmed'); assert.deepStrictEqual(c.writes(), ['60: ' + RESET('64')]);
    c.hook = (a, s) => (s === 0x2E ? [0x6E, 0x10, 0x01] : undefined); c.clear(); r = await cbs.run(3);
    assert.strictEqual(r.state, 'open', 'accepted, but the count did not move'); assert.strictEqual(c.writes().length, 1, 'never sent twice');
    c.hook = (a, s) => (s === 0x2E ? [0x7F, 0x2E, 0x22] : undefined); r = await cbs.run(3); assert(r.state === 'failed' && /条件不满足/.test(r.why));
    c.hook = null;
    // Stop all between the reading and the write
    const p0 = cbs.prepare; cbs.prepare = async function (id) { const x = await p0.call(this, id); h.panic(true); return x; };
    c.clear(); r = await cbs.run(3); cbs.prepare = p0; h.panic(false); assert(r.state === 'failed'); assert.deepStrictEqual(c.writes(), []);
    ok('reset bytes, reading back');

    /* ---------- exhaust flap ---------- */
    c.good(); await open('act', 400); assert.strictEqual(act.state(it('flapOpen')).key, 'ok');
    const never = async (id, why) => { c.clear(); const x = await act.start(it(id)); assert(!x.ok, why); assert.deepStrictEqual(c.writes(), [], why); };
    for (const id of ['flapOpen', 'flapClose', 'high']) {
        for (const bad of [{ cond: null }, { cond: 5 }, { speed: null }, { speed: 2 }, { stage: 'D' }]) { c.good(); c.set(bad); await never(id, id + ' ' + JSON.stringify(bad)); }
        c.good(); h.app.car.v.stage = null; await never(id, id + ' selector unknown');
        c.good(); h.set('allowWrites', false); await never(id, id + ' off'); h.set('allowWrites', true);
    }
    c.good(); c.set({ cond: 10, rpm: 4000 }); await never('flapClose', 'closing at 4000 rpm'); c.set({ rpm: null }); await never('flapClose', 'closing, rpm unknown');
    c.set({ rpm: 800 }); await never('high', 'lamps with the engine running');
    await never('fan', 'not proven'); await never('tankVent', 'not proven');
    await settled(); ok('activation guards');
    const OPEN = '12: 2F 60 FD 03 03 E8', CLOSE = '12: 2F 60 FD 03 23 28', END = '12: 2F 60 FD 00';
    const run = async (id, end, why) => { c.clear(); const p = act.start(it(id)); await h.wait(250); assert(act.active && act.run.phase === 'active', id); assert.strictEqual(await act.start(it('high')), null, 'one at a time'); const at = act.run; end(); const x = await p; assert(x === at && x.phase === 'done' && x.ok, why); return x; };
    c.good(); let x = await run('flapOpen', () => act.stop('user'), 'stopped'); assert.deepStrictEqual(c.writes(), [OPEN, END]); assert.strictEqual(x.pct, 10);
    c.set({ cond: 10, rpm: 800 }); x = await run('flapClose', () => c.set({ rpm: 4100 }), 'rpm rises'); assert.deepStrictEqual(c.writes(), [CLOSE, END]); assert.strictEqual(x.stopped, 'cond'); assert.strictEqual(x.pct, 90);
    c.good(); await run('flapOpen', () => c.set({ speed: 4 }), 'the car moves'); assert.deepStrictEqual(c.writes(), [OPEN, END]);
    c.good(); await run('flapOpen', () => h.panic(true), 'Stop all'); assert.deepStrictEqual(c.writes(), [OPEN, END]); h.panic(false);
    await run('flapOpen', () => h.set('allowWrites', false), 'switched off'); assert.deepStrictEqual(c.writes(), [OPEN, END]); h.set('allowWrites', true);
    await run('flapOpen', () => h.shell.open('service', 'batt'), 'page left'); assert.deepStrictEqual(c.writes(), [OPEN, END]); h.shell.open('service', 'act');
    await run('flapOpen', () => h.show(false), 'app hidden'); assert.deepStrictEqual(c.writes(), [OPEN, END]); h.show(true); h.draw();
    act.stop(); act.stop('again');
    ok('exhaust flap: bytes, always handed back');

    /* ---------- lamps ---------- */
    c.good(); c.clear(); x = await act.start(it('high'));
    const w = c.writes(), flash = '40: 2E D5 42 00 05 00 0F', fl = c.log.filter((q) => '40: ' + q.s === flash);
    assert.strictEqual(w[0], '40: 10 03'); assert.deepStrictEqual(w.slice(-2), ['40: 2E D5 42 00 05 00 00', '40: 10 01']);
    assert(fl.length === x.flashes && fl.length >= 4 && fl.length <= 5, 'flashes: ' + fl.length); assert(w.indexOf('40: 3E 00') > 0);
    assert(w.every((q) => [flash, '40: 10 03', '40: 3E 00', '40: 2E D5 42 00 05 00 00', '40: 10 01'].indexOf(q) >= 0), w.join(' | '));
    fl.slice(1).forEach((q, i) => assert(q.t - fl[i].t > 900, 'about one a second'));
    c.good(); c.clear(); x = await act.start(it('fog')); assert(!x.ok && act.state(it('fog')).key === 'refused'); assert.deepStrictEqual(c.writes().slice(-2), ['40: 2E D5 42 00 08 00 00', '40: 10 01']);
    c.good(); c.clear(); const lp = act.start(it('indL')); await sleep(300); act.stop('user'); x = await lp; assert(x.flashes === 1 && c.writes().slice(-1)[0] === '40: 10 01');
    ok('lamps: bytes, times, always ended');
    act.forget(); c.hook = (a, s, d) => (s === 0x22 && d[0] === 0xD5 ? [0x62, 0xD5, 0x42].concat(new Array(27).fill(0), [0xFD, 0xFD, 0xFD]) : s === 0x22 && (d[0] === 0x62 || d[0] === 0x64 || d[0] === 0x63) ? [0x7F, 0x22, 0x31] : undefined);
    await act.probe();
    assert.deepStrictEqual(['flapOpen', 'high', 'brake', 'fan', 'mil'].map((id) => act.state(it(id)).key), ['absent', 'ok', 'closed', 'closed', 'absent']);
    act.forget(); c.hook = (a, s, d) => (s === 0x22 && d[0] === 0xE4 ? [0x62, 0xE4, 0x50, 1, 1, 1, 0, 1, 0xFD, 0xFD, 0xFD] : s === 0x22 && d[0] === 0xD3 && d[1] === 0x30 ? [0x62, 0xD3, 0x30, 0xFF] : undefined); await act.probe();
    assert.deepStrictEqual(['mirHeat', 'mirDim'].map((id) => act.state(it(id)).key), ['absent', 'closed']);
    const body = h.app.units.get(0x40), eng = h.app.units.get(0x12), T = [body.type, eng.type]; body.type = 'BDC_G11'; eng.type = 'D83BX7C0'; act.forget(); c.hook = null; await act.probe();
    assert.deepStrictEqual(['mirHeat', 'mirDim', 'mil'].map((id) => act.state(it(id)).key), ['type', 'type', 'type']); for (const id of ['mirHeat', 'mirDim', 'mil']) await never(id, id + ' on another type');
    assert(/BDC_G11/.test(act.why('mirHeat', act.state(it('mirHeat'))))); body.type = T[0]; eng.type = T[1]; act.forget(); await act.probe();
    ok('what the car has');

    /* ---------- the tests with a page of their own: opened from the list, left of them is the list; nothing is sent ---------- */
    await open('act', 300); c.clear(); const names = h.shell.page.parts().map((x) => x.id); assert.deepStrictEqual(names.slice(0, 5), ['ambient', 'head', 'mil', 'mirHeat', 'mirDim']); assert(names.every((id) => !/^flap|^fan$|^window$/.test(id)));
    for (const [i, id] of [[0, 'ambient'], [1, 'head']]) { h.shell.page.at('act').select(i); h.press(); assert.strictEqual(h.shell.sub, id); h.draw(); h.tilt('W'); assert.strictEqual(h.shell.sub, 'act'); assert.strictEqual(h.shell.page.at('act').sel, i); }
    h.shell.open('service', 'head'); h.tilt('E'); assert.strictEqual(h.shell.sub, 'flap', 'right of it is the tab beside its own'); h.tilt('W'); assert.strictEqual(h.shell.sub, 'act');
    await h.wait(300); assert.deepStrictEqual(c.writes(), []);
    // what this car has not got, or what was not checked for its units, is not listed
    const bt = h.app.units.get(0x40), bty = bt.type; bt.type = 'BDC_G11'; act.forget(); await act.probe(); assert.deepStrictEqual(h.shell.page.parts().map((x) => x.id).slice(0, 4), ['ambient', 'head', 'mil', 'high']); bt.type = bty; act.forget(); await act.probe();
    ok('component tests: only what this car has');
    // the calibration page: only when the setting says so; gone again, also while it is shown; it sends nothing
    const subs = () => h.shell.page.subs().filter((x) => !x.under).map((x) => x.id); assert.deepStrictEqual(subs(), ['cbs', 'act', 'flap', 'drive', 'batt']); assert.strictEqual(h.settings.get('calPage'), false);
    h.set('calPage', true); assert.deepStrictEqual(subs(), ['cbs', 'act', 'flap', 'drive', 'batt', 'cal']); h.shell.open('service', 'cal'); assert.strictEqual(h.shell.sub, 'cal'); c.clear();
    for (let i = 0; i < 8; i++) { h.shell.page.at('cal').select(i); layout(h, 'calibration ' + i); assert(h.has(/^为什么未开放$/)); h.press(); if (h.shell.sub !== 'cal') { assert.strictEqual(h.shell.sub, 'batt'); h.shell.open('service', 'cal'); } }
    assert.deepStrictEqual(c.writes(), []); h.set('calPage', false); h.draw(); assert.notStrictEqual(h.shell.sub, 'cal'); ok('calibration page: by a setting');
    c.hook = (a, s, d) => {
        const id = s === 0x22 ? (d[0] << 8) | d[1] : 0, R = { 0xF442: '30 D4', 0x5852: '25 1C', 0x5854: '5A', 0x4604: 'FF F0', 0x59AA: '55', 0x40A9: '5A 00 50', 0x40AD: 'FF '.repeat(24), 0x56F0: '47' };
        return a === 0x12 && R[id] ? [0x62, d[0], d[1]].concat(bytes(R[id])) : undefined;
    };
    batt.forget(); c.clear(); await open('batt', 1800);
    const val = (id) => { const q = batt.get(id); return q.state === 'ok' ? Math.round(q.n * 100) / 100 : q.state; };
    assert.deepStrictEqual(['volt', 'amp', 'temp', 'alt', 'soh', 'cap', 'capNew', 'soc', 'hist'].map(val), [12.5, -10, 19.5, -2, 85, 90, 80, 71, 'range']);
    assert.strictEqual(batt.get('soc').from, 'DME 22 56F0'); assert.strictEqual(batt.verdict().key, 'svc.b.good'); assert.deepStrictEqual(c.writes(), []);
    await open('ambient', 50); c.clear(); await h.wait(1500); assert.deepStrictEqual(c.log.filter((q) => q.sid !== 0x22 || !/F1/.test(q.s)), [], 'no polling once the page is left');
    // another type of engine unit: the numbers may mean something else there
    h.app.units.get(0x12).type = 'D83BX7C0'; batt.forget(); c.clear(); await open('batt', 1500);
    assert.deepStrictEqual([val('amp'), val('cap'), val('volt')], ['type', 'type', 12.5]); assert(!c.log.some((q) => /^22 (58|40|59|46|56)/.test(q.s)));
    ok('battery values');
    assert(!h.logs.some((l) => /^error/.test(l)), h.logs.filter((l) => /^error/.test(l)).join('\n'));
    h.stop();
}

/** what came after the first car: oil and pads in the unit that keeps them, the warning lamp, the mirrors; each part with a car of its own */
async function ready(c, h) {
    c.modules = { DemoCar: require(path.join(h.js, 'democar.js')).DemoCar, parts: require(path.join(h.js, 'parts.js')).demo };
    for (let i = 0; i < 60 && !(h.app.units.tried && !h.app.units.busy); i++) await h.wait(100);
    const { act } = h.app.svc;
    return { cbs: h.app.svc.cbs, act, it: (id) => act.items.find((x) => x.id === id), settled: async () => { c.good(); while (h.app.waking || h.app.units.busy) await h.wait(100); } };
}
async function owners(c, h) {
    const { cbs, settled } = await ready(c, h);
    h.shell.open('service', 'cbs'); await settled();
    /* ---------- oil and pads: to the unit that keeps them, and only to a type that was checked ---------- */
    for (const q of [[1, '12', '01', 48, 4], [2, '29', '02', 32, 1], [6, '29', '06', 13, 1]]) {
        c.good(); c.clear(); let r = await cbs.run(q[0]);
        assert.deepStrictEqual([r.state, r.before.avail, r.before.count, r.after.avail, r.after.count], ['confirmed', q[3], q[4], 100, q[4] + 1], 'item ' + q[0]);
        assert.deepStrictEqual(c.writes(), [q[1] + ': ' + RESET(q[2])]); assert(!c.log.some((x) => x.sid !== 0x22 && x.addr === 0x13), 'never to the second engine unit');
        assert.deepStrictEqual(c.log.filter((x) => x.addr === parseInt(q[1], 16)).map((x) => x.s.slice(0, 8)), ['22 10 02', '22 10 01', '2E 10 01', '22 10 01']);
    }
    const noReset = async (id, why, re) => { c.clear(); const x = await cbs.run(id); assert.strictEqual(x.state, 'failed', why); assert.deepStrictEqual(c.writes(), [], why); if (re) assert(re.test(x.why), why + ': ' + x.why); };
    c.good(); c.set({ stage: 'D' }); await noReset(2, 'pads in D'); c.good(); h.app.car.v.stage = null; await noReset(6, 'pads, selector unknown');
    c.good(); c.set({ stage: 'D' }); c.clear(); let r = await cbs.run(1); assert.strictEqual(r.state, 'confirmed', 'the oil needs no P'); c.good();
    for (const q of [[1, 0x12, 'DME_BX8'], [1, 0x12, 'D94BX7A0'], [1, 0x12, null], [2, 0x29, 'DSC_25'], [6, 0x29, 'IB_I20'], [3, 0x60, 'KOMBSP21'], [0x64, 0x60, null]]) {
        const u = h.app.units.get(q[1]), was = u.type; u.type = q[2]; await noReset(q[0], 'type ' + q[2], /没有经过核对的复位指令/); u.type = was;
    }
    const say = (list) => (a, s, d) => (s === 0x22 && d[0] === 0x10 && d[1] === 0x02 && a !== 0x60 ? (list ? [0x62, 0x10, 0x02].concat(list) : [0x7F, 0x22, 0x31]) : undefined);
    c.hook = say([1, 8, 0, 2, 4, 0]); await noReset(1, 'parked', /DME 当前不允许复位：车辆处于停驻状态/); await noReset(2, 'wrong state', /状态不正确/); await noReset(6, 'not listed', /未将该项目列为可复位/);
    c.hook = say([1, 0x85, 0]); await noReset(1, 'a reason without words', /代码 133/); c.hook = say(null); await noReset(1, 'the question refused', /无法确认/);
    c.hook = (a, s, d) => (s === 0x22 && d[0] === 0x10 && d[1] === 0x01 && a === 0x12 ? [0x62, 0x10, 0x01, 7, 0x54, 0xB0, 1, 1, 0xFD, 0xBD, 0, 0, 0, 0, 0] : undefined); await noReset(1, 'the engine unit has no oil record', /没有该项目的记录/);
    // pads with a wear sensor alone: no availability before or after, the count tells; and the last count there is
    let cnt = 1; const wear = (a, s, d) => (a !== 0x29 ? undefined : s === 0x2E ? (cnt++, [0x6E, 0x10, 0x01]) : d[0] === 0x10 && d[1] === 0x01 ? [0x62, 0x10, 0x01, 2, 0x80, 0, 0x0F, cnt, 0xFD, 0, 0, 0, 0, 0, 0] : undefined);
    c.hook = wear; r = await cbs.run(2); assert.deepStrictEqual([r.state, r.before.avail, r.after.count], ['confirmed', null, 2]);
    // the oil has one: without it nothing is confirmed
    const rec = (id, count, avail) => [0x62, 0x10, 0x01, id, 0x80, 0, 0x0F, count, avail, 0, 0, 0, 0, 0, 0];
    // the count at its limit: the availability tells, and no 31st service is announced
    let done = false; c.hook = (a, s, d) => (a !== 0x12 ? undefined : s === 0x2E ? (done = true, [0x6E, 0x10, 0x01]) : d[0] === 0x10 && d[1] === 0x01 ? rec(1, 30, done ? 100 : 48) : undefined);
    c.good(); r = await cbs.run(1); assert.strictEqual(r.state, 'confirmed', 'count 30');
    // the transport never took it: not reset, not "no answer"
    c.hook = null; c.verdict = (a, s) => (s === 0x2E ? 'TEMPORARILY_NOT_ACCEPTED' : null); c.good(); r = await cbs.run(1); c.verdict = null; assert.strictEqual(r.state, 'failed');
    // silent after the reset: over in time, and Stop all ends the waiting
    let sent = false; c.hook = (a, s, d) => (a !== 0x12 ? undefined : s === 0x2E ? (sent = true, [0x6E, 0x10, 0x01]) : sent && s === 0x22 && d[0] === 0x10 ? null : undefined);
    c.good(); let t = Date.now(); const q1 = cbs.run(1); for (let i = 0; i < 40 && !sent; i++) await sleep(50); await sleep(200); cbs.cancel(); r = await q1; assert(r.state === 'open' && Date.now() - t < 5000, 'cancelled while reading back: ' + (Date.now() - t));
    c.hook = null; await settled(); ok('oil and pads: bytes, types, reasons');

    assert(!h.logs.some((l) => /^error/.test(l)), h.logs.filter((l) => /^error/.test(l)).join('\n'));
    h.stop();
}
/** what is left of the brake pads: the unit's own per cent, else an estimate that says so, else nothing invented */
async function padsLeft(c, h) {
    const { settled } = await ready(c, h), P = h.app.svc.pads, { distances, estimate } = require(path.join(h.js, 'svc_pads.js')), RANGE = 'de.bmw.infotainment.KombiIF';
    const axis = (id, change, left) => [id, 0, 0, change >> 8, change & 255, 0, 0, 0, 0, 0, 0, 0, left >> 16, (left >> 8) & 255, left & 255].concat(new Array(16).fill(0));
    const both = (a, b) => [0x62, 0xD2, 0x72].concat(a, b), d = distances(both(axis(2, 200, 30000), axis(6, 0xFFFF, 5000)));
    assert.deepStrictEqual(d, [{ change: 20000, left: 30000 }, { change: null, left: 5000 }]); assert.strictEqual(distances([0x62, 0xD2, 0x72, 1, 2]), null);
    assert.deepStrictEqual([estimate(d[0], 30000), estimate(d[0], 20000), estimate(d[0], 19000), estimate(d[1], 30000), estimate(d[0], null), estimate({ change: 0, left: 0 }, 50000), estimate({ change: 0, left: 0 }, 0)], [75, 100, null, null, null, 0, null]);
    const rec = (f, r) => [0x62, 0x10, 0x01].concat([[2, f], [6, r]].reduce((a, q) => a.concat([q[0], 0x80, 0, 0x0F, 1, q[1], 0, 0, 0, 0, 0, 0]), []));
    const car = (f, r, dist) => (a, s, q) => (a !== 0x29 || s !== 0x22 ? undefined : q[0] === 0x10 && q[1] === 0x01 ? rec(f, r) : q[0] === 0xD2 ? dist : undefined);
    const seen = (v) => (v.state === 'ok' ? v.n + (v.est ? ' est' : '') : v.state), now = () => [seen(P.get(false)), seen(P.get(true))];
    const look = async (ms) => { P.forget(); h.app.svc.cbs.forget(); h.shell.open('service', 'batt'); h.shell.open('dsc', 'values'); await h.wait(ms); };
    await settled();
    c.hook = car(63, 0, null); c.clear(); await look(1200); assert.deepStrictEqual(now(), ['63', '0']); assert(h.has(/^63$/) && h.has(/前制动片剩余/)); assert(!P.src.D272 && !(c.watch[RANGE] || []).length, 'neither distances nor mileage asked for');
    // no per cent in the record (a wear sensor alone): from the distances and the mileage
    c.hook = car(0xFD, 40, both(axis(2, 200, 30000), axis(6, 200, 5000))); await look(1200); assert.deepStrictEqual(now(), ['unread', '40'], 'the mileage has not come yet');
    c.say(RANGE, 'statusRangeTankStatus', { mileageKilometre: 30000 }); await h.wait(200); assert.deepStrictEqual(now(), ['75 est', '40']); assert(h.has(/由剩余里程估算/));
    h.shell.open('service', 'cbs'); await h.wait(1500); const f = h.app.svc.cbs.items().find((x) => x.id === 2), r = h.app.svc.cbs.items().find((x) => x.id === 6); assert.deepStrictEqual([f.avail, f.est, r.avail, r.est], [75, true, 40, undefined]); assert(h.has(/^75%\*$/));
    h.shell.open('service', 'batt'); await h.wait(100); assert.strictEqual((c.watch[RANGE] || []).length, 0, 'the mileage is let go with the page'); c.clear(); await h.wait(700); assert(!c.log.some((x) => /^22 (10 01|D2 72)/.test(x.s)), 'nothing read once the page is left');
    // neither: said so, no number
    c.hook = car(0xFD, 0xFD, [0x7F, 0x22, 0x31]); await look(1500); c.say(RANGE, 'statusRangeTankStatus', { mileageKilometre: 30000 }); await h.wait(300); assert.deepStrictEqual(now(), ['refused', 'refused']);
    c.hook = car(0xFD, 0xFD, both(axis(2, 400, 30000), axis(6, 0xFFFF, 5000))); await look(1500); c.say(RANGE, 'statusRangeTankStatus', { mileageKilometre: 30000 }); await h.wait(300); assert.deepStrictEqual(now(), ['bad', 'bad'], 'distances that do not fit together');
    // a type whose records were not checked
    const u = h.app.units.get(0x29), t = u.type; u.type = 'IB_I20'; c.clear(); P.forget(); await h.wait(600); assert(!P.known && !c.log.some((x) => /^22 (10 01|D2 72)/.test(x.s))); u.type = t;
    assert(!h.logs.some((l) => /^error/.test(l)), h.logs.filter((l) => /^error/.test(l)).join('\n'));
    ok('brake pads in per cent'); h.stop();
}
async function parts(c, h, which) {
    const { act, it, settled } = await ready(c, h), again = setInterval(c.repeat, 2000);          // (speed and rpm go on being sent)
    h.shell.open('service', 'act'); await settled(); await h.wait(600);
    let x = null, t0 = 0;
    const never = async (id, why) => { c.clear(); const y = await act.start(it(id)); assert(!y.ok, why); assert.deepStrictEqual(c.writes(), [], why); };
    const run = async (id, end, why) => { c.clear(); const p = act.start(it(id)); await h.wait(250); assert(act.active && act.run.phase === 'active', id); assert.strictEqual(await act.start(it('high')), null, 'one at a time'); end(); const y = await p; assert(y.ok && !act.active, why); return y; };
    /* ---------- the engine warning lamp ---------- */
    for (const id of ['mil', 'mirHeat', 'mirDim']) {
        assert.strictEqual(act.state(it(id)).key, 'ok', id);
        for (const bad of [{ cond: null }, { cond: 5 }, { speed: null }, { speed: 2 }, { stage: 'D' }]) { c.good(); c.set(bad); await never(id, id + ' ' + JSON.stringify(bad)); }
        c.good(); h.set('allowWrites', false); await never(id, id + ' off'); h.set('allowWrites', true); h.panic(true); await never(id, id + ' Stop all'); h.panic(false);
    }
    if (which === 'mil') {
        c.good(); c.set({ cond: 10, rpm: 800 }); await never('mil', 'with the engine running');
        const M0 = '12: 2F 60 D4 03 00 00', M1 = '12: 2F 60 D4 03 00 01', ME = '12: 2F 60 D4 00';
        c.good(); c.clear(); let t0 = Date.now(); x = await act.start(it('mil')); assert.deepStrictEqual(c.writes(), [M0, M1, M0, M1, M0, M1, ME]); assert(x.ok && /已回读到熄灭和点亮。控制已交还/.test(x.text), x.text); assert(!act.owed && !fs.existsSync(act.mark)); assert(Date.now() - t0 > 11500 && Date.now() - t0 < 13500);
        c.good(); await run('mil', () => act.stop('user'), 'stopped'); assert.deepStrictEqual(c.writes(), [M0, ME]);
        c.good(); await run('mil', () => c.set({ rpm: 900, cond: 10 }), 'the engine started'); assert.deepStrictEqual(c.writes(), [M0, ME]);
        c.good(); await run('mil', () => h.show(false), 'hidden'); assert.deepStrictEqual(c.writes(), [M0, ME]); h.show(true); h.draw();
        c.hook = (a, s, d) => (s === 0x2F && d[1] === 0xD4 && d[2] === 3 ? [0x7F, 0x2F, 0x31] : undefined); c.good(); c.clear(); x = await act.start(it('mil')); assert(!x.ok && !x.unsure); assert.deepStrictEqual(c.writes(), [M0], 'refused: nothing to give back');
        assert.strictEqual(act.state(it('mil')).key, 'refused'); c.hook = (a, s, d) => (s === 0x2F && d[1] === 0xD4 && d[2] === 3 ? null : undefined); c.clear(); x = await act.start(it('mil')); assert(!x.ok && x.unsure); assert.deepStrictEqual(c.writes(), [M0, ME], 'no answer: given back all the same');
        // accepted, but the lamp never goes off: that it is lit proves nothing
        c.hook = (a, s, d) => (s === 0x22 && d[0] === 0x64 && d[1] === 0xD4 ? [0x62, 0x64, 0xD4, 1] : undefined); c.good(); c.clear(); const stuck = act.start(it('mil')); await h.wait(5200); act.stop('user'); x = await stuck; assert(/一直报告点亮/.test(x.text), x.text);
        // stopped while the first answer is missing: not "not started", and not waited for
        c.hook = (a, s, d) => (s === 0x2F && d[1] === 0xD4 && d[2] === 3 ? null : undefined); c.good(); c.clear(); const st = act.start(it('mil')); await sleep(300); act.stop('user'); x = await st; assert(!x.ok && x.unsure, 'not confirmed'); assert.deepStrictEqual(c.writes(), [M0, ME]);
        // the unit away while the lamp is given back: owed until it says yes, marked for the next start
        let away = true; c.hook = (a, s, d) => (away && s === 0x2F && d[1] === 0xD4 && d[2] === 0 ? null : undefined); c.good(); const p1 = act.start(it('mil')); await h.wait(400); act.stop('user'); x = await p1;
        assert(x.open && /将自动重试/.test(x.text), x.text); assert(act.owed && fs.existsSync(act.mark)); away = false; c.clear(); act.owedAt.next = 0; for (let i = 0; i < 150 && act.owed; i++) await h.wait(100); await h.wait(1200); assert.deepStrictEqual(c.writes(), [ME]); assert(!act.owed && !fs.existsSync(act.mark));
        // a start with the mark there: paid back by itself, once
        fs.writeFileSync(act.mark, '1'); const { Activation } = require(path.join(h.js, 'svc_activation.js')); const fresh = new Activation(h.app); assert(fresh.owed); c.clear(); for (let i = 0; i < 150 && fresh.owed; i++) await h.wait(100); await h.wait(1200); assert.deepStrictEqual(c.writes(), [ME], 'once'); assert(!fresh.owed && !fs.existsSync(act.mark));
        // the app is ended while an answer is missing: given back within its 200 ms all the same
        c.hook = (a, s, d) => (s === 0x2F && d[1] === 0xD4 && d[2] === 3 ? null : undefined); c.good(); c.clear(); act.start(it('mil')); await sleep(300); h.shutdown(); await sleep(150); assert.deepStrictEqual(c.writes(), [M0, ME], 'within 150 ms');
        c.hook = null; ok('engine warning lamp: bytes, always handed back');

    } else {
        const HEAT = '40: 2E D3 2D 00 04 00 3C', COLD = '40: 2E D3 2D 00 00 00 00', DIM = '40: 2E D3 2F 0A';
        c.good(); x = await run('mirHeat', () => act.stop('user'), 'stopped'); assert.deepStrictEqual(c.writes(), [HEAT, COLD]); assert(x.pct === 100 && /曾接通/.test(x.text), x.text);
        c.good(); await run('mirHeat', () => c.set({ speed: 4 }), 'the car moves'); assert.deepStrictEqual(c.writes(), [HEAT, COLD]);
        c.good(); await run('mirHeat', () => h.shell.open('service', 'batt'), 'page left'); assert.deepStrictEqual(c.writes(), [HEAT, COLD]); h.shell.open('service', 'act');
        const has = (did, d2) => (a, s, d) => (s === 0x22 && ((d[0] << 8) | d[1]) === did ? [0x62, d[0], d[1]].concat(d2) : undefined);
        c.good(); c.hook = has(0xD32D, [0, 1, 0, 50]); await never('mirHeat', 'on already'); c.hook = has(0xD321, [0, 1]); await never('mirHeat', 'the unit protects it'); c.hook = has(0xD32D, [0, 1]); await never('mirHeat', 'another layout');
        c.hook = null; c.good(); c.clear(); t0 = Date.now(); x = await act.start(it('mirDim')); assert.deepStrictEqual(c.writes(), [DIM]); assert(x.ok && /曾接通/.test(x.text) && Date.now() - t0 > 9500, x.text);
        c.good(); x = await run('mirDim', () => act.stop('user'), 'stopped'); assert.deepStrictEqual(c.writes(), [DIM]); assert(/不再等待，后视镜最迟约 \d+ 秒后恢复/.test(x.text), x.text);
        c.car.state.mirDim = 0; c.hook = (a, s, d) => (s === 0x2E && d[0] === 0xD3 && d[1] === 0x2F ? null : undefined); c.good(); c.clear(); x = await act.start(it('mirDim')); assert(!x.ok && x.unsure && /最迟约 \d+ 秒后自动结束/.test(x.text) && !/已发送结束指令/.test(x.text), x.text); assert.deepStrictEqual(c.writes(), [DIM]);
        // switched off, but still on by what it reports: once more
        let offs = 0; c.hook = (a, s, d) => { if (s === 0x2E && d[1] === 0x2D && d[3] === 0) offs++; return s === 0x22 && d[0] === 0xD3 && d[1] === 0x2D && offs === 1 ? [0x62, 0xD3, 0x2D, 0, 1, 0, 100] : undefined; }; c.good(); await run('mirHeat', () => act.stop('user'), 'stopped'); assert.deepStrictEqual(c.writes(), [HEAT, COLD, COLD]);
        c.hook = null; await h.wait(200);
        // a unit whose type came late is looked at again; one whose type went is not written to
        const u = h.app.units.get(0x40), ty = u.type; act.forget(); u.type = null; await act.probe(); assert.strictEqual(act.state(it('mirHeat')).key, 'type'); u.type = ty; await act.probe(); assert.strictEqual(act.state(it('mirHeat')).key, 'ok'); u.type = null; await never('mirHeat', 'the type is gone'); u.type = ty;
        await h.wait(300); ok('mirrors: bytes, their own time, ended early');
    }
    clearInterval(again);
    assert(!h.logs.some((l) => /^error/.test(l)), h.logs.filter((l) => /^error/.test(l)).join('\n'));
    h.stop();
}
/** what a car, a finger or a second change at the wrong moment can do; a car of its own beside the others */
async function edges(c, h) {
    c.modules = { DemoCar: require(path.join(h.js, 'democar.js')).DemoCar, parts: require(path.join(h.js, 'parts.js')).demo };
    for (let i = 0; i < 60 && !(h.app.units.tried && !h.app.units.busy); i++) await h.wait(100);
    const { cbs, act, batt } = h.app.svc, it = (id) => act.items.find((x) => x.id === id), row = (i) => 192 + 39 + 57 * i + 28;
    const OPEN = '12: 2F 60 FD 03 03 E8', END = '12: 2F 60 FD 00';
    // the faults this test makes itself are logged as errors; any other still fails it
    const say = h.app.log.error, mute = (on) => { h.app.log.error = on ? () => {} : say; };
    c.clear(); for (const s of ['cbs', 'act', 'flap', 'drive', 'batt', 'ambient', 'head']) { h.shell.open('service', s); await h.wait(300); }
    assert.deepStrictEqual(c.writes(), []); ok('opening the pages writes nothing');

    /* ---------- the activation page with the finger only ---------- */
    c.good(); h.tap(400, 160); await h.wait(300); assert.strictEqual(h.shell.sub, 'act');
    h.tap(300, row(1)); assert.strictEqual(h.shell.page.at('act').sel, 1); h.tap(300, row(2)); h.tap(1550, 600); assert(h.shell.dlg, 'the button of the panel');
    c.clear(); h.tap(1250, 560); await h.wait(300); assert(act.active); h.press(); h.press(); await h.wait(300);
    assert.deepStrictEqual(c.writes(), ['12: 2F 60 D4 03 00 00', '12: 2F 60 D4 00'], 'pressed twice'); assert(h.shell.dlg && !act.active); h.tap(1250, 560); assert(!h.shell.dlg);
    h.tap(1220, 560); assert.strictEqual(h.shell.page.at('act').sel, 9, 'the scroll bar turns a page');
    ok('activation by touch');

    /* ---------- an answer that is late, missing or replaced ---------- */
    await act.flaps.find(h.app.link);              // (which engine units there are is asked once, before the first command)
    c.good(); let late = null; c.clear();
    c.hook = (a, s, d) => { if (s !== 0x2F || d[2] !== 3) return undefined; late = () => c.frame({ errorCode: 'NO_ERROR', udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, a, 0, 0, 0x6F, 0x60, 0xFD, 3, 3, 0xE8]) }); return null; };
    let p = act.start(it('flapOpen')); await sleep(80); h.shell.open('service', 'batt'); await sleep(80); late(); let x = await p;
    assert.deepStrictEqual(c.writes(), [OPEN, END], 'left before the answer came: handed back all the same');
    h.shell.open('service', 'act'); c.good(); c.clear(); x = await act.start(it('flapOpen'));
    assert(!x.ok && x.unsure && /可能已经到达/.test(x.text)); assert.deepStrictEqual(c.writes(), [OPEN, END], 'no answer: ended, not called "not started"');
    c.hook = null; c.good(); c.clear(); const may = act.may; p = act.start(it('flapOpen')); await sleep(150); mute(true); act.may = () => { throw new Error('test'); }; x = await p; act.may = may; mute(false);
    assert(!x.ok && !act.active); assert.deepStrictEqual(c.writes(), [OPEN, END], 'handed back whatever breaks');
    ok('flap: late, missing, broken');
    c.good(); c.clear(); c.hook = (a, s) => (s === 0x10 ? [0x7F, 0x10, 0x22] : undefined); x = await act.start(it('high'));
    assert(!x.ok); assert.deepStrictEqual(c.writes(), ['40: 10 03'], 'no session, no lamp and nothing to end');

    /* ---------- a refusal for now is asked again, one for good is not ---------- */
    c.hook = (a, s) => (s === 0x22 ? [0x7F, 0x22, 0x21] : undefined); act.forget(); await act.probe();
    assert.deepStrictEqual(['flapOpen', 'high'].map((id) => act.state(it(id)).key), ['refused', 'refused']);
    c.hook = null; act.found.flap.at -= 11000; act.found.lamp.at -= 11000; await act.probe();
    assert.deepStrictEqual(['flapOpen', 'high'].map((id) => act.state(it(id)).key), ['ok', 'ok']);
    c.hook = (a, s, d) => (s === 0x22 && a === 0x12 ? (d[0] === 0x63 ? [0x7F, 0x22, 0x22] : [0x7F, 0x22, 0x31]) : undefined); act.forget(); await act.probe();
    assert.strictEqual(act.state(it('flapOpen')).key, 'refused', 'the last identifier refused for now: not "the car has none"'); c.hook = null; act.forget();
    ok('what the car has, asked again');

    /* ---------- service items ---------- */
    const entry = (id, way, date) => ({ cBSDataServiceListEntry: { cBSIdentifier: id, cBSColor: 3, cBSServcieName: 'Item ' + id, cBSServiceWay: way, cBSServiceDate: date } });
    h.shell.open('service', 'cbs'); await h.wait(1500);
    const all = cbs.items(), opf = all.findIndex((q) => q.id === 7); assert.strictEqual(all[opf].way, '216 800 km');
    h.shell.page.at('cbs').select(opf); h.draw(); assert(h.has(/没有可用度数值/)); c.say(KOMBI, 'cbsDataServiceList', [entry(0x11, '9 800 km', '11/2030'), entry(0x64, '900 km', '01/2027')]); h.draw();
    assert.strictEqual(cbs.items()[h.shell.page.at('cbs').sel].id, 7, 'the selection stays on its item');
    c.good(); assert.strictEqual(cbs.items().find((q) => q.id === 0x64).way, '900 km'); let r = await cbs.run(0x64); assert.strictEqual(r.state, 'confirmed');
    assert.notStrictEqual(cbs.items().find((q) => q.id === 0x64).way, '900 km', "the car's list from before the reset does not count");
    c.say(KOMBI, 'cbsDataServiceList', [entry(0x64, '60 000 km', '01/2031')]); assert.strictEqual(cbs.items().find((q) => q.id === 0x64).way, '60 000 km');
    ok('list and reset');
    c.good(); h.shell.page.at('cbs').select(3); c.clear(); h.press(); h.press(); await h.wait(300); assert(!h.shell.dlg, 'cancelled while reading');
    h.press(); await h.wait(300); h.turn(1); h.press(); h.show(false); await sleep(300); assert.deepStrictEqual(c.writes(), [], 'hidden before the write'); h.show(true); h.draw();
    c.good(); const before = cbs.prepare; mute(true); h.press(); await h.wait(300); h.turn(1); cbs.prepare = () => Promise.reject(new Error('test')); h.press(); await h.wait(100); cbs.prepare = before; mute(false);
    assert(!cbs.running && h.shell.dlg.buttons.length === 1, 'a fault leaves no dialog without a way out'); h.press();
    c.good(); h.press(); await h.wait(300); h.turn(1); c.clear(); h.press(); h.panic(true); await h.wait(300); h.panic(false); assert.deepStrictEqual(c.writes(), []); assert(!h.shell.dlg);
    h.set('allowWrites', false); h.press(); h.turn(1); h.press(); assert.deepStrictEqual([h.shell.page.id, h.shell.sub], ['eng', 'settings']); assert.strictEqual(h.shell.page.view('settings').rows()[h.shell.page.list('settings').sel].key, 'write', 'on the row of the switch, not of the language');
    h.press(); assert(h.shell.dlg && h.settings.get('uiLang') === 'zh'); h.turn(1); h.press(); assert.strictEqual(h.settings.get('allowWrites'), true, 'one more press and the way back is open'); h.shell.open('service', 'cbs');
    ok('reset dialog: cancel, hidden, fault, Stop all, the way to the settings');

    /* ---------- another car while everything runs ---------- */
    h.shell.open('service', 'act'); await h.wait(400); c.good(); c.clear(); p = act.start(it('flapOpen')); await sleep(150); assert(act.active); h.set('demo', 'on'); x = await p;
    assert(x.stopped === 'link' && (c.writes()[1] === END ? /控制已交还/ : /约 20 秒后自动收回/).test(x.text), 'says whether it was handed back'); assert(!act.active);
    h.shell.open('service', 'cbs'); h.set('demo', 'off'); await h.wait(60); h.set('demo', 'on'); await h.wait(60); h.set('demo', 'off');
    for (let i = 0; i < 60 && !(h.app.units.tried && !h.app.units.busy); i++) await h.wait(100);
    await h.wait(1200); assert(!h.app.demo() && cbs.items().every((q) => q.state === 'ok'));
    h.shell.open('tree'); await h.wait(300); c.clear(); await h.wait(600);
    assert.deepStrictEqual([c.log.filter((q) => !/F1/.test(q.s)).length, cbs.timer, batt.timer], [0, null, null]);
    ok('the link replaced');
    assert(!h.logs.some((l) => /^error/.test(l)), h.logs.filter((l) => /^error/.test(l)).join('\n'));
    h.stop();
}
/** one job on the car at a time, and nothing in the way of a hand-back */
async function together(c, h) {
    c.modules = { DemoCar: require(path.join(h.js, 'democar.js')).DemoCar, parts: require(path.join(h.js, 'parts.js')).demo };
    for (let i = 0; i < 60 && !(h.app.units.tried && !h.app.units.busy); i++) await h.wait(100);
    const { app } = h, { cbs, act, faults, batt } = app.svc, it = (id) => act.items.find((x) => x.id === id), OPEN = '12: 2F 60 FD 03 03 E8', END = '12: 2F 60 FD 00';
    h.shell.open('service', 'act'); await h.wait(500); c.good();
    // while the units are read, or one is cleared, nothing is activated or reset, and the dialog says why
    const others = async (what) => {
        c.clear(); let x = await act.start(it('flapOpen')); assert(!x.ok && /其他操作正在执行/.test(x.text), what); if (app.occupied('cbs')) { x = await cbs.run(3); assert(x.state === 'failed' && /其他操作/.test(x.why), what); }
        h.shell.page.at('act').select(2); h.press(); assert(h.has(/^其他操作正在执行$/), what); h.turn(1); h.press(); assert(!act.active, what); h.shell.closeDialog(); assert.deepStrictEqual(c.writes().filter((w) => / (2F|2E) /.test(w)), [], what);
    };
    c.hook = (a, s) => (s === 0x19 ? null : undefined); faults.scan(); await others('a reading of all units');
    for (let i = 0; i < 120 && faults.busy; i++) await h.wait(100);
    c.hook = null;
    c.good(); app.units.busy = true; await others('identifying'); app.units.busy = false;
    // the other way round: with the flap held nobody reads all units, clears, resets or identifies
    await act.probe(); c.good(); c.clear(); let p = act.start(it('flapOpen')); await h.wait(200); assert(act.active && act.run.phase === 'active');
    assert.strictEqual(await faults.scan(), false); assert.strictEqual((await faults.read(0x12)).why, 'busy'); faults.scanned = { at: 1, mask: 12, ign: true, silent: [], ecus: [{ addr: 0x12, nrc: null, dtcs: [{ code: '102A5A', status: 9, mem: 'fault' }] }] };
    await faults._clear(faults.targets()); faults.clear(null); app.rescan(); assert.strictEqual((await cbs.run(3)).state, 'failed'); assert.deepStrictEqual([c.writes(), c.log.filter((q) => q.addr === 0xDF).length, faults.job], [[OPEN], 0, null]);
    ok('one job at a time');
    // the unit does not answer the reading of the flap any more: the car starts to move, and the flap is given back at once
    c.hook = (a, s) => (s === 0x22 ? null : undefined); await h.wait(1300); let t = Date.now(); c.set({ speed: 4 }); await p; assert(Date.now() - t < 700, 'given back after ' + (Date.now() - t) + ' ms'); assert.deepStrictEqual(c.writes(), [OPEN, END]);
    // the unit says "pending" for ever to the command itself
    c.hook = (a, s, d) => (s === 0x2F && d[2] === 3 ? [0x7F, 0x2F, 0x78] : undefined); c.good(); c.clear(); t = Date.now(); const y = await act.start(it('flapOpen')); assert(!y.ok && y.unsure && Date.now() - t < 4000); assert.deepStrictEqual(c.writes(), [OPEN, END]); c.hook = null;
    // the hand-back rejected: again
    c.good(); c.clear(); let k = 0; p = act.start(it('flapOpen')); await h.wait(200); c.verdict = (a, s, d) => (s === 0x2F && d[2] === 0 && k++ < 4 ? 'APP_REQUEST_REJECTED' : null); act.stop('user'); const z = await p; c.verdict = null; assert(/控制已交还/.test(z.text)); assert(c.writes().length >= 3 && c.writes().every((w, i) => w === (i ? END : OPEN)));
    // a lamp's session that cannot be closed: said so, and the unit is left alone until it has ended by itself
    c.good(); c.clear(); p = act.start(it('high')); await h.wait(250); c.verdict = (a, s, d) => (s === 0x10 && d[0] === 1 ? 'APP_REQUEST_REJECTED' : null); act.stop('user'); const l = await p; c.verdict = null; assert(/会话的关闭未得到确认/.test(l.text)); assert(app.link.silent(0x40)); assert(c.writes().filter((w) => w === '40: 10 01').length > 2);
    ok('a hand-back is not held up, and repeated until it is taken');
    // a value the car does not send: amber, and the dialog says what that means
    c.good(); app.car.v.stage = null; app.car.from = { box: null, sel: null }; h.shell.page.at('act').select(2); h.press(); assert(h.has(/黄色标记的数据车辆没有发送/)); layout(h, 'unknown'); h.shell.closeDialog();
    // no gearbox unit and never a selector position: a manual, said on the page and not left to a Start that stays off
    const egs = app.units.map.get(0x18); app.units.map.delete(0x18); app.car.selector = false; app.car.v.stage = null; h.draw(); assert.strictEqual(act.state(it('high')).key, 'manual'); assert(h.has(/手动变速箱/) && !h.has(/^可启动$/)); h.press(); assert(h.shell.dlg.buttons.length === 1 && h.has(/手动变速箱/)); layout(h, 'manual'); h.shell.closeDialog();
    assert.strictEqual(h.shell.tabs.find((q) => q.id === 'egs').tab().state, 'wait'); h.shell.open('egs'); assert(h.has(/手动变速箱的车辆没有这个控制单元/)); app.units.map.set(0x18, egs); c.good();
    // the engine unit of a diesel has the same name everywhere
    const dme = app.units.map.get(0x12); app.units.map.set(0x12, Object.assign({}, dme, { abbr: 'DDE' })); { h.shell.open('service', 'cbs'); await h.wait(1200); h.shell.page.at('cbs').select(0); assert(h.has(/^DDE$/) && !h.has(/^DME$/)); } h.shell.open('service', 'batt'); await h.wait(700); assert(h.has(/DDE 22/) && !h.has(/DME 22/)); app.units.map.set(0x12, dme);
    // one refusal, perhaps another app's, does not move the battery on to the next source
    let refused = 0; c.hook = (a, s, d) => (s === 0x22 && d[0] === 0xF4 && d[1] === 0x42 && a === 0x12 && refused++ < 2 ? [0x7F, 0x22, 0x31] : undefined); batt.forget(); await h.wait(1600); assert.strictEqual(batt.get('volt').from, 'DME 22 F442'); c.hook = null;
    h.shell.open('service', 'act'); const lines = () => h.logs.filter((q) => /activation: flap/.test(q)).length, had = lines(); await h.wait(2500); assert(lines() <= had + 1, 'the same finding is logged once');
    assert(!h.logs.some((q) => /^error/.test(q)), h.logs.filter((q) => /^error/.test(q)).join('\n'));
    ok('unknown conditions, a manual, a diesel, a refusal');
    h.stop();
}
/** no diagnostic link at all: said so, nothing invented */
async function noLink(h) {
    await h.wait(300);
    for (const sub of ['cbs', 'act', 'batt']) { h.shell.open('service', sub); await h.wait(150); layout(h, 'no link ' + sub); assert(h.has(/诊断连接/), sub); assert(!h.has(/^\d+ ?%$|正在检测|可启动/), sub); h.press(); if (h.shell.dlg) h.shell.closeDialog(); }
    ok('no link'); h.stop();
}

(async () => {
    texts();
    const allow = { allowWrites: true }, demo = await start({ demo: 'on', settings: allow }), c = standIn(), real = await start({ demo: 'off', signals: c.signals, settings: allow });
    const c2 = standIn(), other = await start({ demo: 'off', signals: c2.signals, settings: Object.assign({}, allow) }), none = await start({ demo: 'off', settings: Object.assign({}, allow) }), c3 = standIn(), third = await start({ demo: 'off', signals: c3.signals, settings: Object.assign({}, allow) });
    const more = [standIn(), standIn(), standIn(), standIn()], cars = []; for (const q of more) cars.push(await start({ demo: 'off', signals: q.signals, settings: Object.assign({}, allow) }));
    parsing(real.js); latin(real.js);
    await Promise.all([pages(demo, 'zh').then(() => { demo.set('allowWrites', true); return pages(demo, 'en'); }).then(() => demo.stop()), realCar(c, real), edges(c2, other), together(c3, third), noLink(none), owners(more[0], cars[0]), parts(more[1], cars[1], 'mil'), parts(more[2], cars[2], 'mirrors'), padsLeft(more[3], cars[3])]);
    console.log('test_ista_service: ' + n + ' groups passed');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
