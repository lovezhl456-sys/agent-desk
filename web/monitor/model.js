// 后台只读会话数据。每轮演示独立编号，旧操作始终指向当时的会话和画布。
const monitorModel = (() => {
  const flow = typeof module !== 'undefined' ? require('../flow/engine.js') : RelayFlow;
  const pad = (n) => String(n).padStart(2, '0');
  const date = (time) => {
    const d = new Date(time);
    return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
  };
  const time = (stamp) => {
    const d = new Date(stamp);
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(':');
  };
  const stamp = (at) => date(at).slice(5) + ' ' + time(at);
  const day = (at, shift = 0) => {
    const d = new Date(at);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift).getTime();
  };
  function range(period, now, start, end) {
    if (period === 'custom') {
      // 界面输入精确到分钟，统计使用左闭右开区间，包含结束分钟内的全部记录。
      const first = Date.parse(start.includes('T') ? start : start + 'T00:00');
      const last = Date.parse(end.includes('T') ? end : end + 'T23:59');
      return [first, Math.min(now + 1, last + 60000)];
    }
    if (period === 'yesterday') return [day(now, -1), day(now)];
    return [day(now, period === 'week' ? -6 : period === 'month' ? -29 : 0), now + 1];
  }

  function ownership(s) {
    if (s.mode === 'direct') return '直接人工';
    if (s.mode === 'taken') return '接管中';
    return s.interactions.some((e) => e.group === '交还') ? '已交还 AI' : '未接管';
  }

  // 客服归属于本轮会话，业务线取每条记录自己的场景快照。
  const observations = typeof module !== 'undefined' ? require('./observations.js') : monitorObservations;
  const { lines } = observations;
  function project(s, key, source = '运行时', closedAt = null, agent = '苏宁') {
    const identity = {
      caseId: key,
      closedAt,
      sid: s.session,
      id: s.id,
      name: s.name,
      order: s.order,
      source,
      agent,
    };
    const snap = flow.snapshot(s);
    const row = {
      ...identity,
      uid: key,
      snapshot: snap,
      at: Math.min(s.started, s.messages[0]?.replayAt ?? s.started, s.interactions[0]?.at ?? s.started),
      ownership: ownership(s),
      businessLine: lines[snap.kind],
      messages: s.messages.map((m) => ({
        role: m.role,
        text: m.text,
        time: m.replayAt != null ? time(m.replayAt) : m.time,
        card: m.card,
        mode: m.mode,
        at: m.replayAt ?? m.at,
        snapshot: m.snapshot,
      })),
      messageTotal:
        s.messages.filter((m) => m.role !== 'event').length +
        s.interactions.filter((e) => e.recalledIndex != null).length,
      pending: !closedAt && s.outgoing ? { ...s.outgoing, at: s.outgoing.deadline - flow.windowMs } : null,
      receipt: s.receipt,
      tickets: s.tickets.map((t) => t.receipt),
    };
    const actions = s.interactions.map((e, i) => ({
      ...identity,
      ...e,
      sequence: i,
      uid: key + '-E' + (i + 1),
      businessLine: lines[e.snapshot.kind],
    }));
    if (closedAt && s.outgoing) {
      actions.push({
        ...identity,
        sequence: actions.length,
        uid: key + '-E' + (actions.length + 1),
        at: closedAt,
        snapshot: snap,
        businessLine: lines[snap.kind],
        group: '话术审核',
        action: '重置取消待发',
        detail: s.outgoing.text,
        reviewId: s.outgoing.reviewId,
        actor: '系统',
        messageCount: s.messages.length,
      });
    }
    const requests = [...s.approvalHistory];
    if (s.approval)
      requests.push(
        closedAt
          ? {
              ...s.approval,
              outcome: '已失效',
              action: '会话重置',
              handledAt: closedAt,
              handledCount: s.messages.length,
              detail: '重新演示，未提交原申请。',
              actor: '系统',
            }
          : { ...s.approval, action: '等待坐席', actor: '—' }
      );
    const approvals = requests.map((r, i) => ({
      ...identity,
      uid: key + '-A' + (i + 1),
      at: r.created,
      snapshot: r.snapshot,
      businessLine: lines[r.snapshot.kind],
      task: { ...r, reminders: r.reminders || flow.reminders(s.approval) },
      action: r.action,
      actor: r.actor,
      detail: r.detail,
      messageCount: r.messageCount,
      result: !r.outcome ? '待确认' : r.outcome === '已确认' ? '已确认' : '未确认',
    }));
    row.evolution = observations.evolution(row.messages, actions);
    return { row, actions, approvals };
  }

  function create(sessions, samples) {
    const archived = [];
    const ids = new WeakMap();
    let serial = 0;
    function identifier(s) {
      if (!ids.has(s)) ids.set(s, 'R' + ++serial);
      return ids.get(s);
    }
    function archive(session) {
      archived.unshift(project(session, identifier(session), '运行时', Date.now()));
    }
    const newest = (a, b) => b.at - a.at;

    function collect(items, includeMessages) {
      const rows = items.map((item) => item.row).sort(newest);
      observations.markRepeats(rows);
      return {
        sessions: rows,
        messages: includeMessages ? items.flatMap(observations.replies).sort(newest) : [],
        approvals: items.flatMap((item) => item.approvals).sort(newest),
        actions: items.flatMap((item) => item.actions).sort(newest),
      };
    }

    // 历史样本只在生成器换批时重新汇总。同一批数据对外提供独立数组，避免排序或质检污染缓存。
    let previousBatch, history;
    function read(options = {}, includeMessages = true) {
      // 原有调用可继续用两个布尔值控制历史和消息，监控页面按所选来源查询。
      const scope = typeof options === 'boolean' ? (options ? 'all' : 'live') : options.scope ?? 'all';
      includeMessages = options.includeMessages ?? includeMessages;
      const data =
        scope === 'history'
          ? collect([], false)
          : collect(sessions.map((s) => project(s, identifier(s))).concat(archived), includeMessages);
      if (scope === 'live') return data;
      const batch = samples();
      if (batch !== previousBatch) {
        history = collect(batch, true);
        previousBatch = batch;
      }
      for (const key of Object.keys(data)) {
        if (key === 'messages' && !includeMessages) continue;
        data[key] = data[key].length ? data[key].concat(history[key]).sort(newest) : history[key].slice();
      }
      return data;
    }
    return { read, archive };
  }

  function inRange(data, bounds) {
    const match = (row) => row.at >= bounds[0] && row.at < bounds[1];
    return Object.fromEntries(Object.entries(data).map(([key, rows]) => [key, rows.filter(match)]));
  }

  function filter(rows, criteria) {
    const word = (criteria.search || '').trim().toLowerCase();
    return rows.filter((r) => {
      for (const [key, value] of Object.entries(criteria)) {
        if (!value || key === 'search') continue;
        if (key === 'issue') {
          if (!r.issueTags?.includes(value)) return false;
        } else if ((r[key] ?? r.snapshot[key]) !== value) return false;
      }
      return (
        !word ||
        [
          r.name,
          r.sid,
          r.caseId,
          r.order,
          r.uid,
          r.snapshot.title,
          r.snapshot.canvas,
          r.snapshot.version,
          r.agent,
          r.businessLine,
          r.snapshot.route?.title,
          r.issueType,
          r.evidence,
          r.gradeState,
          r.targetUid,
          r.correct,
          r.origin,
          r.reviewer,
          r.standard,
          r.answer,
          ...(r.issueTags || []),
          r.intervention,
          r.review,
          r.priorSid,
          r.action,
          r.actor,
          r.detail,
          r.receipt,
          ...(r.tickets || []),
        ]
          .join(' ')
          .toLowerCase()
          .includes(word)
      );
    });
  }

  return { create, project, range, inRange, filter, day, date, time, stamp };
})();
if (typeof module !== 'undefined') module.exports = monitorModel;
