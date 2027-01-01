'use strict';
/**
 * Demo car: service records of the cluster, engine and brake units, the reset, the exhaust flap, xDrive off, the body controller's
 * lamps and the 12 V battery. What was reset stays reset; the flap goes back by itself after 20 s.
 */
const DME = 0x12, KOMBI = 0x60, DSC = 0x29, BDC = 0x40;
const NONE = 0x8000;
const be = (n) => { const v = Math.round(n) & 0xFFFF; return [v >> 8, v & 255]; };
const month = (from, months) => { const d = new Date(from.getFullYear(), from.getMonth() + months, 1); return [d.getMonth() + 1, d.getFullYear() - 2000]; };
const wave = (s, lo, hi) => lo + (hi - lo) * (0.5 + 0.5 * Math.sin(Date.now() / 1000 * 6.283 / s));

/** the state of this demo car, made when it is first asked; now: the service list's car */
let now = null;
function state(car) {
    if (!car.state.service) {
        const d = new Date();
        car.state.service = {
            // id, km / 10 left, avail, count, km interval / 1000, months from now, months interval, the car's list says it
            items: [
                { unit: DME, id: 0x01, left: 447, avail: 48, count: 4, km: 26, due: month(d, 10), months: 24, colour: 'GREEN', name: '发动机机油' },
                { unit: DSC, id: 0x02, left: 1791, avail: 32, count: 1, km: 0, due: [0, 0], months: 0, colour: 'GREEN', name: '前制动器' },
                { unit: DSC, id: 0x06, left: 640, avail: 13, count: 1, km: 0, due: [0, 0], months: 0, colour: 'YELLOW', name: '后制动器' },
                { unit: KOMBI, id: 0x03, left: NONE, avail: 6, count: 2, km: 0, due: month(d, 1), months: 24, colour: 'YELLOW', name: '制动液' },
                { unit: KOMBI, id: 0x64, left: 2380, avail: 84, count: 2, km: 60, due: month(d, 20), months: 24, colour: 'GREEN', name: '车辆检查' },
                { unit: DME, id: 0x07, left: 21680, avail: 0xFD, count: 1, km: 0xBD, due: [0, 0], months: 0 },
            ],
            flap: null,
        };
    }
    return (now = car.state.service);
}
const record = (i) => [i.id].concat(be(i.left), [1, i.count, i.avail, i.km, i.due[0], i.due[1], i.months, 0, 0]);
/** the reset by the unit that keeps the item: 100 %, one service more, the next date worked out by itself */
function reset(s, unit, data) {
    const i = s.items.find((x) => x.unit === unit && x.id === data[3]), rest = [0x64, 0x1F, 0x80, 0x00, 0x0F, 0xFF, 0x0F, 0x3F, 0xFF, 0x00];
    if (!i || data[2] !== 1 || data.length !== 14 || !rest.every((b, k) => data[4 + k] === b)) return [0x7F, 0x2E, 0x31];
    i.avail = 100; i.count = (i.count + 1) & 31; if (i.months) i.due = month(new Date(), i.months); i.colour = 'GREEN';
    if (i.left !== NONE) i.left = (i.km || 35) * 100;
    return [0x6E, 0x10, 0x01];
}
/** the car standing with the ignition on and the engine off: the battery feeds it */
const volts = () => wave(37, 12.41, 12.47), amps = () => wave(23, -14.5, -11);

/** the mirrors: both tests run out by themselves */
function mirrors(car, sid, data, id, ok) {
    const s = car.state, left = (k) => !!s[k] && Date.now() < s[k];
    if (sid === 0x22) {
        if (id === 0xE450) return ok([1, 1, 1, 1, 1, 0xFD, 0xFD, 0xFD]);
        if (id === 0xD330) return ok([1]);
        if (id === 0xD321) return ok([0, 0]);
        if (id === 0xD32D) return ok(left('mirHeat') ? [0, 1, 0, 100] : [0, 0, 0, 0]);
        if (id === 0xD32F) return ok([left('mirDim') ? 100 : 0]);
    }
    if (sid === 0x2E && id === 0xD32D) { s.mirHeat = data[3] ? Date.now() + ((data[4] << 8) | data[5]) * 1000 : 0; return [0x6E, 0xD3, 0x2D]; }
    if (sid === 0x2E && id === 0xD32F) { s.mirDim = Date.now() + data[2] * 1000; return [0x6E, 0xD3, 0x2F]; }
    return null;
}

/** the ambient lights of a G20 on their two LIN buses, one with a broken wire; the headlights (FLM02), channel 6 dark on the left */
const LIN = [[0x0F, 0x0E, 0x0C, 0x12, 0x22, 0x10, 0x04], [0x15, 0x17, 0x13, 0x01, 0x03, 0x08, 0x07, 0x05, 0x0B, 0x21, 0x09, 0x02]];
const LIT = { 1: [540, 62], 2: [540, 62], 3: [610, 70], 5: [300, 30], 6: [700, 0], 7: [700, 0], 9: [450, 0], 10: [200, 100], 11: [200, 100] };
function lights(car, addr, sid, data, id, ok) {
    if (addr === BDC && sid === 0x22 && (id === 0xDA5F || id === 0xE3D1)) {
        const list = LIN[id === 0xDA5F ? 0 : 1], out = [];
        for (let i = 0; i < 26; i++) out.push.apply(out, i < list.length ? [list[i], 254, 60, 120, 100, 0, 0, 0, list[i] === 0x04 ? 1 : 0, 0] : [0xFF, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        return ok(out);
    }
    if (addr === BDC && sid === 0x2E && (id === 0xDA5E || id === 0xE3D1)) return [0x6E, data[0], data[1]];
    if (addr !== 0x43 && addr !== 0x44) return null;
    const s = car.state['head' + addr] || (car.state['head' + addr] = {});
    if (sid === 0x22 && id === 0xD6DB) {
        const out = [];
        for (let c = 1; c <= 15; c++) { const f = LIT[c], o = s[c] && Date.now() < s[c].until ? s[c].pwm : f ? f[1] : 0, ma = f && o && !(addr === 0x43 && c === 6) ? f[0] : 0; out.push(o, ma >> 8, ma & 255, ma ? 12 : 0, 0); }
        return ok(out);
    }
    if (sid === 0x31 && data[0] === 0x01 && data[1] === 0xA5 && data[2] === 0x4B) { s[data[3]] = { pwm: data[4], until: Date.now() + data[5] * 1000 }; return [0x71, 0x01, 0xA5, 0x4B]; }
    return null;
}

module.exports = {
    /** the head unit's service list, as the cluster sends it */
    list() {
        const word = (i) => (i.left === NONE ? '' : (i.left * 10).toString().replace(/(\d)(\d{3})$/, '$1 $2') + ' km');
        return now ? now.items.filter((i) => i.name).map((i) => ({ cBSDataServiceListEntry: { cBSIdentifier: i.id, cBSColor: i.colour, cBSServcieName: i.name, cBSServiceWay: word(i), cBSServiceDate: i.due[0] ? (i.due[0] < 10 ? '0' : '') + i.due[0] + '/20' + i.due[1] : '' } })) : [];
    },
    reply(car, addr, sid, data) {
        const id = (data[0] << 8) | data[1], ok = (d) => [0x62, data[0], data[1]].concat(d);
        if (sid === 0x22 && id === 0x1001 && (addr === KOMBI || addr === DME || addr === DSC)) return ok(state(car).items.filter((i) => i.unit === addr || (addr === KOMBI && i.id === 0x01)).reduce((a, i) => a.concat(record(i)), []));
        if (sid === 0x22 && id === 0x1002 && addr === KOMBI) return ok([0x01, 1, 0, 0x03, 0, 0, 0x64, 0, 0]);
        if (sid === 0x22 && id === 0x1002 && addr === DME) return ok([0x01, 0, 0, 0x07, 6, 0]);
        if (sid === 0x22 && id === 0x1002 && addr === DSC) return ok([0x02, 0, 0, 0x06, 0, 0]);
        if (sid === 0x2E && id === 0x1001 && (addr === KOMBI || addr === DME || addr === DSC)) return reset(state(car), addr, data);
        const glass = addr === BDC && mirrors(car, sid, data, id, ok);
        if (glass) return glass;
        // all-wheel drive off, as the brake unit takes it
        if (addr === DSC && id === 0xDBE1) { if (sid === 0x22) return ok([car.state.rwd ? 0 : 1]); if (sid === 0x2E) { car.state.rwd = data[2] === 0; return [0x6E, 0xDB, 0xE1]; } }
        if (addr === BDC && id === 0xD542) {
            if (sid === 0x22) return ok(new Array(19).fill(0));
            // no front fog lamps on this one
            if (sid === 0x2E) return data[3] === 0x08 ? [0x7F, 0x2E, 0x31] : [0x6E, 0xD5, 0x42];
        }
        const lamps = lights(car, addr, sid, data, id, ok);
        if (lamps) return lamps;
        if (addr !== DME) return undefined;
        const s = state(car);
        if (s.flap && Date.now() > s.flap.until) s.flap = null;
        if (sid === 0x2F && id === 0x60FD) {
            s.flap = data[2] === 0x03 ? { pct: (data[3] << 8) | data[4], until: Date.now() + 20000 } : null;
            return [0x6F, 0x60, 0xFD, data[2]].concat(data.slice(3));
        }
        // the warning lamp: lit by itself with the engine off, or as it is told
        if (sid === 0x2F && id === 0x60D4) { car.state.mil = data[2] === 0x03 ? data[4] : null; return [0x6F, 0x60, 0xD4, data[2]].concat(data.slice(3)); }
        if (sid === 0x22 && id === 0x62D4) return ok([0, car.state.mil || 0]);
        if (sid === 0x22 && id === 0x64D4) return ok([car.state.mil == null ? 1 : car.state.mil]);
        if (sid === 0x01 && data[0] === 0x42) return [0x41, 0x42].concat(be(volts() * 1000));
        if (sid !== 0x22) return undefined;
        switch (id) {
            case 0x62FD: return ok(be(s.flap ? s.flap.pct : 9000));
            case 0x64FD: return ok(be(s.flap ? s.flap.pct : 9000));
            case 0xF442: case 0x5853: return ok(be(volts() * 1000));
            case 0x5852: return ok(be((amps() + 200) / 0.02));
            case 0x5854: return ok([Math.round((19 + 48) / 0.75)]);
            case 0x4604: return ok([0, 0]);
            case 0x56F0: return ok([78]);
            case 0x59AA: return ok([92]);
            case 0x40A9: return ok([90, 1, 90, 1, 88, 211, 1, 216, 0]);
            case 0x40AD: return ok([78, 0, 77, 0, 79, 0, 80, 0, 77, 0, 75, 0].concat(be(20), be(60), be(140), be(380), be(300), be(100)));
            default: return undefined;
        }
    },
};
