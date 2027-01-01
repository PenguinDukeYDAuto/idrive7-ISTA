#!/usr/bin/env node
'use strict';
/**
 * apps/yd_ista, the fault part: the fault memory service against a stand-in car (bytes in, bytes out), what a clear sends and
 * when it sends nothing, the kept readings, and the pages with knob and touch.
 *
 *   node kit/tools/test_ista_faults.js [folder for pictures]
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const harness = require('./ista_harness');
const S = require('../../apps/yd_ista/strings');
require('../../apps/yd_ista/str_faults');

const OUT = process.argv[2] || null;
const hx = (b) => b.map((x) => (x + 256).toString(16).slice(1).toUpperCase()).join(' ');
const by = (s) => s.split(' ').map((x) => parseInt(x, 16));
const say = (s) => console.log('ok  ' + s);
process.setMaxListeners(30);          // (each start of the app adds its exit handler)
// the parts run side by side (most of the time is waiting); a start loads the modules anew, so one start after the other
let starting = Promise.resolve();
const inTurn = (fn) => { const p = starting.then(fn); starting = p.catch(() => {}); return p; };
const start = (o) => inTurn(() => harness.start(o));

/** A car: units { addr: { index, faults: 'bytes of 19 02 0C after 59 02 FF', on(sid, data) -> bytes | null | undefined } } */
class Car {
    constructor(units) { this.units = units; this.sent = []; this.state = 7; this.speed = 0; this.rpm = 0; this.up = true; this.fields = {}; this.watching = {}; }
    signals() {
        let onFrame = null;
        const car = this;
        this.feed = () => {
            const tell = (iface, name, v) => { (car.watching[iface] || []).forEach((w) => { if (w[name]) w[name](v); }); };
        this.tell = tell;
            tell('de.bmw.infrastructure.VehicleCondition', 'VehicleCondition', { statusConditionVehicle: car.state });
            if (car.speed != null) tell('de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2', { speedVehicleCentreOfGravity: car.speed / 0.015625 });
            tell('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: car.rpm * 4 });
        };
        this.timer = setInterval(() => this.feed(), 100);
        return {
            hasNative: () => false, holdPolls() {},
            watch: (iface, inst, handlers) => {
                (car.watching[iface] = car.watching[iface] || []).push(handlers);
                setImmediate(() => { Object.keys(handlers).forEach((k) => { if (car.fields[iface + '.' + k]) handlers[k](car.fields[iface + '.' + k]); }); });
                return Promise.resolve({ iface, available: true, proxy: null, shutdown: () => { car.watching[iface] = car.watching[iface].filter((w) => w !== handlers); return Promise.resolve(); } });
            },
            proxy: () => Promise.resolve({}), on: (p, n, fn) => { onFrame = fn; return Promise.resolve(); }, onAvailable: (p, fn) => { car.setUp = fn; fn(car.up); return Promise.resolve(); },
            set: () => Promise.reject(new Error('never')),
            call: (p, method, q) => {
                const data = Array.from(q.udsData), all = q.targetAddress === 0xDF;
                car.sent.push((all ? 'DF' : hx([q.targetAddress])) + ': ' + hx([q.serviceID].concat(data)));
                (all ? Object.keys(car.units).map(Number) : [q.targetAddress]).forEach((a, i) => setTimeout(() => {
                    const u = car.answer(a, q.serviceID, data, all);
                    if (u) onFrame({ errorCode: 'NO_ERROR', udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, a, 0, 0].concat(u)) });
                }, 3 + i));
                return Promise.resolve(car.verdict || 'NO_ERROR');
            },
        };
    }
    answer(a, sid, data, all) {
        const u = this.units[a];
        if (!u) return null;
        const own = u.on && u.on(sid, data, all);
        if (own !== undefined && own !== false) return own;
        if (sid === 0x22 && data[1] === 0x50) return [0x62, 0xF1, 0x50].concat(by(u.index));
        if (sid === 0x19 && data[0] === 0x02) return [0x59, 0x02, 0xFF].concat(u.faults ? by(u.faults) : []);
        if (sid === 0x10) return [0x50, data[0], 0, 50, 1, 0xF4];
        if (sid === 0x14) { u.faults = ''; return [0x54]; }
        return [0x7F, sid, 0x31];
    }
    writes() { return this.sent.filter((s) => !/: (19|22|01|09|06) /.test(s)); }
}
const until = async (h, fn, ms, what) => { const t = Date.now() + (ms || 9000); while (!fn()) { assert(Date.now() < t, 'timeout: ' + what); await h.wait(50); } };
const hasText = (h, re) => h.has(re);
const pic = (h, name) => { assert.deepStrictEqual(h.overflow(), [], name + ': text past the screen'); if (OUT) h.png(path.join(OUT, name + '.png')); };
const errors = (h) => assert.deepStrictEqual(h.logs.filter((l) => /^error/.test(l)), []);
/** the harness with a stand-in car, the page opened and the first reading done; idle times of the bus cut short */
const on = (car, o) => inTurn(async () => {
    const h = await harness.start(Object.assign({ demo: 'off', signals: car.signals(), settings: { allowWrites: true } }, o));
    const { Diag } = require(path.join(h.js, 'kit', 'diag.js')), functional = Diag.prototype.functional;
    if (!functional.quick) {
        Diag.prototype.functional = function (sid, data, p) { return functional.call(this, sid, data, Object.assign({}, p, { idleMs: 150, maxMs: 900 })); };
        Diag.prototype.functional.quick = true;
    }
    h.f = h.app.svc.faults; h.Diag = Diag;
    h.end = () => { h.stop(); clearInterval(car.timer); };
    return h;
});

async function parsing(js) {
    const { describe, state } = require(path.join(js, 'svc_faults.js')), CTX = require(path.join(js, 'dtc_scanner', 'context.js'));
    assert.deepStrictEqual([0x2F, 0x81, 0x80, 0x24, 0x28, 0x20, 0x00].map((b) => state(b).label.slice(7)), ['now', 'now', 'lamp', 'pending', 'stored', 'past', 'past']);
    assert.strictEqual(describe(0x12, '102A5A', 'DME8FF_R').text, 'Hot film air mass meter: Intake air temp too high');
    assert.strictEqual(describe(0x63, 'B7F8E5', null).text, 'Debug mode active (SSH open)');
    assert.strictEqual(describe(0x44, '440021', null).other || !!describe(0x44, '440021', null).many, true, 'a text of the code alone is not given as fact');
    assert.deepStrictEqual(describe(0x12, 'FFFFFE', null), {});
    assert.deepStrictEqual(CTX.parseSnapshot(by('59 04 10 2A 5A 09 01 01 17 00 04 83'), '102A5A'), { status: 9, record: 1, count: 1, did: 0x1700, data: [4, 0x83] });
    say('status words, texts and their order, snapshot layout');
}

/** reading: who answered, refused, stayed silent; the messages when nobody did */
async function reading() {
    const car = new Car({
        0x12: { index: '0F 26 E8', faults: '10 2A 5A 2F 10 2A 63 28' }, 0x18: { index: '0F 25 D0' }, 0x29: { index: '0F 25 10', on: (sid) => (sid === 0x19 ? [0x7F, 0x19, 0x22] : undefined) },
        0x30: { index: '0F 24 00', on: (sid) => (sid === 0x19 ? null : undefined) }, 0x60: { index: '0F 25 40', faults: 'B7 F6 76 24', on: (sid, d, all) => (sid === 0x19 && all ? null : undefined) },
    });
    const h = await on(car), f = h.f;
    assert.strictEqual(f.count(0x12), null, 'not read yet is not zero');
    await h.wait(300); assert(!car.sent.some((s) => /: 19/.test(s)), 'nothing read before the page shows');
    h.shell.open('faults', 'mem');
    await until(h, () => f.scanned && !f.busy, 12000, 'first reading');
    assert(car.sent.indexOf('DF: 19 02 0C') >= 0);
    assert.deepStrictEqual([0x12, 0x18, 0x29, 0x30, 0x60, 0x40].map((a) => f.count(a)), [2, 0, null, null, 1, null], 'refused and silent units are not without faults');
    assert.deepStrictEqual(f.of(0x12).map((d) => [d.code, d.status, d.sev, d.mem]), [['102A5A', 0x2F, 'crit', 'fault'], ['102A63', 0x28, 'warn', 'fault']]);
    assert(f.of(0x12)[0].text === '热膜式空气流量计：进气温度过高' && f.of(0x12)[0].label === '当前存在');
    assert.strictEqual(f.of(0x29), null);
    assert(car.sent.indexOf('60: 19 02 0C') >= 0, 'a unit that missed the call to all is asked by itself');
    h.draw(); assert(hasText(h, /读取被拒绝/) && hasText(h, /读取无响应/)); pic(h, 'refused');
    const kept = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'last_scan.json'), 'utf8'));
    assert(kept.ecus.length === 4 && !kept.demo && !fs.existsSync(path.join(h.dataDir, 'prev_scan.json')));
    // the next one: one fault gone, one new
    delete car.units[0x30].on;
    car.units[0x12].faults = '10 2A 5A 2F 14 00 11 08';
    await f.scan();
    assert(f.diff.fresh.size === 1 && f.isNew(0x12, { code: '140011', mem: 'fault' }) && f.diff.gone.length === 1 && f.diff.gone[0].code === '102A63');
    // with the history there is nothing to compare with
    h.set('history', true); await f.scan();
    assert(car.sent.indexOf('DF: 19 02 FF') >= 0 && f.diff === null); h.set('history', false);
    // info memory: its own request, its faults do not count as the fault memory's
    car.units[0x18].on = (sid, d) => (sid === 0x19 && d[0] === 0x17 ? by('59 17 01 FF 42 00 04 28') : undefined);
    f.info = true; await f.scan();
    assert(car.sent.indexOf('DF: 19 17 0C 01') >= 0 && f.count(0x18) === 0 && f.of(0x18)[0].code === '420004' && f.of(0x18)[0].mem === 'info');
    // one unit
    car.units[0x18].faults = '42 00 64 09'; const r = await f.read(0x18);
    assert(r.ok && f.count(0x18) === 1 && f.of(0x18).length === 2 && f.count(0x12) === 2);
    say('reading: all units, refused, silent, asked again, compared, history, info memory, one unit');

    // nobody, asleep, no link, transport
    const was = f.scanned, units = car.units;
    car.units = {}; assert.strictEqual(await f.scan(), false); assert(f.problem === 'none' && f.scanned === was);
    car.units = units; h.app.link.diag.parkedSince = 1; assert.strictEqual(await f.scan(), false); assert.strictEqual(f.problem, 'held'); h.shell.open('faults', 'mem'); h.draw(); pic(h, 'asleep'); h.app.link.diag.parkedSince = 0;
    car.verdict = 'APP_REQUEST_REJECTED'; assert.strictEqual(await f.scan(), false); assert.strictEqual(f.problem, 'transport'); car.verdict = null;
    car.setUp(false); assert.strictEqual(await f.scan(), false); assert.strictEqual(f.problem, 'link'); h.shell.open('faults', 'time'); h.press(); assert(hasText(h, /诊断连接不可用/) && !h.shell.page.run); car.setUp(true);
    say('no answer, asleep, no link and a busy transport are told apart, the old reading stays');
    assert.deepStrictEqual(car.writes(), [], 'reading never writes'); errors(h); h.end();
}

async function details() {
    const car = new Car({ 0x12: { index: '0F 26 E8', faults: '10 2A 5A 2F 10 2A 63 28', on: (sid, d) => {
        if (sid !== 0x19 || d[0] === 0x02) return undefined;
        const s = hx(d);
        return s === '03' ? by('59 03 10 2A 5A 01 10 2A 63 01 10 2A 5A 02') : s === '04 10 2A 5A 01' ? by('59 04 10 2A 5A 2F 01 01 17 00 04 83') : s === '04 10 2A 5A 02' ? by('59 04 10 2A 5A 2F 02 03 17 00 01 02 03 04 05') : s === '06 10 2A 5A FF' ? by('59 06 10 2A 5A 2F 01 05') : [0x7F, 0x19, 0x31];
    } } });
    const h = await on(car), f = h.f;
    h.shell.open('faults', 'mem'); await until(h, () => f.scanned && !f.busy, 12000, 'reading');
    h.turn(1); h.press(); h.press();
    assert.deepStrictEqual([h.shell.page.id, h.shell.sub], ['fault', 'info']);
    await until(h, () => h.shell.page.got && h.shell.page.got.c, 3000, 'details');
    assert(hasText(h, /^102A5A$/) && hasText(h, /Hot film air mass meter/)); pic(h, 'fault');
    h.tilt('E'); assert(h.shell.sub === 'snap' && hasText(h, /^04 83$/) && hasText(h, /^1155$/)); h.turn(1); assert(hasText(h, /3 个标识符/)); pic(h, 'snapshot');
    h.tilt('E'); assert(h.shell.sub === 'ext' && hasText(h, /^01 05$/)); pic(h, 'extended');
    const n = car.sent.length; await h.wait(700); assert.strictEqual(car.sent.length, n, 'read once, not polled');
    h.press(); await h.wait(400); assert(car.sent.length > n, 'press reads again');
    f.open(0x12, '102A63'); await h.wait(500); h.shell.open('fault', 'snap'); await h.wait(200); assert(hasText(h, /部分记录/)); h.shell.open('fault', 'ext'); assert(hasText(h, /被拒绝：超出范围/)); pic(h, 'details_refused');
    h.tilt('W'); h.tilt('W'); h.tilt('W'); assert.deepStrictEqual([h.shell.page.id, h.shell.sub], ['faults', 'mem'], 'left leads back to the list');
    assert.deepStrictEqual(car.writes(), []); errors(h); h.end();
    say('details of a fault: requests, raw records, refused, read again, back');
}

/** what a clear sends, byte for byte, and all the ways it must not */
async function clearing() {
    const fail22 = { n: 0 }, car = new Car({
        0x12: { index: '0F 26 E8', faults: '10 2A 5A 2F 10 2A 63 28', on: (sid) => { if (sid !== 0x14) return undefined; if (fail22.ext) { car.units[0x12].faults = '10 2A 5A 2F'; return [0x54]; } return [0x7F, 0x14, 0x22]; } },
        0x18: { index: '0F 25 D0' }, 0x29: { index: '0F 25 10', faults: '48 06 9A 28', on: (sid) => (sid === 0x14 ? [0x7F, 0x14, 0x88] : undefined) }, 0x40: { index: '0F 26 80', faults: '80 1C E5 28' },
    });
    const own = car.units[0x12].on;
    car.units[0x12].on = (sid, d) => { if (sid === 0x10) { fail22.ext = d[0] === 3; return undefined; } return own(sid, d); };
    const h = await on(car), f = h.f, clearAll = () => { f.clear(null); h.draw(); };
    f.clear(null); assert(!h.shell.dlg, 'nothing read: nothing to clear');
    h.shell.open('faults', 'mem'); await until(h, () => f.scanned && !f.busy, 12000, 'reading');
    const blocked = async (what, set, back) => {
        assert(f.may(), 'may clear before: ' + what); set(); car.feed(); assert(!f.may(), what); await h.wait(30); clearAll();
        assert(h.shell.dlg, what); h.turn(1); h.press(); await h.wait(60);
        assert(h.shell.dlg && !f.busy, what + ': the button is off'); await f._clear(f.targets()); assert(f.job.units.every((u) => u.state === 'skip'), what);
        assert.deepStrictEqual(car.writes(), [], what + ': nothing sent'); h.shell.closeDialog(); back(); car.feed(); await h.wait(30);
    };
    // switched off: said in words, with the way to the switch; the same as everywhere
    h.set('allowWrites', false); assert(!f.may()); clearAll(); assert(h.shell.dlg && hasText(h, /服务功能已关闭（只读）/) && !hasText(h, /服务功能已开放/)); pic(h, 'off'); h.turn(1); h.press(); await h.wait(60);
    assert.deepStrictEqual([h.shell.page.id, h.shell.sub, h.shell.page.view('settings').rows()[h.shell.page.list('settings').sel].key], ['eng', 'settings', 'write']);
    await f._clear(f.targets()); assert(f.job.units.every((u) => u.state === 'skip')); assert.deepStrictEqual(car.writes(), [], 'service functions off: nothing sent'); h.set('allowWrites', true); h.shell.open('faults', 'mem');
    pic(h, 'list');
    await blocked('moving', () => { car.speed = 20; }, () => { car.speed = 0; });
    await blocked('ignition off', () => { car.state = 5; }, () => { car.state = 7; });
    await blocked('engine running', () => { car.state = 10; car.rpm = 800; }, () => { car.state = 7; car.rpm = 0; });
    await blocked('speed not known', () => { car.speed = null; h.app.car.v.speed = null; }, () => { car.speed = 0; });
    await blocked('ignition not known', () => { car.state = 15; h.app.car.v.condition = null; h.app.car.cond = {}; }, () => { car.state = 7; });
    h.panic(true); await f._clear(f.targets()); assert.deepStrictEqual(car.writes(), [], 'Stop all'); h.panic(false);
    say('no clear with a condition false or unknown, service functions off, Stop all');

    clearAll(); assert(hasText(h, /3 个控制单元中的 4 个故障/)); pic(h, 'dialog');
    h.press(); assert(!h.shell.dlg && !f.busy, 'the first button is Cancel'); assert.deepStrictEqual(car.writes(), []);
    const before = f.scanned; clearAll(); h.turn(1); h.press();
    assert.strictEqual(h.shell.page.id, 'faultclear'); await h.wait(60); pic(h, 'clearing');
    await until(h, () => f.job.phase === 'done', 9000, 'clear');
    assert.deepStrictEqual(car.writes(), ['12: 14 FF FF FF', '12: 10 03', '12: 14 FF FF FF', '12: 10 01', '29: 14 FF FF FF', '40: 14 FF FF FF'], 'only units with faults, never all at once');
    const got = {}; f.job.units.forEach((u) => { got[u.addr] = [u.state, u.before, u.after]; });
    assert.deepStrictEqual(got, { 0x12: ['ok', 2, 1], 0x29: ['bad', 1, 1], 0x40: ['ok', 1, 0] });
    assert(f.count(0x40) === 0 && f.count(0x12) === 1 && f.count(0x29) === 1 && f.diff.gone.length === 2);
    const file = fs.readdirSync(h.dataDir).filter((n) => /^clear_/.test(n));
    assert(file.length === 1); assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(h.dataDir, file[0]), 'utf8')).ecus, before.ecus);
    h.draw(); assert(hasText(h, /已清除，再次出现/) && hasText(h, /未清除/)); h.turn(1); h.draw(); assert(hasText(h, /车速过高/) || h.turn(1) || hasText(h, /车速过高/)); pic(h, 'result');
    h.press(); assert.strictEqual(h.shell.page.id, 'faults');
    say('clear: exact bytes, extended session and its end, unit by unit, result, kept file');

    // silent: asked once more. Switched off on the way: the unit in work ends its session, the next one gets nothing
    car.units[0x40].faults = '80 1C E5 28'; car.units[0x40].on = (sid) => (sid === 0x14 ? null : undefined);
    car.units[0x12].on = (sid, d) => { if (sid === 0x10 && d[0] === 3) h.set('allowWrites', false); return sid === 0x14 ? [0x7F, 0x14, 0x22] : undefined; };
    car.units[0x12].faults = '10 2A 5A 2F 10 2A 63 28'; await f.scan(); car.sent.length = 0;
    await f._clear(f.targets());
    assert.deepStrictEqual(car.writes(), ['12: 14 FF FF FF', '12: 10 03', '12: 10 01']);
    assert(f.job.units[1].state === 'skip' && f.job.units[2].state === 'skip');
    h.set('allowWrites', true); car.sent.length = 0;
    const Diag = h.Diag, physical = Diag.prototype.physical;
    Diag.prototype.physical = function (a, s, d, ms, x, o) { return physical.call(this, a, s, d, 60, x, o); };
    await f._clear(f.targets(0x40)); Diag.prototype.physical = physical;
    assert.deepStrictEqual(car.writes(), ['40: 14 FF FF FF', '40: 14 FF FF FF']); assert.strictEqual(f.job.units[0].r.why, 'silent');
    errors(h); h.end();
    say('silent: twice at most; service functions switched off half way: session ended, nothing more');
}

/** the reading kept from last time */
async function saved() {
    const old = { at: Date.now() - 86400000, demo: false, mask: 0x0C, info: false, silent: [], ecus: [{ addr: 0x12, index: '0F26E8', nrc: null, dtcs: [{ code: '102A5A', status: 0x2F, mem: 'fault' }] }] };
    const car = new Car({}); car.up = false;
    // the files are there from the time before
    const h = await on(car), f = h.f;
    fs.writeFileSync(path.join(h.dataDir, 'last_scan.json'), JSON.stringify(old)); fs.writeFileSync(path.join(h.dataDir, 'prev_scan.json'), '{broken'); f.reset();
    h.shell.open('faults', 'mem'); await h.wait(300);
    assert(f.isSaved && f.count(0x12) === null && f.of(0x12) === null && hasText(h, /已保存/) && hasText(h, /热膜式/)); pic(h, 'saved');
    f.clear(null); assert(!h.shell.dlg, 'a kept reading is not cleared by');
    f.open(0x12, '102A5A'); h.shell.open('fault', 'snap'); assert(hasText(h, /不代表车辆当前状态/)); h.shell.open('faults', 'mem');
    // the demo car starts empty and leaves the file alone
    h.set('demo', 'on'); await until(h, () => f.scanned && !f.busy, 12000, 'demo reading');
    assert(f.scanned.demo && !f.prev && JSON.parse(fs.readFileSync(path.join(h.dataDir, 'last_scan.json'), 'utf8')).at === old.at);
    h.set('demo', 'off'); await h.wait(300); assert(f.isSaved && f.view.at === old.at);
    car.units = { 0x12: { index: '0F 26 E8', faults: '10 2A 63 28' } }; car.setUp(true);
    await until(h, () => f.scanned && !f.busy, 12000, 'reading when the link comes');
    assert(!f.isSaved && f.diff.fresh.size === 1 && f.diff.gone.length === 1);
    errors(h); h.end();
    say('a kept reading: shown as saved, never counted, compared with, not touched by the demo');
}

async function pages() {
    const CCM = 'de.bmw.infotainment.checkcontrol.CheckControlMaster', KOM = 'de.bmw.infotainment.KombiInterface_2';
    const car = new Car({ 0x12: { index: '0F 26 E8', faults: '10 2A 5A 2F' }, 0x40: { index: '0F 26 80' } });
    car.fields[KOM + '.ccList'] = [{ entry: { cCIdentifer: 186, cCShortName: 'Oil', cCColor: 'YELLOW' } }];
    const h = await on(car);
    h.shell.open('faults', 'mem'); await until(h, () => h.f.scanned && !h.f.busy, 12000, 'reading');
    assert(!car.watching[KOM], 'the cluster is not watched before its page shows');
    h.tilt('E'); await h.wait(100); assert(car.watching[KOM].length === 1 && hasText(h, /^Oil$/) && hasText(h, /没有提供哪些信息/)); pic(h, 'cc_names_only');
    car.tell(CCM, 'basicList', [{ ccmId: 186, activeState: 'AKTIV', requestorDiagAddr: 0x12, reason: 'DTC_MESSAGE' }, { ccmId: 7, activeState: 'INAKTIV' }]); h.draw(); assert(hasText(h, /由故障触发/));
    h.press(); assert(h.shell.sub === 'mem' && h.shell.page.list('mem').sel === 1 && !car.watching[KOM].length && !car.watching[CCM].length, 'press: the unit\'s fault; the watch ended');
    h.shell.open('faults', 'time'); h.turn(1); car.sent.length = 0; h.press(); await until(h, () => !h.shell.page.run, 5000, 'measured');
    assert(car.sent.length === 5 && car.sent.every((s) => /^\w\w: 22 F1 50$/.test(s))); assert(hasText(h, /ms 平均/)); pic(h, 'times');
    h.turn(-1); h.press(); await h.wait(60); h.show(false); await h.wait(100); const n = car.sent.length; await h.wait(400); assert(car.sent.length <= n + 1, 'hidden: no more requests');
    errors(h); h.end();
    say('Check Control only while shown, answer times, nothing sent while hidden');

}
async function demo(lang) {
    const h = await start({ demo: 'on', lang, settings: { allowWrites: true } }); const f = h.app.svc.faults;
    h.shell.open('faults', 'mem'); await until(h, () => f.scanned && !f.busy, 15000, 'demo reading');
    const l = h.shell.page.list('mem'); assert(l.n > 8);
    h.tap(400, 300); assert.strictEqual(l.sel, 1); h.tap(400, 300); assert(h.shell.page.menu, 'a second tap opens the actions'); pic(h, 'menu_' + lang);
    h.tap(400, 360); assert(!h.shell.page.menu && l.sel === 2); h.tap(1500, 595); assert(h.shell.page.menu, 'the button does too');
    h.tap(1500, 280); assert.strictEqual(h.shell.page.id, 'fault'); await h.wait(600); pic(h, 'fault_' + lang); h.tap(100, 160); assert.strictEqual(h.shell.page.id, 'faults');
    f.clear(0x18); pic(h, 'dialog_' + lang); h.turn(1); h.press(); await until(h, () => f.job && f.job.phase === 'done', 9000, 'demo clear');
    assert(f.count(0x18) === 0 && !fs.readdirSync(h.dataDir).length, 'the demo keeps no files'); pic(h, 'result_' + lang);
    await f.scan(); assert.strictEqual(f.count(0x18), 0, 'cleared stays cleared');
    for (const s of ['cc', 'time']) { h.shell.open('faults', s); h.draw(); pic(h, s + '_' + lang); }
    errors(h); h.stop();
    say('demo car and touch, ' + lang);
}

/** a clear that is interrupted, and answers that do not come */
async function interrupted(part) {
    const car = new Car({ 0x12: { index: '0F 26 E8', faults: '10 2A 5A 2F' }, 0x63: { index: '0F 25 60', faults: 'B7 F8 1A 28 B7 F8 FB 28' }, 0x40: { index: '0F 26 80', faults: '80 1C E5 28' } });
    const h = await on(car), f = h.f, W = ['12: 14 FF FF FF', '40: 14 FF FF FF', '63: 14 FF FF FF'];
    const fill = async () => { car.units[0x12].faults = '10 2A 5A 2F'; car.units[0x63].faults = 'B7 F8 1A 28 B7 F8 FB 28'; car.units[0x40].faults = '80 1C E5 28'; [0x12, 0x63, 0x40].forEach((a) => { delete car.units[a].on; }); await f.scan(); car.sent.length = 0; };
    h.shell.open('faults', 'mem'); await until(h, () => f.scanned && !f.busy, 12000, 'reading'); car.sent.length = 0;
    const lead = f.scanned.ecus[0].addr; assert.strictEqual(lead, 0x63, 'most faults first');

    if (part === 2) { await replaced(h, car, fill); return; }
    // the head unit may restart: last. A unit without an answer that did clear is not called uncleared
    const Diag = h.Diag, physical = Diag.prototype.physical;
    Diag.prototype.physical = function (a, sid, d, ms, x, o) { return physical.call(this, a, sid, d, sid === 0x14 ? 80 : ms, x, o); };
    car.units[0x40].on = (sid) => { if (sid !== 0x14) return undefined; car.units[0x40].faults = ''; return null; };
    await f._clear(f.targets(0x40));
    assert(f.job.units[0].state === 'bad' && f.job.units[0].after === 0 && f.count(0x40) === 0, 'read again although no unit confirmed');
    h.shell.open('faultclear', 'result'); assert(hasText(h, /没有确认清除，但重新读取后没有故障/)); pic(h, 'cleared_unconfirmed');
    await fill(); await f._clear(f.targets());
    assert.deepStrictEqual(car.writes(), W);

    // Stop with the knob while the first unit works: it ends, no other one is asked, the result is still read
    await fill(); let stop = null; car.units[0x12].on = (sid, d) => { if (sid === 0x10 && d[0] === 3 && stop) stop(); return sid === 0x14 ? [0x7F, 0x14, 0x22] : undefined; };
    // a press right after the one that started it does not stop it: a second one, or a bouncing knob
    stop = () => { h.press(); assert(!f.stopped, 'too soon'); f.job.at -= 1500; h.press(); assert(f.stopped); };
    h.shell.open('faults', 'mem'); f.clear(null); h.turn(1); h.press(); assert.strictEqual(h.shell.page.id, 'faultclear');
    await until(h, () => f.job.phase === 'done', 9000, 'stopped');
    assert.deepStrictEqual(car.writes(), ['12: 14 FF FF FF', '12: 10 03', '12: 10 01']); assert.deepStrictEqual(f.job.units.map((u) => u.state), ['bad', 'skip', 'skip']);
    h.shell.page.list('result').select(0); assert(hasText(h, /已停止/) && hasText(h, /被拒绝：条件不满足/) && hasText(h, /发动机、电机/)); pic(h, 'stopped');

    // the app hidden on the way: the session ends, no reading while hidden, all is read again when it is back
    await fill(); car.units[0x12].on = (sid, d) => { if (sid === 0x10 && d[0] === 3) h.show(false); return sid === 0x14 ? [0x7F, 0x14, 0x22] : undefined; };
    await f._clear(f.targets()); await h.wait(300);
    assert.deepStrictEqual(car.sent, ['12: 14 FF FF FF', '12: 10 03', '12: 10 01']); h.show(true);
    await fill(); car.units[0x12].on = (sid) => { if (sid === 0x14) setTimeout(() => h.show(false), 300); return undefined; };
    await f._clear(f.targets(0x12)); assert.deepStrictEqual(car.sent, ['12: 14 FF FF FF'], 'hidden while it settles: no reading');
    assert(f.scanned.partial && f.count(0x12) === null, 'what was read before the clear no longer counts');
    delete car.units[0x12].on; h.show(true); h.shell.open('faults', 'mem'); await until(h, () => f.scanned && !f.scanned.partial && !f.busy, 9000, 'read again'); assert.strictEqual(f.count(0x12), 0);

    Diag.prototype.physical = physical;
    errors(h); h.end();
    say('clear: head unit last, unconfirmed, stopped, hidden');
}
async function replaced(h, car, fill) {
    const f = h.f;
    await fill();
    // no word from the transport for the session request: it may be open all the same
    car.units[0x12].on = (sid) => (sid === 0x14 ? [0x7F, 0x14, 0x7F] : undefined);
    const diag = h.app.link.diag, send = diag.send;
    diag.send = function (a, sid, d, o) { return send(a, sid, d, o).then((v) => { if (sid === 0x10 && d[0] === 3) throw new Error('timeout'); return v; }); };
    await f._clear(f.targets(0x12)); diag.send = send;
    assert.deepStrictEqual(car.writes(), ['12: 14 FF FF FF', '12: 10 03', '12: 10 01']);

    // from the list back to a clear under way; another page open at its end
    await fill(); h.shell.open('faults', 'mem'); h.shell.page.list('mem').select(0);
    const run = f._clear(f.targets()); h.press(); assert.strictEqual(h.shell.page.id, 'faultclear'); h.shell.open('tree'); await run; assert(hasText(h, /3 \/ 3 个控制单元已清除/));

    // another car: the question goes with the old one, and a clear under way does not follow
    await fill(); f.clear(null); assert(h.shell.dlg); h.set('demo', 'on'); await h.wait(50); assert(!h.shell.dlg, 'the dialog was about the other car');
    await until(h, () => !h.app.units.busy && h.app.units.list.length > 5, 5000, 'demo units');
    h.set('demo', 'off'); await h.wait(400); h.shell.open('faults', 'mem'); await until(h, () => f.scanned && !f.busy, 12000, 'the car again');
    await fill(); let other = null;
    car.units[0x12].on = (sid) => { if (sid === 0x14) { h.set('demo', 'on'); other = h.app.link; const w = other.write; other.write = function (n) { assert.fail('write to the demo car: ' + n); return w; }; } return undefined; };
    await f._clear(f.targets()); await h.wait(300); assert.deepStrictEqual(car.writes(), ['12: 14 FF FF FF']); assert(!f.job && !f.busy);
    errors(h); h.end();
    say('clear: session without an answer, seen from other pages, link replaced');
}

/** what is not known is not said */
async function honest() {
    const KOM = 'de.bmw.infotainment.KombiInterface_2', CCM = 'de.bmw.infotainment.checkcontrol.CheckControlMaster';
    const many = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], car = new Car({ 0x12: { index: '0F 26 E8', faults: '10 2A 5A 2F', on: (sid, d) => (sid !== 0x19 ? undefined : d[0] === 3 ? [0x59, 3].concat.apply([0x59, 3], many.map((n) => [0x10, 0x2A, 0x5A, n])) : d[0] === 4 ? [0x59, 4, 0x10, 0x2A, 0x5A, 0x2F, d[4], 1, 0x17, 0, 1, d[4]] : undefined) }, 0x40: { index: '0F 26 80' } });
    const h = await on(car), f = h.f;
    f.open(0x12, '102A5A'); assert(hasText(h, /尚未读取/) && !hasText(h, /已不在/), 'not read is not gone');
    h.shell.open('faults', 'mem'); await until(h, () => f.scanned && !f.busy, 12000, 'reading');
    f.open(0x12, '140011'); assert(hasText(h, /已不在故障存储器/));
    f.open(0x12, '102A5A'); h.shell.open('fault', 'snap'); await until(h, () => h.shell.page.got && h.shell.page.got.c, 4000, 'details');
    assert(h.shell.page.list('snap').n === 8 && hasText(h, /存有 10 条记录，仅读取前 8 条/)); pic(h, 'many_records');
    // requests dropped, or held as the car goes to sleep, are not a silent unit
    f.stored.clear(); h.app.link.physical = () => Promise.resolve(undefined);
    await assert.rejects(f.details(0x12, '102A5A', () => true), /left/); assert(!f.stored.size); delete h.app.link.physical;
    h.app.link.diag.parkedSince = 1; await assert.rejects(f.details(0x12, '102A5A', () => true), /left/); h.app.link.diag.parkedSince = 0;
    // mask FF also brings what a unit only has not tested yet: no faults
    car.units[0x40].faults = '80 1C E5 50 80 1C E6 20 80 1C E7 40'; h.set('history', true); await f.scan(); h.set('history', false);
    assert(f.count(0x40) === 1 && f.of(0x40)[0].code === '801CE6'); await f.read(0x40); assert.strictEqual(f.count(0x40), 1);
    // Check Control: an empty list of names is not "no message"
    h.shell.open('faults', 'cc'); await h.wait(100); car.tell(KOM, 'ccList', []); h.draw(); assert(!hasText(h, /没有激活/)); car.tell(CCM, 'basicList', null); h.draw(); assert(!hasText(h, /没有激活/)); car.tell(CCM, 'basicList', []); h.draw(); assert(hasText(h, /没有激活/));
    // answer times: calls to all are not timed, a silent unit is named
    h.shell.open('faults', 'time'); assert(!f.timing.list().some((t) => t.max > 500)); f.timing.units.clear(); await h.app.link.functional(0x22, [0xF1, 0x50], {}); assert.strictEqual(f.timing.list().length, 0);
    car.units[0x40].on = () => null; h.shell.page.list('time').select(h.shell.page._units().findIndex((u) => u.addr === 0x40) + 1); h.press(); await until(h, () => !h.shell.page.run, 5000, 'measured'); assert(h.texts().filter((q) => q.s === '无响应').length >= 2); pic(h, 'silent_unit');
    // a broken file is no reading
    ['{"at":1,"ecus":[{"addr":18,"dtcs":[null]}],"silent":[]}', '{"at":1,"ecus":[]}', '[]', 'null'].forEach((t) => { fs.writeFileSync(path.join(h.dataDir, 'last_scan.json'), t); assert.strictEqual(f._load('last_scan.json'), null, t); });
    assert.deepStrictEqual(car.writes(), []); errors(h); h.end();
    say('not read, dropped, held, not tested, silent and broken files are told as such');
}

/** what a reading may be called: green only when it is the whole truth */
async function wholeTruth() {
    const quiet = (sid) => (sid === 0x19 ? null : undefined), car = new Car({ 0x10: { index: '0F 25 F0' }, 0x12: { index: '0F 26 E8', on: quiet }, 0x29: { index: '0F 25 10', on: (sid) => (sid === 0x19 ? [0x7F, 0x19, 0x22] : undefined) }, 0x60: { index: '0F 25 40' } });
    const h = await on(car), f = h.f, square = () => h.shell.tabs.find((t) => t.id === 'faults').tab().state;
    const Diag = h.Diag, physical = Diag.prototype.physical; Diag.prototype.physical = function (a, sid, d, ms, x, o) { return physical.call(this, a, sid, d, a === 0x12 ? 80 : ms, x, o); };
    h.shell.open('faults', 'mem'); await until(h, () => f.scanned && !f.busy, 12000, 'reading');
    assert.strictEqual(square(), 'warn', 'the engine and brake units were not read'); assert(hasText(h, /已读取的 2 个中没有故障，2 个未读取/) && hasText(h, /结果不完整/) && !hasText(h, /^没有存储故障$/)); pic(h, 'incomplete');
    delete car.units[0x12].on; delete car.units[0x29].on; await f.scan(); assert.strictEqual(square(), 'ok'); assert(hasText(h, /^没有存储故障$/) && hasText(h, /4 个控制单元均没有/));
    h.app.units.map.set(0x18, h.app.units._make(0x18, '0F25D0', 'ok')); assert.strictEqual(square(), 'warn', 'a unit found later has not been read'); h.app.units.map.delete(0x18);

    // hidden on the way: what was not asked is not called silent, nothing is kept, and it is read again
    car.units[0x29] = { index: '0F 25 10', faults: '48 06 9A 28', on: (sid, d, all) => (sid === 0x19 && all ? null : undefined) }; const file = () => JSON.parse(fs.readFileSync(path.join(h.dataDir, 'last_scan.json'), 'utf8')).at, was = file();
    const reading = f.scan(); await h.wait(60); h.show(false); await new Promise((r) => setTimeout(r, 30)); h.show(true); await reading; assert(f.scanned.partial && file() === was); assert.strictEqual(square(), 'wait');
    await until(h, () => !f.scanned.partial && !f.busy, 9000, 'completed'); assert.strictEqual(f.count(0x29), 1); assert(file() > was);
    // the switch of the service functions, or Stop all, does not touch a reading
    const again = f.scan(); await h.wait(60); h.set('allowWrites', false); h.panic(true); h.panic(false); h.set('allowWrites', true); await again; assert(!f.scanned.partial && !f.scanned.silent.length && f.count(0x29) === 1);

    // read without the ignition: said so; once it is on, the units first, then their memories, by itself
    const all = car.units; car.state = 5; car.feed(); car.units = { 0x10: all[0x10], 0x60: all[0x60] }; await f.scan(); h.app.units.map.delete(0x12); h.app.units.map.delete(0x29); await f.scan();
    assert.strictEqual(square(), 'warn'); assert(hasText(h, /点火关闭时读取/) && hasText(h, /点火后自动重新读取/) && !hasText(h, /^没有存储故障$/)); pic(h, 'ignition_off');
    car.units = all; car.state = 7; car.feed(); await until(h, () => f.scanned.ign === true && f.count(0x29) === 1 && !f.busy, 15000, 'read again with the ignition'); assert.strictEqual(square(), 'bad'); assert(h.app.units.get(0x12));

    // the transport busy at the first reading: again until it goes through
    h.set('demo', 'on'); await h.wait(100); h.set('demo', 'off'); await until(h, () => h.app.units.tried && !h.app.units.busy, 9000, 'units'); car.verdict = 'APP_REQUEST_REJECTED'; await until(h, () => f.problem === 'transport', 6000, 'turned away'); assert(hasText(h, /稍后重新读取|传输层/)); car.verdict = null; await until(h, () => f.scanned && !f.busy, 14000, 'read after all');
    assert(f.timing.list().length, 'the answer times are still counted after the demo car');
    Diag.prototype.physical = physical; assert.deepStrictEqual(car.writes(), []); errors(h); h.end();
    say('no false all-clear: units not read, the ignition off, a reading broken off, a busy transport');
}
/** the ways through the pages, and a session that does not close */
async function ways() {
    const car = new Car({ 0x12: { index: '0F 26 E8', faults: '10 2A 5A 2F' }, 0x40: { index: '0F 26 80' } }), h = await on(car), f = h.f, at = () => h.shell.page.id + '/' + h.shell.sub;
    h.shell.open('faults', 'mem'); await until(h, () => f.scanned && !f.busy, 12000, 'reading'); h.turn(1); h.press(); assert(h.shell.page.menu); h.tilt('E'); assert(h.shell.page.menu); h.tilt('W'); assert(!h.shell.page.menu && at() === 'faults/mem', 'left closes the actions'); h.tilt('E'); assert.strictEqual(at(), 'faults/cc');
    assert(!h.texts().some((q) => q.y > 690 && q.s === '转到故障'), 'an empty list has nothing to go to');
    // opened from a unit's own page, the details lead back there
    h.shell.open('dme', 'faults'); await h.wait(50); h.press(); assert.strictEqual(at(), 'fault/info'); await h.wait(300); h.tilt('W'); assert.strictEqual(at(), 'dme/faults'); h.shell.open('faults', 'mem'); h.press(); h.press(); assert.strictEqual(at(), 'fault/info'); h.tilt('W'); assert.strictEqual(at(), 'faults/mem');
    // a unit without faults can be read again there
    h.app.openUnit(0x40); h.shell.open('unit', 'faults'); await h.wait(50); assert(hasText(h, /^重新读取$/)); car.sent.length = 0; h.press(); await h.wait(200); assert.deepStrictEqual(car.sent, ['40: 19 02 0C']);
    // details left while they were read, and opened again during a reading: no error on the page
    car.units[0x12].on = (sid, d) => (sid === 0x19 && d[0] !== 2 ? null : undefined); f.stored.clear(); h.shell.pages.find((q) => q.id === 'fault').page.got = null; f.open(0x12, '102A5A'); h.shell.open('fault', 'snap'); await h.wait(100); h.shell.open('dme'); await h.wait(3300); f.busy = 'scan'; h.shell.open('fault', 'ext'); assert(hasText(h, /正在读取该故障/) && !h.shell.page.failed); f.busy = null; h.shell.open('faults', 'mem'); delete car.units[0x12].on;
    // the session's end rejected once is sent again; never taken: said so, and no background reading keeps the session open
    let k = 0; const reject = (n) => { k = 0; const send = h.app.link.diag.send; h.app.link.diag.send = function (a, sid, d, o) { if (sid === 0x10 && d[0] === 1 && k++ < n) { car.sent.push('12: 10 01 no'); return Promise.resolve('APP_REQUEST_REJECTED'); } return send.apply(this, arguments); }; return () => { h.app.link.diag.send = send; }; };
    car.units[0x12].on = (sid) => (sid === 0x14 ? [0x7F, 0x14, 0x22] : undefined); let back = reject(1); car.sent.length = 0; await f._clear(f.targets()); back(); assert.deepStrictEqual(car.writes(), ['12: 14 FF FF FF', '12: 10 03', '12: 14 FF FF FF', '12: 10 01 no', '12: 10 01']); assert(!f.job.units[0].r.sessionOpen);
    let ext = false; car.units[0x12].on = (sid, d) => { if (sid === 0x10) ext = d[0] === 3; return sid === 0x14 && !ext ? [0x7F, 0x14, 0x22] : undefined; };
    back = reject(99); car.sent.length = 0; const run = f._clear(f.targets()); await until(h, () => f.job.phase === 'scan', 9000, 'cleared'); back(); assert(f.job.units[0].r.sessionOpen && h.app.link.silent(0x12)); const n = car.sent.length; await h.wait(4000); assert.strictEqual(car.sent.length, n, 'nothing keeps the session open'); await run; h.shell.open('faultclear', 'result'); assert(hasText(h, /扩展会话的关闭未得到确认/)); pic(h, 'session_open');
    errors(h); h.end();
    say('back to where one came from, reading again on the spot, a session that does not close');
}

function glyphs() {
    const g = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'localization', 'fonts', 'diagnostic-zh-CN.json'), 'utf8')).sizes[0].glyphs;
    const missing = []; Object.keys(S.table).filter((k) => /^(h\.)?flt\./.test(k)).forEach((k) => S.table[k][0].split('').forEach((c) => { if (c !== '\n' && !g[c.charCodeAt(0)] && !g[c]) missing.push(k + ' ' + c); }));
    assert.deepStrictEqual(missing, []); say('every character has its glyph');
}

(async () => {
    glyphs();
    const h = await start({ demo: 'on' }); await parsing(h.js); h.stop();
    await Promise.all([reading(), details(), clearing(), saved(), pages(), interrupted(1), interrupted(2), honest(), wholeTruth(), ways(), demo('zh'), demo('en')]);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
