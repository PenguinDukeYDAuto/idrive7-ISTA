'use strict';
/**
 * The control units: who answers on the diagnostic link, their type and name. The type (BMW's variant name) comes from
 * the index each unit gives for 22 F1 50; the same address can be another unit on another model, so the type names it first.
 */
const { pick } = require('./strings');
const { steady } = require('./steady');

// type prefix -> [short name, [zh, en], icon]
const BY_TYPE = [
    [/^(E?DME|MS[DV]|MEVD|[NS]\d\d)/, 'DME', ['发动机控制单元', 'Engine control unit'], 'engine'], [/^(D\d|DDE)/, 'DDE', ['柴油发动机控制单元', 'Diesel engine unit'], 'engine'],
    [/^(GKE|GS(?!D)|EGS|DKG|GCEB)/, 'EGS', ['变速箱控制单元', 'Transmission unit'], 'gear'], [/^DSC/, 'DSC', ['动态稳定控制', 'Stability control'], 'brake'], [/^IB_/, 'DSCi', ['集成制动系统', 'Integrated brakes'], 'brake'],
    [/^KOMB/, 'KOMBI', ['组合仪表', 'Instrument cluster'], 'gauge'], [/^LMV/, 'VTG', ['分动箱', 'Transfer case'], 'gear'], [/^(EHC|CHC)/, 'EHC', ['空气悬架', 'Air suspension'], 'chip'],
    [/^SME|^HVS/, 'SME', ['高压电池', 'High-voltage battery'], 'battery'], [/^(BAT48|BATT48|SC48)/, 'BATT48', ['48 V 电池', '48 V battery'], 'battery'], [/^PCU48/, 'PCU', ['48 V 电压转换器', '48 V converter'], 'battery'],
    [/^EME/, 'EME', ['电机控制单元', 'Electric machine electronics'], 'chip'], [/^IH[KX]/, 'IHKA', ['空调控制单元', 'Climate control'], 'chip'], [/^(MGU|HU_|CHAMP|CIC|ENTRY|NBT|ENAV|RAD|BIS)/, 'HU', ['主机', 'Head unit'], 'chip'],
    [/^HUD/, 'HUD', ['平视显示系统', 'Head-up display'], 'chip'], [/^(GSD|GHAS)/, 'GSD', ['后桥差速锁', 'Rear differential lock'], 'gear'], [/^EMF/, 'EMF', ['电子驻车制动器', 'Electric parking brake'], 'brake'],
    [/^RDC/, 'RDC', ['轮胎压力监控', 'Tyre pressure control'], 'chip'], [/^CCU/, 'CCU', ['组合充电单元', 'Combined charging unit'], 'battery'], [/^FAS/, 'FAS', ['驾驶员座椅控制模块', 'Driver seat module'], 'chip'], [/^BFS/, 'BFS', ['前排乘客座椅控制模块', 'Front passenger seat module'], 'chip'],
    [/^SZL/, 'SZL', ['转向柱开关中心', 'Steering column switches'], 'chip'], [/^(SRR|HC2)/, 'SRR', ['侧面雷达', 'Corner radar'], 'chip'],
];
// other types that do the work the address stands for; any other one is not called by the name of the address
const SAME = /^(TRSVC|UCAP|RVC|BCP|SLE|LEZ|MRR|PMA|ICMV|CAS|FEM|LHM|FLM|ADCAM|GW_|CECALL|TCB|TPL|WAVE|VDC|CVC|RAM)/;
// address -> the same, for a unit whose type is not known
const BY_ADDR = {
    0x01: ['ACSM', ['安全气囊系统', 'Crash safety module']], 0x06: ['ICAM', ['环视摄像头', 'Surround cameras']], 0x07: ['SME', ['高压电池', 'High-voltage battery'], 'battery'],
    0x08: ['SRR', ['侧面雷达', 'Corner radar']], 0x0D: ['HKFM', ['尾门功能模块', 'Tailgate module']], 0x10: ['ZGW', ['中央网关', 'Central gateway']], 0x12: ['DME', ['发动机控制单元', 'Engine control unit'], 'engine'],
    0x13: ['DME2', ['发动机控制单元 2', 'Engine control unit 2'], 'engine'], 0x14: ['OBC', ['车载充电器', 'On-board charger'], 'battery'], 0x18: ['EGS', ['变速箱控制单元', 'Transmission unit'], 'gear'], 0x19: ['VTG', ['分动箱', 'Transfer case'], 'gear'],
    0x1A: ['EME', ['电机控制单元', 'Electric machine electronics']], 0x1D: ['TFM', ['燃油箱功能模块', 'Fuel tank module']], 0x21: ['FRR', ['前部雷达', 'Front radar']],
    0x23: ['SAS', ['选装配置系统', 'Assistance system']], 0x28: ['SRR', ['侧面雷达', 'Corner radar']], 0x29: ['DSC', ['动态稳定控制', 'Stability control'], 'brake'], 0x2C: ['USS', ['超声波传感器', 'Ultrasonic sensors']],
    0x30: ['EPS', ['电动助力转向', 'Electric power steering']], 0x37: ['AMP', ['音响放大器', 'Audio amplifier']], 0x38: ['EHC', ['空气悬架', 'Air suspension']], 0x39: ['VIP', ['集成底盘管理', 'Chassis management']], 0x3A: ['EME', ['电机控制单元', 'Electric machine electronics']],
    0x40: ['BDC', ['车身域控制器', 'Body domain controller']], 0x43: ['FLE', ['左前大灯电子装置', 'Headlight electronics, left']], 0x44: ['FLE', ['右前大灯电子装置', 'Headlight electronics, right']], 0x45: ['DCS', ['驾驶员摄像头', 'Driver camera']],
    0x54: ['PCU', ['48 V 电压转换器', '48 V converter'], 'battery'], 0x56: ['FZD', ['车顶功能中心', 'Roof function centre']], 0x5D: ['KAFAS', ['前部摄像头', 'Front camera']], 0x5E: ['GWS', ['选挡开关', 'Gear selector']], 0x60: ['KOMBI', ['组合仪表', 'Instrument cluster'], 'gauge'],
    0x61: ['ATM', ['天线通信模块', 'Telematics']], 0x63: ['HU', ['主机', 'Head unit']], 0x64: ['PDC', ['驻车距离监控', 'Park distance control']], 0x67: ['ZBE', ['控制器', 'iDrive controller']], 0x6D: ['FAS', ['驾驶员座椅控制模块', 'Driver seat module']], 0x6E: ['BFS', ['前排乘客座椅控制模块', 'Front passenger seat module']],
    0x76: ['VDP', ['电动减震器', 'Dampers']], 0x78: ['IHKA', ['空调控制单元', 'Climate control']],
};
const hex2 = (a) => '0x' + (a + 256).toString(16).slice(1).toUpperCase();

class Units {
    /** o: { index: live_data's sgbd_index, log }; askedAt: when the list that stands was asked for, triedAt: the end of the last try (steady()) */
    constructor(o) { this.index = o.index || {}; this.log = o.log; this.map = new Map(); this.at = 0; this.busy = false; this.tried = false; this.vin = null; this.triedAt = -1e9; this.askedAt = -1e9; }
    /** another car (or the demo car switched): nothing known any more */
    forget() { this.map.clear(); this.tried = false; this.vin = null; this.busy = false; this.triedAt = -1e9; this.askedAt = -1e9; }
    _make(addr, index, state) {
        const type = (index && this.index[hex2(addr).slice(2) + ' ' + index]) || null, t = type && BY_TYPE.find((r) => r[0].test(type));
        const at = BY_ADDR[addr], own = type && type.split('_')[0], none = ['未知控制单元', 'Unknown control unit'];
        const a = !type ? at || [hex2(addr), none] : at && (addr === 0x13 || type.indexOf(at[0]) === 0 || SAME.test(type)) ? at : [own, none];
        // the second engine unit of a V8 keeps its own name
        const n = t && addr !== 0x13 ? { abbr: t[1], names: t[2], icon: t[3] } : { abbr: a[0], names: a[1], icon: a[2] || 'chip' };
        return Object.assign({ addr, hex: hex2(addr), index: index || null, type, state, get name() { return pick(this.names); } }, n);
    }
    /** found: Map(addr -> index) */
    set(found) {
        this.map.clear();
        Array.from(found.keys()).sort((a, b) => a - b).forEach((a) => this.map.set(a, this._make(a, found.get(a), 'ok')));
        this.at = Date.now();
    }
    get list() { return Array.from(this.map.values()); }
    get(addr) { return this.map.get(addr) || null; }
    /** the unit at addr, or a stand-in for one that has not answered */
    any(addr) { return this.get(addr) || this._make(addr, null, this.tried && !this.busy ? 'warn' : 'wait'); }
    /** ask the car who is there (onFound as soon as the list stands), then the VIN; one at a time */
    async scan(link, onDone, onFound) {
        if (this.busy || !link || !link.available) return false;
        this.busy = true;
        const t = steady();
        try {
            const found = await link.discover();
            if (link.closed) return false;              // (another link is in use by now: these are not its units)
            if (found.size) this.set(found);
            this.askedAt = t;
            this.tried = !link.parked;
            if (onFound) onFound();
            const r = await link.ask(0x12, 0x22, [0xF1, 0x90], { urgent: true });
            if (r.ok && !link.closed) { const v = r.uds.slice(3).map((b) => String.fromCharCode(b)).join('').replace(/[^A-Z0-9]/g, ''); if (v.length === 17) this.vin = v; }
            this.log.info('control units: ' + this.map.size + ' answered');
        } catch (e) { this.tried = false; this.log.warn('unit scan: ' + e.message); } finally { if (!link.closed) { this.busy = false; this.triedAt = steady(); } }
        if (link.closed) return false;
        if (onDone) onDone();
        return true;
    }
}
module.exports = { Units, hex2 };
