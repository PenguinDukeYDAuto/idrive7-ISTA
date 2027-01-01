'use strict';
/** Texts of the report for the customer, keys rp.*: [Chinese, English]. What is in the code itself is from here too. */
require('./strings').add({
    'rp.tab': ['检测报告', 'Report'], 'rp.head': ['报告内容', 'What the code says'], 'rp.page': ['第 {0} / {1} 页', 'Page {0} of {1}'], 'rp.prev': ['上一页', 'Previous'], 'rp.next': ['下一页', 'Next'], 'rp.again': ['重新生成', 'Make again'],
    'rp.how1': ['用手机相机', 'Scan it with'], 'rp.how2': ['或微信扫码', 'a phone camera'], 'rp.how3': ['每一页都要扫', 'Scan every page'], 'rp.wait': ['正在收集车辆数据 ...', 'Collecting the values of the car ...'], 'rp.wait.faults': ['正在读取故障存储器 ...', 'Reading the fault memories ...'],
    'rp.more': ['还有 {0} 行，见二维码', '{0} more lines, see the code'], 'rp.fail': ['二维码生成失败', 'The code could not be made'], 'h.rp.again': ['重新生成', 'make again'], 'h.rp.page': ['翻页', 'turn pages'],
    'rp.title': ['车辆检测报告', 'Vehicle report'], 'rp.demo': ['（演示数据，不是真实车辆）', '(demo data, not a real car)'], 'rp.date': ['日期：{0}', 'Date: {0}'], 'rp.km': ['里程：{0} km', 'Mileage: {0} km'],
    'rp.s.faults': ['== 故障存储器 ==', '== Fault memory =='], 'rp.s.cc': ['== 检查控制信息 ==', '== Check Control =='], 'rp.s.batt': ['== 12 V 蓄电池 ==', '== 12 V battery =='], 'rp.s.engine': ['== 发动机 ==', '== Engine =='], 'rp.s.cbs': ['== 保养 ==', '== Service =='],
    'rp.read': ['读取时间：{0}', 'Read: {0}'], 'rp.saved': ['以下为 {0} 保存的结果', 'The following was saved on {0}'], 'rp.nofaults': ['未读取', 'Not read'], 'rp.off': ['读取时点火开关没有打开，多数控制单元没有应答，结果不完整。', 'Read with the ignition off, when most units do not answer: not complete.'], 'rp.info': ['其中 {0} 条为信息记录，不是故障', '{0} of them are information entries, not faults'], 'rp.new': ['新增', 'new'], 'rp.ignore': ['可忽略', 'can be ignored'],
    'rp.cc.none': ['没有激活的信息', 'No active message'], 'rp.cc.no': ['目前没有收到数据', 'No data received so far'], 'rp.cc.names': ['车辆没有说明哪些信息处于激活状态，以下为收到的名称：', 'The car does not say which are active. Names received:'], 'rp.no': ['没有读到', 'Not read'],
    'rp.volt': ['电压 {0} V', 'Voltage {0} V'], 'rp.soc': ['充电状态 {0} %', 'Charge {0} %'], 'rp.soh': ['健康状态 {0} %', 'Health {0} %'], 'rp.coolant': ['冷却液 {0} °C', 'Coolant {0} °C'], 'rp.oil': ['机油 {0} °C', 'Oil {0} °C'],
    'rp.due': ['已到期', 'overdue'], 'rp.avail': ['可用度 {0} %', '{0} % left'], 'rp.availEst': ['可用度约 {0} %（估算）', '{0} % available (estimate)'], 'rp.end': ['仅供参考，以维修车间的检查为准。', 'For information; the workshop check decides.'], 'rp.cut': ['其余 {0} 行未显示', '{0} more lines left out'],
});
