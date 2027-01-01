'use strict';
/** Home: the bus picture with the four main control units, and the list of every unit that answered. */
const { C, L } = require('./theme');
const U = require('./ui');
const { Page } = require('./page');
const { tr, add } = require('./strings');
const { nobody } = require('./unit_view');

add({
    'tree.bus': ['总线结构', 'Bus overview'], 'tree.all': ['全部控制单元', 'All control units'], 'tree.answer': ['有响应', 'answered'], 'tree.no': ['无响应', 'no answer'], 'tree.wait': ['等待应答', 'waiting'],
    'tree.enter': ['按下进入', 'Press to open'], 'tree.values': ['{0} 个测量值', '{0} values'], 'tree.addr': ['地址 {0}', 'address {0}'], 'tree.unit': ['控制单元', 'Control unit'], 'tree.name': ['名称', 'Name'], 'tree.type': ['型号', 'Type'],
    'tree.address': ['地址', 'Address'], 'tree.faults': ['故障', 'Faults'], 'tree.again': ['重新识别', 'Identify again'], 'tree.unknown': ['型号未知', 'type unknown'],
    'tree.none': ['没有控制单元应答。请打开点火开关后重新识别。', 'No control unit answered. Switch the ignition on, then identify again.'], 'tree.nobody': ['没有控制单元应答', 'No control unit answered'],
});

class TreePage extends Page {
    subs() { return [{ id: 'bus', label: tr('tree.bus') }, { id: 'all', label: tr('tree.all') }]; }
    /** the four boxes: engine, gearbox, brakes, cluster */
    boxes() { return [0x12, 0x18, 0x29, 0x60].map((a) => this.app.units.any(a)); }
    list(sub) { const l = this.at(sub); return sub === 'bus' ? l.size(5) : l.size(this.app.units.list.length); }
    /** the press does what the selected row or button is for: a unit's page, or the question to all */
    hints(sub) {
        const none = sub === 'all' && !this.app.units.list.length, again = none || (sub === 'bus' && this.at('bus').sel === 4);
        return (none ? [] : [['k.turn', 'h.select']]).concat(!again ? [['k.press', 'h.open']] : this._canScan() ? [['k.press', 'u.h.scan']] : [], [['k.side', 'h.page'], ['k.up', 'h.tabs']]);
    }
    _canScan() { const a = this.app; return !!a.link && a.link.available && !a.occupied(); }
    press(sub, i) {
        const list = this.app.units.list;
        if (sub === 'bus' ? i === 4 : !list.length) this.app.rescan();
        else this.app.openUnit((sub === 'bus' ? this.boxes()[i] : list[i]).addr);
    }
    _state(u) { return this.app.units.busy && u.state !== 'ok' ? 'wait' : u.state; }
    _word(s) { return tr(s === 'ok' ? 'tree.answer' : s === 'warn' ? 'tree.no' : 'tree.wait'); }
    draw(cv, sub, hit) { if (sub === 'bus') this._bus(cv, hit); else this._all(cv, hit); }

    _bus(cv, hit) {
        const app = this.app, sel = this.list('bus').sel, box = this.boxes(), X = [51, 513, 975, 1437], W = 432, top = 330, H = 292;
        // a wire from the edge of one box along y to x1, then down to y1: whole pixels, square corner, nothing on it but its name
        const wire = (x0, y, x1, y1, c) => {
            const end = y1 == null ? x1 : x1 < x0 ? x1 - 2 : x1 + 2;
            cv.fillRect(Math.min(x0, end), y - 2, Math.abs(end - x0), 4, c);
            if (y1 != null) cv.fillRect(x1 - 2, y + 2, 4, y1 - y - 2, c);
        };
        const name = (s, x, y, on) => { const w = U.width(cv, s, 22); if (on) cv.fillRect(Math.round(x - w / 2) - 8, y - 12, Math.round(w) + 16, 24, C.page); U.text(cv, s, on ? x - w / 2 : x, y + 8, 22, C.dim); };
        // the gateway sits in the body controller on these cars
        const gw = app.units.get(0x10) || app.units.any(0x40), hu = app.units.any(0x63), col = (u) => (this._state(u) === 'ok' ? C.boxGreen : this._state(u) === 'warn' ? C.amber : C.grey);
        const G = { x: 871, y: 196, w: 178, h: 90 }, R = G.x + G.w, HU = { x: 1703, y: 191, w: 166, h: 44 }, y1 = 213, y2 = 241, y3 = 269, mid = (i) => X[i] + W / 2;
        wire(G.x, y1, mid(0), top, C.flexray); wire(G.x, y3, mid(1), top, C.ptcan);
        wire(R, y1, HU.x, null, C.eth); wire(R, y2, mid(3), top, C.kcan); wire(R, y3, mid(2), top, C.flexray);
        name('FLEXRAY', (mid(0) + G.x) / 2, y1, true); name('ETHERNET', (R + HU.x) / 2, y1, true); name('K-CAN', (R + HU.x) / 2, y2, true);
        name('PT-CAN', mid(1) + 16, 300); name('FLEXRAY', mid(2) + 16, 300);
        [[G, gw, 32], [HU, hu, 28]].forEach((q) => { const B = q[0]; cv.fillRect(B.x, B.y, B.w, B.h, col(q[1])); U.text(cv, q[1].abbr, B.x + B.w / 2, B.y + B.h / 2 + q[2] * 0.36, q[2], C.white, { align: 'center', bold: true }); });
        // beside the sub tabs, clear of the picture
        const bx = 1646, by = 140, bw = 257, bh = 34;
        U.button(cv, bx, by, bw, bh, tr('tree.again'), { size: 25, primary: sel === 4 && this._canScan(), focus: sel === 4, off: !this._canScan() });
        hit(bx - 6, by - 6, bw + 12, bh + 10, () => app.rescan());
        box.forEach((u, i) => {
            const x = X[i], on = sel === i, s = this._state(u);
            if (on) cv.fillRect(x - 6, top - 6, W + 12, H + 12, C.teal);
            cv.fillRect(x, top, W, H, C.panel).fillRect(x, top, W, 68, s === 'ok' ? C.boxGreen : s === 'warn' ? C.amber : C.grey);
            U.text(cv, u.abbr, x + 28, top + 48, 40, C.white, { bold: true });
            U.text(cv, this._word(s), x + W - 24, top + 48, 24, C.white, { align: 'right' });
            U.icon(cv, u.icon, x + 74, top + 138, 84, on ? C.teal : '#666C71');
            U.text(cv, U.cut(cv, u.name, 29, W - 160), x + 142, top + 128, 29);
            U.text(cv, U.cut(cv, u.type || tr('tree.unknown'), 23, W - 160), x + 142, top + 162, 23, C.dim);
            U.text(cv, tr('tree.addr', u.hex), x + 142, top + 192, 23, C.dim);
            cv.fillRect(x, top + H - 76, W, 76, on ? C.teal : C.foot);
            const n = app.valueCount(u.addr), c = on ? C.white : C.text;
            if (n) U.text(cv, tr('tree.values', n), x + 28, top + H - 28, 27, c);
            if (on) { U.text(cv, tr('tree.enter'), x + W - 58, top + H - 28, 27, c, { align: 'right' }); cv.fill([[x + W - 46, top + H - 50], [x + W - 24, top + H - 38], [x + W - 46, top + H - 26]], C.white); }
            const f = app.faultCount(u.addr);
            if (f) { U.text(cv, tr('tree.faults') + ' ' + f, x + W - 24, top + 192, 24, C.red, { align: 'right' }); }
            hit(x, top, W, H, () => { const l = this.list('bus'); if (l.sel === i) app.openUnit(u.addr); else l.select(i); });
        });
        // legend, right of the hint bar; a message takes its place
        if (!app.shell.noting) [['ok', 'tree.answer'], ['warn', 'tree.no'], ['wait', 'tree.wait']].reduce((x, q) => { U.square(cv, x, L.hint.y + 14, q[0], 20); return x + 30 + U.text(cv, tr(q[1]), x + 28, L.hint.y + 34, 23, C.dim) + 22; }, 1330);
    }

    _all(cv, hit) {
        const app = this.app, l = this.list('all'), us = app.units.list;
        const cols = [{ label: tr('tree.unit'), x: 45, bold: true, size: 32 }, { label: tr('tree.name'), x: 210, w: 390 }, { label: tr('tree.type'), x: 625, size: 26, w: 260 }, { label: tr('tree.address'), x: 905, size: 26 }, { label: tr('tree.faults'), x: 1165, align: 'right', bold: true }];
        U.table(cv, cols, l, (i, k) => {
            const u = us[i];
            if (k === 4) { const n = app.faultCount(u.addr); return n == null ? '—' : { t: n, color: n ? C.red : C.greenText }; }
            return [u.abbr, u.name, u.type || tr('tree.unknown'), u.hex][k];
        }, { hit, onRow: (i) => this.tap('all', i) });
        if (!us.length) { const why = nobody(app); U.para(cv, tr(why === 'no' ? 'tree.none' : 'u.' + why + '.text'), 45, 290, 30, why === 'wait' ? C.dim : C.amberText, 1100); }
        const D = U.detail(cv, us[l.sel] ? us[l.sel].abbr : tr('tree.all')), u = us[l.sel];
        if (u) {
            U.icon(cv, u.icon, D.x + 76, D.y + 118, 88, C.teal);
            // one line or two, in the middle beside the picture
            U.para(cv, u.name, D.x + 150, D.y + 129 - 20 * (U.wrap(cv, u.name, 30, D.w - 170, 2).length - 1), 30, C.text, D.w - 170, 40, 2);
            [['tree.type', u.type || '—'], ['tree.address', u.hex], ['SGBD', u.index || '—'], ['tree.values', null]].filter((r) => r[1] !== null || app.valueCount(u.addr)).forEach((r, i) => {
                const y = D.y + 222 + i * 42;
                if (r[1] === null) U.text(cv, tr('tree.values', app.valueCount(u.addr)), D.x + 27, y, 27);
                else { U.text(cv, tr(r[0]), D.x + 27, y, 27, C.dim); U.text(cv, U.cut(cv, r[1], 27, D.w - 230), D.x + 200, y, 27); }
            });
        }
        const by = D.y + D.h - 62;
        U.button(cv, D.x + 27, by, D.w - 54, 52, tr('tree.again'), { off: !this._canScan(), primary: !us.length });
        hit(D.x + 27, by, D.w - 54, 52, () => app.rescan());
    }
}
module.exports = { TreePage };
