// 在动作发生时保留节点、分支和风险，后续场景切换不能改写这些信息。
const RelayActivity = (() => {
  const scenes = typeof module !== 'undefined' ? require('./scenes.js') : RelayScenes;
  const codes = {
    改址: 'ADDR',
    退款: 'REF',
    换货: 'SWAP',
    发票: 'INV',
    保修: 'CARE',
    库存: 'STOCK',
    投诉: 'CASE',
    发货: 'SHIP',
  };

  // 同一轮客户发言只计算一次意图排序，坐席选场景后仍保留当时的路由依据。
  const rankings = new WeakMap();
  function route(session) {
    const input = session.messages.findLast((m) => m.role === 'customer');
    if (!input) return null;
    if (!rankings.has(input)) {
      const candidates = scenes.rankIntents(session).map(({ kind, title, score, reason }) => ({
        kind,
        title: kind === '改址' ? '修改收货地址' : title,
        score,
        reason,
      }));
      const { title } = scenes.profile(session, session.detected);
      rankings.set(input, { title, candidates, text: input.text });
    }
    return rankings.get(input);
  }

  function snapshot(session, node) {
    const { kind, title, status, phase, mode, check, unavailable } = session;
    const { mood, risk, reason } = scenes.assess(session);
    return {
      kind,
      title,
      status,
      phase,
      mode,
      check,
      unavailable,
      mood,
      risk,
      reason,
      node,
      trail: [...session.trail],
      route: route(session),
      fact: session.fact,
      canvas: 'WF-' + codes[kind],
      version: 'v2.1',
    };
  }

  function record(session, node, group, action, detail, actor = '苏宁', at = Date.now()) {
    const event = {
      group,
      action,
      detail,
      actor,
      at,
      snapshot: snapshot(session, node),
      messageCount: session.messages.length,
    };
    session.interactions.push(event);
    return event;
  }

  // 发送操作在写入消息之前记录。保留原稿和发送位置，后续不按文案或分钟猜测对应关系。
  function linkReply(event, source) {
    event.messageIndex = event.messageCount;
    event.delivery = {
      direction: source?.direction || '自主回复',
      original: source?.original ?? null,
      edited: source?.original != null ? source.original !== event.detail : null,
      approvalKey: source?.approvalKey,
    };
  }
  // 预置对话在打开页面前已发生，避免把回放动作当成坐席刚刚点击。
  function markReplay(session, from, until) {
    const total = session.messages.length;
    const stamp = (index) => until - (total - index) * 1000;
    for (const entry of session.interactions.slice(from)) {
      entry.replayed = true;
      entry.at = stamp(entry.messageIndex ?? entry.messageCount - 0.5);
    }
    for (const [index, message] of session.messages.entries()) {
      message.replayAt = stamp(index);
    }
  }
  return { snapshot, record, linkReply, markReplay };
})();
if (typeof module !== 'undefined') module.exports = RelayActivity;
