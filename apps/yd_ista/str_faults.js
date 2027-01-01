'use strict';
/** The texts of the fault pages. */
require('./strings').add({
    'flt.memory': ['故障存储器', 'Fault memory'], 'flt.cc': ['检查控制信息', 'Check Control'], 'flt.time': ['响应时间', 'Response times'],
    // state of a fault, and the bits of its status byte
    'flt.st.now': ['当前存在', 'Present'], 'flt.st.lamp': ['请求警告灯', 'Lamp on'], 'flt.st.pending': ['待确认', 'Pending'], 'flt.st.stored': ['已存储', 'Stored'], 'flt.st.past': ['历史记录', 'History'],
    'flt.bit0': ['故障当前存在', 'Failing now'], 'flt.bit1': ['本次行驶周期内出现过', 'Failed this drive cycle'], 'flt.bit2': ['待确认', 'Pending'], 'flt.bit3': ['已确认并存储', 'Confirmed and stored'],
    'flt.bit4': ['清除后尚未检测', 'Not tested since cleared'], 'flt.bit5': ['清除后出现过', 'Failed since cleared'], 'flt.bit6': ['本次行驶周期内尚未检测', 'Not tested this drive cycle'], 'flt.bit7': ['请求点亮警告灯', 'Warning lamp requested'],
    'flt.other': ['其他型号：', 'Other unit type: '], 'flt.many': ['{0} 个可能的说明（取决于控制单元型号）', '{0} possible texts (depends on the unit type)'], 'flt.notext': ['数据库中没有该故障的说明', 'No text for this fault in the database'],
    // the table
    'flt.code': ['故障代码', 'Code'], 'flt.text': ['说明', 'Description'], 'flt.mark': ['标记', 'Mark'], 'flt.unit': ['控制单元', 'Unit'], 'flt.state': ['状态', 'State'], 'flt.state.saved': ['状态（已保存）', 'State (saved)'],
    'flt.all': ['全部', 'All'], 'flt.sum': ['{0} 个故障，分布在 {1} 个控制单元', '{0} faults in {1} control units'], 'flt.sum.none': ['没有存储故障', 'No faults stored'], 'flt.sum.unread': ['尚未读取', 'Not read yet'],
    'flt.sum.part': ['已读取的 {0} 个中没有故障，{1} 个未读取', 'No faults in the {0} units read, {1} not read'], 'flt.sum.off': ['点火关闭时读取，没有读到故障', 'No faults, but read without the ignition'], 'flt.sum.unsure': ['没有读到故障，点火状态未知', 'No faults, ignition state not known'],
    'flt.lack.units': ['{0} 个控制单元的故障存储器未读取，结果不完整。', 'Not complete: the fault memories of {0} control units were not read.'], 'flt.lack.off': ['读取时点火开关没有打开，多数控制单元不会应答。点火后自动重新读取。', 'Read with the ignition off, when most units do not answer. Read again by itself once it is on.'],
    'flt.lack.unsure': ['车辆没有发送点火状态，无法确认结果完整。', 'The car does not send the ignition state: it is not certain that all of them answered.'],
    'flt.new': ['新增', 'new'], 'flt.ignore': ['可忽略', 'ignore'], 'flt.info': ['信息', 'info'], 'flt.unread': ['未读取', 'Not read'], 'flt.refused': ['故障存储器读取被拒绝：{0}', 'Reading refused: {0}'], 'flt.silent': ['故障存储器读取无响应', 'No answer to the reading'],
    'flt.saved': ['已保存', 'Saved'], 'flt.reading': ['正在读取', 'Reading'], 'flt.clearing': ['正在清除', 'Clearing'],
    // instead of a result
    'flt.busy.scan': ['正在读取所有控制单元的故障存储器 ...', 'Reading the fault memories of all control units ...'], 'flt.busy.count': ['{0} 个控制单元已应答', '{0} control units answered'], 'flt.busy.of': ['{0} / {1} 个控制单元已应答', '{0} of {1} control units answered'],
    'flt.none': ['已应答的 {0} 个控制单元均没有存储故障。', 'None of the {0} control units that answered has a fault stored.'], 'flt.wait': ['诊断连接就绪后自动读取。', 'Reads by itself as soon as the diagnostic link is ready.'],
    'flt.wait.units': ['正在识别控制单元，随后自动读取故障存储器。', 'Identifying the control units, the fault memories are read next.'],
    'flt.p.link': ['诊断连接不可用，无法读取故障存储器。', 'No diagnostic link: the fault memories cannot be read.'], 'flt.p.held': ['车辆处于休眠状态，未发送任何请求。请打开点火开关后重新读取。', 'The car is asleep, nothing was sent. Switch the ignition on, then read again.'],
    'flt.p.none': ['没有控制单元应答。请打开点火开关后重新读取。', 'No control unit answered. Switch the ignition on, then read again.'], 'flt.p.transport': ['诊断传输层忙或拒绝了请求，请稍后重新读取。', 'The diagnostic transport was busy or refused the request. Read again in a moment.'],
    // the panel on the right
    'flt.count': ['个故障', 'faults'], 'flt.units': ['控制单元', 'Units'], 'flt.units.v': ['{0} 个应答，{1} 个有故障', '{0} answered, {1} with faults'], 'flt.at': ['读取时间', 'Read at'], 'flt.diff': ['与上次相比', 'Since last'],
    'flt.diff.v': ['新增 {0}，消失 {1}', '{0} new, {1} gone'], 'flt.gone': ['已消失：{0}', 'Gone: {0}'], 'flt.diff.no': ['没有上次的读取结果', 'no earlier reading'], 'flt.scope': ['读取范围', 'Scope'], 'flt.scope.now': ['当前故障', 'Current faults'], 'flt.scope.all': ['包含历史故障', 'With history'],
    'flt.scope.info': ['，信息存储器', ', info memory'], 'flt.saved.note': ['上次保存的结果，不代表车辆当前状态。', 'Saved from last time, not the state of the car now.'], 'flt.partial': ['仅部分控制单元已读取', 'Only some units read'],
    'flt.bits': ['状态位', 'Status bits'], 'flt.mem': ['存储器', 'Memory'], 'flt.mem.fault': ['故障存储器', 'Fault memory'], 'flt.mem.info': ['信息存储器', 'Info memory'], 'flt.isnew': ['上次读取后新增', 'New since the last reading'], 'flt.isold': ['上次读取时已存在', 'There at the last reading'],
    'flt.ignore.note': ['BMW 服务通报 SIB 07 02 18 将其列为可忽略', 'BMW bulletin SIB 07 02 18: may be ignored'],
    // what can be done
    'flt.menu': ['操作', 'Actions'], 'flt.do.detail': ['故障详情', 'Fault details'], 'flt.do.first': ['读取全部故障', 'Read all'], 'flt.do.scan': ['重新读取全部故障', 'Read all again'], 'flt.do.read': ['重新读取 {0}', 'Read {0} again'], 'flt.do.clear': ['清除 {0} 的故障存储器', 'Clear {0} fault memory'], 'flt.do.clearall': ['清除全部故障存储器', 'Clear all fault memories'],
    'flt.do.unit': ['打开控制单元 {0}', 'Open unit {0}'], 'flt.do.again': ['重新读取', 'Read again'], 'flt.do.stop': ['停止', 'Stop'], 'flt.do.back': ['返回列表', 'Back to the list'], 'flt.do.history': ['历史故障：{0}', 'History faults: {0}'], 'flt.do.info': ['信息存储器：{0}', 'Info memory: {0}'], 'flt.yes': ['读取', 'read'], 'flt.no': ['不读取', 'not read'],
    'flt.n.scope': ['下次读取时生效。', 'Takes effect with the next reading.'], 'flt.n.clear': ['先显示条件和确认窗口，不会立即清除。', 'Shows the conditions and asks first, nothing is cleared yet.'], 'flt.n.off': ['没有可清除的故障，或尚未读取。', 'No faults to clear, or not read yet.'],
    'flt.n.detail': ['状态位、环境数据和扩展数据。', 'Status bits, snapshot and extended data.'], 'flt.n.read': ['只读取，不改变车辆状态。', 'Reads only, changes nothing in the car.'],
    'h.flt.menu': ['操作', 'actions'], 'h.flt.go': ['转到故障', 'go to the faults'], 'h.flt.measure': ['测量', 'measure'], 'h.flt.again': ['重新读取', 'read again'], 'h.flt.stop': ['停止', 'stop'],
    // clearing
    'flt.clear': ['清除故障存储器', 'Clear fault memory'], 'flt.clear.all': ['所有存有故障的控制单元', 'All control units with faults'], 'flt.clear.go': ['清除', 'Clear'], 'flt.clear.first': ['请先读取故障存储器', 'Read the fault memory first'], 'flt.clear.empty': ['没有可清除的故障', 'No faults to clear'],
    'flt.clear.one': ['将清除该控制单元中的 {0} 个故障。', 'Faults to be cleared in this unit: {0}.'], 'flt.clear.what': ['将清除 {0} 个控制单元中的 {1} 个故障，逐个控制单元执行。', 'Clears {1} faults in {0} control units, one unit after the other.'], 'flt.busy': ['正在读取或清除，请稍候', 'Reading or clearing, please wait'],
    'flt.clear.warn': ['排放就绪状态和故障环境数据将丢失，不能撤销。\n仍然存在的故障会再次出现。控制单元（包括主机）可能重新启动。', 'Readiness data and the stored fault data are lost for good.\nFaults still present come back. Units can restart, the head unit too.'],
    'flt.res': ['清除结果', 'Result'], 'flt.res.before': ['清除前', 'Before'], 'flt.res.after': ['清除后', 'After'], 'flt.res.result': ['结果', 'Result'], 'flt.res.none': ['还没有执行过清除。', 'Nothing has been cleared yet.'],
    'flt.res.wait': ['等待', 'Waiting'], 'flt.res.run': ['正在清除', 'Clearing'], 'flt.res.ok': ['已清除', 'Cleared'], 'flt.res.left': ['已清除，再次出现', 'Cleared, back again'], 'flt.res.bad': ['未清除', 'Not cleared'], 'flt.res.skip': ['未执行', 'Not done'],
    'flt.res.busy': ['请不要启动发动机，也不要关闭点火开关。', 'Do not start the engine and do not switch the ignition off.'], 'flt.res.scan': ['正在重新读取故障存储器，核对结果 ...', 'Reading the fault memories again to check the result ...'],
    'flt.res.sum': ['{0} / {1} 个控制单元已清除', '{0} of {1} control units cleared'], 'flt.res.blocked': ['条件不再满足，其余控制单元未执行。', 'The conditions were no longer met, the other units were left alone.'], 'flt.res.stopped': ['已停止，其余控制单元未执行。', 'Stopped, the other units were left alone.'],
    'flt.res.okv': ['故障存储器已清除，重新读取后没有故障。', 'Cleared, no faults in the new reading.'], 'flt.res.leftv': ['重新读取后仍有：{0}。故障原因仍然存在，需要检修。', 'Still there in the new reading: {0}. The cause has not gone and needs repair.'], 'flt.res.okwait': ['控制单元确认已清除，全部完成后重新读取核对。', 'The unit confirmed the clear. All units are read again at the end.'], 'flt.res.nov': ['控制单元确认已清除，但未能重新读取核对。', 'The unit confirmed the clear, but it could not be read again to check.'],
    'flt.res.badv': ['控制单元未清除故障（{0}）。', 'The unit did not clear ({0}).'], 'flt.res.bad22': ['部分车型的发动机、电机和制动控制单元会拒绝单独清除。', ' On some cars the engine, e-motor and brake units refuse a clear of their own.'],
    'flt.res.free': ['已无故障', 'No faults now'], 'flt.res.freev': ['控制单元没有确认清除，但重新读取后没有故障。', 'The unit did not confirm the clear, but the new reading has no faults.'], 'flt.res.show': ['显示清除过程', 'Show the clearing'], 'flt.res.skipv': ['未向该控制单元发送清除请求。', 'No clear request was sent to this unit.'], 'flt.res.waitv': ['等待执行。', 'Waiting for its turn.'], 'flt.res.runv': ['正在等待控制单元应答 ...', 'Waiting for the answer of the unit ...'],
    'flt.res.session': ['扩展会话的关闭未得到确认，约 5 秒后自动结束。', 'The end of the extended session was not confirmed; it ends by itself after about 5 s.'], 'flt.res.kept': ['清除前的故障记录已保存。', 'The faults as they were are saved.'], 'flt.res.notkept': ['清除前的故障记录未能保存。', 'The faults as they were could not be saved.'],
    // details of one fault
    'flt.d.info': ['故障说明', 'Description'], 'flt.d.snap': ['环境数据', 'Snapshot data'], 'flt.d.ext': ['扩展数据', 'Extended data'], 'flt.d.gone': ['该故障已不在故障存储器中。', 'This fault is no longer in the fault memory.'], 'flt.d.pick': ['请先在故障存储器中选择一个故障。', 'Choose a fault in the fault memory first.'],
    'flt.d.status': ['状态字节', 'Status byte'], 'flt.d.rec': ['记录', 'Record'], 'flt.d.id': ['标识符', 'ID'], 'flt.d.len': ['长度', 'Bytes'], 'flt.d.hex': ['原始数据', 'Raw data'], 'flt.d.num': ['数值', 'Number'], 'flt.d.off': ['偏移', 'Offset'],
    'flt.d.recn': ['记录 {0}', 'Record {0}'], 'flt.d.busy': ['正在读取该故障的存储数据 ...', 'Reading what the unit stored about this fault ...'], 'flt.d.err': ['读取失败：{0}', 'Reading failed: {0}'], 'flt.d.unread': ['该控制单元的故障存储器尚未读取。', 'The fault memory of this unit has not been read yet.'], 'flt.d.nosnap': ['控制单元没有为该故障存储环境数据。', 'The unit stored no snapshot data for this fault.'], 'flt.d.noext': ['控制单元没有为该故障存储扩展数据。', 'The unit stored no extended data for this fault.'],
    'flt.d.raw': ['控制单元发送的原始数据。标识符的含义、单位和换算由 BMW 定义，此处未收录，因此不作解释。', 'Raw data as the unit sent it. Meaning, unit and scaling of the identifiers are not known here, so nothing is interpreted.'],
    'flt.d.rawext': ['控制单元发送的原始数据，可能包含计数器和里程。各字节的含义未收录，因此不作解释。', 'Raw data as the unit sent it, it can hold counters and mileage. Which byte is what is not known here, so nothing is interpreted.'],
    'flt.d.more': ['该记录含 {0} 个标识符，仅第一个可以分开显示。', 'This record holds {0} identifiers, only the first can be told apart.'], 'flt.d.bytes': ['{0} 字节', '{0} bytes'], 'flt.d.first': ['控制单元存有 {0} 条记录，仅读取前 {1} 条。', 'The unit holds {0} records, only the first {1} are read.'], 'flt.d.part': ['部分记录无响应或被拒绝', 'Some records were refused or not answered'],
    // Check Control
    'flt.cc.msg': ['信息', 'Message'], 'flt.cc.from': ['来源', 'Source'], 'flt.cc.level': ['级别', 'Level'], 'flt.cc.wait': ['正在等待组合仪表的数据 ...', 'Waiting for the instrument cluster ...'], 'flt.cc.nodata': ['无数据：车辆没有提供检查控制信息。', 'No data: the car gives no Check Control messages.'],
    'flt.cc.none': ['当前没有激活的检查控制信息。', 'No Check Control message is active.'], 'flt.cc.noname': ['信息 {0}', 'Message {0}'], 'flt.cc.dtc': ['由故障触发', 'Caused by a fault'], 'flt.cc.own': ['检查控制', 'Check Control'], 'flt.cc.unknown': ['未知', 'unknown'],
    'flt.cc.list': ['车辆只提供了信息清单，没有提供哪些信息当前激活。', 'The car only gave the list of messages, not which of them are active.'], 'flt.cc.RED': ['红色', 'Red'], 'flt.cc.YELLOW': ['黄色', 'Yellow'], 'flt.cc.ORANGE': ['橙色', 'Orange'], 'flt.cc.GREEN': ['绿色', 'Green'], 'flt.cc.WHITE': ['白色', 'White'],
    'flt.cc.id': ['编号', 'Number'], 'flt.cc.hint': ['按下可转到该控制单元的故障。', 'Press for the faults of this unit.'], 'flt.cc.nof': ['该控制单元没有已读取的故障', 'No faults read from this unit'],
    // answer times
    'flt.t.avg': ['平均', 'Average'], 'flt.t.max': ['最长', 'Longest'], 'flt.t.last': ['最近', 'Last'], 'flt.t.n': ['次数', 'Count'], 'flt.t.pend': ['等待应答', 'Pending'], 'flt.t.all': ['测量全部控制单元', 'Measure all control units'], 'flt.t.ms': ['ms 平均', 'ms average'],
    'flt.t.name': ['名称', 'Name'], 'flt.t.rate': ['每秒请求数，最近 60 秒，最多 {0}', 'Requests a second, last 60 s, most {0}'], 'flt.t.note': ['向单个控制单元发送请求到收到应答的时间，仅统计本应用，不代表总线负载。', 'Time from a request to one unit to its answer, of this app only. It does not show the bus load.'],
    'flt.t.sent': ['个请求', 'requests'], 'flt.t.no': ['尚未测量', 'Not measured yet'], 'flt.t.run': ['正在测量 {0} ...', 'Measuring {0} ...'], 'flt.t.go': ['测量该控制单元', 'Measure this unit'],
});
