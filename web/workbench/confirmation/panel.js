// 浮窗只绘制所选会话。收起状态和追问草稿与本次申请绑定，不写入普通坐席草稿。
const approvalPanel = (() => {
  const { $, html, icon } = ui;
  const { clock } = approvalInbox;
  const review = $('#gateReview');
  const restore = $('#gateRestore');
  const stage = $('.conversationStage');
  const chat = $('.chat');
  const draft = $('#draft');
  const drafts = new WeakMap();
  const actionButton = (action, label, style, key) =>
    `<button class="${style}" data-gate="${action}" data-task="${key}">${label}</button>`;

  function state(task) {
    if (!drafts.has(task)) drafts.set(task, { editing: false, collapsed: false, text: task.question });
    return drafts.get(task);
  }

  function question(session, role) {
    if (role !== 'staff' || !session.approval) return null;
    const entry = state(session.approval);
    return entry.editing ? entry.text : null;
  }

  function taskContent(task) {
    const refund = task.kind === '退款';
    const facts = refund
      ? [['退款金额', '¥ 699.00 · 原支付渠道退回']]
      : [
          ['原收货地址', '浙江省杭州市拱墅区湖滨路 ** 号'],
          ['新收货地址', task.address],
        ];
    return `<div class="gateHead">
        <h2 id="gateTitle">${icon('ClipboardCheck')}人工二次确认</h2>
        <span class="gateClient">${html(task.name)}</span>
        <span class="space"></span>
        <span class="gateAge">${icon('Clock3')}已等待 ${clock(task)}</span>
        <button data-gate="collapse" data-task="${task.key}" title="收起浮窗 (Esc)">收起${icon('ChevronDown')}</button>
      </div>
      <div class="gateBody">
        <div class="gateSubject">${icon(task.icon)}<strong>${task.title}</strong>
          <span class="gateStatus">${html(task.status)}</span>
          <span class="space"></span><span>订单 ${task.order}</span>
        </div>
        <dl class="gateFacts">${facts.map(([key, value]) => `<dt>${key}</dt><dd>${html(value)}</dd>`).join('')}</dl>
        <p>${html(task.effect)}</p>
      </div>
      <div class="reviewActions">
        ${actionButton('transfer', icon('Headset') + '转人工接待', 'transferAction', task.key)}
        ${actionButton('reject', icon('PencilLine') + '退回补充', 'decline', task.key)}
        ${actionButton('approve', icon('Check') + task.action, 'primary', task.key)}
      </div>`;
  }

  // 给浮窗下方的消息留足滚动空间。查看历史时保留阅读位置，原先在末尾才跟随末尾。
  function reserveSpace() {
    const height = review.hidden ? restore.offsetHeight : review.offsetHeight;
    const reserved = height ? height + 14 : 0;
    if (stage.style.getPropertyValue('--reserve') === reserved + 'px') return;
    const atEnd = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 6;
    stage.style.setProperty('--reserve', reserved + 'px');
    if (atEnd) chat.scrollTop = chat.scrollHeight;
  }

  function showWindow(task) {
    const expanded = !!task && !state(task).collapsed;
    const collapsed = !!task && state(task).collapsed;
    if (expanded && !$('#runtime').inert) RelayFlow.markReminder(task, '坐席打开确认浮窗');
    review.hidden = !expanded;
    restore.hidden = !collapsed;
    if (expanded && review.dataset.task !== task.key) {
      review.innerHTML = taskContent(task);
      review.dataset.task = task.key;
    }
    if (!expanded) {
      review.replaceChildren();
      delete review.dataset.task;
    }
    if (collapsed) {
      restore.dataset.task = task.key;
      restore.innerHTML =
        icon('ClipboardCheck') + html(task.title) + clock(task) + '<b>展开确认</b>' + icon('ChevronUp');
    } else {
      restore.replaceChildren();
      delete restore.dataset.task;
    }
    reserveSpace();
  }

  function visit(session) {
    if (session.approval) state(session.approval).collapsed = false;
  }

  function collapse(task, collapsed) {
    if (!task || state(task).editing) return;
    state(task).collapsed = collapsed;
    const focusWindow = review.contains(document.activeElement) || document.activeElement === restore;
    showWindow(task);
    if (focusWindow) (collapsed ? restore : $('[data-gate=collapse]')).focus({ preventScroll: true });
  }

  function save(task) {
    state(task).text = draft.value;
    const empty = !draft.value.trim();
    $('#send').disabled = empty;
    $('#hint').textContent = empty ? '请输入追问内容' : '退回后 20 秒自动发送';
    $('[data-gate=restore]').disabled = draft.value === task.question;
  }

  function render(session, role) {
    const task = session.approval;
    const staff = role === 'staff';
    const editing = question(session, role) !== null;
    $('footer').classList.toggle('deciding', editing);
    $('#gateClock').hidden = !editing;
    $('#gateEdit').hidden = !editing;
    $('[data-gate=cancelReject]').hidden = !editing;
    draft.setAttribute('aria-label', editing ? '发给' + session.name + '的追问' : '消息内容');
    if (task && staff) $('.request').hidden = true;
    showWindow(staff && !editing ? task : null);
    if (!editing) {
      $('#gateClock').replaceChildren();
      if (task && !staff) $('#hint').textContent = '申请尚未提交';
      return;
    }
    $('[data-role=staff]').textContent = '编辑追问';
    $('#gateClock').innerHTML = icon('Clock3') + '已等待' + clock(task);
    draft.placeholder = '输入需要客户补充或核对的信息…';
    $('#send').textContent = '退回并追问';
    save(task);
  }

  function edit(task, editing) {
    state(task).editing = editing;
    state(task).collapsed = false;
  }

  function restoreQuestion(task) {
    draft.value = task.question;
    save(task);
    draft.focus({ preventScroll: true });
  }

  const sizeObserver = new ResizeObserver(reserveSpace);
  sizeObserver.observe(review);
  sizeObserver.observe(restore);
  return { visit, render, question, save, edit, restoreQuestion, collapse, isOpen: () => !review.hidden };
})();
