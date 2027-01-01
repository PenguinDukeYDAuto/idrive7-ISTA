'use strict';
/** The control unit pages: a main tab for engine, gearbox, brakes and cluster, one page for every other unit. Reads only. */
const { UnitPage } = require('./page_unit');
const { Gearbox } = require('./svc_gearbox');

const TABS = [['dme', 0x12], ['egs', 0x18], ['dsc', 0x29], ['kombi', 0x60]];

module.exports = {
    demo: require('./demo_unit'),
    services(app) { app.svc.gearbox = new Gearbox(app); },
    create(app) {
        const pages = [];
        TABS.forEach((t) => {
            const page = new UnitPage(app, t[1]);
            pages.push(page);
            app.shell.add(t[0], page, () => { const u = app.units.any(t[1]); return { label: u.abbr, state: u.state !== 'ok' && (app.units.busy || (t[0] === 'egs' && app.manual)) ? 'wait' : u.state }; });
        });
        const other = new UnitPage(app, 0x10);
        other.tabId = 'tree';
        pages.push(other);
        app.shell.add('unit', other, null);
        app.unitPage = { show(addr) { const t = TABS.find((x) => x[1] === addr); if (!t) other.setAddr(addr); app.shell.open(t ? t[0] : 'unit'); } };
        app.onLink.push(() => { app.svc.gearbox.forget(); pages.forEach((p) => p.forget()); });
        app.onUnits.push(() => pages.forEach((p) => p.refresh()));
    },
};
