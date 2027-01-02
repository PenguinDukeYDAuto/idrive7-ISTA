'use strict';
/** The settings, as a view of the engineering page: each line's meaning beside it; a press changes it. */
const { C } = require('./theme');
const U = require('./ui');
const { tr } = require('./strings');

const DEMO = ['auto', 'on', 'off'];

class SettingsView {
    constructor(app) { this.app = app; }
    get id() { return 'settings'; }
    label() { return tr('eng.set'); }
    get count() { return this.rows().length; }
    hints(i) { return [['k.turn', 'h.select'], ['k.press', { stop: 'h.run', about: 'eng.detail' }[this.rows()[i].key] || 'eng.change'], ['k.side', 'h.page'], ['k.up', 'h.tabs']]; }
    enter() {}
    leave() {}
    tick() {}
    /** the kit's own Stop all line: every app of the kit, not only this one */
    _stopRow() { const f = this.app.ctx.kitFirstRows; return (f && f()[0]) || null; }
    /** idle / arm (pressed once) / on, from the words of the kit's line; none: not on this system */
    stopState() {
        const r = this._stopRow();
        if (this.app.panic()) return 'on';
        if (!r) return 'none';
        return /again/i.test(String(r.value())) ? 'arm' : 'idle';
    }
    rows() {
        const s = this.app.settings, on = (k) => tr(s.get(k) ? 'eng.on' : 'eng.offw'), open = s.get('allowWrites') === true, stop = this.stopState();
        return [
            { key: 'lang', val: s.get('uiLang') === 'en' ? 'English' : '中文', run: () => s.set('uiLang', s.get('uiLang') === 'en' ? 'zh' : 'en', 'user') },
            { key: 'write', val: tr(open ? 'eng.set.open' : 'eng.set.shut'), color: open ? C.amberText : C.greenText, more: open ? 'eng.set.write.off' : null, run: () => this._writes(open) },
            { key: 'hist', val: on('history'), run: () => s.set('history', !s.get('history'), 'user') },
            { key: 'weight', val: s.get('roadWeight') + ' kg', run: () => this._weight() },
            { key: 'cal', val: on('calPage'), run: () => s.set('calPage', !s.get('calPage'), 'user') },
            { key: 'demo', val: tr('eng.demo.' + s.get('demo')), run: () => s.set('demo', DEMO[(DEMO.indexOf(s.get('demo')) + 1) % DEMO.length], 'user') },
            { key: 'stop', val: tr('eng.stop.' + stop), color: stop === 'idle' || stop === 'none' ? null : C.red, off: stop === 'none', run: () => { const r = this._stopRow(); if (r) r.open(); } },
            { key: 'about', val: tr('eng.ver', this.app.ctx.spec.version), more: 'eng.about.more', run: () => this._about() },
        ];
    }
    press(i) { const r = this.rows()[i]; if (r) r.run(); }
    /** off at once; on only after what it means has been read */
    _writes(open) {
        const app = this.app;
        if (open) { app.settings.set('allowWrites', false, 'user'); app.shell.toast(tr('eng.wr.shut')); return; }
        app.shell.dialog({ title: tr('eng.wr.title'), heading: tr('eng.wr.head'), lines: [tr('eng.wr.1'), tr('eng.wr.2')], warn: tr('eng.wr.3'),
            buttons: [{ label: tr('cancel') }, { label: tr('eng.wr.yes'), primary: true, run: () => { app.settings.set('allowWrites', true, 'user'); app.shell.toast(tr('eng.wr.done')); } }] });
    }
    /** a step at a time, the box stays */
    _weight() {
        const s = this.app.settings, step = (d) => () => { s.set('roadWeight', Math.max(1000, Math.min(3500, s.get('roadWeight') + d)), 'user'); return false; };
        this.app.shell.dialog({ title: tr('eng.set.weight'), heading: () => s.get('roadWeight') + ' kg', lines: [tr('eng.set.weight.t')], buttons: [{ label: '- 50 kg', run: step(-50) }, { label: '+ 50 kg', run: step(50) }, { label: tr('close'), primary: true }] });
    }
    _about() { this.app.shell.dialog({ title: tr('eng.about.head'), lines: [1, 2, 3, 4, 5, 6, 7].map((n) => tr('eng.about.' + n)), buttons: [{ label: tr('close') }] }); }

    draw(cv, hit, list, tap) {
        const rows = this.rows();
        U.table(cv, [{ label: tr('eng.set.item'), x: 45, w: 560 }, { label: tr('eng.set.val'), x: 1164, align: 'right', size: 28 }], list,
            (i, k) => (k === 0 ? tr('eng.set.' + rows[i].key) : { t: rows[i].val, color: rows[i].color || C.text }), { hit, onRow: tap, off: (i) => rows[i].off });
        const r = rows[list.sel], D = U.detail(cv, tr('eng.set.' + r.key)), X = D.x + 27, W = D.w - 54;
        U.text(cv, U.cut(cv, r.val, 40, W), X, D.y + 106, 40, r.color || C.text);
        const y = U.para(cv, tr('eng.set.' + r.key + '.t'), X, D.y + 164, 26, C.text, W, 38);
        if (r.more) U.para(cv, tr(r.more), X, y + 14, 26, C.tealDark, W, 38);
    }
}
/** a service function was asked for while they are switched off: says so, and leads to the switch, its row selected */
function writesOff(app, title) {
    const go = () => {
        const page = app.svc.eng.page;
        app.shell.closeDialog();
        page.list('settings').select(page.view('settings').rows().findIndex((r) => r.key === 'write'));
        app.shell.open('eng', 'settings');
    };
    app.shell.dialog({ title, heading: tr('svc.w.title'), lines: [tr('svc.w.text'), tr('svc.w.how')], buttons: [{ label: tr('cancel') }, { label: tr('svc.w.open'), primary: true, run: go }] });
}
module.exports = { SettingsView, writesOff };
