// 每个标记绑定触发它的消息或申请。新一轮任务不会继承“稍后”或“已关注”。
const taskView = (() => {
  const { $, icon, html } = ui;
  const { task, labels } = RelayFlow.collaboration;
  const later = new WeakSet(),
    seen = new WeakSet();
  const symbols = {
    forced: 'Headset',
    approval: 'ClipboardCheck',
    reply: 'MessageSquareText',
    risk: 'CircleAlert',
    watch: 'Bell',
  };
  const shortcuts = { forced: '转人工', approval: '待确认', reply: '待回复' };
  let type = '',
    order = 'priority',
    pending = [];
  const get = (s) => {
    const t = task(s);
    return t && !seen.has(t.source) ? t : null;
  };
  function flag(s) {
    const t = get(s);
    if (!t) return '';
    const wait = t.required ? approvalInbox.clock({ created: t.at }) : '';
    return `<span class="approvalFlag" data-kind="${t.type}">${icon(symbols[t.type])}
      ${t.type === 'approval' ? '待确认' : t.label}${wait}${later.has(t.source) ? ' · 稍后' : ''}${icon('ChevronRight')}</span>`;
  }
  function summary(sessions, filter) {
    pending = sessions.map((s) => ({ s, t: get(s) })).filter(({ t }) => t);
    const count = pending.filter(({ t }) => t.required).length;
    $('#pendingCount').textContent = $('#bellNumber').textContent = count;
    $('#gateBell').setAttribute('aria-label', '查看左侧待办 · ' + count + ' 项需要处理');
    $('#gateBell').classList.toggle('emptyBell', !count);
    document.title = (count ? '(' + count + ' 待办) ' : '') + 'Relay · 人机协同工作台';
    const groups = Object.keys(shortcuts).map((key) => {
      const list = pending.filter(({ t }) => t.type === key);
      return `<button data-task-type="${key}" data-kind="${key}" title="${labels[key]}">${icon(symbols[key])}${shortcuts[key]} <b>${list.length}</b></button>`;
    });
    const active = filter === 'tasks';
    const focus = pending.filter(({ t }) => !t.required).length;
    const deferred = pending.filter(({ t }) => later.has(t.source)).length;
    const options = [
      ['', '全部待办'],
      ...Object.entries(shortcuts).map(([k]) => [k, labels[k]]),
      ['focus', '仅关注 ' + focus],
      ['later', '稍后处理 ' + deferred],
    ];
    $('#taskBar').innerHTML = active
      ? `<div class="taskSelect">
      <select aria-label="任务类型" id="taskType">${options.map(([v, l]) => `<option value="${v}" ${v === type ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select aria-label="任务排序" id="taskOrder"><option value="priority">按优先级</option>
      <option value="time" ${order === 'time' ? 'selected' : ''}>按等待时长</option></select></div>
      <div class="taskLinks"><button data-task-type="focus">仅关注 ${focus}</button><button data-task-type="later">稍后 ${deferred}</button>
      <span class="space"></span><button data-gate="history">确认记录</button></div>`
      : `<div class="taskCounts">${groups.join('')}</div>`;
    $('#taskQueue').hidden = !active;
    $('#regular').hidden = active;
  }
  function queue(selected, term) {
    const rows = pending.filter(({ s, t }) => {
      if (
        type === 'focus'
          ? t.required
          : type === 'later'
            ? !later.has(t.source)
            : type
              ? t.type !== type
              : !t.required
      )
        return false;
      const signal = RelayFlow.scenes.assess(s);
      return [
        s.name,
        s.session,
        s.order,
        s.title,
        s.short,
        t.label,
        t.reason,
        signal.risk + '风险',
        signal.mood,
      ]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
    const rank = (t) => (later.has(t.source) && type !== 'later' ? 4 : t.priority);
    rows.sort((a, b) => (order === 'priority' ? rank(a.t) - rank(b.t) : 0) || a.t.at - b.t.at);
    let previous;
    $('#taskQueue').innerHTML =
      rows
        .map(({ s, t }) => {
          const held = later.has(t.source);
          const heading = held && type !== 'later' ? '稍后处理' : t.label;
          const group =
            order === 'priority' && previous !== heading
              ? `<h3 data-kind="${t.type}">${icon(symbols[t.type])}${heading}</h3>`
              : '';
          previous = heading;
          return `${group}<section class="taskCase" data-kind="${t.type}">
        <button class="taskOpen" data-id="${s.id}" aria-pressed="${s === selected}">
          ${portrait(s.id)}<span class="taskContent">
          <span class="riskIdentity"><strong>${s.name}</strong><span>${s.short}</span>${contactView.badge(s)}</span>
          <span class="taskReason">${html(t.reason)}</span>
          <span class="rowMeta">${contactView.tags(s, true)}</span>
          ${flag(s)}</span>
        </button>
        <button class="taskMark" data-task-mark="${s.id}">${t.required ? (held ? '移回' : '稍后') : '已关注'}</button>
      </section>`;
        })
        .join('') || '<p class="empty">当前没有匹配的任务</p>';
    $('.queue small').textContent = rows.length;
  }
  function mark(session) {
    const t = get(session);
    if (!t) return;
    if (!t.required) seen.add(t.source);
    else if (later.has(t.source)) later.delete(t.source);
    else later.add(t.source);
  }
  return {
    summary,
    queue,
    flag,
    mark,
    setType(value) {
      type = value;
    },
    setOrder(value) {
      order = value;
    },
  };
})();
