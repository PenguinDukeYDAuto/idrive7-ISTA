'use strict';
/**
 * What the measured values, their groups and the car's words for a state are called: one table for every page. The values
 * keep the English names of their catalogues (Live Data's useful.js, extra_values.js) as identifiers; here is what a
 * workshop calls them, [Chinese, a shorter English where the catalogue's is long or leaves the quantity out]. An entry that
 * is missing stays English (test_ista_unit.js: none is).
 */
const S = require('./strings');
const TABLES = require('./value_tables');

const NAMES = {
    // identification
    'SGBD index (control unit type)': ['控制单元型号索引（SGBD）'], 'Vehicle identification number (VIN)': ['车辆识别号（VIN）'], 'Active diagnostic session': ['当前诊断会话'],
    'Spare part number': ['零件编号'], 'System supplier': ['系统供应商'], 'Manufacturing date': ['生产日期'], 'Serial number': ['序列号'], 'Hardware number': ['硬件编号'],
    'Supplier software version': ['供应商软件版本'], 'System name': ['系统名称'],
    // engine
    'Engine speed': ['发动机转速'], 'Engine load': ['发动机负荷'], 'Accelerator pedal': ['加速踏板位置'], Throttle: ['节气门开度'], 'Engine torque': ['发动机扭矩'], 'Engine power (engine unit)': ['发动机功率（DME 计算）'],
    'Vehicle speed': ['车速'], Gear: ['挡位'], 'Time since engine start': ['发动机起动后时间'],
    // temperatures
    Coolant: ['冷却液温度', 'Coolant temperature'], 'Coolant, radiator outlet': ['散热器出口冷却液温度'], 'Engine oil (after filter)': ['机油温度（滤清器后）', 'Engine oil temperature'], 'Engine oil in the sump': ['机油温度（油底壳）', 'Oil temperature, sump'], 'Intake air': ['进气温度', 'Intake air temperature'],
    'Charge air before throttle': ['节气门前增压空气温度', 'Charge air temperature'], Outside: ['车外温度', 'Outside temperature'], Gearbox: ['变速箱温度'], Fuel: ['燃油温度'], 'Engine unit': ['发动机控制单元温度', 'Engine unit temperature'], 'Exhaust after catalyst (model)': ['催化转换器后排气温度（模型）'],
    'Particulate filter': ['颗粒过滤器温度'], 'Catalyst, bank 1 sensor 1': ['催化转换器温度，气缸列 1 传感器 1'],
    // oil
    'Oil pressure': ['机油压力（相对）', 'Oil pressure (gauge)'], 'Oil pressure (absolute)': ['机油压力（绝对）'], 'Oil level above minimum': ['高于最低油位的油量'], 'Oil level': ['机油油位'], 'Oil life left (by engine hours)': ['机油剩余寿命（按运行时间）'],
    'Oil life left (by fuel used)': ['机油剩余寿命（按耗油量）'], 'Engine hours on this oil': ['本次机油运行时间'], 'Distance on this oil': ['本次机油行驶里程'], 'Fuel in the oil': ['机油中的燃油含量'], 'Oil pump duty cycle': ['机油泵控制占空比'],
    // fuel
    'Fuel in the tank': ['燃油箱油量'], 'Fuel tank, left half': ['燃油箱油量，左侧'], 'Fuel tank, right half': ['燃油箱油量，右侧'], 'Fuel tank level': ['燃油箱液位'], 'High pressure fuel (rail)': ['高压燃油压力', 'Rail pressure'], 'High pressure fuel target': ['高压燃油压力规定值', 'Rail pressure target'],
    'Low pressure fuel': ['低压燃油压力', 'Low fuel pressure'], 'Fuel consumption': ['燃油消耗量'], 'Fuel mass flow': ['燃油质量流量'], 'Ethanol in the fuel': ['燃油乙醇含量'],
    'Fuel quality (adapted)': ['燃油品质（匹配值）'], 'Time since refuelling': ['加油后时间'], 'Refuellings, low quality': ['加油次数，低品质'], 'Refuellings, medium quality': ['加油次数，中等品质'], 'Refuellings, high quality': ['加油次数，高品质'],
    // air
    Boost: ['增压压力（相对）', 'Boost (gauge)'], 'Charge pressure (absolute)': ['增压压力（绝对）', 'Charge pressure (abs.)'], 'Boost target (absolute)': ['增压压力规定值（绝对）', 'Charge pressure target'], 'Boost control deviation': ['增压压力调节偏差'], 'Intake manifold pressure': ['进气管压力'], 'Ambient pressure': ['环境压力'],
    'Air mass flow': ['空气质量流量'], 'Air charge (relative)': ['相对充气量', 'Relative air charge'], 'Wastegate position (0 = closed)': ['废气旁通阀位置（0 = 关）', 'Wastegate (0 = closed)'], 'Wastegate actuator duty cycle': ['废气旁通阀占空比', 'Wastegate duty cycle'],
    // ignition
    'Ignition angle': ['点火角'], 'Knock detected': ['识别到爆震'], 'Knock control retard (mean)': ['爆震推迟角（平均）', 'Knock retard (mean)'], 'Knock control adaptation': ['爆震控制匹配值'], 'Superknocks, all drives': ['超级爆震次数，累计'],
    // camshafts, mixture
    'Intake camshaft (VANOS)': ['进气凸轮轴（VANOS）', 'Intake camshaft'], 'Intake camshaft target': ['进气凸轮轴规定值'], 'Exhaust camshaft (VANOS)': ['排气凸轮轴（VANOS）', 'Exhaust camshaft'], 'Exhaust camshaft target': ['排气凸轮轴规定值'],
    'Intake valve lift (Valvetronic)': ['进气门升程', 'Intake valve lift'], 'Intake valve lift target': ['进气门升程规定值'], Lambda: ['过量空气系数 λ'], 'Lambda target': ['过量空气系数规定值'], 'Short term fuel trim': ['短期混合气修正'], 'Long term fuel trim': ['长期混合气修正'],
    'Mixture adaptation (factor)': ['混合气匹配值（系数）', 'Mixture adaptation'], 'Injector flow adaptation (mean)': ['喷油量匹配值（平均）', 'Injector adaptation'],
    // supply
    'Battery voltage': ['蓄电池电压'], 'Battery current': ['蓄电池电流'], 'Battery temperature': ['蓄电池温度'], 'Battery charge': ['蓄电池充电状态'], 'Battery health': ['蓄电池健康状态'], 'Alternator current': ['发电机电流'],
    // wear
    'Spark plugs: remaining distance': ['火花塞剩余里程'], 'Spark plugs: distance driven': ['火花塞已行驶里程'], 'Spark plug wear (normalised)': ['火花塞磨损（归一化）'], 'Particulate filter: soot': ['颗粒过滤器碳烟质量'],
    'Particulate filter: load (adapted)': ['颗粒过滤器负载（匹配值）'], 'Particulate filter: ash (adapted)': ['颗粒过滤器灰分（匹配值）'], 'Catalyst oxygen storage': ['催化转换器储氧量'], 'Engine operating hours': ['发动机运行小时数'],
    'Check engine lamp (MIL) on': ['排放警告灯（MIL）'], 'Stored emission faults': ['已存储的排放故障数'],
    // gearbox, transfer case
    'Gearbox oil': ['变速箱油温', 'Gearbox oil temperature'], 'Mechatronics chip 1': ['机电单元芯片 1 温度'], 'Mechatronics chip 2': ['机电单元芯片 2 温度'], Selector: ['选挡杆位置'], 'Input shaft': ['输入轴转速', 'Input shaft speed'], 'Output shaft': ['输出轴转速', 'Output shaft speed'],
    'Converter clutch': ['变矩器锁止离合器'], 'Operating time': ['控制单元运行时间'], 'Front axle torque': ['前桥扭矩，实际值'], 'Front axle torque, requested': ['前桥扭矩，规定值'],
    // high voltage, 48 V
    'State of charge': ['高压电池充电状态'], 'Pack voltage': ['电池组电压'], 'Pack current': ['电池组电流'], 'Cell temperature, lowest': ['最低单体温度', 'Lowest cell temperature'], 'Cell temperature, highest': ['最高单体温度', 'Highest cell temperature'],
    'Battery current (negative = charging)': ['蓄电池电流（负值 = 充电）', 'Battery current (- = charging)'], 'Highest cell temperature': ['最高单体温度'], 'State of charge (SOC)': ['充电状态', 'State of charge'], 'SOC estimate quality': ['充电状态估算质量'], 'Nominal capacity': ['标称容量'],
    'Current capacity': ['当前容量'], 'State of health (SOH)': ['健康状态', 'State of health'], 'Capacity SOH (separate estimate)': ['容量健康状态', 'Capacity state of health'], 'Energy flow (converter mode)': ['转换器工作模式', 'Converter mode'],
    '12 V side voltage': ['12 V 侧电压'], '48 V side voltage': ['48 V 侧电压'], '12 V current': ['12 V 侧电流'], '48 V current': ['48 V 侧电流'], '12 V power': ['12 V 侧功率'], '48 V power': ['48 V 侧功率'],
};
// what each cylinder has: 'Ignition angle, cylinder 3' in the catalogue
const CYLINDER = {
    'Ignition angle': ['点火角'], 'Knock sensor signal': ['爆震传感器信号'], 'Knock reference level': ['爆震参考电平'], Misfires: ['失火次数'], 'Rough running': ['运转不平稳度'], 'Injector correction': ['喷油修正系数'],
};
// the other families with numbers in the name: {0} {1} = the numbers
const NUMBERED = [
    [/^Refuelling (\d), mileage$/, '第 {0} 次加油，里程'], [/^Refuelling (\d), fuel quality$/, '第 {0} 次加油，燃油品质'],
    [/^Superknock injection cuts, rpm range (\d), load range (\d)$/, '超级爆震断油，转速区 {0}，负荷区 {1}'],
];
const GROUPS = {
    Identification: '标识数据', Engine: '发动机', Temperatures: '温度', Oil: '机油', Fuel: '燃油', 'Fuel quality': '燃油品质', 'Boost and air': '增压与进气', 'Ignition and knock': '点火与爆震', 'Superknock (pre-ignition)': '超级爆震（早燃）',
    'VANOS and Valvetronic': 'VANOS 与 Valvetronic', 'Mixture and injectors': '混合气与喷油器', '12 V': '12 V 车载网络', 'Wear and service': '磨损与保养', 'Fuel and exhaust': '燃油与排气', Gearbox: '变速箱', xDrive: 'xDrive 四轮驱动',
    'High-voltage battery': '高压电池', '48 V battery': '48 V 电池', '48 V / 12 V converter': '48 V / 12 V 转换器',
};
const WORDS = {
    Default: '默认会话', Programming: '编程会话', Extended: '扩展会话', 'BMW coding': 'BMW 设码会话', 'BMW development': 'BMW 开发会话', Low: '低', Medium: '中', High: '高', no: '否', YES: '是', TRUE: '是', '----': '—', '-': '—',
    Open: '分离', 'Regulated low': '调节（低）', 'Regulated high': '调节（高）', 'Locked low': '锁止（低）', 'Locked high': '锁止（高）', Opening: '正在分离', 'To regulated low': '转为调节（低）', 'To regulated high': '转为调节（高）',
    'To locked low': '转为锁止（低）', 'To locked high': '转为锁止（高）', 'Passive standby': '被动待机', Error: '故障', Precharge: '预充电', 'Active standby': '主动待机', '48 V -> 12 V (buck)': '48 V 到 12 V（降压）',
    '12 V -> 48 V (boost)': '12 V 到 48 V（升压）', 'Emergency mode': '应急模式', Crash: '碰撞', 'Diagnostic boost': '诊断升压', 'Diagnostic buck': '诊断降压', Invalid: '无效',
};
Object.assign(NAMES, TABLES.names); Object.assign(GROUPS, TABLES.groupNames); Object.assign(WORDS, TABLES.words);
const zh = () => S.lang === 'zh';
/** [zh, en] of a catalogue name, or null when it has no Chinese one */
function pair(name) {
    const own = NAMES[name], m = /^(.*), cylinder (\d+)$/.exec(name), c = m && CYLINDER[m[1]];
    if (own) return [own[0], own[1] || name];
    if (c) return [c[0] + '，气缸 ' + m[2], (c[1] || m[1]) + ', cyl. ' + m[2]];
    for (const r of NUMBERED) { const n = r[0].exec(name); if (n) return [r[1].replace('{0}', n[1]).replace('{1}', n[2]), name]; }
    return null;
}
const chinese = (en) => { const p = pair(en); return p && p[0]; };
const name = (en) => { const p = pair(en); return p ? p[zh() ? 0 : 1] : en; };
const group = (en) => (zh() && GROUPS[en]) || en;
/** a value given in words; numbers and single letters (gears, selector) stay */
const word = (en) => (zh() && WORDS[en]) || en;

module.exports = { name, group, word, chinese, NAMES, CYLINDER, GROUPS, WORDS };
