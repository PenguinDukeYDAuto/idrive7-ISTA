'use strict';
/** Milliseconds that never jump, whatever is done to the head unit's clock. */
exports.steady = () => { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; };
