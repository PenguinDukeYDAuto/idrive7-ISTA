'use strict';
/** Texts of the two switches, flap and xDrive, keys sw.*: [Chinese, English]. */
const { add } = require('./strings');

add({
    'sw.t.flap': ['排气阀门', 'Exhaust flap'], 'sw.t.drive': ['xDrive 切换', 'xDrive'],
    'sw.item': ['功能', 'Function'], 'sw.cmd': ['指令', 'Command'], 'sw.now': ['当前状态', 'Now'], 'sw.send': ['正在发送', 'sending'], 'sw.go': ['执行', 'Run'], 'sw.stays': ['切换', 'Switch'],
    'state.flapOpen': ['阀门强制打开', 'Flap held open'], 'state.flapClose': ['阀门强制关闭', 'Flap held shut'], 'state.flapPause': ['阀门关闭已暂停', 'Flap hold paused'], 'state.flapSend': ['阀门指令发送中', 'Flap: sending'],

    /* ---------- exhaust flap ---------- */
    'sw.f.oem': ['交还原厂控制', 'Back to the car'], 'sw.f.open': ['强制打开并保持', 'Hold open'], 'sw.f.close': ['强制关闭并保持', 'Hold shut'],
    'sw.f.oem.t': ['发动机控制单元按自己的策略控制阀门，这是车辆的正常状态。', 'The engine unit moves the flap by its own strategy, as the car normally does.'],
    'sw.f.open.t': ['阀门保持打开，行驶中和切换到其他画面时也有效。', 'The flap stays open, also while driving and with another screen shown.'],
    'sw.f.close.t': ['阀门保持关闭，行驶中也有效。高于 4000 rpm 时自动交还，低于 3500 rpm 后再次关闭。', 'The flap stays shut, also while driving. Given back above 4000 rpm, shut again below 3500.'],
    'sw.f.s1': ['每 15 秒重发一次指令来保持', 'Sent again every 15 s to keep it'], 'sw.f.s1v': ['每 12 秒向两个控制单元重发', 'Sent to both engine units every 12 s'], 'sw.f.s2': ['关闭点火开关后自动结束，不会自动恢复', 'Ends with the ignition, never starts itself'], 'sw.f.s2a': ['关闭点火开关后结束，下次由自动控制决定', 'Ends with the ignition; then automatic again'], 'sw.f.s3': ['应用意外退出时，约 20 秒后交还', 'If the app dies: back within about 20 s'],
    'sw.f.head.open': ['强制打开排气阀门并保持？', 'Hold the exhaust flap open?'], 'sw.f.head.close': ['强制关闭排气阀门并保持？', 'Hold the exhaust flap shut?'],
    'sw.f.warn': ['排气声音和排放会改变，请遵守当地法规。', 'This changes noise and emissions: mind the local rules.'],
    'sw.f.v8': ['本车有两个发动机控制单元，但无法确认两侧阀门都能控制，因此不提供。', 'This car has two engine units, and it is not certain that both flaps can be moved: not offered.'],
    'sw.f.by': ['控制方', 'Controlled by'], 'sw.f.by.car': ['DME 自动', 'The car'], 'sw.f.by.open': ['保持打开', 'Held open'], 'sw.f.by.close': ['保持关闭', 'Held shut'], 'sw.f.by.pause': ['高转速暂停', 'Paused, high rpm'], 'sw.f.by.end': ['正在交还', 'Handing back'],
    'sw.f.pct': ['指令值回读', 'Command read back'], 'sw.f.rpm': ['发动机转速', 'Engine speed'], 'sw.f.next': ['下次重发', 'Sent again in'], 'sw.on': ['保持中', 'held'], 'sw.paused': ['已暂停', 'paused'], 'sw.current': ['当前', 'now'],
    'sw.f.done.open': ['排气阀门已强制打开', 'Exhaust flap held open'], 'sw.f.done.close': ['排气阀门已强制关闭', 'Exhaust flap held shut'], 'sw.f.fail': ['未执行', 'Not done'], 'sw.f.idle': ['阀门由车辆控制，没有保持指令。', 'The car has the flap; nothing is held.'],
    'sw.f.end.user': ['已结束保持。', 'No longer held.'], 'sw.f.end.stop': ['服务功能已关闭或已全部停止，保持结束。', 'Service functions off or Stop all: no longer held.'], 'sw.f.end.ign': ['点火开关已关闭，保持结束。', 'Ignition off: no longer held.'],
    'sw.f.end.noign': ['没有收到点火开关状态，保持结束。', 'Ignition state not received: no longer held.'],
    'sw.f.end.rpm': ['没有收到发动机转速，关闭保持已结束。', 'No engine speed received: no longer held shut.'], 'sw.f.end.link': ['诊断连接已中断，保持结束。', 'Diagnostic link lost: no longer held.'], 'sw.f.end.lost': ['发动机控制单元没有接受指令，保持结束。', 'The engine unit did not take the command: no longer held.'],

    'sw.f.end.mode': ['驾驶模式由车辆控制阀门，保持结束。', 'This driving mode leaves the flap to the car: no longer held.'],
    'sw.f.drive': ['跟随驾驶模式', 'Follow the driving mode'], 'sw.f.start': ['每次启动后自动打开', 'Open after every start'],
    'sw.f.drive.t': ['阀门随驾驶模式自动切换，应用在后台时也有效。', 'The flap follows the driving mode, also with the app in the background.'], 'sw.f.start.t': ['车辆启动后自动打开一次并保持，不需要打开本应用。', 'Opened once after the car starts, and held; this app need not be opened.'],
    'sw.f.head.drive': ['让排气阀门跟随驾驶模式？', 'Let the flap follow the driving mode?'], 'sw.f.head.start': ['每次启动后自动打开排气阀门？', 'Open the flap after every start?'],
    'sw.a.drive.1': ['运动模式打开，节能和纯电模式关闭，其他模式由车辆控制。', 'Sport opens it, Eco Pro and Electric shut it, the others leave it to the car.'], 'sw.a.start.1': ['点火开关打开后自动打开并保持，直到你手动交还或熄火。', 'Opens with the ignition and stays open until you hand it back or switch off.'],
    'sw.a.2': ['以后每次用车都会自动执行，直到在这里停用。', 'It does so on every drive, until it is switched off here.'], 'sw.a.on': ['启用', 'Switch on'], 'sw.a.stop': ['停用', 'Switch off'], 'sw.a.is': ['已启用', 'on'], 'sw.a.idle': ['服务功能已关闭', 'service off'], 'sw.a.done': ['自动控制已启用', 'Automatic control on'], 'sw.a.off': ['自动控制已停用', 'Automatic control off'],
    'sw.m.Sport': ['运动', 'Sport'], 'sw.m.Sport Boost': ['运动 Boost', 'Sport Boost'], 'sw.m.Sport+': ['运动增强', 'Sport+'], 'sw.m.Sport Individual': ['运动个性化', 'Sport Individual'], 'sw.m.Comfort': ['舒适', 'Comfort'], 'sw.m.Comfort+': ['舒适增强', 'Comfort+'], 'sw.m.Comfort Individual': ['舒适个性化', 'Comfort Individual'],
    'sw.m.Eco Pro': ['节能', 'Eco Pro'], 'sw.m.Eco Pro+': ['节能增强', 'Eco Pro+'], 'sw.m.Eco Pro Individual': ['节能个性化', 'Eco Pro Individual'], 'sw.m.Hybrid': ['混动', 'Hybrid'], 'sw.m.Hybrid Eco': ['混动节能', 'Hybrid Eco'], 'sw.m.Hybrid Comfort': ['混动舒适', 'Hybrid Comfort'], 'sw.m.Electric': ['纯电', 'Electric'], 'sw.m.Electric Individual': ['纯电个性化', 'Electric Individual'],
    'sw.a.now': ['当前：{0}', 'Now: {0}'], 'sw.a.nomode': ['尚未收到驾驶模式', 'No driving mode heard'], 'sw.a.once': ['每次启动一次', 'Once per start'],
    'sw.a.d1': ['运动：打开', 'Sport: open'], 'sw.a.d2': ['舒适、Adaptive：车辆控制', 'Comfort, Adaptive: the car'], 'sw.a.d3': ['节能、纯电：关闭', 'Eco Pro, Electric: shut'], 'sw.a.s1': ['启动后自动打开并保持', 'Opens and stays open after a start'], 'sw.a.s2': ['手动选择或全部停止后，到下次启动前不再打开', 'By hand or Stop all: not before the next start'], 'sw.a.s3': ['服务功能必须保持开放', 'Service functions have to stay enabled'],

    /* ---------- xDrive ---------- */
    'sw.x.off': ['关闭 xDrive，仅后轮驱动', 'xDrive off, rear-wheel drive'], 'sw.x.on': ['恢复 xDrive 四轮驱动', 'xDrive back on'],
    'sw.x.off.t': ['前桥不再传递驱动力，直到关闭点火开关。再次点火后，四轮驱动自动恢复。', 'No drive to the front axle until the ignition goes off. After that all-wheel drive is back by itself.'],
    'sw.x.on.t': ['立即恢复四轮驱动，不需要重新点火。', 'All-wheel drive at once, without an ignition cycle.'],
    'sw.x.on.no': ['这个型号没有验证过直接恢复的指令。关闭点火开关后再打开，四轮驱动会自动恢复。', 'Switching back was not proven on this type. Turn the ignition off and on: all-wheel drive is back by itself.'],
    'sw.x.s1': ['停车挂 P 挡，拉起驻车制动', 'Standing still in P, parking brake on'], 'sw.x.s2': ['熄火，点火开关保持打开', 'Engine off, ignition on'], 'sw.x.s2run': ['点火开关打开，发动机可以运转', 'Ignition on, the engine may run'], 'sw.x.s3': ['切换后直接启动，不要关闭点火开关', 'Then start, without switching the ignition off'],
    'sw.x.head.off': ['关闭 xDrive，改为仅后轮驱动？', 'Switch xDrive off, rear-wheel drive only?'], 'sw.x.head.on': ['恢复 xDrive 四轮驱动？', 'Switch xDrive back on?'],
    'sw.x.l1': ['仪表会显示四轮驱动提示，DSC 会存储故障码 480724。', 'The cluster shows a notice and the DSC stores fault 480724.'], 'sw.x.unproven': ['这个 DSC 型号没有实车验证记录。', 'This DSC type was not proven on a car.'],
    'sw.x.brake': ['请先拉起驻车制动，本应用读不到它的状态。', 'Apply the parking brake first: this app cannot read it.'],
    'sw.x.warn': ['湿滑路面上车尾容易侧滑，行驶中 ABS / DSC 的表现未经验证。', 'The tail steps out easily on wet roads; ABS / DSC while driving were not checked.'],
    'sw.x.mode': ['驱动方式', 'Drive'], 'sw.x.m.awd': ['四轮驱动', 'All wheels'], 'sw.x.m.rwd': ['仅后轮', 'Rear only'], 'sw.x.m.asked': ['已请求，未证实', 'Asked for'], 'sw.x.m.unknown': ['未知', 'Unknown'],
    'sw.x.is': ['前桥扭矩', 'Front torque'], 'sw.x.want': ['请求扭矩', 'Requested'], 'sw.x.type': ['DSC / 分动箱', 'DSC / transfer case'],
    'sw.x.run': ['正在发送，并读取分动箱确认 ...', 'Sending, then asking the transfer case ...'], 'sw.x.confirmed': ['已切换，分动箱已确认', 'Switched, confirmed by the transfer case'], 'sw.x.accepted': ['已接受，未证实', 'Accepted, not confirmed'], 'sw.x.unsure': ['结果未知', 'Result not known'], 'sw.x.failed': ['未切换', 'Not switched'],
    'sw.x.isOff': ['现在仅后轮驱动。请直接启动行驶，不要关闭点火开关。', 'Rear-wheel drive now. Start and drive without switching the ignition off.'], 'sw.x.isOn': ['四轮驱动已恢复。DSC 中的故障码 480724 会保留为历史记录。', 'All-wheel drive is back. Fault 480724 stays in the DSC as history.'],
    'sw.x.okOff': ['指令已接受，但分动箱没有报告变化。启动后请查看前桥扭矩。', 'Accepted, but the transfer case reports no change. Watch the front torque after starting.'], 'sw.x.okOn': ['指令已接受，但分动箱没有报告变化。重新点火可以确保恢复。', 'Accepted, but the transfer case reports no change. An ignition cycle brings it back for sure.'],
    'sw.x.by': ['是否切换成功，以分动箱的报告为准。', 'The transfer case has the last word on whether it switched.'], 'sw.x.nrc33vip': ['被拒绝。请熄火并保持点火开关打开，再试一次；仍被拒绝时进入诊断模式再试。', 'Refused. Engine off, ignition on, then again; if still refused, try diagnostic mode.'],
    'sw.x.noDsc': ['识别时 DSC 没有应答。请打开点火开关，然后重新识别控制单元。', 'The DSC did not answer when the units were identified. Ignition on, then identify again.'],
    'sw.x.lost': ['{0}。指令可能已经到达；重新点火可以确保恢复四轮驱动。', '{0}: it may have arrived. An ignition cycle brings all-wheel drive back for sure.'],
    'sw.x.nrc33': ['被拒绝：需要安全访问。请进入诊断模式再试：不踩制动，连按三次启动按钮。', 'Refused: security access. Try diagnostic mode: press Start three times without the brake.'], 'sw.x.nrc22': ['被拒绝：条件不满足。请确认已熄火、挂 P 挡并拉起驻车制动。', 'Refused: conditions not correct. Engine off, P and the parking brake on?'],
    'sw.x.absent': ['没有分动箱应答，或 DSC 不支持这项功能。本车可能是后轮驱动。', 'No transfer case answers, or the DSC lacks this function. Perhaps a rear-wheel drive car.'], 'sw.x.closed': ['这个型号的制动控制单元没有可靠的指令依据，因此不提供。', 'There is no proven command for this type of brake unit, so it is not offered.'],
    'sw.x.manual': ['没有收到选挡杆位置，无法确认挡位 P，因此不提供。', 'No selector position is sent, so P cannot be confirmed: not offered.'], 'sw.x.wait': ['正在读取 DSC 和分动箱。', 'Reading the DSC and the transfer case.'], 'sw.x.silentT': ['DSC 没有应答，将自动重试。请检查点火开关是否已打开。', 'The DSC did not answer; it is asked again. Is the ignition on?'],
    'sw.x.refused': ['DSC 拒绝了读取：{0}', 'The DSC refused to be read: {0}'],
});
