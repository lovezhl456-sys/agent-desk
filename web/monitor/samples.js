// 最近 30 天的独立样例。复用工作流产生对话与事件，不触碰运行中的会话。
const monitorSamples = (() => {
  const node = typeof module !== 'undefined';
  const flow = node ? require('../flow/engine.js') : RelayFlow;
  const model = node ? require('./model.js') : monitorModel;
  const observations = node ? require('./observations.js') : monitorObservations;
  const names = [
    '叶女士',
    '白露',
    '沈明',
    '小孟',
    '许知夏',
    '李先生',
    '张琪',
    '林悦',
    '小满',
    '吴雨',
    '黎先生',
    '周航',
    '岳阳',
    '橙子',
    '王女士',
    '高原',
  ];
  const staff = ['苏宁', '江月', '徐涵', '宋然'];
  const minute = 60000;

  function example(serial, start, end, version, prior = false) {
    const seed = serial * 137 + Math.floor(serial / 7);
    const approval = serial % 3 === 0;
    const id = approval ? [0, 2, 7][Math.floor(serial / 3) % 3] : seed % 8;
    const s = flow.create(id, !approval);
    const index = serial + 30001;
    const originalOrder = s.order;
    s.name = names[seed % names.length];
    s.order = '2026' + String(10000000 + index);
    s.session = 'CS-' + (prior ? index + 10000 : index);
    s.started = start;
    if (approval) {
      flow.replayForApproval(s);
      flow.advance(s, end - 45000);
      const choice = Math.floor(serial / 3) % 8;
      if (choice === 0) flow.take(s);
      else if (choice === 1) flow.resolveApproval(s, s.approval, 'transfer');
      else if (choice === 2) flow.customer(s, '请先不要提交，我要撤回申请。');
      else if (choice === 3) {
        const edited =
          s.kind === '退款'
            ? '请您核对一下，是整单取消并原路退回 699 元吗？'
            : '想再和您确认一下，收件人和电话也要一起变更吗？';
        const text = serial % 48 === 33 ? edited : s.approval.question;
        flow.resolveApproval(s, s.approval, 'return', text);
      } else flow.resolveApproval(s, s.approval, 'approve');
      if (s.outgoing) flow.approve(s, s.outgoing);
    } else if (s.owner === 'human') {
      const text = flow.description(s).script;
      flow.adoptSuggestion(s, text);
      flow.reply(s, serial % 4 === 1 ? '感谢您的耐心等待。' + text : text);
    } else {
      const item = flow.prepare(s);
      if (item && serial % 7 === 0) {
        flow.customer(s, '我有点着急，麻烦尽快帮我核实。');
        const next = flow.prepare(s);
        if (next) flow.approve(s, next, true);
      } else if (item && serial % 11 === 0) {
        flow.approve(s, item);
        flow.recall(s, s.messages.length - 1);
      } else if (item && serial % 5 === 0) {
        flow.decline(s, item);
        flow.reply(s, item.text);
        flow.handBack(s);
      } else if (item) flow.approve(s, item, serial % 2 === 0);
    }
    const agent = staff[seed % staff.length];
    const entry = model.project(s, 'H' + (prior ? index + 10000 : index), '模拟历史', end, agent);
    const fix = (text) => text?.replaceAll('苏宁', agent).replaceAll(originalOrder, s.order);
    const offset = Math.min(12 + (seed % 97), Math.floor((end - start) / 2000)) * 1000;
    for (const a of entry.approvals) {
      a.at = a.task.created = end - offset - 1000;
      a.task.handledAt = end - 1000;
      a.task.reminders = [{ label: '顶部提醒已展示', at: a.at }];
      if (offset >= 60000) a.task.reminders.push({ label: '满一分钟再次提醒', at: a.at + 60000 });
      if (a.actor !== '系统' && a.action !== '直接接管')
        a.task.reminders.push({ label: '坐席打开确认浮窗', at: a.at + Math.floor(offset * 0.65) });
      a.task.reminders.sort((a, b) => a.at - b.at);
      if (a.actor === '苏宁') a.actor = a.task.actor = agent;
    }
    // 同一条时间线生成会话和操作的时间，防止消息晚于其后的审批或早于审批结果。
    const messages = entry.row.messages;
    const request = entry.approvals[0];
    const length = request?.messageCount ?? messages.length;
    const span = (request?.at ?? end) - start;
    const positionTime = (index) => start + Math.floor((span * index) / length);
    const sentAt = (index) =>
      index < length ? positionTime(index) : index === length ? request.task.handledAt : end;
    messages.forEach((m, i) => {
      m.at = sentAt(i);
      m.time = model.time(m.at);
      if (m.snapshot) m.snapshot.version = version;
      m.text = fix(m.text);
    });
    entry.actions.forEach((event) => {
      if (event.messageIndex != null) event.at = sentAt(event.messageIndex);
      else if (request && event.messageCount >= length) event.at = request.task.handledAt;
      else event.at = positionTime(Math.max(0, event.messageCount - 0.5));
      event.replayed = false;
      if (event.actor === '苏宁') event.actor = agent;
      event.detail = fix(event.detail);
      if (event.delivery)
        event.delivery = { ...event.delivery, original: fix(event.delivery.original) ?? null };
    });
    for (const item of [entry.row, ...entry.actions, ...entry.approvals]) {
      item.snapshot.version = version;
    }
    entry.row.at = start;
    entry.row.evolution = observations.evolution(messages, entry.actions);
    return entry;
  }

  // 每个本地自然日固定一个编号段。100 段轮用覆盖 30 天窗口，完整日期同时进入标注键。
  // 以首版监控演示日为基准，保留该版的会话号及场景。用日历日期避开夏令时偏移。
  function daySlot(first) {
    const d = new Date(first);
    const utc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    const days = (Date.UTC(2027, 0, 2) - utc) / 86400000;
    return ((days % 100) + 100) % 100;
  }

  const versionAt = (first) => (first < new Date(2026, 11, 21).getTime() ? 'v2.0' : 'v2.1');

  function generate(now) {
    const rows = [];
    for (let ago = 0; ago < 30; ago++) {
      const first = model.day(now, -ago);
      const slot = daySlot(first);
      const interval = (23 + ((slot * 7) % 16)) * minute;
      const until = Math.min(now - 1000, model.day(first, 1));
      const count = Math.floor((until - first) / interval);
      for (let i = 0; i < count; i++) {
        const serial = slot * 100 + i;
        // 新增样本时不可按当前总条数重新分配过去消息的时间。
        const end = first + Math.floor(interval * (i + 0.45 + ((serial * 41) % 51) / 100));
        const start = end - (125 + ((serial * 79) % 330)) * 1000;
        rows.push(example(serial, start, end, versionAt(first)));
        if (i % 5 === 2 && ago < 28) {
          const earlier = model.day(first, -2);
          const shift = first - earlier;
          rows.push(example(serial, start - shift, end - shift, versionAt(earlier), true));
        }
      }
    }
    return rows;
  }

  let cache, cachedDay;
  function read(now = Date.now()) {
    const today = model.day(now);
    if (today !== cachedDay) {
      cache = generate(now);
      cachedDay = today;
    }
    return cache;
  }
  return { generate, read };
})();
if (typeof module !== 'undefined') module.exports = monitorSamples;
