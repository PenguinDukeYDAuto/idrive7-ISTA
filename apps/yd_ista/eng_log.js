'use strict';
/** Data log: what to record, start and stop, and the files kept. */
const { C } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');
const { wordOf, unitOf } = require('./str_eng');
const { fixed } = require('./eng_chart');

const DME = 0x12, EGS = 0x18;
const PER_CYL = 8, COLUMN = 8;                // names per column in the panel
const cyl = (name) => { const out = []; for (let i = 1; i <= PER_CYL; i++) out.push(name + ', cylinder ' + i); return out; };
const PRESETS = [
    { key: 'engine', at: DME, names: ['Engine speed', 'Engine load', 'Accelerator pedal', 'Throttle', 'Engine torque', 'Air mass flow', 'Lambda', 'Coolant', 'Engine oil (after filter)', 'Oil pressure'] },
    { key: 'boost', at: DME, names: ['Engine speed', 'Accelerator pedal', 'Charge pressure (absolute)', 'Boost target (absolute)', 'Boost control deviation', 'Wastegate position (0 = closed)', 'Wastegate actuator duty cycle', 'Intake manifold pressure', 'Charge air before throttle', 'High pressure fuel (rail)', 'High pressure fuel target'] },
    { key: 'ign', at: DME, names: ['Engine speed', 'Engine load', 'Ignition angle', 'Knock control retard (mean)', 'Knock detected'].concat(cyl('Ignition angle')) },
    { key: 'gear', at: EGS, names: ['Gear', 'Selector', 'Engine speed', 'Input shaft', 'Output shaft', 'Converter clutch', 'Gearbox oil'] },
    { key: 'temp', at: DME, names: ['Coolant', 'Coolant, radiator outlet', 'Engine oil (after filter)', 'Intake air', 'Charge air before throttle', 'Outside', 'Exhaust after catalyst (model)', 'Engine unit'] },
    { key: 'own' },
];
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return (s < 600 ? '0' : '') + Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + s % 60; };
const bytes = (n) => (n < 1024 * 1024 ? Math.max(n ? 1 : 0, Math.round(n / 1024)) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB');

class LogView {
    constructor(app, eng) { this.app = app; this.eng = eng; this.copying = false; this.usb = false; }
    get id() { return 'log'; }
    label() { return tr('eng.log'); }
    get files() { return this.eng.rec.list(); }
    get count() { return 2 + this.files.length; }
    hints(i) { return [['k.turn', 'h.select'], ['k.press', i === 1 ? 'eng.change' : i > 1 ? 'eng.detail' : 'h.run'], ['k.side', 'h.page'], ['k.up', 'h.tabs']]; }
    get preset() { return PRESETS.find((p) => p.key === this.app.settings.get('logPreset')) || PRESETS[0]; }
    /** the ids recorded now, or that would be */
    ids() {
        const p = this.preset, eng = this.eng;
        if (eng.rec.on) return eng.rec.cur.cols.map((c) => c.id);
        // the selection was kept from another car perhaps: only what this one has
        return (p.names ? p.names.map((n) => eng.id(p.at, n)) : eng.own.filter((id) => eng.byId[id])).filter((id) => id && !(eng.cylinderOf(id) > (eng.misfires.cylinders || PER_CYL)));
    }
    enter() { this.usbAt = 0; this.eng.misfires.start(10000); this.tick(); }
    leave() { this.eng.misfires.stop(); }
    tick() {
        // a recording reads for itself
        this.eng.watch(this.eng.rec.on ? [] : this.ids());
        if (Date.now() - this.usbAt > 2000) { this.usbAt = Date.now(); this.usb = !!this.eng.rec.usb(); }
    }
    press(i) {
        const eng = this.eng, rec = eng.rec;
        if (i === 0) {
            if (rec.on) { eng.stopLog('user'); return; }
            const e = eng.startLog(this.ids());
            if (e) this.app.shell.toast(tr(e), true);
        } else if (i === 1) {
            if (rec.on) { this.app.shell.toast(tr('eng.log.busy'), true); return; }
            this.app.settings.set('logPreset', PRESETS[(PRESETS.indexOf(this.preset) + 1) % PRESETS.length].key);
        } else this._open(this.files[i - 2]);
    }
    /* ---------- a file ---------- */
    _open(x) {
        if (!x) return;
        this.app.shell.dialog({ title: tr('eng.log.file'), heading: x.file, lines: this._facts(x).map((r) => tr('eng.pair', tr(r[0]), r[1])),
            buttons: [{ label: tr('close') }, { label: tr('eng.log.usb'), primary: true, off: () => !this.usb || this.copying, run: () => { this._copy(x); } }, { label: tr('eng.log.del'), danger: true, run: () => { this._ask(x); } }] });
    }
    _ask(x) {
        if (this.copying) { this.app.shell.toast(tr('eng.log.copying')); return; }
        this.app.shell.dialog({ title: tr('eng.log.del'), heading: x.file, lines: [tr('eng.log.sure')], warn: tr('eng.log.gone'),
            buttons: [{ label: tr('cancel') }, { label: tr('eng.log.del'), danger: true, run: () => { if (this.eng.rec.remove(x.file)) this.app.shell.toast(tr('eng.log.deleted')); } }] });
    }
    _copy(x) {
        if (this.copying || !this.usb) { if (!this.usb) this.app.shell.toast(tr('eng.log.nousb'), true); return; }
        this.copying = true; this.app.shell.toast(tr('eng.log.copying'));
        this.eng.rec.toUsb(x.file).then((r) => { this.copying = false; this.app.shell.toast(tr(r.key, r.arg), !r.ok); });
    }
    _facts(x) {
        return [['eng.log.date', x.date + (x.demo ? '  ' + tr('eng.log.demo') : '')], ['eng.log.len', x.ms == null ? tr('eng.log.cut') : clock(x.ms)], ['eng.log.rows', x.rows == null ? tr('none') : x.rows], ['eng.log.size', bytes(x.size)]];
    }

    /* ---------- drawing ---------- */
    draw(cv, hit, list, tap) {
        const rec = this.eng.rec, files = this.files, n = this.ids().length;
        const cols = [{ label: tr('eng.log.file'), x: 45, w: 480, size: 29 }, { label: tr('eng.log.len'), x: 650, align: 'right' }, { label: tr('eng.log.rows'), x: 810, align: 'right' }, { label: tr('eng.log.size'), x: 970, align: 'right' }, { label: '', x: 1180, align: 'right', size: 25 }];
        U.table(cv, cols, list, (i, k, sel) => {
            if (i === 0) {
                if (k === 0) return { t: tr(rec.on ? 'eng.log.stop' : 'eng.log.start') };
                if (rec.on) return [null, clock(rec.ms), rec.rows, bytes(rec.size), { t: tr('eng.log.on'), color: sel ? undefined : C.red }][k];
                return k === 4 ? { t: tr(n ? 'eng.log.ready' : 'eng.err.none'), color: n ? C.greenText : C.dim } : null;
            }
            if (i === 1) return k === 0 ? tr('eng.log.what') : k === 4 ? { t: tr('eng.p.' + this.preset.key) + '  ·  ' + tr('eng.log.nsig', n), size: 27 } : null;
            const x = files[i - 2];
            return [x.date, x.ms == null ? tr('none') : clock(x.ms), x.rows == null ? tr('none') : x.rows, bytes(x.size), x.demo ? { t: 'DEMO', color: C.amberText } : null][k];
        }, { hit, onRow: tap });
        if (rec.on && !list.top) cv.circle(32, 231 + 27, 6, C.red);
        if (!files.length) U.text(cv, tr('eng.log.nofile'), 45, 231 + 3 * 57 - 20, 26, C.dim);
        if (list.sel > 1) this._file(cv, files[list.sel - 2], hit); else this._now(cv);
    }
    _now(cv) {
        const eng = this.eng, rec = eng.rec, D = U.detail(cv, tr('eng.p.' + this.preset.key) + ' · ' + tr('eng.log.nsig', this.ids().length)), X = D.x + 27, W = D.w - 54, ids = this.ids();
        const noteY = D.y + D.h - 116;
        const p = this.preset, there = this.app.units.get(p.at || DME);
        if (!ids.length) U.para(cv, !p.names && !eng.own.length ? tr('eng.log.own') : there ? tr('eng.log.empty') : p.at === EGS ? this.eng.missing('eng.none18') : this.eng.missing(), X, D.y + 92, 27, C.dim, W);
        const two = ids.length > COLUMN, cw = two ? (W - 24) / 2 : W, size = two ? 22 : 24, most = COLUMN * 2;
        const per = two ? Math.ceil(Math.min(ids.length, most) / 2) : COLUMN;
        const show = ids.length > most ? ids.slice(0, most - 1) : ids;
        show.forEach((id, k) => {
            const x = X + Math.floor(k / per) * (cw + 24), y = D.y + 82 + (k % per) * 32, v = eng.value(id);
            const t = v.ok ? (v.text != null ? wordOf(v.text) : fixed(v.n, v.d == null ? 2 : v.d) + (unitOf(v.u) ? ' ' + unitOf(v.u) : '')) : tr(v.word);
            const w = U.text(cv, U.cut(cv, t, size, cw * 0.55), x + cw, y, size, v.ok ? C.text : C.dim, { align: 'right', bold: v.ok });
            // (of a cylinder's signal its number stays in sight)
            const no = eng.cylinderOf(id), full = eng.name(id), room = cw - w - 14, tail = no && U.width(cv, full, size) > room ? ' #' + no : '';
            U.text(cv, U.cut(cv, full, size, room - (tail ? U.width(cv, tail, size) : 0)) + tail, x, y, size, C.dim);
        });
        if (ids.length > most) U.text(cv, tr('eng.log.more', ids.length - show.length), X + cw + 24, D.y + 82 + 7 * 32, 22, C.dim);
        cv.fillRect(D.x + 1, noteY - 2, D.w - 2, 1, C.hint);
        const last = rec.last && !rec.on ? tr(rec.last.why === 'write' ? 'eng.err.write' : 'eng.end.' + rec.last.why) + ' · ' + tr('eng.log.nrow', rec.last.rows) : null;
        if (last) { U.text(cv, U.cut(cv, last, 24, W), X, noteY + 32, 24, C.tealDark); U.para(cv, tr('eng.log.note'), X, noteY + 62, 22, C.dim, W, 28, 2); } else U.para(cv, tr('eng.log.note'), X, noteY + 30, 22, C.dim, W, 28, 3);
    }
    _file(cv, x, hit) {
        const D = U.detail(cv, x.file), X = D.x + 27, W = D.w - 54, bw = (W - 20) / 2, by = D.y + D.h - 62;
        this._facts(x).forEach((r, i) => { const y = D.y + 92 + i * 42; U.text(cv, tr(r[0]), X, y, 27, C.dim); U.text(cv, r[1], X + 150, y, 27); });
        U.text(cv, tr('eng.log.sig'), X, D.y + 260, 27, C.dim);
        U.para(cv, x.cols.length ? x.cols.map((id) => this.eng.name(String(id))).join(', ') : tr('none'), X + 150, D.y + 260, 22, C.text, W - 150, 30, 3);
        U.button(cv, X, by, bw, 52, tr(this.usb ? 'eng.log.usb' : 'eng.log.nousb'), { off: !this.usb || this.copying, size: 27 });
        U.button(cv, X + bw + 20, by, bw, 52, tr('eng.log.del'), { size: 27 });
        hit(X, by, bw, 52, () => this._copy(x));
        hit(X + bw + 20, by, bw, 52, () => this._ask(x));
    }
}
module.exports = { LogView, PRESETS };
