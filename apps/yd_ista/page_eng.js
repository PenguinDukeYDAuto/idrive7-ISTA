'use strict';
/** The engineering page: a view per sub tab, which reads only while it is shown. */
const { Page } = require('./page');
const { CylinderView } = require('./eng_cyl');
const { MixtureView } = require('./eng_mix');
const { LogView } = require('./eng_log');
const { HvView } = require('./eng_hvview');
const { RoadView } = require('./page_road');
const { SettingsView } = require('./page_settings');

const TICK_MS = 200;

class EngPage extends Page {
    constructor(app, eng) {
        super(app);
        this.eng = eng;
        this.hv = new HvView(app, eng);
        this.views = [new CylinderView(app, eng), new MixtureView(app, eng), new RoadView(app), new LogView(app, eng), this.hv, new SettingsView(app)];
        this.cur = null;
    }
    /** the high voltage / 48 V tab only on a car that has such a unit */
    get _shown() { const h = this.hv.here; return this.views.filter((v) => v !== this.hv || h.hv || h.v48); }
    subs() { return this._shown.map((v) => ({ id: v.id, label: v.label() })); }
    view(sub) { return this.views.find((v) => v.id === sub) || this.views[0]; }
    list(sub) { const v = this.view(sub); return this.at(v.id).size(v.count); }
    hints(sub) { return this.view(sub).hints(this.list(sub).sel); }
    press(sub, i) { this.view(sub).press(i); }
    draw(cv, sub, hit) { this.view(sub).draw(cv, hit, this.list(sub), (i) => this.tap(sub, i)); }

    enter(sub) {
        if (this.app.link) this.app.link.wake();             // a unit that was silent a while ago is asked again at once
        this.cur = this.view(sub);
        this.cur.enter();
        this.timer = setInterval(() => { try { this._tick(); } catch (e) { this.app.log.error('engineering', e); } }, TICK_MS);
    }
    /** the shell goes to the first tab by itself when the one shown is gone (another car without a high-voltage unit) */
    _tick() {
        const sub = this.app.shell.sub;
        if (this.view(sub) === this.cur) { this.cur.tick(); return; }
        this.leave(); this.enter(sub);
    }
    leave() {
        clearInterval(this.timer);
        if (this.cur) this.cur.leave();
        this.cur = null;
        this.eng.unwatch();
    }
}
module.exports = { EngPage };
