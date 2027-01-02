'use strict';
/**
 * Main tab 服务功能: service items with their reset, component tests, 12 V battery; flap and xDrive: page_switch.js. The ambient
 * and headlight tests (page_lights.js) are opened from the component tests. Only what this car can do is listed.
 */
const { C } = require('./theme');
const U = require('./ui');
const fonts = require('./kit/fonts');
const { Page } = require('./page');
const { tr } = require('./strings');
const S = require('./strings');
const { grouped, RESET, MOST } = require('./svc_cbs');
const { writesOff } = require('./page_settings');
const { FlapView, DriveView } = require('./page_switch');
const { AmbientView, HeadView } = require('./page_lights');

/** calibrations: none is offered yet, each says why and what a workshop does; to: the tab with what can be read. Shown only when the setting calPage says so. */
const CAL = [['battery', 'batt'], ['epb'], ['steer'], ['egs'], ['throttle'], ['mix'], ['dpf'], ['bleed']].map((c) => ({ id: c[0], to: c[1] || null }));
/** battery values: id, unit, decimals */
const VALUES = [['soc', '%', 0], ['volt', 'V', 2], ['amp', 'A', 1], ['soh', '%', 0], ['rest', 'mA', 0], ['changed', 'km', 0], ['cap', 'Ah', 0], ['temp', '°C', 0], ['alt', 'A', 1], ['hist'], ['bands']].map((v) => ({ id: v[0], u: v[1] || '', d: v[2] }));
/** tests with a page of their own, opened from the list */
const MORE = [{ id: 'ambient', open: 'ambient' }, { id: 'head', open: 'head' }];
/** a part in one of these states is not listed: the car has none, or its type was not checked */
const HIDDEN = ['absent', 'type', 'closed'];
const BANDS = ['0 - 40 %', '40 - 60 %', '60 - 70 %', '70 - 80 %', '80 - 90 %', '90 - 100 %'];
const SPAN_MS = 120000;
/** parts of a kind of their own: their texts go by the kind */
const OWN = { mil: 1, mirHeat: 1, mirDim: 1 };
const STATE = { ok: 'svc.a.ok', wait: 'svc.a.wait', closed: 'svc.a.closed', type: 'svc.a.closed', absent: 'svc.a.absent', refused: 'svc.a.refused', silent: 'svc.a.silent', link: 'state.offline', held: 'state.parked', unasked: 'svc.unasked', manual: 'svc.a.closed' };
const COLOUR = { ok: C.greenText, closed: C.amberText, type: C.amberText, refused: C.red, silent: C.amberText, link: C.amberText, unasked: C.amberText, manual: C.amberText };

/** the car's own wording, when the fonts have all of it */
function drawable(s) {
    const f = s && fonts.get('label', 26, s);
    return !!f && Array.from(s).every((ch) => f.glyphs[ch.codePointAt(0)]);
}
const pct = (n) => (n == null ? '—' : n + ' %');

class ServicePage extends Page {
    constructor(app) { super(app); this.views = { flap: new FlapView(this), drive: new DriveView(this), ambient: new AmbientView(this), head: new HeadView(this) }; }
    subs() {
        return [['cbs', 'svc.t.cbs'], ['act', 'svc.t.act'], ['flap', 'sw.t.flap'], ['drive', 'sw.t.drive'], ['batt', 'svc.t.batt']].concat(this.app.settings.get('calPage') === true ? [['cal', 'svc.t.cal']] : []).map((q) => ({ id: q[0], label: tr(q[1]) }))
            .concat(MORE.map((m) => ({ id: m.id, label: tr('lt.t.' + m.id), under: 'act' })));
    }
    /** the rows of the component tests */
    parts() { const act = this.app.svc.act; return MORE.concat(act.items.filter((it) => it.kind !== 'flap' && (HIDDEN.indexOf(act.state(it).key) < 0 || (act.active && act.run.item === it)))); }
    list(sub) {
        const l = this.at(sub);
        if (sub === 'cbs') return this._keep(l, this.app.svc.cbs.items());
        if (sub === 'act') return this._keep(l, this.parts());
        if (this.views[sub]) return l.size(this.views[sub].n);
        return l.size(sub === 'cal' ? CAL.length : VALUES.length);
    }
    /** the selection stays on its item when a source that answers later puts others before it */
    _keep(l, items) {
        const was = l.kept, at = was && was.i === l.sel ? items.findIndex((x) => x.id === was.id) : -1;
        l.size(items.length);
        if (at >= 0 && at !== l.sel) l.select(at);
        l.kept = { i: l.sel, id: items[l.sel].id };
        return l;
    }
    hints(sub) {
        const v = this.views[sub], own = v && v.hint && v.hint();
        if (MORE.some((m) => m.id === sub)) return (v.n > 1 ? [['k.turn', 'h.select']] : []).concat(own ? [['k.press', own]] : [], [['k.left', 'h.back'], ['k.up', 'h.tabs']]);
        if (v && v.hint) return (v.n > 1 ? [['k.turn', 'h.select']] : []).concat(own ? [['k.press', own]] : [], [['k.side', 'h.page'], ['k.up', 'h.tabs']]);
        const press = sub === 'cal' ? (CAL[this.at('cal').sel].to ? [['k.press', 'h.open']] : []) : sub === 'batt' ? [] : [['k.press', sub === 'act' && (this.parts()[this.at('act').sel] || {}).open ? 'h.open' : 'h.run']];
        return [['k.turn', 'h.select']].concat(press, [['k.side', 'h.page'], ['k.up', 'h.tabs']]);
    }
    /** left of a test's own page is the list it was opened from */
    tilt(sub, t) { if (t !== 'W' || !MORE.some((m) => m.id === sub)) return false; this.app.shell.open(this.id, 'act'); return true; }
    enter(sub) {
        const s = this.app.svc;
        if (this.views[sub]) this.views[sub].enter();
        if (sub === 'cbs') { s.cbs.enter(); s.pads.enter(); }
        if (sub === 'batt') s.batt.enter();
        if (sub === 'act') { s.act.probe(); this.timer = setInterval(() => s.act.probe(), 1000); }
    }
    leave() {
        const s = this.app.svc;
        clearInterval(this.timer); this.timer = null;
        Object.keys(this.views).forEach((k) => this.views[k].leave());
        s.act.stop('leave'); s.act.leave(); s.cbs.leave(); s.pads.leave(); s.batt.leave();
    }
    press(sub, i) {
        if (this.views[sub]) this.views[sub].press(i);
        if (sub === 'cbs') this._pressItem(this.app.svc.cbs.items()[i]);
        if (sub === 'act') { const p = this.parts()[i]; if (p && p.open) this.app.shell.open(this.id, p.open); else if (p) this._pressPart(p); }
        if (sub === 'cal' && CAL[i].to) this.app.shell.open(this.id, CAL[i].to);
    }
    draw(cv, sub, hit) { if (this.views[sub]) this.views[sub].draw(cv, hit, this.list(sub), (i) => this.tap(sub, i)); else this['_' + sub](cv, hit, this.list(sub)); }

    /* ---------- dialogs ---------- */
    /** an open dialog's next step: the same box with other content */
    _step(d, o) { Object.assign(d, { checks: null, warn: null, wait: false, buttons: [] }, o, { sel: 0 }); }
    _box(title, o) { const d = { title, busy: () => d.wait }; this._step(d, o); this.app.shell.dialog(d); return d; }
    _open(d) { return this.app.shell.dlg === d; }
    /** what a button starts: its failure ends in words, never in a dialog that waits for ever */
    _safely(d, p) {
        p.catch((e) => { this.app.log.error('service', e); if (this._open(d)) this._step(d, { heading: tr('svc.fault'), buttons: [{ label: tr('close') }] }); });
        return false;
    }
    _info(title, heading, text) { this._box(title, { heading, lines: [text], buttons: [{ label: tr('close') }] }); }
    /** the name the car's own unit has: a diesel's engine unit is the DDE on its page, so here too */
    _unit(name) { const a = { DME: 0x12, DSC: 0x29 }[name], u = a && this.app.units.get(a); return u ? u.abbr : name; }

    /* ---------- CBS ---------- */
    _name(it) { const k = 'svc.i.' + it.id; return S.table[k] ? tr(k) : drawable(it.carName) ? it.carName : tr('svc.c.other', (it.id + 256).toString(16).slice(1).toUpperCase()); }
    /** why the unit that keeps the item gives no record */
    _trouble(it) { return this.app.svc.cbs.trouble(it.unit === 'DME' ? 0x12 : it.unit === 'DSC' ? 0x29 : 0x60); }
    _none(it) { return tr(it.listed ? 'svc.no.item' : 'svc.no.itemRec'); }
    _pressItem(it) {
        if (!it) return;
        const cbs = this.app.svc.cbs, r = cbs.reset(it.id), title = tr('svc.r.title');
        if (it.state === 'none') this._info(title, this._name(it), this._none(it));
        else if (r.never) this._info(title, this._name(it), r.why);
        else if (!this.app.allowed()) writesOff(this.app, title);
        else this._reset(it).catch((e) => this.app.log.error('service', e));
    }
    async _reset(it) {
        const app = this.app, cbs = app.svc.cbs, close = [{ label: tr('close') }], head = tr('svc.r.head', this._name(it));
        const d = this._box(tr('svc.r.title'), { heading: head, lines: [tr('svc.r.ask', cbs.name(RESET[it.id].addr))], buttons: [{ label: tr('cancel') }] });
        const p = await cbs.prepare(it.id);
        if (!this._open(d)) return;
        if (!p.before) { this._step(d, { heading: tr('svc.r.failed'), lines: [p.why], buttons: close }); return; }
        const go = async () => {
            this._step(d, { heading: head, lines: [tr('svc.r.run')], warn: tr('svc.r.hold'), wait: true });
            const r = await cbs.run(it.id), word = r.state === 'confirmed' ? tr('svc.r.confirmed') : r.state === 'open' ? tr(r.why ? 'svc.r.openSilent' : 'svc.r.open') : tr('svc.r.failed');
            if (!this._open(d)) { app.shell.toast(this._name(it) + ' · ' + word, r.state !== 'confirmed'); return; }
            const said = { t: word, color: r.state === 'confirmed' ? C.greenText : r.state === 'open' ? C.amberText : C.red };
            const lines = r.state === 'failed' ? [r.why] : [r.after ? tr('svc.r.change', pct(r.before.avail), pct(r.after.avail), r.before.count, r.after.count) : tr('svc.r.noread'), tr(r.state === 'confirmed' ? 'svc.r.list' : 'svc.r.check')];
            this._step(d, { heading: this._name(it), lines: [said].concat(lines), buttons: close });
        };
        this._step(d, {
            heading: head, checks: () => cbs.checks(it.id), warn: tr(it.id === 0x02 || it.id === 0x06 ? 'svc.r.warnPads' : 'svc.r.warn'),
            lines: [tr('svc.r.before', pct(p.before.avail), p.before.count), p.before.count >= MOST ? tr('svc.r.afterMax') : tr(p.before.avail == null ? 'svc.r.afterCount' : 'svc.r.after', p.before.count + 1)],
            buttons: [{ label: tr('cancel') }, { label: tr('svc.r.go'), primary: true, off: () => !cbs.may(it.id), run: () => this._safely(d, go()) }],
        });
    }
    _cbs(cv, hit, l) {
        const cbs = this.app.svc.cbs, items = cbs.items(), star = (s, from) => (s == null ? '—' : from === 'rec' ? s + '*' : s);
        const cols = [{ label: tr('svc.c.item'), x: 45, w: 330 }, { label: tr('svc.c.avail'), x: 400, w: 210 }, { label: '', x: 400, w: 700, color: C.off }, { label: '', x: 712, align: 'right', bold: true, size: 32 },
            { label: tr('svc.c.way'), x: 950, align: 'right', w: 200 }, { label: tr('svc.c.date'), x: 1164, align: 'right', w: 190 }];
        U.table(cv, cols, l, (i, k) => {
            const it = items[i];
            if (k === 0) return this._name(it);
            if (it.state !== 'ok') return k === 2 ? (it.state === 'none' ? tr(it.listed ? 'svc.c.none' : 'svc.c.noRec') : this._trouble(it)) : null;
            switch (k) {
                case 1: return { bar: it.avail };
                case 3: return it.avail == null ? { t: '—', bold: false } : it.avail + '%' + (it.est ? '*' : '');
                case 4: return { t: it.way == null ? '—' : it.way, tail: it.way != null && it.wayFrom === 'rec' ? '*' : null, color: it.over.way ? C.red : C.text };
                case 5: return { t: star(it.date, it.dateFrom), color: it.over.date ? C.red : C.text };
                default: return null;
            }
        }, { hit, onRow: (i) => this.tap('cbs', i), off: (i) => items[i].state === 'none' });

        const it = items[l.sel], D = U.detail(cv, this._name(it)), x = D.x + 27, w = D.w - 54;
        if (it.state === 'none') { U.para(cv, this._none(it), x, D.y + 100, 28, C.dim, w, 40, 4); return; }
        if (it.state !== 'ok') {
            U.square(cv, x, D.y + 72, 'warn', 26);
            U.para(cv, this._trouble(it), x + 40, D.y + 96, 30, C.amberText, w - 40, 42, 2);
            U.para(cv, tr('svc.c.later', this._unit(it.unit)), x, D.y + 182, 26, C.dim, w, 38, 3);
            return;
        }
        if (it.avail == null) U.text(cv, tr('svc.c.noAvail'), x, D.y + 118, 36, C.amberText);
        else U.big(cv, x, D.y + 126, it.avail, tr(it.est ? 'svc.c.pctEst' : 'svc.c.pct'), { size: 80, unitSize: 36, color: it.avail === 0 ? C.red : C.text });
        const r = cbs.reset(it.id), rec = it.rec;
        let y = D.y + 176;
        if (r.can) y = U.para(cv, tr('svc.d.' + it.id), x, y, 27, C.text, w, 38, 2) + 10; else y = U.para(cv, r.why, x, y, 26, C.amberText, w, 38, 4) + 10;
        [['svc.c.count', rec ? rec.count : null], ['svc.c.unit', rec ? this._unit(it.unit) : null]].forEach((q, i) => { if (q[1] != null) { U.text(cv, tr(q[0]), x, y + 14 + i * 38, 25, C.dim); U.text(cv, String(q[1]), x + w, y + 14 + i * 38, 26, C.text, { align: 'right' }); } });
        if (r.never) { U.text(cv, tr('svc.star'), x, D.y + D.h - 18, 22, C.dim); return; }
        U.para(cv, tr(RESET[it.id].addr === 0x60 ? 'svc.k.proof' : 'svc.k.proofDoc'), x, D.y + D.h - 106, 22, C.dim, w, 30, 1);
        U.button(cv, x, D.y + D.h - 62, w, 52, tr('svc.k.reset'), { primary: r.can, off: !r.can });
        // also while it is greyed: the press asks the unit anew and says why not
        hit(x, D.y + D.h - 62, w, 52, () => this.press('cbs', l.sel));
    }

    /* ---------- component activation ---------- */
    _about(it, st) {
        const flap = it.kind === 'flap', why = it.kind === 'closed' ? tr('svc.x.closed') : this.app.svc.act.why(it.kind, st);
        if (why) return why;
        if (OWN[it.kind]) return tr('svc.x.' + it.id);
        return flap ? tr('svc.x.' + it.id) + (this.app.units.get(0x13) ? (S.lang === 'zh' ? '' : ' ') + tr('svc.x.v8') : '') : tr('svc.x.lamp');
    }
    /** can it be tried now */
    _startable(it) { const a = this.app.svc.act, k = a.state(it).key; return a.known(it) && (k === 'ok' || k === 'refused'); }
    _pressPart(it) {
        const app = this.app, act = app.svc.act, name = tr('svc.p.' + it.id), title = tr('svc.a.title');
        if (act.active) { app.shell.toast(tr('svc.a.busy'), true); return; }
        if (!this._startable(it)) { this._info(title, name, this._about(it, act.state(it))); return; }
        if (!app.allowed()) { writesOff(app, title); return; }
        const d = this._box(title, {
            heading: name, checks: () => act.checks(it), lines: [tr(it.kind === 'lamp' ? 'svc.x.lamp' : 'svc.x.' + it.id)], warn: tr(it.kind === 'flap' ? 'svc.a.warnFlap' : it.kind === 'mirHeat' ? 'svc.a.warnHeat' : OWN[it.kind] ? 'svc.a.warnNew' : 'svc.a.warnLamp'),
            buttons: [{ label: tr('cancel') }, { label: tr('svc.a.start'), primary: true, off: () => !act.may(it), run: () => this._safely(d, this._run(d, it, name)) }],
            onClose: () => act.stop('user'),
        });
    }
    async _run(d, it, name) {
        const app = this.app, act = app.svc.act, going = act.start(it), run = act.run;
        this._step(d, { heading: name, lines: () => this._progress(run), buttons: [{ label: tr(it.kind === 'mirDim' ? 'svc.a.noWait' : 'svc.a.stop'), danger: it.kind !== 'mirDim', off: () => run.phase === 'end' || !!run.stopped, run: () => { act.stop('user'); return false; } }] });
        await going;
        const word = tr(run.ok ? 'svc.a.done' : run.unsure ? 'svc.a.unsure' : 'svc.a.failed');
        if (this._open(d)) this._step(d, { heading: name, lines: [{ t: word, color: run.ok ? C.greenText : run.unsure ? C.amberText : C.red }, run.text], buttons: [{ label: tr('close') }] });
        else app.shell.toast(name + ' · ' + (run.open ? tr('svc.a.milOpen').trim() : word), !run.ok || !!run.open);
    }
    _progress(run) {
        if (run.stopped || run.phase === 'end' || run.phase === 'done') return [tr('svc.a.ending')];
        if (run.phase === 'start') return [tr('svc.a.starting')];
        const kind = run.item.kind, left = { t: tr('svc.a.left', Math.ceil(run.left() / 1000)), color: C.tealDark };
        if (kind === 'mil') return [left, run.on == null ? tr('svc.a.milRead') : tr('svc.a.milNow', tr(run.on ? 'u.on' : 'u.off'))];
        if (OWN[kind]) return [left, run.on == null ? tr('svc.a.partRead') : tr(run.on ? 'svc.a.partOn' : 'svc.a.partOff', run.pct == null ? '—' : run.pct)];
        const n = run.pct, word = n == null ? tr('svc.a.noread') : n + ' %' + (n <= 20 ? ' (' + tr('svc.a.open') + ')' : n >= 80 ? ' (' + tr('svc.a.shut') + ')' : '');
        return [left, kind === 'flap' ? tr('svc.a.cmd', word) : tr('svc.a.flashed', run.flashes)];
    }
    _act(cv, hit, l) {
        const act = this.app.svc.act, items = this.parts(), going = (it) => act.active && act.run.item === it;
        U.table(cv, [{ label: tr('svc.a.part'), x: 45, w: 780 }, { label: tr('svc.a.state'), x: 1164, align: 'right', size: 28 }], l, (i, k) => {
            const it = items[i], s = it.open ? null : act.state(it).key;
            if (k === 0) return tr('svc.p.' + it.id);
            return it.open ? { t: tr('svc.p.open'), color: C.tealDark } : { t: tr(going(it) ? 'svc.a.run' : STATE[s]), color: COLOUR[s] || C.dim };
        }, { hit, onRow: (i) => this.tap('act', i) });
        const it = items[l.sel], D = U.detail(cv, tr('svc.p.' + it.id)), x = D.x + 27, w = D.w - 54, go = () => this.press('act', l.sel);
        if (it.open) {
            U.para(cv, tr('svc.x.' + it.id), x, D.y + 96, 28, C.text, w, 40, 5);
            U.button(cv, x, D.y + D.h - 62, w, 52, tr('svc.p.open'), { primary: true }); hit(x, D.y + D.h - 62, w, 52, go);
            return;
        }
        const st = act.state(it), can = this._startable(it);
        U.square(cv, x, D.y + 72, going(it) || st.key === 'ok' ? 'ok' : st.key === 'refused' ? 'bad' : ['silent', 'manual', 'unasked'].indexOf(st.key) >= 0 ? 'warn' : 'wait', 26);
        U.text(cv, tr(going(it) ? 'svc.a.run' : STATE[st.key]), x + 40, D.y + 96, 32, going(it) ? C.greenText : COLOUR[st.key] || C.dim);
        const y = U.para(cv, this._about(it, st), x, D.y + 150, 27, C.text, w, 38, can ? 4 : 6);
        if (!can) return;
        U.para(cv, tr('svc.as.3' + it.kind), x, y + 14, 27, C.tealDark, w, 38, 2);
        U.button(cv, x, D.y + D.h - 62, w, 52, tr('svc.a.start'), { primary: true, off: act.active });
        hit(x, D.y + D.h - 62, w, 52, go);
    }

    /* ---------- calibration: nothing here sends anything ---------- */
    _cal(cv, hit, l) {
        U.table(cv, [{ label: tr('svc.m.item'), x: 45, w: 780 }, { label: tr('svc.a.state'), x: 1164, align: 'right', size: 28, color: C.amberText }], l,
            (i, k) => (k === 0 ? tr('svc.m.' + CAL[i].id) : tr('svc.off')), { hit, onRow: (i) => this.tap('cal', i) });
        const c = CAL[l.sel], D = U.detail(cv, tr('svc.m.' + c.id)), x = D.x + 27, w = D.w - 54;
        [['svc.m.why', 'w'], ['svc.m.how', 'h']].reduce((y, q) => {
            U.text(cv, tr(q[0]), x, y, 26, C.tealDark);
            return U.para(cv, tr('svc.m.' + c.id + '.' + q[1]), x, y + 38, 26, C.text, w, 37, 3) + 18;
        }, D.y + 92);
        if (!c.to) { U.text(cv, tr('svc.m.none'), x, D.y + D.h - 24, 24, C.dim); return; }
        U.button(cv, x, D.y + D.h - 62, w, 52, tr('svc.m.toBatt'), { primary: true });
        hit(x, D.y + D.h - 62, w, 52, () => this.press('cal', l.sel));
    }

    /* ---------- 12 V battery ---------- */
    _from(s) { return s.split(' ').map((w, i) => (i ? w : this._unit(w))).join(' '); }
    /** the word standing in for a value that is not there */
    _lack(id, v) { return tr(v.state === 'wait' ? 'svc.reading' : v.state === 'unasked' ? 'svc.unasked' : v.state === 'silent' || v.state === 'transport' ? 'svc.a.silent' : v.state === 'type' ? 'svc.off' : 'svc.nodata'); }
    _batt(cv, hit, l) {
        const batt = this.app.svc.batt, vals = VALUES.map((v) => batt.get(v.id)), show = (v, x) => (Array.isArray(x.n) ? tr('svc.b.look') : x.n.toFixed(v.d));
        U.table(cv, [{ label: tr('svc.b.item'), x: 45, w: 620 }, { label: tr('svc.b.value'), x: 1060, align: 'right' }, { label: tr('svc.b.unit'), x: 1090, size: 26, color: C.dim }], l, (i, k) => {
            const v = VALUES[i], x = vals[i], ok = x.state === 'ok', many = ok && Array.isArray(x.n);
            if (k === 0) return tr('svc.b.' + v.id);
            if (k === 1) return ok ? { t: show(v, x), bold: !many, size: many ? 26 : 32, color: many ? C.dim : C.text } : { t: this._lack(v.id, x), size: 26, color: C.amberText };
            return ok ? v.u : null;
        }, { hit, onRow: (i) => this.tap('batt', i) });
        const v = VALUES[l.sel], x = vals[l.sel], D = U.detail(cv, tr('svc.b.' + v.id)), left = D.x + 27, w = D.w - 54, y = D.y;
        if (v.id === 'hist' || v.id === 'bands') {
            U.para(cv, tr('svc.bd.' + v.id), left, y + 88, 25, C.dim, w, 35, 2);
            if (x.state !== 'ok') { U.para(cv, batt.why(x), left, y + 180, 28, C.amberText, w, 40, 3); return; }
            if (v.id === 'hist') this._columns(cv, x.n, left, y + 158, w); else this._shares(cv, x.n, left, y + 158, w);
            U.text(cv, tr('svc.b.from', this._from(x.from)), left, y + D.h - 20, 23, C.dim);
            return;
        }
        if (x.state === 'ok') U.big(cv, left, y + 126, show(v, x), v.u, { size: 80 });
        else U.text(cv, this._lack(v.id, x), left, y + 112, 40, C.amberText);
        const judge = ['soc', 'volt', 'amp'].indexOf(v.id) >= 0 && x.state === 'ok' ? batt.verdict() : null;
        let at = y + 178;
        if (judge) { U.square(cv, left, at - 20, judge.level); U.text(cv, tr(judge.key), left + 34, at, 27); at += 44; }
        const line = batt.trend[v.id];
        if (line && x.state === 'ok') {
            const h = 170, t = U.trend(cv, left, at - 14, w - 84, h, line, SPAN_MS);
            if (t) { U.text(cv, t.hi.toFixed(v.d), left + w - 74, at + 6, 22, C.dim); U.text(cv, t.lo.toFixed(v.d), left + w - 74, at + h - 16, 22, C.dim); }
            U.text(cv, tr('svc.bd.' + v.id), left, y + D.h - 20, 23, C.dim);
        } else if (x.state !== 'ok') U.para(cv, batt.why(x), left, at, 26, C.dim, w, 38, 4);
        else {
            U.para(cv, tr('svc.bd.' + v.id), left, at, 26, C.dim, w, 38, 4);
            if (judge) U.text(cv, tr('svc.b.limits'), left, y + D.h - 54, 23, C.dim);
            U.text(cv, tr('svc.b.from', this._from(x.from)), left, y + D.h - 20, 23, C.dim);
        }
    }
    /** the charges kept before the present one as columns, in the record's order */
    _columns(cv, n, x, y, w) {
        const pitch = w / n.length, h = 176;
        n.forEach((v, i) => {
            const cx = x + pitch * (i + 0.5), bh = Math.max(2, h * v / 100);
            cv.fillRect(cx - 32, y + 24, 64, h, '#DDE1E0').fillRect(cx - 32, y + 24 + h - bh, 64, bh, C.teal);
            U.text(cv, v + ' %', cx, y + 14, 25, C.text, { align: 'center', bold: true });
            U.text(cv, i + 1, cx, y + h + 52, 23, C.dim, { align: 'center' });
        });
    }
    /** time per band as shares: the unit of the counts is not known */
    _shares(cv, n, x, y, w) {
        const sum = n.reduce((a, b) => a + b, 0);
        n.forEach((v, i) => {
            const yy = y + i * 40, p = v / sum * 100;
            U.text(cv, BANDS[i], x, yy + 22, 24);
            U.level(cv, x + 150, yy + 2, w - 240, 24, p, C.teal);
            U.text(cv, Math.round(p) + ' %', x + w, yy + 22, 25, C.text, { align: 'right', bold: true });
        });
    }
}
module.exports = { ServicePage };
