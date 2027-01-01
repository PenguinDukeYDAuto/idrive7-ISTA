'use strict';
/**
 * The app's texts, Chinese and English side by side: S.add({ key: [zh, en] }), tr('key', a, b) fills {0} {1}.
 * Drawn literally (the kit's word-by-word translation must not touch them). Every Chinese character has to be in the
 * diagnostic glyph atlas (test_ista.js checks); it lacks 六 勿 扑 拓 树 筛.
 */
const table = Object.create(null);
let lang = 'zh';
function add(t) {
    Object.keys(t).forEach((k) => {
        if (table[k] && (table[k][0] !== t[k][0] || table[k][1] !== t[k][1])) throw new Error('ista text twice: ' + k);
        table[k] = t[k];
    });
}
function tr(key) {
    const e = table[key];
    let s = e ? e[lang === 'zh' ? 0 : 1] : key;
    for (let i = 1; i < arguments.length; i++) s = s.split('{' + (i - 1) + '}').join(String(arguments[i]));
    return s;
}
/** a [zh, en] pair that is not in the table */
const pick = (pair) => (Array.isArray(pair) ? pair[lang === 'zh' ? 0 : 1] : pair);
add({
    subtitle: ['Integrated Service Technical Application', 'Integrated Service Technical Application'],
    'tab.tree': ['控制单元', 'Units'], 'tab.service': ['服务功能', 'Service'], 'tab.faults': ['故障诊断', 'Faults'], 'tab.eng': ['工程功能', 'Engineering'],
    'state.demo': ['演示数据', 'DEMO DATA'], 'state.online': ['在线', 'Online'], 'state.offline': ['无诊断连接', 'No diagnostic link'],
    'state.scan': ['正在识别', 'Identifying'], 'state.read': ['只读', 'Read only'], 'state.write': ['服务已开放', 'Service enabled'], 'state.parked': ['车辆休眠', 'Car asleep'], 'state.unasked': ['控制单元未识别', 'Not identified'],
    'k.turn': ['旋钮', 'Turn'], 'k.press': ['按下', 'Press'], 'k.side': ['左右', 'Left/right'], 'k.back': ['BACK', 'BACK'], 'k.up': ['上推', 'Up'], 'k.left': ['左推', 'Left'], 'k.right': ['右推', 'Right'],
    'h.select': ['选择', 'select'], 'h.run': ['执行', 'run'], 'h.open': ['进入', 'open'], 'h.page': ['切换页面', 'change page'], 'h.leave': ['退出', 'leave'], 'h.tabs': ['导航栏', 'menu'],
    'h.detail': ['详情', 'details'], 'h.back': ['返回列表', 'back to the list'],
    ok: ['确定', 'OK'], cancel: ['取消', 'Cancel'], close: ['关闭', 'Close'], none: ['—', '—'],
    'chk.write': ['服务功能已开放', 'Service enabled'], 'chk.ign': ['点火开关已打开', 'Ignition on'], 'chk.engine': ['发动机已熄火', 'Engine off'],
    'chk.engineOn': ['发动机运转', 'Engine running'], 'chk.still': ['已停车', 'Standing still'], 'chk.park': ['挡位 P', 'Selector in P'], 'chk.link': ['诊断连接正常', 'Diagnostic link'], 'chk.panic': ['未触发全部停止', 'Stop all is off'],
    'chk.free': ['其他操作正在执行', 'Another job is running'], 'chk.unknown': ['黄色标记的数据车辆没有发送，或已过期，因此不能执行。', 'The car does not send what is marked amber, or not lately, so this cannot be run.'],
    'err.silent': ['无响应', 'no answer'], 'err.held': ['车辆休眠，未发送', 'not sent, the car is asleep'], 'err.link': ['诊断连接不可用', 'no diagnostic link'],
    'err.blocked': ['条件不满足，未发送', 'conditions not met, not sent'], 'err.refused': ['被拒绝：{0}', 'refused: {0}'], 'err.transport': ['传输层忙或拒绝', 'transport busy or refused'], 'err.busy': ['其他操作正在执行，请稍候', 'another job is running, please wait'],
    'nrc.10': ['一般拒绝', 'general reject'], 'nrc.11': ['不支持该服务', 'service not supported'], 'nrc.12': ['不支持该子功能', 'sub-function not supported'], 'nrc.13': ['长度错误', 'bad length'],
    'nrc.21': ['控制单元忙', 'busy'], 'nrc.22': ['条件不满足', 'conditions not correct'], 'nrc.31': ['超出范围', 'out of range'], 'nrc.33': ['需要安全访问', 'security access denied'],
    'nrc.72': ['编程失败', 'programming failure'], 'nrc.7E': ['当前会话不支持', 'not in this session'], 'nrc.7F': ['当前会话不支持', 'not in this session'], 'nrc.88': ['车速过高', 'vehicle speed too high'],
});
module.exports = { add, tr, pick, table, set lang(v) { lang = v === 'en' ? 'en' : 'zh'; }, get lang() { return lang; } };
