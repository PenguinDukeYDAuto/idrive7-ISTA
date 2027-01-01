'use strict';
/** Fault memory, Check Control messages and answer times: the service the other pages ask, and the pages. */
const { Faults } = require('./svc_faults');
const { FaultsPage, FaultPage, ClearPage } = require('./page_faults');
const { Plaus } = require('./svc_plaus');
const { tr } = require('./strings');

module.exports = {
    services(app) {
        const f = app.svc.faults = new Faults(app);
        app.svc.plaus = new Plaus(app);
        app.onLink.push(() => f.reset());
        app.onUnits.push(() => f.changed());
    },
    create(app) {
        const f = app.svc.faults;
        app.shell.add('faults', new FaultsPage(app), () => ({ label: tr('tab.faults'), state: f.lamp }));
        app.shell.add('fault', new FaultPage(app));
        app.shell.add('faultclear', new ClearPage(app));
    },
    stop(app) { app.svc.faults.stop(); app.svc.plaus.save(); },
    demo: require('./demo_faults'),
};
