// 把同一轮会话的消息、草稿和操作按编号关联。运行时不依赖监控模块。
const monitorObservations = (() => {
  const lines = {
    库存: '售前咨询',
    改址: '仓储物流',
    发货: '仓储物流',
    退款: '售后服务',
    换货: '售后服务',
    保修: '售后服务',
    发票: '财务开票',
    投诉: '投诉处理',
  };

  // 仅演示工具请求，参数和结果取自当次消息的订单、场景与阶段。
  function tools(snapshot, order) {
    const { status, kind, phase, title, check } = snapshot;
    const calls = [{ name: '查询关联订单', input: order, result: status, ms: 46 }];
    if (phase === 'intro') return calls;
    if (kind === '改址' && status === '运输中')
      calls.push({ name: '查询承运商轨迹', input: order, result: '包裹已出库', ms: 128 });
    calls.push({
      name: check,
      input: order + ' · ' + title,
      result: snapshot.unavailable ? '当前订单不适用' : snapshot.fact || status,
      ms: 82,
    });
    if (phase === 'notify' || phase === 'done')
      calls.push({ name: '查询办理结果', input: order, result: '已返回最新记录', ms: 63 });
    return calls;
  }

  function adoption(event, role) {
    const source = event?.delivery;
    if (event?.action === '到时自动发送' && source?.direction === '按原稿发送') return '未人工审核';
    if (source?.direction === '快捷回复') return '快捷回复';
    if (source?.original != null) return source.edited ? '修改后采纳' : '原文采纳';
    if (role === 'human') return '自主回复';
    return '—';
  }

  function replies({ row, actions }) {
    const { caseId, sid, name, id, order, source, agent, closedAt } = row;
    const identity = { caseId, sid, name, id, order, source, agent, closedAt };
    const bound = new Map(),
      recalled = new Map(),
      records = [];
    function add(key, role, detail, at, snapshot, review, event, intervention, messageIndex, recall) {
      const calls = role === 'ai' ? tools(snapshot, order) : [];
      records.push({
        ...identity,
        uid: caseId + '-' + key,
        isMessage: true,
        snapshot,
        businessLine: lines[snapshot.kind],
        // 撤回不覆盖原审核动作。记录后续回复的查找起点，避免把先前的坐席消息当作补发。
        reviewAction: recall ? event?.action || review : review,
        hadSuggestion: !!event?.hadSuggestion,
        followFrom: recall?.messageCount ?? event?.messageCount,
        at,
        detail,
        review,
        messageIndex,
        eventId: event?.uid,
        delivery: event?.delivery,
        author: role === 'ai' ? 'AI 客服' : '人工坐席',
        actor: event?.actor || (role === 'ai' ? 'AI' : agent),
        adoption: adoption(event, role),
        intervention: intervention || '—',
        calls,
        toolState: calls.length ? '有调用' : '无调用',
      });
    }
    function approvalReason(source) {
      if (!source?.approvalKey) return '';
      return source.direction === '重新询问澄清' ? '二次确认退回补充' : '人工二次确认';
    }
    for (const e of actions) {
      if (e.messageIndex != null) bound.set(e.messageIndex, e);
      if (e.recalledIndex != null) recalled.set(e.recalledIndex, e);
      if (e.reviewId && !e.delivery) {
        add(
          'Q' + e.reviewId,
          'ai',
          e.cancelledDraft || e.detail,
          e.at,
          e.snapshot,
          e.cancelledDraft ? '接管取消' : e.action,
          e,
          e.intervention
        );
      }
    }
    let reason = '';
    row.messages.forEach((m, index) => {
      const event = bound.get(index);
      if (event?.group === '接管') reason = event.intervention;
      if (event?.group === '交还') reason = '';
      const recall = recalled.get(index);
      const role = recall?.recalledRole || m.role;
      if (role !== 'human' && role !== 'ai') return;
      const status = recall ? '已撤回' : event?.action || (role === 'ai' ? '托管回复' : '坐席发送');
      const cause =
        event?.intervention ||
        approvalReason(event?.delivery) ||
        (role === 'human' ? reason || (m.mode === 'direct' ? '直接人工' : '') : '');
      add(
        event?.reviewId ? 'Q' + event.reviewId : 'M' + index,
        role,
        recall?.detail || m.text,
        event?.at ?? m.at,
        event?.snapshot || m.snapshot,
        status,
        event,
        cause,
        index,
        recall
      );
    });
    const draft = row.pending;
    if (draft)
      add(
        'Q' + draft.reviewId,
        'ai',
        draft.text,
        draft.at,
        row.snapshot,
        '待发送',
        null,
        approvalReason(draft.source || draft)
      );
    return records;
  }

  function evolution(messages, actions) {
    const changes = [];
    const add = (snap, index, text, at, eventId) => {
      const prior = changes.at(-1);
      const { risk, mood, reason } = snap;
      if (prior && prior.mood === mood && prior.risk === risk) return;
      const delta = [];
      if (prior && prior.mood !== mood) delta.push(prior.mood + ' → ' + mood);
      if (prior && prior.risk !== risk) delta.push(prior.risk + '风险 → ' + risk + '风险');
      changes.push({ index, text, at, eventId, mood, risk, reason, delta });
    };
    const manual = actions.filter((e) => e.action === '手动切换场景');
    const auto = new Set(actions.filter((e) => e.action === '自动切换场景').map((e) => e.messageIndex));
    for (let i = 0; i <= messages.length; i++) {
      for (const e of manual) if (e.messageCount === i) add(e.snapshot, i, e.detail, e.at, e.uid);
      const m = messages[i];
      // 自动切换的系统行在来信前插入，情绪和风险变化归到该条来信。
      if (!m?.snapshot || auto.has(i)) continue;
      add(m.snapshot, i, m.text, m.at);
    }
    return changes;
  }

  // 仅不同会话号可构成重复咨询。重置演示生成的同号轮次不计入。
  function markRepeats(rows) {
    const last = new Map();
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i];
      const key = JSON.stringify([r.name, r.order, r.snapshot.title]);
      const prior = last.get(key);
      const repeat = prior && prior.sid !== r.sid && r.at - prior.at <= 7 * 86400000;
      r.repeat = repeat ? '重复咨询' : '首次咨询';
      r.priorSid = repeat ? prior.sid : '';
      last.set(key, r);
    }
  }
  // 首次打开浮窗或直接处理，取最早的坐席动作。系统失效和展示通知都不算响应。
  function responseMs({ task, actor, at }) {
    const opened = task.reminders.find((e) => e.label === '坐席打开确认浮窗')?.at;
    const handled = actor !== '系统' && actor !== '—' ? task.handledAt : null;
    const first = Math.min(opened ?? Infinity, handled ?? Infinity);
    return Number.isFinite(first) ? Math.max(0, first - at) : null;
  }
  return { lines, replies, evolution, markRepeats, responseMs };
})();
if (typeof module !== 'undefined') module.exports = monitorObservations;
