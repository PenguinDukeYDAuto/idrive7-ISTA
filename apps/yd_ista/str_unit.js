'use strict';
/** The texts of the control unit pages, keys u.*; the names of the values are in names.js, handed on here. */
const S = require('./strings');

S.add({
    'u.values': ['测量值', 'Values'], 'u.ident': ['标识数据', 'Unit data'], 'u.faults': ['故障', 'Faults'], 'u.tyres': ['轮胎 RDC', 'Tyres RDC'], 'u.xdrive': ['xDrive 前桥', 'xDrive front'], 'u.cluster': ['仪表数据', 'Cluster data'],
    'u.clutch': ['离合器匹配值', 'Clutches'], 'u.shift': ['换挡特性', 'Shift maps'], 'u.heat': ['温度历史', 'Temp. history'],
    'u.h.hold': ['冻结 / 继续', 'hold / go on'], 'u.h.open': ['展开 / 收起', 'open / close'], 'u.h.read': ['重新读取', 'read again'], 'u.h.fault': ['读取', 'read'], 'u.h.scan': ['重新识别', 'identify again'],
    // the unit itself
    'u.no.title': ['{0} 无响应', '{0}: no answer'], 'u.no.text': ['控制单元没有应答。请打开点火开关，然后重新识别。', 'The control unit did not answer. Switch the ignition on, then identify again.'],
    'u.no.egs': ['控制单元没有应答。手动变速箱的车辆没有这个控制单元。自动变速箱的车辆请打开点火开关，然后重新识别。', 'The control unit did not answer. A car with a manual gearbox has none. On an automatic, switch the ignition on, then identify again.'],
    'u.wait.title': ['正在识别 {0}', 'Identifying {0}'], 'u.wait.text': ['正在询问所有控制单元，请稍候。', 'Asking every control unit, please wait.'], 'u.again': ['重新识别', 'Identify again'],
    'u.link.title': ['{0}：无诊断连接', '{0}: no diagnostic link'], 'u.link.text': ['尚未建立诊断连接，无法询问控制单元。连接建立后自动识别。', 'There is no diagnostic link, so no control unit can be asked. They are identified as soon as it is there.'],
    'u.sleep.title': ['{0}：车辆休眠', '{0}: car asleep'], 'u.sleep.text': ['车辆休眠时不发送诊断请求。请打开点火开关，然后重新识别。', 'Nothing is sent while the car is asleep. Switch the ignition on, then identify again.'],
    'u.unasked.title': ['{0} 尚未识别', '{0}: not identified yet'], 'u.unasked.text': ['识别没有完成：诊断传输层忙或没有接受请求。几秒后自动重试。', 'The identification did not come through: the diagnostic transport was busy or refused it. It is tried again in a few seconds.'],
    // state of a value, in words
    'u.st.unread': ['读取中', 'reading'], 'u.st.absent': ['本车不支持', 'not supported'], 'u.st.silent': ['无响应', 'no answer'], 'u.st.bad': ['无有效数据', 'no valid data'], 'u.st.old': ['等待更新', 'waiting'], 'u.st.unknown': ['未知', 'unknown'],
    'u.st.parked': ['车辆休眠', 'car asleep'], 'u.st.link': ['无诊断连接', 'no link'], 'u.st.notheld': ['冻结时未读取', 'not read when held'],
    'u.on': ['点亮', 'on'], 'u.off': ['熄灭', 'off'],
    // measured values
    'u.v.name': ['测量值', 'Measured value'], 'u.v.value': ['数值', 'Value'], 'u.v.unit': ['单位', 'Unit'], 'u.v.many': ['个测量值', 'values'], 'u.v.count': ['{0} 项', '{0} values'], 'u.v.min': ['最小', 'Min'], 'u.v.max': ['最大', 'Max'], 'u.v.trend': ['最近 60 s', 'last 60 s'],
    'u.v.id': ['标识符', 'Identifier'], 'u.v.basis': ['依据', 'Basis'], 'u.v.held': ['已冻结 {0}', 'held {0}'], 'u.v.hold': ['冻结', 'Hold'], 'u.v.go': ['继续测量', 'Go on'], 'u.v.expand': ['展开', 'Open'], 'u.v.collapse': ['收起', 'Close'],
    'u.v.more': ['... 共 {0} 项', '... {0} in all'], 'u.v.notrend': ['状态值，没有曲线', 'a state, no trend'], 'u.v.nodata': ['尚无数据', 'no data yet'], 'u.v.nounit': ['单位未知', 'unknown'],
    'u.b.proven': ['已在实车上验证', 'verified on a car'], 'u.b.obd': ['OBD 标准 (SAE J1979)', 'OBD standard (SAE J1979)'], 'u.b.table': ['控制单元描述文件，未经实车验证', 'unit description, not verified on a car'], 'u.b.iso': ['UDS 标准 (ISO 14229)', 'UDS standard (ISO 14229)'],
    'u.b.est': ['由剩余里程估算，不是控制单元的数值', 'estimated from the distances'], 'u.x.padF': ['前制动片剩余', 'Front pads left'], 'u.x.padR': ['后制动片剩余', 'Rear pads left'],
    'u.b.bus': ['车辆总线信号', 'signal of the car\'s bus'], 'u.b.window': ['控制单元描述文件，长度已核对', 'unit description, length checked'],
    'u.v.none': ['没有可用的测量值', 'No measured values'], 'u.v.none.text': ['没有适用于该控制单元型号的数据表，不显示未经证实的数值。', 'There is no table for this type of unit; numbers without proof are not shown.'],
    'u.egs.none.text': ['变速箱型号 {0} 没有经过核对的数据表。测量值、离合器匹配值、换挡特性和温度历史只对 GSZFBCE（0F25D0）和 GSZFBHY1（0F21E0）开放。', 'There is no checked table for the gearbox type {0}. Values, clutch adaptations, shift maps and temperature history are open for GSZFBCE (0F25D0) and GSZFBHY1 (0F21E0) only.'],
    // values that are not in a catalogue
    'u.x.mileage': ['总里程', 'Mileage'], 'u.x.fuel': ['燃油箱油量', 'Fuel in the tank'], 'u.x.range': ['续航里程', 'Range'], 'u.x.cluster': ['仪表数据', 'Cluster data'],
    'u.x.cluster.note': ['组合仪表不提供 UDS 测量值。以上数据由车辆总线发送，只在显示本页时接收。', 'The cluster has no UDS measured values. These come from the car\'s bus and are received only while this page is shown.'],
    'u.x.awd': ['xDrive 状态', 'xDrive state'], 'u.x.awd.on': ['接通', 'on'], 'u.x.awd.off': ['关闭', 'off'], 'u.x.awd.note': ['扭矩由分动箱控制单元 VTG（地址 0x19）测得，不是 DSC 的数值。', 'The torque comes from the transfer case unit VTG (address 0x19), not from the DSC.'],
    'u.x.window': ['油位检查条件', 'Oil level check window'], 'u.x.tmin': ['油位检查温度，下限', 'Oil level check, lowest temperature'], 'u.x.tmax': ['油位检查温度，上限', 'Oil level check, highest temperature'],
    'u.x.rmin': ['油位检查转速，下限', 'Oil level check, lowest engine speed'], 'u.x.rmax': ['油位检查转速，上限', 'Oil level check, highest engine speed'], 'u.x.adapts': ['已完成的静态匹配次数', 'Stationary adaptations done'],
    // identification
    'u.i.name': ['标识', 'Item'], 'u.i.value': ['内容', 'Content'], 'u.i.unit': ['控制单元', 'Control unit'], 'u.i.type': ['型号', 'Type'], 'u.i.addr': ['诊断地址', 'Diagnostic address'], 'u.i.raw': ['原始数据', 'Raw data'],
    'u.i.known': ['由诊断地址和型号索引确定', 'from the diagnostic address and the type index'], 'u.i.typeless': ['型号未知', 'type unknown'],
    // faults
    'u.f.code': ['故障代码', 'Code'], 'u.f.text': ['说明', 'Description'], 'u.f.state': ['状态', 'State'], 'u.f.none': ['故障存储器中没有故障', 'No faults stored'], 'u.f.unread': ['尚未读取故障存储器', 'Fault memory not read yet'],
    'u.f.unread.text': ['只读取这个控制单元的故障存储器。全部控制单元在“故障诊断”页面读取。', 'Reads the fault memory of this control unit only. The Faults page reads every unit.'], 'u.f.read': ['读取故障存储器', 'Read fault memory'], 'u.f.busy': ['正在读取故障存储器', 'Reading the fault memory'], 'u.f.fail': ['故障存储器读取失败', 'Fault memory not read'], 'u.f.open': ['故障详情', 'Fault details'], 'u.f.notext': ['没有说明文本', 'no text'], 'u.f.info': ['信息 · {0}', 'info · {0}'], 'u.f.mem': ['存储器', 'Memory'], 'u.f.mem.fault': ['故障存储器', 'Fault memory'], 'u.f.mem.info': ['信息存储器', 'Info memory'],
    // tyres
    'u.t.FL': ['左前', 'Front left'], 'u.t.FR': ['右前', 'Front right'], 'u.t.RL': ['左后', 'Rear left'], 'u.t.RR': ['右后', 'Rear right'],
    'u.t.OK': ['传感器正常', 'sensor OK'], 'u.t.LOW': ['电池电量低', 'battery low'], 'u.t.CRITICAL': ['警告', 'warning'], 'u.t.UNKNOWN': ['状态未知', 'state unknown'], 'u.t.UNAVAILABLE': ['无数据', 'no data'], 'u.t.reading': ['读取中', 'reading'],
    'u.t.target': ['规定压力', 'Target'], 'u.t.temp': ['温度', 'Temperature'], 'u.t.dev': ['偏差', 'Deviation'], 'u.t.id': ['传感器 ID', 'Sensor ID'], 'u.t.life': ['电池剩余寿命', 'Battery life left'],
    'u.t.telegrams': ['有效报文数', 'Good telegrams'], 'u.t.rssi': ['信号强度（原始值）', 'Signal (raw)'], 'u.t.age': ['更新于', 'Updated'], 'u.t.ago': ['{0} s 前', '{0} s ago'], 'u.t.none': ['DSC 没有提供轮胎传感器数据：{0}', 'The DSC gave no tyre sensor data: {0}'],
    // gearbox
    'u.g.part': ['元件', 'Element'], 'u.g.brake': ['制动器 {0}', 'Brake {0}'], 'u.g.clutch': ['离合器 {0}', 'Clutch {0}'], 'u.g.tcc': ['变矩器锁止离合器', 'Converter clutch'], 'u.g.engage': ['挡位接合', 'Gear engagement'],
    'u.g.fill': ['充油压力修正', 'Fill pressure corr.'], 'u.g.time': ['快速充油时间修正', 'Fast fill corr.'], 'u.g.np': ['压力次数', 'Pressure n'], 'u.g.nt': ['时间次数', 'Time n'],
    'u.g.np1': ['充油压力匹配次数', 'Fill pressure evaluations'], 'u.g.nt1': ['快速充油匹配次数', 'Fast fill evaluations'], 'u.g.cold': ['冷态修正（无单位）', 'Cold correction (no unit)'], 'u.g.ncold': ['冷态匹配次数', 'Cold evaluations'],
    'u.g.nshift': ['冷态换挡次数', 'Cold shifts'], 'u.g.nstart': ['起动匹配次数', 'Start evaluations'], 'u.g.gears': ['参与的挡位', 'Applied in gears'], 'u.g.base': ['基准点修正', 'Base point'], 'u.g.nbase': ['基准点匹配次数', 'Base point evaluations'],
    'u.g.in': ['挂入压力修正', 'Engage corr.'], 'u.g.nin': ['挂入匹配次数', 'Engage evaluations'], 'u.g.out': ['脱开压力修正', 'Release corr.'], 'u.g.nout': ['脱开匹配次数', 'Release evaluations'], 'u.g.see': ['见右侧详情', 'see the details'],
    'u.g.order': ['三个数值对应的挡位（D / R）顺序未经证实，按控制单元的顺序显示。', 'Which gear (D / R) each of the three values belongs to is not proven; shown in the unit\'s order.'],
    'u.g.fix': ['数值为修正量，不是绝对值。没有公开的合格限值，因此不作评价。', 'These are corrections, not absolute values. No limits are published, so there is no verdict.'],
    'u.g.fix1': ['修正量，不是绝对值；没有公开的限值，不作评价。', 'Corrections, not absolute values; no limits are published.'], 'u.g.mapname': ['张特性图', 'maps'],
    'u.g.read': ['重新读取', 'Read again'], 'u.g.busy': ['读取中 {0} / {1}', 'Reading {0} / {1}'], 'u.g.age': ['读取于 {0}', 'read at {0}'], 'u.g.absent': ['该变速箱没有此数据', 'not on this gearbox'], 'u.g.raw': ['数据格式未知', 'layout unknown'], 'u.g.err': ['读取失败', 'read failed'],
    'u.g.unread': ['未读取', 'not read'], 'u.g.again': ['读取失败 · 仍为 {0} 的数据', 'Read failed · data of {0}'],
    'u.g.len': ['数据长度不符', 'unexpected length'],
    'u.g.shift': ['换挡', 'Shift'], 'u.g.count': ['匹配次数', 'Count'], 'u.g.min': ['最小', 'Min'], 'u.g.mean': ['平均', 'Mean'], 'u.g.max': ['最大', 'Max'], 'u.g.up': ['升挡', 'upshifts'], 'u.g.down': ['降挡', 'downshifts'], 'u.g.skip': ['跨挡降挡', 'skip downshifts'],
    'u.g.coldup': ['冷态升挡', 'cold upshifts'], 'u.g.maps': ['{0} 张特性图', '{0} maps'], 'u.g.axes': ['单位 mbar；坐标轴未知，按控制单元的顺序排列。', 'mbar; axes unknown, cells in the unit\'s order.'],
    'u.g.nocount': ['次数的对应顺序未经证实，不显示', 'the order of these counts is not proven'],
    'u.g.oil': ['变速箱油', 'Gearbox oil'], 'u.g.sub': ['电子装置', 'Electronics'], 'u.g.band': ['温度区间 {0} °C', 'Range {0} °C'], 'u.g.total': ['累计时间', 'Total time'], 'u.g.hot': ['高于 120 °C', 'Above 120 °C'], 'u.g.hours': ['运行时间（h）', 'Hours'],
    'u.g.heat': ['使用以来的累计时间，仅供参考，不是限值。', 'Accumulated since new; a history, not a limit.'], 'u.g.share': ['占比', 'Share'],
    'u.g.noheat': ['该型号的温度统计格式未知，无法显示数值。', 'This type\'s temperature record has an unknown layout; no numbers can be shown.'],
});
module.exports = require('./names');
