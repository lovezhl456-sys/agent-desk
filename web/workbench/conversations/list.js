// 列表排序和分页只改变显示，不改变会话 ID、接待权或回复时限。
const conversationList = (() => {
  const { $, all, html, icon } = ui,
    flow = RelayFlow;
  const { badge, tags } = contactView;
  let pinnedIds = new Set();

  function due(session) {
    return session.outgoing
      ? `<span data-due="${session.outgoing.deadline}">待发 ${replyReview.seconds(session.outgoing)}s</span>`
      : '';
  }

  function riskEntry(row, selected) {
    const { mood, reason, brief } = flow.scenes.assess(row);
    return `<button class="riskOpen" data-id="${row.id}" aria-pressed="${row === selected}" title="查看${row.name}的会话 · ${html(reason)}">
      ${portrait(row.id)}
      <span class="riskInfo">
        <span class="riskIdentity"><strong>${row.name}</strong><span>${row.short}</span>${badge(row)}</span>
        <span class="riskDetail"><span class="riskCause">${mood} · ${html(brief || reason)}</span>${due(row)}</span>${taskView.flag(row)}
      </span>
    </button>`;
  }
  const pageSize = 3;

  // 每个风险等级独立折叠、翻页。分组只显示风险，打开客户不会改变接待方式。
  function riskGroup(group) {
    const level = group.dataset.level;
    const bodyId = 'riskBody' + level;
    group.innerHTML = `<button class="riskToggle" aria-expanded="true" aria-controls="${bodyId}">
      ${icon('CircleAlert')}${level}风险 <b aria-live="polite"></b>
      <span class="space"></span><span class="toggleText">收起</span>${icon('ChevronUp')}
    </button>
    <div id="${bodyId}">
      <div class="riskItems"></div>
      <div class="riskPages" hidden>
        <button aria-label="上一组${level}风险会话">上一组</button><span></span>
        <button aria-label="下一组${level}风险会话">下一组</button>
      </div>
    </div>`;
    const toggle = group.firstElementChild,
      body = group.lastElementChild;
    const items = body.firstElementChild,
      pages = body.lastElementChild;
    const prev = pages.firstElementChild,
      next = pages.lastElementChild;
    let renderedRows = '';
    let page = 0,
      rows = [],
      current;
    function expand(open) {
      body.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      toggle.querySelector('.toggleText').textContent = open ? '收起' : '展开';
    }
    function paint(index) {
      const last = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
      page = Math.max(0, Math.min(index, last));
      const start = page * pageSize;
      const visible = rows.slice(start, start + pageSize);
      // 会话切换以外的刷新也可能改变接管原因或权限提示，按完整展示内容判断更新。
      const markup = visible.map((row) => riskEntry(row, current)).join('');
      if (markup !== renderedRows) {
        items.innerHTML = markup;
        renderedRows = markup;
      }
      pages.hidden = !last;
      if (last) {
        const range = visible.length === 1 ? String(start + 1) : start + 1 + '–' + (start + visible.length);
        pages.querySelector('span').textContent = range + ' / ' + rows.length;
        prev.disabled = page === 0;
        next.disabled = page === last;
      }
    }
    toggle.onclick = () => expand(body.hidden);
    prev.onclick = () => paint(page - 1);
    next.onclick = () => paint(page + 1);
    return (byRisk, selected, reset) => {
      const previous = rows;
      rows = byRisk[level];
      group.hidden = !rows.length;
      if (!rows.length) {
        renderedRows = '';
        items.replaceChildren();
        return;
      }
      if (rows.length !== previous.length) toggle.querySelector('b').textContent = rows.length;
      const changed = rows.some((row, i) => row !== previous[i]);
      const selecting = selected !== current;
      current = selected;
      if (reset || rows.some((row) => !previous.includes(row))) expand(true);
      const locate =
        (selecting || changed) && rows.includes(selected)
          ? Math.floor(rows.indexOf(selected) / pageSize)
          : page;
      paint(reset ? 0 : locate);
    };
  }
  const groups = ui.all('.riskGroup').map(riskGroup);
  const lastMessage = (session) => session.messages.findLast((m) => m.role !== 'event');

  function regularEntry(row, selected) {
    const msg = lastMessage(row);
    return `<button class="row ${selected === row ? 'selected' : ''}" data-id="${row.id}" aria-pressed="${selected === row}">
        <span class="avatar">${portrait(row.id)}${row.unread ? '<b class="unread">' + row.unread + '</b>' : ''}</span>
        <div class="summary"><div class="rowTitle"><strong>${row.name}</strong>
          ${badge(row)}${due(row) || '<time>' + msg.time + '</time>'}</div>
        <div class="preview">${html(msg.text)}</div>
        <div class="rowMeta"><span class="sceneTag" title="当前场景 · ${row.title}">${row.short}</span>${tags(row)}</div>${taskView.flag(row)}</div></button>`;
  }

  function render(sessions, selected, filter, reset = false) {
    const term = $('#search').value.trim().toLowerCase();
    const { ordered } = flow.scenes.priorityQueue(sessions);
    all('[data-filter]').forEach((button) =>
      button.setAttribute('aria-pressed', button.dataset.filter === filter)
    );
    taskView.summary(sessions, filter);
    const byRisk = { 高: [], 中: [], 低: [] };
    let count = 0;
    for (const row of ordered) {
      if (filter && filter !== row.owner) continue;
      const { mood, risk } = flow.scenes.assess(row);
      const words = [row.name, row.order, row.session, row.title, row.short, row.kind, mood, risk + '风险'];
      if (term && !words.join(' ').toLowerCase().includes(term)) continue;
      byRisk[risk].push(row);
      count++;
    }
    if (reset || byRisk.高.some((row) => !pinnedIds.has(row.id))) $('#list').scrollTop = 0;
    pinnedIds = new Set(byRisk.高.map((row) => row.id));
    $('.queue small').textContent = count;
    for (const show of groups) show(byRisk, selected, reset);
    if (filter === 'tasks') {
      $('#regular').replaceChildren();
      taskView.queue(selected, term);
      return;
    }
    $('#taskQueue').replaceChildren();
    $('#regular').innerHTML = count
      ? byRisk.低.map((row) => regularEntry(row, selected)).join('')
      : '<p class="empty">没有匹配的会话</p>';
  }
  function reveal(session) {
    const row = $('#list [data-id="' + session.id + '"][aria-pressed=true]');
    if (!row) return;
    const group = row.closest('.riskGroup');
    if (group && group.lastElementChild.hidden) group.firstElementChild.click();
    row.scrollIntoView({ block: 'nearest' });
  }

  return { render, reveal };
})();
