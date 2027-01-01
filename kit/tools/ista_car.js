'use strict';
/**
 * A stand-in car for the tests of apps/yd_ista that is no demo: its units answer as the demo car's do, its SOME/IP state is
 * what the test says (unknown until then), and every request is logged. Set c.modules = { DemoCar, parts } after start().
 */
const COND = 'de.bmw.infrastructure.VehicleCondition', CDS = 'de.bmw.infotainment.vehicle.CDS', V2 = 'de.bmw.infotainment.vehicle.Vehicle2', INFO = 'de.bmw.infrastructure.VehicleInformation', KOMBI = 'de.bmw.infotainment.KombiInterface_2';
const text = (a) => a.map((b) => (b + 256).toString(16).slice(1)).join(' ').toUpperCase();

/** a car that is no demo: its state is what the test says, unknown until then */
function standIn() {
    const c = { log: [], watch: {}, state: {}, hook: null, car: null, shut: [] };
    c.signals = {
        hasNative: () => false, holdPolls() {}, proxy: () => Promise.resolve({}), onAvailable: (p, fn) => { fn(true); return Promise.resolve(); },
        watch(iface, v, handlers) { const e = { iface, handlers }; (c.watch[iface] = c.watch[iface] || []).push(e); Object.keys(handlers).forEach((k) => { if (c.state[iface + '.' + k] !== undefined) handlers[k](c.state[iface + '.' + k]); }); return Promise.resolve({ iface, available: true, proxy: {}, shutdown() { c.shut.push(iface); c.watch[iface] = c.watch[iface].filter((x) => x !== e); return Promise.resolve(); } }); },
        on(p, name, fn) { c.frame = fn; return Promise.resolve(); },
        call(p, m, q) {
            const { DemoCar } = c.modules, car = c.car || (c.car = new DemoCar(c.modules.parts));
            const to = q.targetAddress === 0xDF ? Array.from(car.units.keys()) : [q.targetAddress], data = Array.from(q.udsData);
            c.log.push({ addr: q.targetAddress, sid: q.serviceID, s: text([q.serviceID].concat(data)), t: Date.now() });
            if (!(c.verdict && c.verdict(q.targetAddress, q.serviceID, data))) to.forEach((a) => setTimeout(() => {
                const own = c.hook && c.hook(a, q.serviceID, data), u = own !== undefined && own !== false && c.hook ? own : car.reply(a, q.serviceID, data);
                if (u) c.frame({ errorCode: 'NO_ERROR', udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, a, 0, 0].concat(u)) });
            }, 4));
            return Promise.resolve((c.verdict && c.verdict(q.targetAddress, q.serviceID, data)) || 'NO_ERROR');
        },
    };
    c.say = (iface, k, v) => { c.state[iface + '.' + k] = v; (c.watch[iface] || []).forEach((e) => { if (e.handlers[k]) e.handlers[k](v); }); };
    /** condition (7 = ignition on), speed km/h, rpm, stage; null = the car says it does not know */
    c.set = (o) => {
        if ('cond' in o) c.say(COND, 'VehicleCondition', { statusConditionVehicle: o.cond == null ? 15 : o.cond });
        if ('speed' in o) c.say(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: o.speed == null ? 65535 : o.speed * 64 });
        if ('rpm' in o) c.say(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: o.rpm == null ? 65535 : o.rpm * 4 });
        if ('stage' in o) c.say(INFO, 'statusGearboxDrive', { statusActualStageDrive: { P: 1, R: 2, N: 3, D: 4 }[o.stage] });
    };
    /** everything it said, once more: speed and rpm are too old after some seconds */
    c.repeat = () => Object.keys(c.state).forEach((q) => { const i = q.lastIndexOf('.'); c.say(q.slice(0, i), q.slice(i + 1), c.state[q]); });
    c.good = () => c.set({ cond: 7, speed: 0, rpm: 0, stage: 'P' });
    /** everything sent that is not a read */
    c.writes = () => c.log.filter((x) => [0x22, 0x01, 0x06, 0x09, 0x19].indexOf(x.sid) < 0).map((x) => (x.addr + 256).toString(16).slice(1) + ': ' + x.s);
    c.clear = () => { c.log.length = 0; };
    return c;
}
module.exports = { standIn };
