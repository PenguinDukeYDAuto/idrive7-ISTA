'use strict';
/**
 * Values that no catalogue lists but belong on a unit's page: the cluster's mileage, fuel and range (from the car's bus),
 * the transfer case's state (a flag beside its torques) and the gearbox's oil level window. For ValuesView:
 *   extras(app, addr) -> { items: [{ id, group, name(), u, d, source, basis, get() -> { state, n, u, text, t } }], start(), stop(), tick(now), note() } or null
 */
const { tr } = require('./strings');
const { KOMBI } = require('./demo_unit');

const KOMBI_IF = 'de.bmw.infotainment.KombiIF', POLL_MS = 10000, RETRY_MS = 10000;
const TORQUE = '19:Front axle torque';

/** what the cluster says by itself. Received only while its page is shown: in the background this interface disturbs other apps. */
function cluster(app) {
    let last = null, end = null, since = 0;
    const take = (v) => { if (v) last = { v, t: Date.now() }; };
    const row = (id, key, none, u, field) => ({
        id: 'x:' + id, group: 'x.cluster', name: () => tr('u.x.' + key), u, d: 0, source: 'KombiIF ' + field, basis: 'u.b.bus',
        get() {
            if (app.demo()) return { state: 'ok', n: KOMBI[field], u, t: Date.now() };
            // sent on request and on change: nothing by the second round means that this car does not send it
            if (!last) return { state: Date.now() - since < 2 * POLL_MS ? 'unread' : 'silent' };
            const n = Number(last.v[field]);
            return last.v[field] == null || !isFinite(n) || n < 0 || n >= none ? { state: 'bad' } : { state: 'ok', n, u, t: last.t };
        },
    });
    return {
        stale: 3 * POLL_MS,
        items: [row('km', 'mileage', 16777215, 'km', 'mileageKilometre'), row('fuel', 'fuel', 255, 'l', 'fluidLevelFuelTank'), row('range', 'range', 4095, 'km', 'range')],
        start() { last = null; since = Date.now(); if (!app.demo()) end = app.car.hold(KOMBI_IF, { statusRangeTankStatus: take }, POLL_MS); },
        stop() { if (end) end(); end = null; last = null; },
        note: () => tr('u.x.cluster.note'),
    };
}

/** 22 DB32: the qualifier behind the requested torque says whether all-wheel drive is on (0x20, 0x21) or off (both top bits) */
function transferCase(app) {
    return {
        items: [{
            id: 'x:awd', group: 'xDrive', name: () => tr('u.x.awd'), u: '', source: 'DB32', proven: true,
            get() {
                const v = app.values.get(TORQUE), unit = app.values.units[0x19], r = unit && unit.res.DB32, q = r && r.vals && r.vals[3] && r.vals[3].raw;
                if (v.state !== 'ok' && v.state !== 'bad') return { state: v.state, nrc: v.nrc };
                if (typeof q !== 'number') return { state: 'bad' };
                const on = q === 0x20 || q === 0x21, off = (q & 0xC0) === 0xC0;
                return { state: 'ok', text: on ? tr('u.x.awd.on') : off ? tr('u.x.awd.off') : tr('u.st.unknown') + ' 0x' + q.toString(16).toUpperCase(), t: r.t };
            },
        }],
        note: () => (app.shell.page && app.shell.page.addr === 0x29 ? tr('u.x.awd.note') : ''),
    };
}

/** the gearbox's own window for the oil level check, read once: it does not change */
function oilWindow(app) {
    const G = app.svc.gearbox, DIDS = ['DB03', 'DB04', '6090'];
    let tried = 0;
    const row = (id, key, did, i, u) => ({
        id: 'x:' + id, group: 'x.window', name: () => tr('u.x.' + key), u, d: 0, source: did + (i ? '/' + i : ''), basis: 'u.b.window', once: true,
        get() { const r = G.get(did); return r.state === 'ok' ? { state: 'ok', n: r.values[i], u, t: r.at } : { state: r.state === 'raw' ? 'absent' : r.state === 'error' ? r.why || 'silent' : r.state, nrc: r.nrc }; },
    });
    return {
        items: [row('tmin', 'tmin', 'DB03', 0, '°C'), row('tmax', 'tmax', 'DB03', 1, '°C'), row('rmin', 'rmin', 'DB04', 0, 'rpm'), row('rmax', 'rmax', 'DB04', 1, 'rpm'), row('adapts', 'adapts', '6090', 0, '')],
        start() { tried = Date.now(); G.load(DIDS); },
        /** silent or asleep at first: asked again now and then (a refusal stands) */
        tick(now) {
            if (G.progress || now - tried < RETRY_MS || !app.link || !app.link.available || app.link.parked) return;
            tried = now;
            const again = DIDS.filter((d) => { const r = G.get(d); return r.state === 'unread' || (r.state === 'error' && r.why !== 'refused' && r.why !== 'length'); });
            if (again.length) G.load(again);
        },
        stop() { G.halt(); },
        note: () => '',
    };
}

/** what is left of the brake pads, in per cent: the first thing on the brake unit's page */
function padsLeft(app) {
    const P = app.svc.pads;
    const row = (id, key, rear) => ({
        id: 'x:' + id, group: 'Brake pads', first: true, name: () => tr('u.x.' + key), u: '%', d: 0, get: () => P.get(rear),
        get source() { return P.get(rear).est ? 'D272' : '1001'; }, get basis() { return P.get(rear).est ? 'u.b.est' : 'u.b.table'; },
    });
    return { stale: 150000, items: [row('padF', 'padF', false), row('padR', 'padR', true)], start() { P.enter(); }, stop() { P.leave(); }, note: () => '' };
}

function extras(app, addr) {
    if (addr === 0x29 && app.svc.pads.known) return padsLeft(app);
    if (addr === 0x60) return cluster(app);
    if (addr === 0x19) return transferCase(app);
    if (addr === 0x18 && app.svc.gearbox.variant) return oilWindow(app);
    return null;
}
module.exports = { extras, KOMBI_IF };
