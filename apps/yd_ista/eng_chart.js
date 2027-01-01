'use strict';
/**
 * The charts of the engineering pages. A trend is broken where nothing was read: no line is drawn over a gap, and it ends
 * where the readings end. Columns and trends of one quantity share the scale() so that they can stand side by side.
 */
const { C } = require('./theme');
const U = require('./ui');

const GAP_MS = 4000;
// one colour per cylinder, told apart on the light page; the column's key square is its trend's legend
const SERIES = ['#3F7068', '#2F66A3', '#8A4B9C', '#B06A12', '#5C8A1E', '#A03C57', '#5A6470', '#1E8E9A'];
const NICE = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/** the next round number up */
function niceUp(v) {
    const p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)), m = v / p;
    return NICE.find((q) => q >= m - 1e-9) * p;
}
/** a number without a minus on a zero */
const fixed = (n, d) => n.toFixed(d).replace(/^-(0(\.0*)?)$/, '$1');
const signed = (n, d) => { const s = fixed(n, d); return n > 0 && /[1-9]/.test(s) ? '+' + s : s; };
/** how many decimals the grid's numbers need */
function decimals(step) { let d = 0; while (d < 4 && Math.abs(step * Math.pow(10, d) - Math.round(step * Math.pow(10, d))) > 1e-6) d++; return d; }

/** all values around base: both ways as far as the largest, one way when none is on the other side; at least half. whole: counts */
function scale(values, base, half, whole) {
    let far = half, below = false, above = false;
    values.forEach((v) => { const q = v - base; if (Math.abs(q) * 1.1 > far) far = Math.abs(q) * 1.1; if (q < 0) below = true; if (q > 0) above = true; });
    const h = whole ? Math.ceil(far / 4) * 4 : niceUp(far);
    return { lo: below ? base - h : base, hi: above || !below ? base + h : base, base };
}
/** a scale round a group of values that need not include a base (pressures, temperatures) */
function span(values, least) {
    let lo = Infinity, hi = -Infinity;
    values.forEach((v) => { if (v < lo) lo = v; if (v > hi) hi = v; });
    if (lo > hi) return null;
    const step = niceUp(Math.max(least, (hi - lo) * 1.15) / 4);
    let a = Math.floor(lo / step) * step;
    const b = Math.max(a + 4 * step, Math.ceil(hi / step - 1e-9) * step);
    if (lo >= 0 && a < 0) a = 0;
    return { lo: a, hi: b, base: null };
}

/** the grid with its numbers left of x; s: scale() / span() */
function grid(cv, x, y, w, h, s, numbers) {
    const n = 4, step = (s.hi - s.lo) / n, d = decimals(step);
    cv.fillRect(x, y, w, h, '#F6F7F7');
    for (let i = 0; i <= n; i++) {
        const gy = y + h * i / n - (i === n ? 1 : 0), v = s.hi - step * i;
        cv.fillRect(x, gy, w, 1, '#CDD2D1');
        if (numbers) U.text(cv, fixed(v, d), x - 12, gy + 8, 22, C.dim, { align: 'right' });
    }
}
const place = (s, y, h) => (v) => y + h * (1 - (Math.max(s.lo, Math.min(s.hi, v)) - s.lo) / (s.hi - s.lo));

/**
 * series: [{ pts: [[t, v]], color, width, fill }], over ms ending now, on the grid of s.
 * o: { now: the word at its end, numbers: its own scale numbers, gap: ms without a reading that break the line }
 */
function lines(cv, x, y, w, h, series, s, ms, o) {
    grid(cv, x, y, w, h, s, o && o.numbers);
    for (let i = 1; i < 6; i++) cv.fillRect(x + w * i / 6, y, 1, h, '#DDE1E0');
    const now = Date.now(), at = place(s, y + 2, h - 4), gap = (o && o.gap) || GAP_MS;
    series.forEach((q) => {
        let run = [], last = 0;
        const end = () => { if (run.length > 1) { if (q.fill) cv.fillUnder(run, y + h, C.teal + '40'); cv.polyline(run, q.width || 3, q.color || C.tealDark); } run = []; };
        q.pts.forEach((p) => {
            if (now - p[0] > ms) return;
            if (run.length && p[0] - last > gap) end();
            last = p[0]; run.push([x + w * (1 - (now - p[0]) / ms), at(p[1])]);
        });
        end();
    });
    if (o && o.now) { U.text(cv, '-' + Math.round(ms / 1000) + ' s', x, y + h + 26, 22, C.dim); U.text(cv, o.now, x + w, y + h + 26, 22, C.dim, { align: 'right' }); }
}

/** cols: [{ n: value or null, ref, color, hot }]; mean: a thin line over all */
function columns(cv, x, y, w, h, cols, s, mean) {
    grid(cv, x, y, w, h, s, true);
    const at = place(s, y, h), y0 = at(s.base), pitch = w / cols.length, bw = Math.min(86, pitch * 0.56);
    cols.forEach((c, i) => {
        const cx = x + pitch * (i + 0.5);
        if (c.n == null) return;
        const v = at(c.n), high = Math.max(3, Math.abs(v - y0)), top = c.n >= s.base ? y0 - high : y0;
        cv.fillRect(cx - bw / 2, top, bw, high, c.hot ? C.amber : C.teal);
        if (c.ref != null) { const r = at(c.ref); cv.fillRect(cx - bw / 2 - 8, r - 2, bw + 16, 4, C.text); }
    });
    cv.fillRect(x, y0 - 1, w, 2, C.dim);
    if (mean != null && Math.abs(at(mean) - y0) >= 4) for (let k = 0; k * 18 < w; k++) cv.fillRect(x + k * 18, at(mean) - 1, Math.min(10, w - k * 18), 2, C.tealDark);
}

/** every cell of a battery as a thin column over [lo, hi] of its own readings; the lowest and the highest stand out */
function cells(cv, x, y, w, h, v, low, high) {
    const s = span(v, 0.02), at = place(s, y, h), pitch = w / v.length, bw = Math.max(2, pitch * 0.72);
    grid(cv, x, y, w, h, s, true);
    v.forEach((n, i) => { const q = at(n); cv.fillRect(x + pitch * i + (pitch - bw) / 2, q, bw, y + h - q, i === low || i === high ? C.amber : C.teal); });
}

/** the top of an axis that starts at 0 or another round number */
const niceSpan = (v) => { const step = niceUp(Math.max(1e-9, v) / 4); return Math.ceil(v / step - 1e-9) * step; };

module.exports = { niceSpan, SERIES, scale, span, lines, columns, cells, fixed, signed };
