'use strict';
/**
 * The report for the customer's phone: the faults, Check Control, battery, engine and service items as plain text, cut into
 * QR codes that any phone camera reads. Nothing is sent anywhere, and nothing in it names the car: a VIN is never put in, and
 * taken out should a text of the car contain one.
 *
 *   codes(lines, vin) -> { size, pages: [{ text, qr }] }     qr: kit/qr.js' code. A heading (== x ==) stays with its first line
 */
const Q = require('./kit/qr');
const { tr } = require('./strings');

const HEAD = 'ISTA', HEADING = /^== /;
// the version of the codes (the size of their modules) and how many of them a person may be asked to scan
const SIZES = [{ size: 'large', version: 15, most: 2 }, { size: 'medium', version: 20, most: 4 }, { size: 'small', version: 30, most: 7 }];
/** a line without the car's own number, however it is written, and without control characters */
function clean(s, vin) {
    let t = String(s).replace(/[\x00-\x1f\x7f]/g, ' ');
    if (vin) t = t.replace(new RegExp(vin.split('').join('[\\s_.-]*'), 'gi'), '-');
    return t.replace(/(^|[^A-Za-z0-9])(?=[A-Za-z0-9]*[0-9])(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{17}(?![A-Za-z0-9])/g, '$1-').replace(/\s+$/, '');
}
const bytes = (a) => a.reduce((n, l) => n + Buffer.byteLength(l) + 1, 0);

/** whole lines in codes of room bytes: [[line]] */
function cut(lines, room) {
    const fit = (l) => { let s = Array.from(l); while (Buffer.byteLength(s.join('')) > room - 1) s = s.slice(0, -1); return s.join(''); }, out = [[]];
    for (let i = 0; i < lines.length; i++) {
        const l = fit(lines[i]), page = out[out.length - 1], need = HEADING.test(l) && i + 1 < lines.length ? [l, fit(lines[i + 1])] : [l];
        if (page.length && bytes(page) + bytes(need) > room) { if (l === '') continue; out.push([l]); } else page.push(l);
    }
    return out;
}
function codes(lines, vin) {
    const all = lines.map((l) => clean(l, vin)), room = (z) => Q.capacity(z.version, 'L') - HEAD.length - 6;
    for (const z of SIZES) { const p = cut(all, room(z)); if (p.length <= z.most) return make(p, z); }
    // more than all codes hold: the end is left out, and it says so
    const z = SIZES[SIZES.length - 1];
    for (let n = all.length - 1; ; n--) { const p = cut(all.slice(0, n).concat([tr('rp.cut', all.length - n)]), room(z)); if (p.length <= z.most) return make(p, z); }
}
function make(p, z) { return { size: z.size, pages: p.map((text, i) => ({ text, qr: Q.encode(Buffer.from(HEAD + ' ' + (i + 1) + '/' + p.length + '\n' + text.join('\n'), 'utf8'), { version: z.version, ecl: 'L' }) })) }; }
module.exports = { codes, clean };
