'use strict';
/**
 * What the car says many times a second while it drives, only while a page wants it: engine speed, speed, forward g, oil and
 * coolant, outside temperature. The demo car drives the kit's made-up drive.
 *
 *   const f = new DriveFeed(app); f.start((name, value, t) => ...);  f.stop();   f.d = the last of each
 *   a value the car says it does not have comes as null
 *   name: 'rpm' | 'speed' (km/h) | 'gLong' (g, + = faster) | 'oil' | 'coolant' | 'outside' (deg C);  t: ms that never jump
 */
const Sim = require('./kit/sim');
const { steady } = require('./steady');

const CDS = 'de.bmw.infotainment.vehicle.CDS', CDS2 = 'de.bmw.infotainment.vehicle.CDS2', SPEED = 'de.bmw.infotainment.vehicle.Vehicle2', AIR = 'de.bmw.infrastructure.EnvironmentalInformation';
const G0 = 9.80665, DEMO_MS = 50;
const sc = (raw, f, o, none) => (typeof raw === 'number' && raw !== none ? raw * f + o : null);

class DriveFeed {
    constructor(app) { this.app = app; this.stops = []; this.timer = null; this.d = {}; this.on = false; }
    start(fn) {
        this.stop();
        this.on = true; this.d = {}; this.demo = this.app.demo();
        const put = (k, v) => { if (!this.on || v === undefined) return; this.d[k] = v; fn(k, v, steady()); };
        if (this.demo) { this._drive(put); return; }
        const car = this.app.car;
        this.stops = [
            car.hold(CDS, {
                statusEngineSpeed2: (x) => put('rpm', sc(x && x.actualValueRPMEngineCrankshaft, 0.25, 0, 65535)),
                statusEngineTemperature: (x) => { put('oil', sc(x && x.temperatureEngineOilDrive, 1, -48, 255)); put('coolant', sc(x && x.temperatureEngineDrive, 1, -48, 255)); },
            }),
            car.hold(CDS2, { statusLongitudinalAccelerationMassCenter: (x) => { const a = sc(x && x.longitudinalAccelerationCentreOfGravity, 0.002, -65, 65535); put('gLong', a === null ? null : a / G0); } }),
            car.hold(AIR, { ExteriorTemperature: (x) => put('outside', sc(x && x.temperatureExterior, 0.5, -40, 255)) }),
            car.hold(SPEED, { statusCarSpeed2: (x) => put('speed', sc(x && x.speedVehicleCentreOfGravity, 0.015625, 0, 65535)) }),
        ];
    }
    _drive(put) {
        const sim = new Sim();
        let n = 0;
        sim.oil = 84; sim.coolant = 88;
        this.timer = setInterval(() => {
            const s = sim.sample();
            put('rpm', s.rpm); put('gLong', s.gLong); put('speed', s.speed);
            if (!(n++ % 20)) { put('oil', s.oil); put('coolant', s.coolant); put('outside', 18); }
        }, DEMO_MS);
    }
    stop() { this.on = false; clearInterval(this.timer); this.timer = null; this.stops.forEach((s) => s()); this.stops = []; }
}
module.exports = { DriveFeed, steady };
