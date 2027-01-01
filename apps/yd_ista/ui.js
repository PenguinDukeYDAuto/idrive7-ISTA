'use strict';
/**
 * The ISTA widgets, drawn on a 1920 x 720 recorder. Text is always literal (strings.js holds both languages).
 * A string with a Chinese character comes from the one-weight CJK atlas; Latin and digits may be bold.
 */
const { C, L } = require('./theme');

const CJK = /[\u3000-\u9fff\uff00-\uffef]/;
/** Text at a baseline; o: { bold, align, font }. Returns its width. */
function text(cv, s, x, y, size, color, o) {
    o = o || {};
    return cv.text(s == null ? '' : String(s), x, y, size, color || C.text, { literal: true, align: o.align, spacing: o.spacing, font: o.font || (o.bold ? 'bold' : 'label') });
}
/** The width text() gives the same string. */
function width(cv, s, size, o) { return cv.textWidth(String(s == null ? '' : s), size, { literal: true, font: (o && (o.font || (o.bold && 'bold'))) || 'label' }); }
/** s cut with ... to fit w */
function cut(cv, s, size, w, o) {
    s = String(s == null ? '' : s);
    if (width(cv, s, size, o) <= w) return s;
    let a = 0, b = s.length;
    while (a < b) { const m = (a + b + 1) >> 1; if (width(cv, s.slice(0, m) + '...', size, o) <= w) a = m; else b = m - 1; }
    return s.slice(0, a) + '...';
}
/** s in lines of at most w: Chinese breaks anywhere (not before closing punctuation, nor after an opening one), Latin at spaces. */
function wrap(cv, s, size, w, max) {
    const out = [];
    String(s == null ? '' : s).split('\n').forEach((para) => {
        const parts = para.match(/[A-Za-z0-9_.\-+/%°()#:=<>]+|\s+|[^]/g) || [''];
        let line = '';
        parts.forEach((p) => {
            const stick = /^[，。、；：！？）”]/.test(p);
            if (line && !stick && width(cv, line + p, size) > w) { const open = /[（“]$/.test(line) && line.length > 1 ? line.slice(-1) : ''; out.push((open ? line.slice(0, -1) : line).replace(/\s+$/, '')); line = open + (/^\s+$/.test(p) ? '' : p); } else line += p;
        });
        out.push(line);
    });
    if (max && out.length > max) { out.length = max; out[max - 1] = cut(cv, out[max - 1] + '...', size, w); }
    return out;
}
/** wrapped text from baseline y; returns the baseline after the last line */
function para(cv, s, x, y, size, color, w, pitch, max) {
    wrap(cv, s, size, w, max).forEach((l) => { text(cv, l, x, y, size, color); y += pitch || Math.round(size * 1.45); });
    return y;
}

/** The status square of a unit: green answered, amber no answer, grey not asked yet. */
function square(cv, x, y, state, s) {
    s = s || 22;
    cv.fillRect(x, y, s, s, '#2A2A2A').fillRect(x + 2, y + 2, s - 4, s - 4, C.white);
    const c = { ok: C.green, on: C.green, bad: C.red, warn: C.amber }[state] || C.grey;
    cv.circle(x + s / 2, y + s / 2, s * 0.32, c);
}
/** A tab with the slanted right edge. */
function slant(cv, x, y, w, h, color) {
    const k = Math.min(25, Math.round(h * 0.55));          // (whole pixels: no seam between the parts)
    cv.fillRect(x, y, w - k, h, color);
    cv.quad([[x + w - k - 0.5, y], [x + w - k, y], [x + w, y + k], [x + w - k - 0.5, y + k]], color);
    cv.fillRect(x + w - k, y + k, k, h - k, color);
}
function frame(cv, y) { const f = L.frame, t = y || f.y; cv.strokeRoundRect(f.x, t, f.w, f.y + f.h - t, 0, 2, C.line); }

/** Level bar (0..100), amber under 20, red at 0 or below. */
function level(cv, x, y, w, h, pct, color) {
    cv.fillRect(x, y, w, h, '#8FAF8A').fillRect(x + 1, y + 1, w - 2, h - 2, '#EEF1EE');
    if (pct == null || !isFinite(pct)) return;
    const c = color || (pct <= 0 ? C.red : pct < 20 ? C.amber : C.green), v = Math.max(0, Math.min(100, pct));
    cv.fillRect(x + 1, y + 1, Math.max(pct <= 0 ? 7 : 3, (w - 2) * v / 100), h - 2, c);
}

/**
 * The table of a list page. cols: [{ x, label, align: 'left'|'right', size, bold, w, color }] (x: the left or right edge),
 * list: List, cell(row, colIndex, selected) -> text | { t, color, bold, size, tail: a mark
 * behind the right edge } | { bar: pct } | null.
 * o: { w, off(row) -> greyed, y, onRow(i): a tap on row i, hit }.
 */
function table(cv, cols, list, cell, o) {
    o = o || {};
    const T = L.table, x = o.x || T.x, w = o.w || T.w, y = o.y || T.y, rh = o.rowH || T.row, size = o.size || 30;
    cv.fillRect(x, y, w, T.head, C.head);
    cols.forEach((c) => text(cv, c.label, c.x, y + 28, 24, C.onDark, { align: c.align }));
    const y0 = y + T.head;
    for (let r = 0; r < list.rows && list.top + r < list.n; r++) {
        const i = list.top + r, ry = y0 + r * rh, sel = i === list.sel, off = !sel && o.off && o.off(i);
        cv.fillRect(x, ry, w, r === list.rows - 1 ? rh : rh - 2, sel ? C.teal : i % 2 ? C.page : C.zebra);
        const base = ry + rh / 2 + size * 0.36 - 1;
        cols.forEach((c, k) => {
            let v = cell(i, k, sel);
            if (v == null) return;
            if (typeof v !== 'object') v = { t: v };
            if (v.bar !== undefined) { level(cv, c.x, ry + (rh - 2 - 24) / 2, c.w || 183, 24, v.bar); return; }
            const s = v.size || c.size || size, bold = v.bold != null ? v.bold : c.bold;
            const col = sel ? C.onTeal : off ? C.off : v.color || c.color || C.text;
            text(cv, c.w ? cut(cv, v.t, s, c.w, { bold }) : v.t, c.x, base - (size - s) * 0.18, s, col, { align: c.align, bold });
            if (v.tail) text(cv, v.tail, c.x + 1, base - (size - s) * 0.18, s, col);
        });
        if (o.onRow && o.hit) o.hit(x, ry, w, rh - 2, () => o.onRow(i));
    }
    if (list.n > list.rows) scrollBar(cv, x + w + 5, y, 33, T.head + list.rows * rh, list, o.hit);
    return y0 + list.rows * rh;
}
/** The black scroll bar with its two arrow boxes. */
function scrollBar(cv, x, y, w, h, list, hit) {
    cv.fillRect(x, y, w, h, '#0C0C0C').fillRect(x + 2, y + 2, w - 4, h - 4, '#E6E6E6');
    const tri = (cy, d) => cv.fill([[x + w / 2 - 8, cy + 5 * d], [x + w / 2 + 8, cy + 5 * d], [x + w / 2, cy - 6 * d]], '#0C0C0C');
    tri(y + w / 2, 1); tri(y + h - w / 2, -1);
    const run = h - 2 * w, th = Math.max(48, run * list.rows / list.n), ty = y + w + (run - th) * (list.top / Math.max(1, list.n - list.rows));
    cv.fillRect(x + 2, ty, w - 4, th, '#0C0C0C');
    [-7, 0, 7].forEach((d) => cv.fillRect(x + 9, ty + th / 2 + d - 1, w - 18, 2, C.white));
    if (hit) { hit(x - 8, y, w + 16, h / 2, () => list.move(-list.rows)); hit(x - 8, y + h / 2, w + 16, h / 2, () => list.move(list.rows)); }
}

/** The detail panel on the right with its dark header; returns the baseline for a big number. */
function detail(cv, title, o) {
    const D = Object.assign({}, L.detail, o);
    cv.fillRect(D.x, D.y, D.w, D.h, '#C0C0C0').fillRect(D.x + 1, D.y + 1, D.w - 2, D.h - 2, C.page).fillRect(D.x, D.y, D.w, D.head, C.head);
    text(cv, cut(cv, title, 30, D.w - 50), D.x + 27, D.y + 34, 30, C.onDark);
    return D;
}
/** Big number with its unit beside it. */
function big(cv, x, base, value, unit, o) {
    o = o || {};
    const size = o.size || 88, w = text(cv, value, x, base, size, o.color || C.text, { font: 'num' });
    if (unit) text(cv, unit, x + w + 16, base, o.unitSize || 38, o.unitColor || C.tealDark, { bold: true });
    return w;
}
/** Numbered steps, white digit in a teal square; y = top of the first. */
function steps(cv, x, y, w, items, pitch) {
    items.forEach((s, i) => {
        const yy = y + i * (pitch || 45);
        cv.fillRect(x, yy, 33, 33, C.teal);
        text(cv, i + 1, x + 16.5, yy + 25, 24, C.white, { align: 'center', bold: true });
        text(cv, cut(cv, s, 24, w - 48), x + 48, yy + 25, 24);
    });
}
/** A push button; o: { primary, off, focus }. */
function button(cv, x, y, w, h, label, o) {
    o = o || {};
    if (o.focus) cv.fillRect(x - 5, y - 5, w + 10, h + 10, C.tealDark).fillRect(x - 2, y - 2, w + 4, h + 4, C.white);
    cv.fillRect(x, y, w, h, o.off ? '#D8D8D8' : o.danger ? C.red : o.primary ? C.teal : C.hint);
    const s = o.size || 30;
    text(cv, cut(cv, label, s, w - 16), x + w / 2, y + h / 2 + s * 0.36, s, o.off ? C.off : o.primary || o.danger ? C.white : C.text, { align: 'center' });
}
/** Trend: pts [[t, v]] over span ms ending now, teal line, light fill, thin grid; lo / hi given or from the data. */
function trend(cv, x, y, w, h, pts, span, o) {
    o = o || {};
    cv.fillRect(x, y, w, h, '#F6F7F7');
    for (let i = 0; i <= 4; i++) cv.fillRect(x, y + h * i / 4 - (i === 4 ? 1 : 0), w, 1, '#CDD2D1');
    for (let i = 0; i <= 6; i++) cv.fillRect(x + w * i / 6 - (i === 6 ? 1 : 0), y, 1, h, '#DDE1E0');
    const now = o.now || Date.now(), p = pts.filter((q) => now - q[0] <= span && isFinite(q[1]));
    if (p.length < 2) return null;
    let lo = o.lo != null ? o.lo : Infinity, hi = o.hi != null ? o.hi : -Infinity;
    p.forEach((q) => { if (o.lo == null) lo = Math.min(lo, q[1]); if (o.hi == null) hi = Math.max(hi, q[1]); });
    const room = Math.max((hi - lo) * 0.12, Math.abs(hi) * 0.01, 0.001);
    if (o.lo == null) lo -= room;
    if (o.hi == null) hi += room;
    const xy = p.map((q) => [x + w * (1 - (now - q[0]) / span), y + h - 2 - (h - 4) * Math.max(0, Math.min(1, (q[1] - lo) / (hi - lo)))]);
    cv.fillUnder(xy, y + h, C.teal + '40').polyline(xy, 3, C.tealDark);
    return { lo, hi };
}

/** Which rows of a list show, and the selected one. */
class List {
    constructor(rows) { this.rows = rows || L.table.rows; this.n = 0; this.sel = 0; this.top = 0; }
    size(n) { this.n = n; this.sel = Math.max(0, Math.min(n - 1, this.sel)); this._fit(); return this; }
    /** true when the selection moved */
    move(d) { const was = this.sel; this.sel = Math.max(0, Math.min(this.n - 1, this.sel + d)); this._fit(); return this.sel !== was; }
    select(i) { this.sel = Math.max(0, Math.min(this.n - 1, i)); this._fit(); }
    /** a finger drags the rows: the selection stays in sight */
    scroll(d) {
        this.top = Math.max(0, Math.min(Math.max(0, this.n - this.rows), this.top + d));
        this.sel = Math.max(this.top, Math.min(this.top + this.rows - 1, this.sel));
    }
    _fit() {
        if (this.sel < this.top) this.top = this.sel;
        if (this.sel >= this.top + this.rows) this.top = this.sel - this.rows + 1;
        this.top = Math.max(0, Math.min(Math.max(0, this.n - this.rows), this.top));
    }
    get counter() { return this.n ? (this.sel + 1) + ' / ' + this.n : ''; }
}

/* ---------- unit pictograms, s = height, drawn round cx, cy ---------- */
const ICONS = {
    engine(cv, x, y, s, c) {
        const u = s / 20;
        y += 1.75 * u;                 // (its middle, as the others')
        cv.fillRect(x - 6 * u, y - 5 * u, 11 * u, 11 * u, c).fillRect(x - 9 * u, y - 1 * u, 3 * u, 3 * u, c).fillRect(x - 11 * u, y - 4 * u, 2 * u, 9 * u, c)
            .fillRect(x - 2 * u, y - 8 * u, 2 * u, 3 * u, c).fillRect(x - 5 * u, y - 9.5 * u, 8 * u, 2 * u, c).fillRect(x + 5 * u, y - 2 * u, 3 * u, 6 * u, c).fillRect(x + 8 * u, y - 4 * u, 2.5 * u, 10 * u, c);
    },
    gear(cv, x, y, s, c, bg) {
        for (let i = 0; i < 8; i++) cv.arc(x, y, s * 0.3, s * 0.49, i * 45 - 11, i * 45 + 11, c);
        cv.arc(x, y, s * 0.17, s * 0.38, 0, 360, c);
    },
    brake(cv, x, y, s, c) { cv.arc(x, y, s * 0.36, s * 0.46, 0, 360, c); cv.arc(x, y, 0, s * 0.13, 0, 360, c); cv.arc(x, y, s * 0.22, s * 0.52, 35, 100, c); for (let i = 0; i < 8; i++) cv.circle(x + Math.sin(i * 0.785) * s * 0.25, y - Math.cos(i * 0.785) * s * 0.25, s * 0.03, c); },
    gauge(cv, x, y, s, c) { cv.arc(x, y, s * 0.38, s * 0.47, -130, 130, c); for (let i = -2; i <= 2; i++) { const a = i * 0.95; cv.line(x + Math.sin(a) * s * 0.28, y - Math.cos(a) * s * 0.28, x + Math.sin(a) * s * 0.36, y - Math.cos(a) * s * 0.36, s * 0.04, c); } cv.line(x, y, x + s * 0.2, y - s * 0.2, s * 0.07, c); cv.circle(x, y, s * 0.08, c); },
    chip(cv, x, y, s, c) { const r = s * 0.3; cv.strokeRoundRect(x - r, y - r, 2 * r, 2 * r, 4, s * 0.07, c); cv.fillRect(x - r * 0.45, y - r * 0.45, r * 0.9, r * 0.9, c); for (let i = -1; i <= 1; i++) { const d = i * r * 0.6; cv.line(x + d, y - r * 1.6, x + d, y - r, s * 0.05, c).line(x + d, y + r, x + d, y + r * 1.6, s * 0.05, c).line(x - r * 1.6, y + d, x - r, y + d, s * 0.05, c).line(x + r, y + d, x + r * 1.6, y + d, s * 0.05, c); } },
    battery(cv, x, y, s, c) { cv.strokeRoundRect(x - s * 0.44, y - s * 0.24, s * 0.88, s * 0.56, 4, s * 0.07, c); cv.fillRect(x - s * 0.3, y - s * 0.36, s * 0.16, s * 0.1, c).fillRect(x + s * 0.14, y - s * 0.36, s * 0.16, s * 0.1, c).fillRect(x - s * 0.3, y, s * 0.18, s * 0.06, c).fillRect(x + s * 0.12, y, s * 0.18, s * 0.06, c).fillRect(x + s * 0.18, y - s * 0.06, s * 0.06, s * 0.18, c); },
};
function icon(cv, name, x, y, s, c) { (ICONS[name] || ICONS.chip)(cv, x, y, s, c); }

module.exports = { text, width, cut, wrap, para, square, slant, frame, level, table, scrollBar, detail, big, steps, button, trend, List, icon, CJK };
