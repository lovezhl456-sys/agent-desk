// 异常是待核对的线索。按消息位置与操作序号归属，不按相近时间猜测。
const reviewExceptions = (() => {
  const rules = {
    场景纠正: '坐席改选路由工作流推荐的场景',
    话术撤回: '已发送的 AI 回复被撤回',
    风险升级: '客户风险由低或中升至高',
    再次接管: '交还 AI 后一分钟内再次接管',
    确认退回: '同一场景的申请在本轮会话中被退回至少两次',
    重复咨询: '同一客户在七天内就同一订单和场景再次咨询',
    回复拒发: '坐席拒发 AI 拟回复或接管后编辑',
    话术改写: '坐席修改 AI 建议后发送，或改写二次确认追问',
  };
  function detect(data, cache) {
    const messages = new Map(),
      events = new Map(),
      samples = [];
    function group(index, row) {
      if (!index.has(row.caseId)) index.set(row.caseId, []);
      index.get(row.caseId).push(row);
    }
    for (const row of data.messages) group(messages, row);
    for (const row of data.actions) group(events, row);
    for (const session of data.sessions) {
      const previous = cache?.get(session);
      if (previous && previous.priorSid === session.priorSid) {
        samples.push(...previous.rows);
        continue;
      }
      const replies = messages.get(session.caseId) || [];
      const history = events.get(session.caseId) || [];

      const rows = inspectSession(session, replies, history);
      // 只复用不可变的模拟历史。运行时的消息、接管和确认在每次刷新时重新判断。
      if (session.source === '模拟历史') cache?.set(session, { priorSid: session.priorSid, rows });
      samples.push(...rows);
    }
    return samples.sort((a, b) => b.at - a.at);
  }

  function inspectSession(session, replies, history) {
    const samples = [];
    const sentReplies = replies
      .filter((message) => message.author === 'AI 客服' && message.messageIndex != null)
      .sort((a, b) => a.messageIndex - b.messageIndex);
    const priorReply = (index) => sentReplies.findLast((message) => message.messageIndex < index);
    function add(target, kind, evidence, at, focus, triggerRisk) {
      if (!target) return;
      samples.push({
        ...target,
        uid: 'X-' + kind + '-' + target.uid + '-' + (focus?.uid || focus?.index || ''),
        targetUid: target.uid,
        eventId: target.isMessage ? target.eventId : target.uid,
        issueType: kind,
        evidence,
        at,
        originalAt: target.at,
        risk: triggerRisk ?? target.snapshot.risk,
      });
    }
    for (const reply of replies) {
      if (reply.review === '已撤回' && reply.author === 'AI 客服') {
        const recall = history.find((event) => event.recalledIndex === reply.messageIndex);
        add(reply, '话术撤回', '坐席撤回已发送的 AI 回复', recall?.at ?? reply.at);
      }
      if (['拒绝发送', '取消并编辑'].includes(reply.reviewAction))
        add(reply, '回复拒发', '坐席拒发 AI 拟回复并接管会话', reply.at);
      if (reply.adoption === '修改后采纳')
        add(reply, '话术改写', reply.delivery.direction + ' · 已修改原稿', reply.at);
    }
    for (const step of session.evolution.slice(1)) {
      if (step.risk !== '高' || !step.delta.some((change) => change.includes('→ 高风险'))) continue;
      const affected = priorReply(step.index);
      const trigger = session.messages[step.index];
      // 客户首轮追问之前可能还没有 AI 回复，保留触发来信本身，不能误标后续回复。
      if (trigger && !step.eventId)
        add(
          affected || {
            ...session,
            uid: session.caseId + '-C' + step.index,
            isMessage: true,
            author: '客户',
            messageIndex: step.index,
            snapshot: trigger.snapshot,
            detail: trigger.text,
            at: step.at,
            calls: [],
            review: '客户来信',
          },
          '风险升级',
          step.delta.join(' · '),
          step.at,
          step,
          step.risk
        );
    }
    if (session.priorSid)
      add(sentReplies[0], '重复咨询', '七天内再次咨询 · 上次 ' + session.priorSid, session.at);
    let handback;
    const returnCounts = new Map();
    // 同一毫秒可能连续发生交还、回复与接管，按本轮原始操作序号判断先后。
    for (const event of history.sort((a, b) => a.sequence - b.sequence)) {
      if (event.action === '手动切换场景') {
        add(priorReply(event.messageCount) || event, '场景纠正', event.detail, event.at, event);
      }
      if (event.group === '交还') handback = event;
      if (event.group === '接管' && handback) {
        const elapsed = event.at - handback.at;
        const reply = priorReply(event.messageCount);
        if (elapsed >= 0 && elapsed <= 60000)
          add(
            reply && reply.messageIndex >= handback.messageCount ? reply : event,
            '再次接管',
            '交还后 ' + Math.floor(elapsed / 1000) + ' 秒再次接管',
            event.at,
            event
          );
        handback = null;
      }
      if (event.action === '退回补充') {
        const total = (returnCounts.get(event.snapshot.title) || 0) + 1;
        returnCounts.set(event.snapshot.title, total);
        if (total >= 2) add(event, '确认退回', '本轮同场景已退回 ' + total + ' 次', event.at, event);
      }
    }
    return samples;
  }
  return { rules, detect };
})();
if (typeof module !== 'undefined') module.exports = reviewExceptions;
