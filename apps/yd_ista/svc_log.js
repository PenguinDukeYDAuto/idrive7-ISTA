'use strict';
/**
 * Recordings of measured values as CSV tables in <dataDir>/logs, and their copies on a USB stick.
 *
 *   start(cols, demo)      cols: [{ id, name, u, d }]; null when it runs, else a string key that says why not
 *   stop(why)              also by itself: MAX_MS, MAX_BYTES, storage nearly full, SILENT_MS without a reading, a failed write
 *   list()                 the saved ones, newest first: { file, at, size, demo, ms, rows, cols } (ms null: cut off)
 *   remove(file), toUsb(file) -> Promise of { ok, key, arg }
 *
 * A line is written when a new reading has come, so the table has the pace of the car's answers: time in seconds, then a
 * column per value, empty where there is no fresh reading. Beside the table lies a small .json with what the list shows.
 * Only files with this module's own names are ever listed or deleted; the KEEP newest stay, made-up ones go first, and
 * never a real one for a made-up one.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { fixed } = require('./eng_chart');

const MAX_MS = 30 * 60000, MAX_BYTES = 8 * 1024 * 1024, KEEP = 10, FREE_MB = 100;
const TICK_MS = 40, FLUSH_MS = 1000, INFO_MS = 10000, SPACE_MS = 15000, SILENT_MS = 60000, FRESH_MS = 5000;
const NAME = /^(DEMO-)?(\d{8}-\d{6})\.csv$/, USB_DIR = 'ISTA';
const BOM = '\ufeff';                       // a spreadsheet then takes the titles for UTF-8

const two = (n) => (n < 10 ? '0' : '') + n;
const stamp = (d) => d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + '-' + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds());
const quote = (s) => '"' + String(s).replace(/"/g, '""') + '"';
/** time that never jumps: the head unit's clock is set while it runs */
const steady = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };

/** where a USB stick that can be written to is mounted, or null */
function usbStick(mounts) {
    let text = mounts;
    if (text === undefined) { try { text = fs.readFileSync('/proc/mounts', 'utf8'); } catch (e) { return null; } }
    const m = text.split('\n').map((l) => l.split(' ')).find((x) => /^\/media\/usb\d*$/.test(x[1] || '') && String(x[3]).split(',').indexOf('rw') >= 0);
    return m ? m[1] : null;
}
/** free MB of the disk dir is on: cb(number | null) */
function freeSpace(dir, cb) {
    execFile('df', ['-kP', dir], { timeout: 5000 }, (e, out) => { const m = e ? null : /\s(\d+)\s+\d+%\s/.exec(String(out).split('\n')[1] || ''); cb(m ? Number(m[1]) / 1024 : null); });
}

class Recorder {
    /** o: { base: the app's data folder, log, get(id) -> { state, n, text, t }, onStop(why, info), now, space(cb), usb() } */
    constructor(o) {
        this.dir = path.join(o.base, 'logs'); this.log = o.log; this.get = o.get; this.onStop = o.onStop || (() => {});
        this.now = o.now || steady; this.space = o.space || ((cb) => freeSpace(o.base, cb)); this.usb = o.usb || usbStick;
        this.cur = null; this.files = null; this.free = null; this.last = null;
        this._look();
    }
    get on() { return !!this.cur; }
    get rows() { return this.cur ? this.cur.rows : 0; }
    get ms() { return this.cur ? this.now() - this.cur.t0 : 0; }
    get size() { return this.cur ? this.cur.size + this.cur.buf.length : 0; }
    _look() { this.space((mb) => { this.free = typeof mb === 'number' && isFinite(mb) ? mb : null; }); }

    start(cols, demo) {
        if (this.cur) return null;
        if (!cols.length) return 'eng.err.none';
        if (this.free !== null && this.free < FREE_MB) return 'eng.err.space';
        // the name is the second it began: the next free one when the last recording began in the same
        const at = new Date(), name = () => (demo ? 'DEMO-' : '') + stamp(at) + '.csv';
        while (fs.existsSync(path.join(this.dir, name()))) at.setTime(at.getTime() + 1000);
        const file = name();
        const head = BOM + [quote(demo ? 'Time (s) - DEMO DATA' : 'Time (s)')].concat(cols.map((c) => quote(c.name + (c.u ? ' (' + c.u + ')' : '')))).join(',') + '\n';
        try {
            if (!fs.existsSync(this.dir)) fs.mkdirSync(this.dir);
            fs.writeFileSync(path.join(this.dir, file), head, { flag: 'wx' });
        } catch (e) { this.log.warn('recording: ' + e); return 'eng.err.write'; }
        const t = this.now();
        this.cur = { file, at: at.getTime(), t0: t, cols, demo: !!demo, rows: 0, size: Buffer.byteLength(head), buf: '', newest: 0, dataT: t, flushT: t, infoT: t, spaceT: t };
        this.last = null;
        this._info(); this._prune();
        this.timer = setInterval(() => { try { this.tick(); } catch (e) { this.log.error('recording', e); this.stop('write'); } }, TICK_MS);
        this.log.info('recording ' + file + ': ' + cols.length + ' values');
        return null;
    }
    tick() {
        const c = this.cur;
        if (!c) return;
        const t = this.now(), wall = Date.now();
        let newest = 0, any = false;
        const cells = c.cols.map((q) => {
            const v = this.get(q.id);
            if (v.state !== 'ok' || !(wall - v.t < FRESH_MS)) return '';
            if (v.t > newest) newest = v.t;
            any = true;
            return v.text != null ? quote(v.text) : fixed(v.n, Math.min(4, v.d == null ? q.d : v.d));
        });
        if (any && newest !== c.newest) { c.newest = newest; c.dataT = t; c.rows++; c.buf += ((t - c.t0) / 1000).toFixed(3) + ',' + cells.join(',') + '\n'; }
        if (t - c.flushT >= FLUSH_MS && !this._flush(t)) return;
        if (t - c.infoT >= INFO_MS) { c.infoT = t; this._info(); }
        if (t - c.spaceT >= SPACE_MS) { c.spaceT = t; this._look(); }
        if (t - c.t0 >= MAX_MS) this.stop('time');
        else if (this.size >= MAX_BYTES) this.stop('size');
        else if (this.free !== null && this.free < FREE_MB) this.stop('space');
        else if (t - c.dataT >= SILENT_MS) this.stop('data');
    }
    /** what is not written yet, to the file; a failed write ends the recording */
    _flush(t) {
        const c = this.cur, buf = c.buf;
        c.flushT = t; c.buf = '';
        if (!buf) return true;
        try { fs.appendFileSync(path.join(this.dir, c.file), buf); c.size += Buffer.byteLength(buf); return true; } catch (e) {
            this.log.warn('recording ' + c.file + ': ' + e);
            this.stop('write');
            return false;
        }
    }
    _info() {
        const c = this.cur;
        const info = { at: c.at, ms: Math.round(this.now() - c.t0), rows: c.rows, cols: c.cols.map((q) => q.id) };
        try { fs.writeFileSync(path.join(this.dir, c.file.replace(/csv$/, 'json')), JSON.stringify(info)); } catch (e) { this.log.warn('recording ' + c.file + ': ' + e); }
        return info;
    }
    /** everything on the disk now, the recording goes on: the app may be ended without another word */
    save() { if (this.cur && this._flush(this.now())) this._info(); }
    stop(why) {
        const c = this.cur;
        if (!c) return;
        clearInterval(this.timer);
        if (why !== 'write' && !this._flush(this.now())) return;      // (that has stopped it already)
        const info = this._info();
        this.cur = null; this.files = null;
        this.last = { why, rows: info.rows, file: c.file };
        this.log.info('recording ' + c.file + ': ' + info.rows + ' rows in ' + Math.round(info.ms / 1000) + ' s, ended: ' + why);
        this.onStop(why, info);
    }

    /* ---------- the saved ones ---------- */
    _names() { try { return fs.readdirSync(this.dir).filter((f) => NAME.test(f)).sort((a, b) => (NAME.exec(a)[2] < NAME.exec(b)[2] ? 1 : -1)); } catch (e) { return []; } }
    _prune() {
        const all = this._names().filter((f) => f !== this.cur.file);
        while (all.length > KEEP - 1) {
            let i = all.length - 1;
            for (let k = i; k >= 0; k--) if (/^DEMO/.test(all[k])) { i = k; break; }
            if (this.cur.demo && !/^DEMO/.test(all[i])) break;
            this.remove(all.splice(i, 1)[0]);
        }
        this.files = null;
    }
    list() {
        if (this.files) return this.files;
        return (this.files = this._names().filter((f) => !this.cur || f !== this.cur.file).map((file) => {
            const s = NAME.exec(file)[2];
            let size = 0, i = null;
            try { size = fs.statSync(path.join(this.dir, file)).size; } catch (e) { size = 0; }
            try { i = JSON.parse(fs.readFileSync(path.join(this.dir, file.replace(/csv$/, 'json')), 'utf8')); } catch (e) { i = null; }
            return { file, size, demo: !!NAME.exec(file)[1], date: s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) + ' ' + s.slice(9, 11) + ':' + s.slice(11, 13) + ':' + s.slice(13, 15), ms: i ? i.ms : null, rows: i ? i.rows : null, cols: i && Array.isArray(i.cols) ? i.cols : [] };
        }));
    }
    remove(file) {
        if (!NAME.test(file) || (this.cur && this.cur.file === file)) return false;
        [file, file.replace(/csv$/, 'json')].forEach((f) => { try { fs.unlinkSync(path.join(this.dir, f)); } catch (e) { if (e.code !== 'ENOENT') this.log.warn('recording ' + f + ': ' + e); } });
        this.files = null;
        this.log.info('recording ' + file + ': deleted');
        return true;
    }
    /** a copy on the stick, on the stick itself before it says so: it may be pulled out right after */
    toUsb(file) {
        const stick = this.usb();
        if (!NAME.test(file) || !stick) return Promise.resolve({ ok: false, key: 'eng.log.nousb' });
        const dir = path.join(stick, USB_DIR), to = path.join(dir, file);
        const run = (name, args) => new Promise((resolve, reject) => fs[name].apply(fs, args.concat((e, x) => (e ? reject(e) : resolve(x)))));
        return run('mkdir', [dir]).catch((e) => { if (e.code !== 'EEXIST') throw e; })
            .then(() => run('copyFile', [path.join(this.dir, file), to]))
            .then(() => run('open', [to, 'r+']))
            .then((fd) => run('fsync', [fd]).then(() => run('close', [fd]), (e) => { fs.closeSync(fd); throw e; }))
            .then(() => { this.log.info('recording ' + file + ': copied to ' + dir); return { ok: true, key: 'eng.log.copied', arg: USB_DIR }; },
                (e) => { this.log.warn('recording ' + file + ' to USB: ' + e); return { ok: false, key: e.code === 'ENOSPC' ? 'eng.err.usbfull' : 'eng.err.usb' }; });
    }
}

module.exports = { Recorder, usbStick };
