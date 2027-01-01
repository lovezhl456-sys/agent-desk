// 每个已展示的待发稿拥有独立的截止时间，不受演示速度、当前标签或所选会话影响。
const replyReview = (() => {
  const flow = RelayFlow;
  const { $, all, icon, html } = ui;
  const timers = new Map();
  let visible = null;
  const remaining = (item) => Math.max(0, item.deadline - Date.now());
  const seconds = (item) => Math.ceil(remaining(item) / 1000);

  function tick() {
    if (visible) {
      const n = seconds(visible);
      const label = n + ' 秒后自动发送';
      if ($('#countdown').textContent !== label) $('#countdown').textContent = label;
      $('footer').classList.toggle('ending', n <= 5);
      $('#timeLeft').style.transform = 'scaleX(' + remaining(visible) / flow.windowMs + ')';
    }
    for (const el of all('[data-due]')) {
      const label = '待发 ' + seconds({ deadline: Number(el.dataset.due) }) + 's';
      if (el.textContent !== label) el.textContent = label;
    }
  }

  // 只有新稿或取消时才重建定时器；迟到的回调必须同时匹配会话实例和原稿。
  function sync(sessions, onSent) {
    for (const [session, job] of timers) {
      if (sessions[session.id] !== session || session.outgoing !== job.item) {
        clearTimeout(job.timer);
        timers.delete(session);
      }
    }
    for (const session of sessions) {
      const item = session.outgoing;
      if (!item || timers.has(session)) continue;
      const job = { item };
      function due() {
        if (timers.get(session) !== job || sessions[session.id] !== session || session.outgoing !== item)
          return;
        const now = Date.now();
        if (now < item.deadline) {
          job.timer = setTimeout(due, item.deadline - now);
          return;
        }
        timers.delete(session);
        if (flow.expire(session, item, now)) onSent(session);
      }
      job.timer = setTimeout(due, remaining(item));
      timers.set(session, job);
    }
    tick();
  }

  function render(session, customer) {
    const item = session.outgoing,
      reviewing = !!item;
    const footer = $('footer');
    footer.classList.toggle('reviewing', reviewing);
    footer.classList.toggle('simulating', customer);
    if (!reviewing) footer.classList.remove('ending');
    $('#reviewBox').hidden = !reviewing;
    $('#autoClock').hidden = !reviewing;
    $('#draft').hidden = reviewing && !customer;
    $('.send').hidden = reviewing && !customer;
    $('[data-role="staff"]').textContent = reviewing ? 'AI 拟回复' : '坐席回复';
    if (visible !== item) {
      visible = item;
      $('#reviewBox').innerHTML = !item
        ? ''
        : `<div class="reviewText" aria-live="polite">${html(item.text)}</div>
        ${item.card ? '<div class="attached">' + icon('ShoppingBag') + '附订单卡片 · ' + session.order + '</div>' : ''}
        <div class="reviewActions">
          <span>${icon('Bot')}仅坐席可见</span>
          <button class="decline" data-review="decline" title="撤回待发话术并转人工">${icon('Headset')}不发送并接管</button>
          <button class="primary" data-review="approve">${icon('SendHorizontal')}确认发送</button>
        </div><div class="timeTrack"><div id="timeLeft"></div></div>`;
    }
    tick();
  }
  setInterval(() => {
    if (timers.size) tick();
  }, 200);
  return { render, sync, seconds };
})();
