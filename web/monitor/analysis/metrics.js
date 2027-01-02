// 每个指标直接持有对应记录。图表、筛选后的明细与导出共用相同的集合。
const monitorAnalysis = (() => {
  const node = typeof module !== 'undefined';
  const model = node ? require('../model.js') : monitorModel;
  const { responseMs } = node ? require('../observations.js') : monitorObservations;
  const hour = 3600000;
  const count = (key, label, page, rows, unit) => ({ key, label, page, rows, unit, value: rows.length });
  function rate(key, label, page, rows, base, part, whole) {
    return {
      key,
      label,
      page,
      rows,
      base,
      part,
      whole,
      unit: '%',
      value: base.length ? (100 * rows.length) / base.length : null,
    };
  }
  function meanResponse(key, label, requests) {
    const rows = requests.filter((r) => responseMs(r) != null);
    const total = rows.reduce((sum, r) => sum + responseMs(r), 0);
    return {
      key,
      label,
      page: 'approvals',
      rows,
      unit: '秒',
      value: rows.length ? total / rows.length / 1000 : null,
    };
  }

  // 本地自然日分组允许跨月、跨年。单日查询按小时，短时段按分钟段展示。
  function buckets([start, end]) {
    const daily = end > model.day(start, 1);
    const step = end - start <= hour ? 600000 : hour;
    const ranges = [];
    let at = start;
    while (at < end) {
      const next = daily ? model.day(at, 1) : at - (at % step) + step;
      const label = daily ? model.date(at).slice(5).replace('-', '/') : model.time(at).slice(0, 5);
      ranges.push({ at, end: Math.min(next, end), label });
      at = next;
    }
    return { ranges, unit: daily ? '按日统计' : step === hour ? '按小时统计' : '每 10 分钟' };
  }
  const within = (rows, span) => rows.filter((r) => r.at >= span.at && r.at < span.end);
  const isRefused = (r) => ['拒绝发送', '取消并编辑'].includes(r.reviewAction);
  const adopted = (r) => ['原文采纳', '修改后采纳'].includes(r.adoption);
  function qualityCards(messages) {
    const ai = messages.filter((r) => r.author === 'AI 客服');
    const closed = ai.filter((r) => !['托管回复', '待发送'].includes(r.reviewAction));
    const approved = closed.filter((r) => r.reviewAction === '确认发送');
    const reviewed = closed.filter((r) => r.reviewAction === '确认发送' || isRefused(r));
    const suggested = messages.filter((r) => r.author === '人工坐席' && r.hadSuggestion);
    const sent = closed.filter((r) => r.messageIndex != null);
    return [
      count('drafts', 'AI 拟回复总量', 'messages', closed, '条'),
      rate('confirmed', '人工审核通过率', 'messages', approved, reviewed, '确认发送', '全部人工审核'),
      rate(
        'adopted',
        '建议话术采纳率',
        'messages',
        suggested.filter(adopted),
        suggested,
        '已采纳',
        '有建议的坐席回复'
      ),
      rate(
        'recalled',
        '发送后撤回率',
        'messages',
        sent.filter((r) => r.review === '已撤回'),
        sent,
        '已撤回',
        '已发送 AI 回复'
      ),
    ];
  }

  function quality({ messages }) {
    const cards = qualityCards(messages);
    const drafts = cards[0].rows;
    const outcomes = [
      ['auto', '到时自动发送', (r) => r.reviewAction === '到时自动发送'],
      ['passed', '人工确认发送', (r) => r.reviewAction === '确认发送'],
      ['cancel', '新消息取消', (r) => r.reviewAction === '新消息取消待发'],
      ['refused', '拒绝发送', isRefused],
      ['other', '接管或重置取消', (r) => ['接管取消', '重置取消待发'].includes(r.reviewAction)],
    ];
    const parts = outcomes.map(([key, label, match]) =>
      count(key, label, 'messages', drafts.filter(match), '条')
    );
    const edited = messages.filter((r) => r.adoption === '修改后采纳');
    const reviews = [count('edited', '修改后采纳', 'messages', edited, '条'), parts[3], cards[3]];
    return { cards, parts, reviews };
  }

  function reason(e) {
    if (e.action === '规则转人工') return '规则强制转人工';
    if (e.approvalKey || e.action === '浮窗转人工') return '二次确认转人工';
    if (['不发送并接管', '接管后编辑'].includes(e.action)) return '拒绝 AI 回复并接管';
    return '坐席主动接管';
  }
  // 用会话轮次而非客户或会话号去重。相同毫秒内按记录顺序处理交还与接管。
  function ownership({ sessions, actions }) {
    const facts = new Map();
    const relevant = actions.filter((e) => e.group === '接管' || e.group === '交还');
    relevant.sort((a, b) => a.at - b.at || a.messageCount - b.messageCount);
    for (const event of relevant) {
      const f = facts.get(event.caseId) || {};
      if (event.group === '交还') f.returned = true;
      else {
        f.firstIntervention ||= reason(event);
        if (f.returned) f.retaken = true;
      }
      facts.set(event.caseId, f);
    }
    return sessions.map((s) => ({ ...s, ...facts.get(s.caseId) }));
  }

  function efficiencyCards(sessions, requests) {
    const returned = sessions.filter((s) => s.returned);
    return [
      count('sessions', '接待会话总量', 'sessions', sessions, '次'),
      rate(
        'intervened',
        '人工介入率',
        'sessions',
        sessions.filter((s) => s.firstIntervention),
        sessions,
        '人工介入',
        '全部会话'
      ),
      meanResponse('response', '二次确认平均首响', requests),
      rate(
        'retaken',
        '交还后再次接管率',
        'sessions',
        returned.filter((s) => s.retaken),
        returned,
        '再次接管',
        '已交还 AI'
      ),
    ];
  }
  function efficiency(data) {
    const sessions = ownership(data);
    const cards = efficiencyCards(sessions, data.approvals);
    const causes = ['规则强制转人工', '坐席主动接管', '拒绝 AI 回复并接管', '二次确认转人工'];
    const parts = causes.map((label, i) =>
      count(
        'cause' + i,
        label,
        'sessions',
        cards[1].rows.filter((r) => r.firstIntervention === label),
        '次'
      )
    );
    const names = new Set([...sessions, ...data.approvals].map((r) => r.agent));
    const agents = [...names]
      .map((name) => {
        const own = sessions.filter((s) => s.agent === name);
        const tasks = data.approvals.filter((r) => r.agent === name);
        const [total, taken, response, again] = efficiencyCards(own, tasks);
        const quick = response.rows.filter((r) => responseMs(r) <= 30000);
        const fields = [
          total,
          count('taken', '人工介入', 'sessions', taken.rows, '次'),
          count('tasks', '二次确认', 'approvals', tasks, '项'),
          response,
          rate('quick', '30 秒内响应率', 'approvals', quick, response.rows, '30 秒内响应', '有响应的请求'),
          count('returned', '交还 AI', 'sessions', again.base, '次'),
          again,
        ];
        return {
          name,
          fields: fields.map((f) => ({ ...f, key: name + '-' + f.key, label: name + ' · ' + f.label })),
        };
      })
      .sort((a, b) => b.fields[0].value - a.fields[0].value);
    return { cards, parts, agents, sessions };
  }

  // 在统计区间内逐小时扫描申请的未处理时间，跨小时待办带入下一小时。
  // 各天同一小时取最高的实际并发量，并保留当时仍在等待的那一组申请。
  function pressure(requests, [start, end]) {
    const slots = new Map();
    let cursor = start;
    while (cursor < end) {
      const h = new Date(cursor).getHours();
      if (!slots.has(h)) slots.set(h, { label: String(h).padStart(2, '0') + ':00', items: [], peak: [] });
      cursor = cursor - (cursor % hour) + hour;
    }
    const points = [];
    for (const r of requests) {
      slots.get(new Date(r.at).getHours()).items.push(r);
      const until = Math.min(r.task.handledAt ?? end, end);
      if (until <= r.at) continue;
      points.push({ at: r.at, open: true, r }, { at: until, open: false, r });
    }
    points.sort((a, b) => a.at - b.at || Number(a.open) - Number(b.open));
    const waiting = new Set();
    for (let i = 0; i < points.length; i++) {
      const { at, open, r } = points[i];
      if (open) waiting.add(r);
      else waiting.delete(r);
      const stop = points[i + 1]?.at ?? end;
      for (let t = at; t < stop && waiting.size; t = t - (t % hour) + hour) {
        const slot = slots.get(new Date(t).getHours());
        if (slot.peak.length < waiting.size) slot.peak = [...waiting];
      }
    }
    return [...slots.values()].map(({ label, items, peak }) => ({
      label,
      points: [
        count('peak-' + label, label + ' · 待确认峰值', 'approvals', peak.reverse(), '项'),
        meanResponse('hour-' + label, label + ' · 平均首响', items),
      ],
    }));
  }

  function build(page, data, bounds) {
    const isQuality = page === 'quality';
    const result = isQuality ? quality(data) : efficiency(data);
    const { ranges, unit } = buckets(bounds);
    const samples = ranges.map((span) =>
      isQuality
        ? qualityCards(within(data.messages, span))
        : efficiencyCards(within(result.sessions, span), within(data.approvals, span))
    );
    const series = isQuality
      ? ranges.map(({ label, at }, i) => ({
          label,
          points: samples[i]
            .slice(1, 3)
            .map((p) => ({ ...p, key: p.key + '-' + at, label: label + ' · ' + p.label })),
        }))
      : pressure(data.approvals, bounds);
    const targets = new Map();
    const entries = [
      result.cards,
      result.parts,
      result.reviews || [],
      ...series.map((s) => s.points),
      ...(result.agents || []).map((a) => a.fields),
    ];
    for (const group of entries) for (const item of group) targets.set(item.key, item);
    return { ...result, series, samples, targets, unit };
  }

  function comparison(page, data, [start, end], now = Date.now()) {
    // 同长度的上个自然日区间，今天只比较到同一时刻。历史不足时不显示虚假的增降。
    const days = Math.round((model.day(end - 1, 1) - model.day(start)) / 86400000);
    const shift = (t) => {
      const d = new Date(t);
      return d.setDate(d.getDate() - days);
    };
    const bounds = [shift(start), shift(end)];
    if (bounds[0] < model.day(now, -29)) return null;
    const previous = model.inRange(data, bounds);
    const cards =
      page === 'quality'
        ? qualityCards(previous.messages)
        : efficiencyCards(ownership(previous), previous.approvals);
    return { cards, label: days === 1 ? '较昨日同期' : days === 7 ? '较上周同期' : '较上期' };
  }
  return { build, comparison };
})();
if (typeof module !== 'undefined') module.exports = monitorAnalysis;
