'use strict';
/** The pages in the order of their tabs, the services they use, and the demo car's parts. */
const { tr } = require('./strings');
const { TreePage } = require('./page_tree');

/**
 * What a part brings: services(app) sets its app.svc.*, create(app) adds its pages, stop(app, hidden) ends all it does to the car
 * (hidden: the app is only not shown; what is meant to go on then, goes on),
 * demo = its share of the demo car. The order is the order of the tabs.
 */
const parts = [require('./part_unit'), require('./part_service'), require('./part_faults'), require('./part_eng')];

module.exports = {
    demo: parts.map((p) => p.demo).filter(Boolean).concat([require('./demo_base')]),
    create(app) {
        parts.forEach((p) => { if (p.services) p.services(app); });
        app.shell.add('tree', new TreePage(app), () => ({ label: tr('tab.tree') }));
        parts.forEach((p) => p.create(app));
    },
    /** Stop all, the app hidden or closed, service functions switched off: everything that acts on the car ends */
    stop(app, on, hidden) { if (on) parts.forEach((p) => { if (p.stop) { try { p.stop(app, hidden === true); } catch (e) { app.log.error('stop', e); } } }); },
};
