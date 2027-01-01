'use strict';
// Values of the body controller (BDC, 0x40) and the climate unit (IHKA, 0x78), in the format of extra_values.js, from BMW's
// descriptions BDC_G05, BDC_G11, IHKA_G05 and IHKA_G11. Not read on a car yet. Every entry is exact: its reserve bytes are in
// the field list (type hex) so that the length is right. The G11 units have only what their own descriptions give alike.
// f.max: above it = no data, from the value range the descriptions give; ONLY: a code without a word is no data.
const ONLY = { max: -1 };
const f = (n, t, at, k, u, x) => Object.assign({ n, t, at }, k !== 1 ? { k } : {}, u ? { u } : {}, x);
const rest = (at, len) => ({ n: 'reserve', t: 'hex', at, len });
const e = (id, d, fields) => ({ sid: 0x22, id: parseInt(id, 16), a: '', d, f: fields, exact: 1 });
const table = (o) => { const out = {}; Object.keys(o).forEach((k) => { out[k] = e(k, o[k][0], o[k][1]); }); return out; };
const pick = (o, keys) => { const out = {}; keys.forEach((k) => { out[k] = o[k]; }); return out; };
/** rows of one byte each, with codes: names in reply order */
const codes = (names) => names.map((n, i) => f(n, 'u8', i, 1, '', ONLY));

/* ---------- words: English -> Chinese; the maps take the English ones ---------- */
const words = {
    Sufficient: '充足', 'Too low': '不足', On: '开', Off: '关', Shut: '已关闭', 'Not shut': '未关闭', 'Not coded': '未设码', 'Not fitted': '未安装',
    'Short to ground': '对地短路', 'Open or short to B+': '断路或对正极短路', 'No signal': '无信号', Calibrated: '已标定', 'Not calibrated': '未标定',
    'Release given': '已许可', 'No release': '未许可', Completed: '已完成', 'Not completed': '未完成', Running: '进行中', 'Not running': '未进行',
    // terminals
    Initialising: '正在初始化', 'All off (terminal 30)': '全部关闭（30）', 'Terminal 30F': '总线端 30F', 'Terminal 30B': '总线端 30B', 'Switching terminal 30F': '总线端 30F 切换中', 'Switching terminal 30B': '总线端 30B 切换中', 'Switching terminal R': '总线端 R 切换中', 'Terminal R': '总线端 R', 'Switching terminal 50': '总线端 50 切换中', 'Switching terminal 15': '总线端 15 切换中', 'Terminal 15': '总线端 15', 'Terminal 50': '总线端 50', Error: '故障',
    // locks
    Unknown: '未知', Unlocked: '已解锁', Locked: '已上锁', 'Partly locked': '部分上锁', Deadlocked: '双重锁止', 'Deadlocked, one unlocked': '双重锁止，有门未锁', 'Partly deadlocked': '部分双重锁止',
    // what was done last
    'No action': '无动作', Unlock: '解锁', Lock: '上锁', Deadlock: '双重锁止', 'Unlock one door': '单门解锁', 'Open tailgate': '打开尾门', 'Open rear window': '打开后窗', 'Close tailgate': '关闭尾门', 'Open lower tailgate': '打开下尾门',
    'Refused: door open': '未执行：车门未关', 'Refused: car wash mode': '未执行：洗车模式', 'Refused: too many repeats': '未执行：操作过于频繁', 'Refused: crash': '未执行：碰撞', 'Refused: no key found': '未执行：未找到钥匙', 'Refused: key blocked': '未执行：钥匙已禁用', 'Not carried out': '未执行',
    // and by what
    'Smart Opener': '尾门脚部感应', 'Remote key': '遥控钥匙', Diagnosis: '诊断指令', 'Central locking button': '中控锁按钮', 'Locked by speed': '车速自动上锁', 'End of trip': '行程结束', 'Relocked after time': '超时重新上锁',
    'Comfort access: unlock': '无钥匙：解锁', 'Comfort access: lock': '无钥匙：上锁', 'Comfort access: deadlock': '无钥匙：双重锁止', 'Comfort access: tailgate': '无钥匙：尾门', 'Comfort access: no deadlock': '无钥匙：不允许双重锁止',
    'Unlocked by crash': '碰撞解锁', 'Remote unlock': '远程解锁', 'Remote lock': '远程上锁', 'Remote key: tailgate': '遥控钥匙：尾门', 'Remote key: front lid': '遥控钥匙：前盖', 'Remote key: no deadlock': '遥控钥匙：不允许双重锁止', 'Door contact changed': '车门触点变化',
    'Handle, driver door': '驾驶员车门把手', 'Handle, passenger door': '前乘客车门把手', 'Handle, rear driver side': '驾驶员侧后门把手', 'Handle, rear pass. side': '前乘客侧后门把手',
    'Drive readiness': '行驶准备就绪', 'Key at transponder coil': '钥匙在识别线圈处', 'Tailgate button, inside': '车内尾门按钮', 'Tailgate button, outside': '车外尾门按钮', 'Lock switch, driver door': '驾驶员门中控开关', 'Lock button, tailgate': '尾门上锁按钮',
    'Front lid button': '前盖按钮', 'Rear window button': '后窗按钮', 'Tailgate switch': '尾门开关', 'Lower tailgate button': '下尾门按钮', 'Last door closed': '最后一扇车门关闭', 'Last lid closed': '最后一个箱盖关闭', 'Doors or lids': '车门或箱盖', 'Previous action running': '上一动作未完成',
    'Driver door': '驾驶员车门', 'Passenger door': '前乘客车门', 'Rear door, driver side': '驾驶员侧后门', 'Rear door, pass. side': '前乘客侧后门', 'Several doors': '多个车门', 'Remote parking': '遥控泊车', 'Bus message': '总线请求',
    'Key near, driver side': '钥匙靠近驾驶员侧', 'Key near, pass. side': '钥匙靠近前乘客侧', 'Key near, rear': '钥匙靠近车尾', 'Smart Access': '智能进入', 'App: unlock': '手机应用：解锁', 'App: tailgate': '手机应用：尾门', 'App: lock': '手机应用：上锁', 'App: deadlock': '手机应用：双重锁止', 'Unknown cause': '原因未知',
};
const ENOUGH = { 0: 'Too low', 1: 'Sufficient' }, ONOFF = { 0: 'Off', 1: 'On' };
const CONTACT = { 0: 'Shut', 1: 'Not shut', 0xFD: 'Not coded' }, LOCK = { 0: 'Unlocked', 1: 'Locked', 2: 'Deadlocked', 0xFD: 'Not fitted' };
const PRESSURE = { 0xFFA: 'Short to ground', 0xFFB: 'Open or short to B+', 0xFFC: 'Not fitted', 0xFFD: 'No signal', 0xFFE: 'Error', 0xFFF: 'No signal' };
const TERMINAL = { 0: 'Initialising', 2: 'All off (terminal 30)', 4: 'Terminal 30F', 6: 'Terminal 30B', 9: 'Switching terminal 15', 10: 'Terminal 15', 13: 'Terminal 50', 14: 'Error' };
// (the G11's own table: some more states in between)
const TERMINAL_G11 = Object.assign({ 3: 'Switching terminal 30F', 5: 'Switching terminal 30B', 7: 'Switching terminal R', 8: 'Terminal R', 11: 'Switching terminal 50', 12: 'Switching terminal 50' }, TERMINAL);
const LOCKS = { 0: 'Unknown', 1: 'Unlocked', 2: 'Locked', 3: 'Partly locked', 4: 'Deadlocked', 5: 'Deadlocked, one unlocked', 6: 'Partly deadlocked', 7: 'Partly deadlocked' };
const ACTION = { 0: 'No action', 1: 'Unlock', 2: 'Lock', 3: 'Deadlock', 4: 'Unlock one door', 100: 'Open tailgate', 101: 'Open rear window', 102: 'Close tailgate', 201: 'Open lower tailgate' };
// 150 .. 183, 202, 220: why it was not done (167, 176 and 178 are not in the table)
for (let i = 150; i <= 183; i++) if ([167, 176, 178].indexOf(i) < 0) ACTION[i] = 'Not carried out';
Object.assign(ACTION, { 150: 'Refused: door open', 151: 'Refused: car wash mode', 157: 'Refused: too many repeats', 170: 'Refused: crash', 171: 'Refused: no key found', 202: 'Not carried out', 220: 'Refused: key blocked' });
// (left out: what the table calls not relevant for this unit, and the coach doors)
const CAUSE = {
    0: 'Smart Opener', 1: 'Remote key', 2: 'Diagnosis', 3: 'Central locking button', 4: 'Locked by speed', 5: 'End of trip', 6: 'Relocked after time', 7: 'Comfort access: unlock', 8: 'Unlocked by crash', 9: 'Remote unlock', 10: 'Remote lock',
    11: 'Comfort access: lock', 14: 'Remote key: tailgate', 15: 'Door contact changed', 20: 'Handle, driver door', 21: 'Handle, passenger door', 22: 'Handle, rear driver side', 23: 'Handle, rear pass. side', 25: 'Drive readiness', 26: 'Key at transponder coil',
    27: 'Comfort access: deadlock', 28: 'Comfort access: tailgate', 29: 'Tailgate button, inside', 30: 'Tailgate button, outside', 31: 'Lock switch, driver door', 32: 'Lock button, tailgate', 34: 'Front lid button', 35: 'Rear window button', 36: 'Remote key: front lid',
    37: 'Comfort access: no deadlock', 38: 'Comfort access: tailgate', 41: 'Tailgate switch', 42: 'Last door closed', 43: 'Last lid closed', 44: 'Remote key: no deadlock', 45: 'Doors or lids', 46: 'Lower tailgate button', 100: 'Previous action running',
    200: 'Driver door', 201: 'Passenger door', 202: 'Rear door, driver side', 203: 'Rear door, pass. side', 204: 'Several doors', 205: 'Remote parking', 206: 'Bus message', 208: 'Lower tailgate button',
    209: 'Key near, driver side', 210: 'Key near, pass. side', 211: 'Key near, rear', 212: 'Smart Access', 220: 'App: unlock', 221: 'App: unlock', 222: 'App: tailgate', 223: 'App: lock', 224: 'App: deadlock', 254: 'Unknown cause',
};

/* ---------- body controller ---------- */
const PCT = { max: 100 }, AIR = { max: 85 }, SUN = { max: 1021 };       // (-40 .. 85 °C and 0 .. 1020 W/m²: the ranges of the same signals in the older units' descriptions)
const level = (n) => [f(n + '_EIN', 'u8', 0, 1, '', ONLY), f(n + '_WERT', 'u16', 1, 1, 'mV')];
const BDC = table({
    D357: ['Washer fluid level', level('WASCHWASSERSTAND')],
    D672: ['Coolant level', level('KUEHLMITTELSTAND')],
    D9B8: ['Refrigerant pressure, high resolution', [f('DRUCK', 'u16', 0, 0.01, 'bar', { max: 40 })]],
    D32D: ['Exterior mirror heating', [f('SPIEGEL_HEIZUNG_EIN', 'u16', 0, 1, '', ONLY), f('SPIEGEL_HEIZUNG_WERT', 's16', 2, 1, '%', { min: 0, max: 100 })]],
    D32F: ['Interior mirror dimming', [f('INNENSPIEGEL_ABBLEND', 'u8', 0, 1, '%', PCT)]],
    DAB3: ['Terminal voltages', ['30B_1', '30B_2', '30B_3', '15WUP', '15N1', '15N2', '15', 'STROM_15_50', '50'].map((n, i) => (i === 3 ? f(n, 'u16', 6, 1, '', ONLY) : f(n, 'u16', 2 * i, 0.001, i === 7 ? 'A' : 'V')))],
    DC56: ['Terminal status', codes(['KLEMMENSTATUS'])],
    E39D: ['Door and lid contacts', codes(['FAT', 'BFT', 'FATH', 'BFTH', 'BFTH_OBEN', 'FATH_OBEN', 'HECKKLAPPE', 'HECKKLAPPE_UNTEN', 'HECKKLAPPE_VORRAST', 'HECKSCHEIBE', 'MOTORHAUBE', 'FRONTKLAPPE', 'SPLITDOOR_LINKS', 'SPLITDOOR_RECHTS']).concat(rest(14, 8))],
    E395: ['Central locking, last action', codes(['ZV_STATUS', 'ZV_URSACHE', 'ZV_AKTION', 'TAB_INDEX', 'ZV_FT', 'ZV_BFT', 'ZV_FTH', 'ZV_BFTH']).concat(rest(8, 4))],
    E4B0: ['Rain, light, sun and condensation sensor', [f('REGENSENSOR_INIT', 'u8', 0, 1, '', ONLY), f('REGENSENSOR', 'u8', 1, 0.5, '%', PCT), f('FRONTLICHT', 'u8', 2, 6.7, 'mW/m²'), f('FRONTLICHT_GEMITTELT', 'u8', 3, 6.7, 'mW/m²'),
        f('UMGEBUNGSLICHT', 'u8', 4, 100, 'lx'), f('UMGEBUNGSLICHT_GEMITTELT', 'u8', 5, 100, 'lx'), f('HUD', 'u8', 6, 1), f('SOLARSENSOR_FA', 'u8', 7, 4.0158, 'W/m²', SUN), f('SOLARSENSOR_BF', 'u8', 8, 4.0158, 'W/m²', SUN),
        f('BESCHLAGSENSOR', 'u8', 9, 0.5, '%', PCT), f('BESCHLAGSENSOR_TEMP', 'u8', 10, 0.5, '°C', Object.assign({ o: -40 }, AIR)), rest(11, 4)]],
});
const volt = (name, i) => ({ name, c: ['DAB3/' + i], u: i === 7 ? 'A' : 'V', d: 2, bad: [0xFFFF] });
const G = {
    pressure: { group: 'Refrigerant and compressor', items: [{ name: 'Refrigerant pressure', c: ['D9B8'], u: 'bar', d: 2, map: PRESSURE }] },
    levels: { group: 'Fluid levels', items: [
        { name: 'Washer fluid', c: ['D357/0'], map: ENOUGH }, { name: 'Washer fluid sensor voltage', c: ['D357/1'], u: 'mV', d: 0, bad: [0xFFFF] },
        { name: 'Coolant level', c: ['D672/0'], map: ENOUGH }, { name: 'Coolant level sensor voltage', c: ['D672/1'], u: 'mV', d: 0, bad: [0xFFFF] }] },
    doors: { group: 'Doors and locks', items: [
        { name: 'Driver door contact', c: ['E39D/0'], map: CONTACT }, { name: 'Passenger door contact', c: ['E39D/1'], map: CONTACT },
        { name: 'Rear door contact, driver side', c: ['E39D/2'], map: CONTACT }, { name: 'Rear door contact, passenger side', c: ['E39D/3'], map: CONTACT },
        { name: 'Tailgate contact', c: ['E39D/6'], map: CONTACT }, { name: 'Lower tailgate contact', c: ['E39D/7'], map: CONTACT }, { name: 'Hood contact', c: ['E39D/10'], map: CONTACT },
        { name: 'Central locking', c: ['E395/0'], map: LOCKS }, { name: 'Last locking action', c: ['E395/2'], map: ACTION }, { name: 'Cause of the last locking action', c: ['E395/1'], map: CAUSE },
        { name: 'Driver door lock', c: ['E395/4'], map: LOCK }, { name: 'Passenger door lock', c: ['E395/5'], map: LOCK },
        { name: 'Rear door lock, driver side', c: ['E395/6'], map: LOCK }, { name: 'Rear door lock, passenger side', c: ['E395/7'], map: LOCK }] },
    rain: { group: 'Rain and light sensor', items: [
        { name: 'Rain sensor', c: ['E4B0/0'], map: { 0: 'Not calibrated', 1: 'Calibrated' } }, { name: 'Rain intensity', c: ['E4B0/1'], u: '%', d: 1 }, { name: 'Ambient light', c: ['E4B0/4'], u: 'lx', d: 0 },
        { name: 'Sun, driver side', c: ['E4B0/7'], u: 'W/m²', d: 0 }, { name: 'Sun, passenger side', c: ['E4B0/8'], u: 'W/m²', d: 0 },
        { name: 'Humidity at the windscreen', c: ['E4B0/9'], u: '%', d: 1 }, { name: 'Windscreen temperature', c: ['E4B0/10'], u: '°C', d: 1 }] },
    mirrors: { group: 'Mirrors', items: [{ name: 'Exterior mirror heating', c: ['D32D/0'], map: ONOFF }, { name: 'Exterior mirror heating level', c: ['D32D/1'], u: '%', d: 0 }, { name: 'Interior mirror dimming', c: ['D32F'], u: '%', d: 0 }] },
    terminals: { group: 'Terminals', items: [
        { name: 'Terminal status', c: ['DC56'], map: TERMINAL }, volt('Terminal 30B output 1', 0), volt('Terminal 30B output 2', 1), volt('Terminal 30B output 3', 2),
        volt('Terminal 15N output 1', 4), volt('Terminal 15N output 2', 5), volt('Terminal 15 output', 6), volt('Terminal 50 output', 8), volt('Current, terminals 15 and 50', 7)] },
};

/* ---------- climate unit ---------- */
const ZONES = ['BELUEFTUNG_LINKS', 'BELUEFTUNG_RECHTS', 'FUSSRAUM_LINKS', 'FUSSRAUM_RECHTS', 'BELUEFTUNG_HINTEN', 'BELUEFTUNG_HINTEN_LINKS', 'BELUEFTUNG_HINTEN_RECHTS', 'FUSSRAUM_HINTEN_LINKS', 'FUSSRAUM_HINTEN_RECHTS', 'INNENRAUM_UNGEDAEMPFT', 'FUSSRAUM_HINTEN'];
/** third: the G05 has sensors of the third row where the G11 has reserve bytes; nm: the scale of the torque is not the same in both */
const ihka = (third, nm) => table({
    D8D9: ['Incoming bus signals', [f('AUC_SENSOR', 'u8', 0, 1, '', { max: 6 }), f('TEMP_AUSSEN', 'u8', 1, 0.5, '°C', Object.assign({ o: -40 }, AIR)), f('RLBS_LUFTFEUCHTIGKEIT', 'u8', 2, 0.5, '%', PCT), f('RLBS_TEMP_FRONTSCHEIBE', 'u8', 3, 0.5, '°C', Object.assign({ o: -40 }, AIR)),
        f('SOLARSENSOR_FA', 'u8', 4, 4.0158, 'W/m²', SUN), f('SOLARSENSOR_BF', 'u8', 5, 4.0158, 'W/m²', SUN), f('KOMPRESSORFREIGABE', 'u8', 6, 1, '', ONLY), f('KAELTEKREISLAUF_DRUCK', 'u8', 7, 1, 'bar', { max: 125 }),
        f('KUEHLMITTEL_MOTOR_TEMP', 's16', 8, 1, '°C', { max: 200 }), f('DREHMOMENT_FREIGABE', 'u8', 10, nm, 'Nm', { max: 30 }), rest(11, 3)]],
    D8D7: ['Temperature sensors', [f('VERDAMPFER', 'u8', 0, 0.2, '°C', { o: -10 })].concat((third ? ZONES.concat('BELUEFTUNG_3_SITZREIHE', 'FUSSRAUM_3_SITZREIHE') : ZONES).map((n, i) => f(n, 's8', 1 + i, 1, '°C')), third ? rest(14, 2) : rest(12, 4))],
    D918: ['Compressor run-in protection', codes(['EINLAUFSCHUTZ', 'EINLAUF_AKTIV'])],
    D905: ['Run-in protection timer', [f('TIMER_EINLAUFSCHUTZ', 'u8', 0, 1, 's'), f('TIMER_START', 'u8', 1, 1, 's')]],
});
// 127: sensor defective or unplugged (said of the same sensors' own identifiers, D957 and D958, in an older unit's description)
const air = (name, i) => ({ name, c: ['D8D7/' + i], u: '°C', d: i ? 0 : 1, bad: [i ? 127 : 255] });
const climate = (third) => [
    { group: 'Refrigerant and compressor', items: [
        { name: 'Refrigerant pressure', c: ['D8D9/7'], u: 'bar', d: 0 }, { name: 'Electric compressor release (HV)', c: ['D8D9/6'], map: { 0: 'No release', 1: 'Release given' } },
        { name: 'Compressor run-in protection', c: ['D918/0'], map: { 0: 'Completed', 1: 'Not completed' } }, { name: 'Compressor run-in', c: ['D918/1'], map: { 0: 'Not running', 1: 'Running' } }, { name: 'Run-in time left', c: ['D905/0'], u: 's', d: 0 }] },
    { group: 'Air temperatures', items: [
        air('Evaporator', 0), air('Cabin', 10), air('Vent, left', 1), air('Vent, right', 2), air('Footwell, left', 3), air('Footwell, right', 4),
        air('Rear vent (3 zones)', 5), air('Rear vent, left', 6), air('Rear vent, right', 7), air('Rear footwell (3 zones)', 11), air('Rear footwell, left', 8), air('Rear footwell, right', 9),
        ...(third ? [air('Vent, third row', 12), air('Footwell, third row', 13)] : [])] },
    { group: 'Climate input signals', items: [
        { name: 'Outside', c: ['D8D9/1'], u: '°C', d: 1 }, { name: 'Coolant', c: ['D8D9/8'], u: '°C', d: 0 }, { name: 'Windscreen temperature', c: ['D8D9/3'], u: '°C', d: 1 }, { name: 'Humidity at the windscreen', c: ['D8D9/2'], u: '%', d: 1 },
        { name: 'Sun, driver side', c: ['D8D9/4'], u: 'W/m²', d: 0 }, { name: 'Sun, passenger side', c: ['D8D9/5'], u: 'W/m²', d: 0 }, { name: 'Outside air pollution (0 to 6)', c: ['D8D9/0'], d: 0 }] },
];

const units = [
    { addr: 0x40, index: ['0F2680'], entries: BDC, enums: {}, groups: [G.pressure, G.levels, G.doors, G.rain, G.mirrors, G.terminals] },
    { addr: 0x40, index: ['0F2050'], entries: pick(BDC, ['D357', 'D672', 'D9B8', 'D32D', 'D32F', 'DAB3', 'DC56']), enums: {}, groups: [G.pressure, G.levels, G.mirrors, { group: 'Terminals', items: [Object.assign({}, G.terminals.items[0], { map: TERMINAL_G11 })].concat(G.terminals.items.slice(1)) }] },
    { addr: 0x78, index: ['0F2830'], entries: ihka(true, 1), enums: {}, groups: climate(true) },
    { addr: 0x78, index: ['0F21B0'], entries: ihka(false, 0.5), enums: {}, groups: climate(false) },
];

const names = {
    'Refrigerant pressure': ['制冷剂压力'], 'Electric compressor release (HV)': ['电动压缩机许可（仅高压车型）', 'E-compressor release (HV cars)'], 'Compressor run-in protection': ['压缩机磨合保护'], 'Compressor run-in': ['压缩机磨合运行'], 'Run-in time left': ['压缩机磨合剩余时间'],
    'Washer fluid': ['清洗液液位', 'Washer fluid level'], 'Washer fluid sensor voltage': ['清洗液液位传感器电压'], 'Coolant level': ['冷却液液位'], 'Coolant level sensor voltage': ['冷却液液位传感器电压'],
    'Driver door contact': ['驾驶员车门触点'], 'Passenger door contact': ['前乘客车门触点'], 'Rear door contact, driver side': ['驾驶员侧后门触点'], 'Rear door contact, passenger side': ['前乘客侧后门触点'],
    'Tailgate contact': ['尾门触点'], 'Lower tailgate contact': ['下尾门触点'], 'Hood contact': ['发动机舱盖触点'],
    'Central locking': ['中控锁状态'], 'Last locking action': ['上次中控锁动作'], 'Cause of the last locking action': ['上次中控锁动作原因', 'Cause of last locking action'],
    'Driver door lock': ['驾驶员车门锁'], 'Passenger door lock': ['前乘客车门锁'], 'Rear door lock, driver side': ['驾驶员侧后门锁'], 'Rear door lock, passenger side': ['前乘客侧后门锁'],
    'Rain sensor': ['雨量传感器标定'], 'Rain intensity': ['雨量强度'], 'Ambient light': ['环境光照度'], 'Sun, driver side': ['阳光强度，驾驶员侧'], 'Sun, passenger side': ['阳光强度，前乘客侧'], 'Humidity at the windscreen': ['挡风玻璃处相对湿度'], 'Windscreen temperature': ['挡风玻璃温度'],
    'Exterior mirror heating': ['外后视镜加热'], 'Exterior mirror heating level': ['外后视镜加热功率'], 'Interior mirror dimming': ['内后视镜防眩程度'],
    'Terminal status': ['总线端状态'], 'Terminal 30B output 1': ['总线端 30B 输出 1 电压'], 'Terminal 30B output 2': ['总线端 30B 输出 2 电压'], 'Terminal 30B output 3': ['总线端 30B 输出 3 电压'], 'Terminal 15N output 1': ['总线端 15N 输出 1 电压'], 'Terminal 15N output 2': ['总线端 15N 输出 2 电压'],
    'Terminal 15 output': ['总线端 15 输出电压'], 'Terminal 50 output': ['总线端 50 输出电压'], 'Current, terminals 15 and 50': ['总线端 15 和 50 电流'],
    Evaporator: ['蒸发器温度', 'Evaporator temperature'], Cabin: ['车内温度', 'Cabin temperature'], 'Vent, left': ['左侧出风口温度（2 区：前部）', 'Vent, left (2 zones: front)'], 'Vent, right': ['右侧出风口温度'], 'Footwell, left': ['左侧脚部空间温度（2 区：前部）', 'Footwell, left (2 zones: front)'], 'Footwell, right': ['右侧脚部空间温度'],
    'Rear vent (3 zones)': ['后部出风口温度（3 区）'], 'Rear vent, left': ['左后出风口温度（4 区）', 'Rear vent, left (4 zones)'], 'Rear vent, right': ['右后出风口温度（4 区）', 'Rear vent, right (4 zones)'],
    'Rear footwell (3 zones)': ['后部脚部空间温度（3 区）'], 'Rear footwell, left': ['左后脚部空间温度（4 区）', 'Rear footwell, left (4 zones)'], 'Rear footwell, right': ['右后脚部空间温度（4 区）', 'Rear footwell, right (4 zones)'],
    'Vent, third row': ['第三排出风口温度'], 'Footwell, third row': ['第三排脚部空间温度'],
    Outside: ['车外温度', 'Outside temperature'], Coolant: ['冷却液温度', 'Coolant temperature'], 'Outside air pollution (0 to 6)': ['车外空气污染等级（0 至 6）'],
};
const groupNames = {
    'Refrigerant and compressor': '制冷剂与压缩机', 'Fluid levels': '液位', 'Doors and locks': '车门与中控锁', 'Rain and light sensor': '雨量光线传感器', Mirrors: '后视镜', Terminals: '总线端',
    'Air temperatures': '空气温度', 'Climate input signals': '空调输入信号',
};

// a parked, locked-up-and-opened car with the ignition on, the air conditioning running
const FD = (n) => new Array(n).fill(0xFD);
const demo = {
    '40:D357': [1, 0x0C, 0x1C], '40:D672': [1, 0x0B, 0xB8], '40:D9B8': [0x04, 0x9C], '40:D32D': [0, 0, 0, 0], '40:D32F': [12], '40:DC56': [10],
    '40:DAB3': [0x31, 0x38, 0x31, 0x2E, 0x31, 0x24, 0, 1, 0x31, 0x06, 0x31, 0x10, 0x30, 0xE8, 0x01, 0x5E, 0, 0],
    '40:E39D': [0, 0, 0, 0, 0xFD, 0xFD, 0, 0, 0, 0xFD, 0, 0xFD, 0xFD, 0xFD].concat(FD(8)), '40:E395': [1, 1, 1, 1, 0, 0, 0, 0].concat(FD(4)),
    '40:E4B0': [1, 0, 40, 40, 120, 118, 90, 75, 70, 88, 126].concat(FD(4)),
    '78:D8D9': [1, 123, 88, 126, 75, 70, 1, 12, 0, 90, 20, 0, 0, 0], '78:D8D7': [73, 9, 9, 24, 24, 11, 11, 12, 25, 25, 23, 25, 12, 25, 0, 0], '78:D918': [0, 0], '78:D905': [0, 60],
};

module.exports = { units, names, groupNames, words, demo };
