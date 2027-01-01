'use strict';
/** The value tables made from the control units' descriptions, one file per subject, joined: read only, none was read on a car yet. */
const parts = [require('./values_battery'), require('./values_startstop'), require('./values_chassis'), require('./values_body')];
const join = (key) => Object.assign.apply(null, [{}].concat(parts.map((p) => p[key])));
module.exports = { parts, units: parts.reduce((a, p) => a.concat(p.units), []), names: join('names'), groupNames: join('groupNames'), words: join('words'), demo: join('demo') };
