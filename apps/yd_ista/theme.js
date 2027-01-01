'use strict';
/** The ISTA look: colours and the fixed parts of the 1920 x 720 page (measured on a reference recording). */
const C = {
    title: '#BFBFBF', page: '#EBEBEB', bar: '#111011', blue: '#1E315C', line: '#7E9995',
    teal: '#6A9792', tealDark: '#3F7068', head: '#686868', zebra: '#D3D3D3', hint: '#BFBFBF', panel: '#F2F2F2', foot: '#C9CCD3',
    text: '#0A0A0A', dim: '#5D5D5D', off: '#8F8F8F', onDark: '#EDEDED', onTeal: '#F4FFFF', white: '#FFFFFF',
    green: '#139916', greenText: '#1E7A1E', boxGreen: '#35A207', amber: '#B7950D', amberText: '#9A7200', red: '#9A1F33', grey: '#A0A3A6',
    flexray: '#B0509A', ptcan: '#D9B23C', most: '#5FAE35', kcan: '#A0A3A6', eth: '#4A7FB5',
};
const L = {
    W: 1920, H: 720,
    title: { h: 66 }, tabs: { y: 69, h: 62 }, sub: { y: 138, h: 45, x: 12, pitch: 321, w: 315 },
    // the framed content; a page without sub tabs starts at top0
    frame: { x: 12, y: 183, w: 1896, h: 459, top0: 141 },
    hint: { y: 660, h: 48 },
    // the table on the left and the detail panel on the right
    table: { x: 21, y: 192, w: 1179, head: 39, row: 57, rows: 7, bar: 1205 },
    detail: { x: 1263, y: 192, w: 636, h: 438, head: 47, text: 1290 },
    dialog: { x: 495, y: 188, w: 930, h: 448 },
};
module.exports = { C, L };
