'use strict';
/**
 * Runs apps/yd_ista without a head unit, for its tests and for pictures of its pages: builds it into a folder of its own
 * (never dist/), stands in for the kit's start, and hands out the knob, touch and screen.
 *
 *   (hidden: true: started by the platform, not shown yet, until h.show(true))
 *   const h = await start({ demo: 'on', lang: 'zh', settings: { allowWrites: true }, signals });   // signals: a stand-in car, demo off
 *   h.app, h.shell; h.turn(1); h.press(); h.tilt('E'); h.tap(x, y); await h.wait(ms); h.png('/tmp/x.png'); h.texts(); h.set(key, v); h.panic(true); h.shutdown(); h.stop()
 *
 *   node kit/tools/ista_harness.js <out dir> [page[/sub] ...]     // PNGs of pages, 1920 x 720, after 6 s of demo car (ISTA_LANG=en: English)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const TOOLS = __dirname;
const CJK = /[\u3000-\u9fff\uff00-\uffef]/;          // (these reach higher and lower than Latin)

function stage() {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ista-')));
    execFileSync('python3', ['-c', 'import sys; sys.path.insert(0, sys.argv[1]); import build; build.DIST = sys.argv[2]; build.build("yd_ista", "zh-CN", True)', TOOLS, dir], { stdio: ['ignore', 'pipe', 'inherit'] });
    process.on('exit', () => { try { execFileSync('rm', ['-rf', dir]); } catch (e) { /* the system clears it */ } });
    return path.join(dir, 'yd_ista', 'source', 'javascript');
}
let staged = null;

async function start(o) {
    o = o || {};
    const js = staged || (staged = stage());
    Object.keys(require.cache).filter((k) => k.indexOf(js) === 0).forEach((k) => { delete require.cache[k]; });
    const { Recorder, play } = require(path.join(js, 'kit', 'record.js')), { Canvas } = require(path.join(js, 'kit', 'canvas.js'));
    let impl = null;
    const mguFile = path.join(js, 'kit', 'mgu.js');           // (the real one needs BMW's SDK)
    require.cache[mguFile] = { id: mguFile, filename: mguFile, loaded: true, exports: { run: (x) => { impl = x; } } };
    require(path.join(js, 'app.js'));
    const spec = JSON.parse(fs.readFileSync(path.join(js, 'kit', 'app-spec.json'), 'utf8'));
    const values = { demo: o.demo || 'on', uiLang: o.lang || 'zh' }, changed = [], vis = [], logs = [], h = { logs, js };
    spec.settings.forEach((s) => { if (values[s.key] === undefined) values[s.key] = s.default; });
    Object.assign(values, o.settings);
    const say = (l) => (...a) => { logs.push([l].concat(a.map((x) => (x && x.stack) || String(x))).join(' ')); if (process.env.VERBOSE || l === 'error') console.log(logs[logs.length - 1]); };
    const log = { info: say('info'), warn: say('warn'), error: say('error'), debug() {} };
    const signals = o.signals || {
        hasNative: () => false, holdPolls() {}, watch: (iface) => Promise.resolve({ iface, available: false, proxy: null, error: 'none', shutdown: () => Promise.resolve() }),
        proxy: () => Promise.reject(new Error('no SOME/IP')), call: () => Promise.reject(new Error('no SOME/IP')), set: () => Promise.reject(new Error('no SOME/IP')), on: () => Promise.reject(new Error('no SOME/IP')), onAvailable: () => Promise.resolve(),
    };
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ista-data-'));
    let shown = !o.hidden, frame = null, rec = null, onInput = null, onTouch = null, panicFn = null, k = 1000;
    const settings = { get: (x) => values[x], set: (x, v) => { if (values[x] === v) return; values[x] = v; changed.forEach((f) => f(x, v)); }, onChange: (f) => changed.push(f), item: (x) => spec.settings.find((s) => s.key === x), display: (x) => String(values[x]), shown: () => true, history: () => [] };
    const platform = Object.assign(new (require('events'))(), { startReason: o.boot ? 'AUTOSTART' : 'ENTRY_POINT' });                    // (the SDK's app object: h.shutdown() is the platform ending the app)
    const ctx = {
        app: platform, log, spec, settings, signals, dataDir,
        ui: { isVisible: () => shown, hasFocus: () => true, onVisible: (f) => vis.push(f), onFocus() {}, onClick() {}, close: () => { h.show(false); return Promise.resolve(); }, image: () => Promise.resolve() },
        canvas: (w, ht) => (rec = new Recorder(w, ht)), loop: (s, fps, fn) => { frame = fn; return { stop() {}, kick() {} }; },
        controller: { onInput: (f) => { onInput = f; }, grab() {} }, onTouch: (f) => { onTouch = f; }, onLayout() {}, onPanic: (f) => { panicFn = f; }, theme: () => ({}),
        kitFirstRows: () => [{ label: 'Stop all', value: () => 'Off', open() {} }],
    };
    // the app object as its first page gets it
    const { Shell } = require(path.join(js, 'shell.js')), draw0 = Shell.prototype.draw;
    Shell.prototype.draw = function (cv) { h.shell = this; h.app = this.app; return draw0.call(this, cv); };
    // (the question to a second engine unit that is not there: not waited for as long as in a car)
    require(path.join(js, 'flapunits.js')).TIME.ask = 60;
    await impl.start(ctx);
    h.ctx = ctx; h.settings = settings; h.dataDir = dataDir;
    h.show = (on) => { shown = on; vis.forEach((f) => f('MAIN', on)); };
    h.draw = () => { if (frame) frame(); return rec; };
    h.wait = async (ms) => { const until = Date.now() + ms; while (Date.now() < until) { if (shown) h.draw(); await new Promise((r) => setTimeout(r, Math.min(100, Math.max(1, until - Date.now())))); } };
    const ccu = (pb, df) => onInput({ frontRotaryEncoderOperation: k & 0xffff, frontRotaryEncoderPushButton: pb, frontRotaryEncoderDeflection: df });
    h.turn = (d) => { for (let i = 0; i < Math.abs(d); i++) { ccu(0, 0); k += d > 0 ? 1 : -1; ccu(0, 0); } h.draw(); };
    h.press = () => { ccu(0, 0); ccu(1, 0); ccu(0, 0); h.draw(); };
    h.tilt = (t) => { ccu(0, 0); ccu(0, { N: 1, E: 4, S: 7, W: 10 }[t]); ccu(0, 0); h.draw(); };
    h.tap = (x, y) => { h.draw(); onTouch(1, x, y); h.draw(); onTouch(3, x, y); h.draw(); };
    h.drag = (x, y0, y1) => { h.draw(); onTouch(1, x, y0); for (let i = 1; i <= 8; i++) onTouch(2, x, y0 + (y1 - y0) * i / 8); onTouch(3, x, y1); h.draw(); };
    h.set = (x, v) => settings.set(x, v);
    h.shutdown = () => platform.emit('shutdown', { reason: 'STOP_REQUEST' });
    h.panic = (on) => panicFn && panicFn(on, 'test');
    h.png = (file) => { h.draw(); const cv = new Canvas(1920, 720); play(rec.words(), cv); fs.writeFileSync(file, cv.png()); };
    /** every text of a frame with its place: [{ s, x, y, size, w }] (what a page says; h.overflow() = texts past the screen) */
    h.texts = () => { const out = [], t0 = Recorder.prototype.text; Recorder.prototype.text = function (s, x, y, size, c, op) { const w = t0.call(this, s, x, y, size, c, op); out.push({ s: String(s), x: op && op.align === 'right' ? x - w : op && op.align === 'center' ? x - w / 2 : x, y, size, w }); return w; }; try { h.draw(); } finally { Recorder.prototype.text = t0; } return out; };
    h.has = (re) => h.texts().some((q) => re.test(q.s));
    h.overflow = () => h.texts().filter((q) => q.x < 0 || q.x + q.w > 1920 || q.y > 720);
    /** what a frame paints, in order: texts as their ink box, fills as they are (what: 'text' | 'fill', c: colour) */
    h.painted = () => {
        const P = Recorder.prototype, was = { text: P.text, fillRect: P.fillRect, roundRect: P.roundRect }, out = [];
        P.text = function (s, x, y, size, c, op) { const w = was.text.call(this, s, x, y, size, c, op), al = op && op.align; if (String(s).trim()) out.push({ what: 'text', s: String(s), x: al === 'right' ? x - w : al === 'center' ? x - w / 2 : x, y: y - size * (CJK.test(s) ? 0.86 : 0.72), w, h: size * (CJK.test(s) ? 0.92 : 0.74), c }); return w; };
        P.fillRect = function (x, y, w, ht, c) { out.push({ what: 'fill', x, y, w, h: ht, c }); return was.fillRect.call(this, x, y, w, ht, c); };
        P.roundRect = function (x, y, w, ht, r, c) { out.push({ what: 'fill', x, y, w, h: ht, c }); return was.roundRect.call(this, x, y, w, ht, r, c); };
        try { h.draw(); } finally { Object.assign(P, was); }
        // under an open dialog only the dialog is looked at (its shadow comes first)
        const d = out.map((q) => q.c).lastIndexOf('#00000038');
        return d < 0 ? out : out.slice(d + 1);
    };
    /** texts something later was drawn over: ['text < what covers it'] */
    h.covered = () => {
        const all = h.painted(), out = [];
        all.forEach((a, i) => { if (a.what === 'text') all.slice(i + 1).forEach((b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), t = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); if (w > 1.5 && t > 1.5) out.push(a.s + ' < ' + (b.what === 'text' ? b.s : 'fill ' + [b.x, b.y, b.w, b.h].map(Math.round))); }); });
        return out;
    };
    h.stop = () => { if (h.app && h.app.stop) h.app.stop(); if (h.app && h.app.link) h.app.link.close(); };
    h.draw();
    return h;
}
module.exports = { start, stage };

if (require.main === module) {
    (async () => {
        const out = process.argv[2] || '.', want = process.argv.slice(3), h = await start({ demo: 'on', lang: process.env.ISTA_LANG, settings: { allowWrites: true } });
        await h.wait(6000);
        const all = [];
        h.shell.pages.forEach((p) => { const s = p.page.subs(); if (s.length) s.forEach((x) => all.push(p.id + '/' + x.id)); else all.push(p.id); });
        for (const w of want.length ? want : all) {
            const [id, sub] = w.split('/');
            h.shell.open(id, sub); await h.wait(2500);
            const f = path.join(out, w.replace('/', '_') + '.png');
            h.png(f); console.log(f + (h.overflow().length ? '  OVERFLOW ' + JSON.stringify(h.overflow().slice(0, 3)) : '') + (h.covered().length ? '  COVERED ' + JSON.stringify(h.covered().slice(0, 6)) : ''));
        }
        h.stop(); process.exit(0);
    })().catch((e) => { console.error(e); process.exit(1); });
}
