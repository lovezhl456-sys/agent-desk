// 待办和处理记录均来自会话，筛选、提醒以及打开列表不改变当前接待对象。
const approvalInbox = (() => {
  const { $, html, icon } = ui;
  const pane = $('#gateInbox');
  const bell = $('#gateBell');
  const list = $('#taskList');
  const strip = $('#updateStrip');
  const reminded = new WeakSet();
  let tasks = [],
    records = [],
    noticeTimer;

  const elapsed = (start) => Math.max(0, Math.floor((Date.now() - start) / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  const duration = (n) => pad(Math.floor(n / 60)) + ':' + pad(n % 60);
  const clock = (task) =>
    `<span class="waitTime" data-since="${task.created}">${duration(elapsed(task.created))}</span>`;

  function notice(task, overdue = false) {
    if (!$('#runtime').inert) RelayFlow.markReminder(task, overdue ? '满一分钟再次提醒' : '顶部提醒已展示');
    clearTimeout(noticeTimer);
    const reason = overdue ? '已等待 1 分钟' : task.title + '待确认';
    strip.innerHTML = `<button class="incoming" data-gate="inspect" data-task="${task.key}">
      <span>${html(task.name)} · ${html(reason)}</span><b>查看</b></button>`;
    noticeTimer = setTimeout(() => strip.replaceChildren(), 8500);
  }

  function tick() {
    for (const timer of document.querySelectorAll('[data-since]')) {
      const age = elapsed(Number(timer.dataset.since));
      timer.textContent = duration(age);
      timer.classList.toggle('warn', age >= 60);
    }
    for (const task of tasks) {
      if (reminded.has(task) || elapsed(task.created) < 60) continue;
      reminded.add(task);
      if (pane.hidden) notice(task, true);
    }
    bell.classList.toggle(
      'overdue',
      tasks.some((t) => elapsed(t.created) >= 60)
    );
  }

  function row(task) {
    const at = new Date(task.handledAt);
    const meta = `<time>${pad(at.getHours())}:${pad(at.getMinutes())}</time><span class="outcome">${task.outcome}</span>`;
    return `<button data-gate="follow" data-task="${task.key}" class="gateRow">
      ${portrait(task.id)}<strong>${html(task.name)}</strong><span>${html(task.title)}</span>
      <span class="space"></span>${meta}${icon('ChevronRight')}</button>`;
  }

  function render() {
    const focused = list.contains(document.activeElement) && document.activeElement.dataset.task;
    $('[data-gate=history] b').textContent = records.length;
    list.innerHTML =
      records.map(row).join('') || `<div class="gateEmpty">${icon('ListChecks')}暂无已处理记录</div>`;
    if (focused) list.querySelector('[data-task="' + focused + '"]')?.focus({ preventScroll: true });
  }

  function sync(sessions, active) {
    const previous = tasks;
    tasks = sessions
      .map((s) => s.approval)
      .filter(Boolean)
      .sort((a, b) => a.created - b.created);
    records = sessions.flatMap((s) => s.approvalHistory).sort((a, b) => b.handledAt - a.handledAt);
    const shown = strip.firstElementChild?.dataset.task;
    if (shown && !tasks.some((t) => t.key === shown)) strip.replaceChildren();
    for (const task of tasks) {
      if (!previous.includes(task) && task !== active.approval && elapsed(task.created) < 2) notice(task);
    }
    if (!pane.hidden) render();
    tick();
  }

  function close() {
    pane.hidden = true;
    bell.setAttribute('aria-expanded', 'false');
  }

  function visit(session) {
    close();
    if (session.approval && session.approval.key === strip.firstElementChild?.dataset.task)
      strip.replaceChildren();
  }

  function handle(action, key) {
    if (action === 'inspect' || action === 'follow')
      return (action === 'inspect' ? tasks : records).find((item) => item.key === key)?.id;
    if (action === 'close') {
      close();
      bell.focus({ preventScroll: true });
      return;
    }
    pane.hidden = false;
    bell.setAttribute('aria-expanded', 'true');
    render();
    tick();
  }

  setInterval(tick, 1000);
  return { sync, visit, close, handle, clock, isOpen: () => !pane.hidden };
})();
