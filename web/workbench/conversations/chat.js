const chatView = (() => {
  const { $, all, html, icon, product, renderIcon } = ui,
    flow = RelayFlow;
  const chat = $('.chat'),
    draft = $('#draft');
  let lastMessages = null,
    rendered = 0;
  const roles = { customer: '模拟客户', ai: 'AI 客服', human: '苏宁 · 人工' };

  function bubble(session, msg, index) {
    if (msg.role === 'event') return '<div class="stamp event">' + html(msg.text) + '</div>';
    const ai = msg.role === 'ai',
      customer = msg.role === 'customer';
    const avatar = ai ? '<div class="robot">' + icon('Bot') + '</div>' : portrait(customer ? session.id : 8);
    const card = msg.card
      ? `<div class="order"><div class="line">订单号 ${session.order}
      <button data-act="copyOrder" aria-label="复制订单号">${icon('Copy')}</button>
      <span class="space"></span><button class="blue" data-act="openQuery">${session.status}${icon('ChevronRight')}</button></div>${product}</div>`
      : '';
    return `<div data-bubble="${index}" class="msg ${customer ? 'in' : 'ai'} ${msg.role}">${avatar}<div>
      <label>${customer ? session.name : roles[msg.role]} <time>${msg.time}</time>
      ${customer ? '' : `<button class="recall" data-recall="${index}" title="撤回此条消息">${icon('Undo2')}撤回</button>`}</label>
      <div class="bubble">${html(msg.text)}</div>${card}</div></div>`;
  }

  function bottom() {
    chat.scrollTop = chat.scrollHeight;
    $('#latest').hidden = true;
  }

  function messages(session) {
    const changed = lastMessages !== session.messages;
    const pin = changed || chat.scrollHeight - chat.scrollTop - chat.clientHeight < 68;
    if (changed) {
      lastMessages = session.messages;
      rendered = 0;
      chat.innerHTML = '<div class="stamp">今天 ' + session.messages[0].time + '</div>';
    }
    if (rendered === session.messages.length) return;
    chat.insertAdjacentHTML(
      'beforeend',
      session.messages
        .slice(rendered)
        .map((msg, i) => bubble(session, msg, rendered + i))
        .join('')
    );
    rendered = session.messages.length;
    if (pin || session.messages.at(-1).role === 'human') bottom();
    else $('#latest').hidden = false;
  }

  function canSend(session, role) {
    const allowed = role === 'customer' || session.owner === 'human';
    return allowed && Boolean(draft.value.trim());
  }

  function updateSend(session, role) {
    $('#send').disabled = !canSend(session, role);
  }

  function controls(session, role, speed, question) {
    const human = session.owner === 'human',
      customer = role === 'customer';
    const available = customer ? '' : flow.pending(session);
    const owner = $('#owner'),
      back = flow.canHandBack(session);
    const block = session.mode === 'taken' ? flow.handBackBlock(session) : '';
    owner.hidden = !flow.canTake(session) && !back && !block;
    owner.disabled = !!block;
    owner.title = block;
    owner.classList.toggle('return', back);
    if (owner.hidden) owner.replaceChildren();
    else renderIcon('#owner', human ? 'Bot' : 'Headset', human ? '交还 AI' : '接管会话');
    renderIcon('#pause', session.paused ? 'Play' : 'Pause', session.paused ? '继续' : '暂停');
    $('#pause').disabled = !available && !session.paused;
    $('[data-act="step"]').disabled = !available || !!session.outgoing;
    $('#pause').title = '暂停后续演示，已在倒计时的回复仍按时发送';
    $('#speed').textContent = speed + '×';
    all('[data-role]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.role === role));
    renderIcon(
      '#quick',
      customer ? 'MessageSquarePlus' : 'MessageSquareText',
      customer ? '填入示例' : '快捷回复'
    );
    if (customer) {
      draft.placeholder = '以客户身份输入消息…';
      $('#hint').textContent = session.outgoing ? '发送后将取消原待发回复' : '仅在当前会话模拟';
    } else if (human) {
      draft.placeholder = '输入回复，Enter 发送，Shift + Enter 换行…';
      $('#hint').textContent = '按 Enter 发送';
    } else {
      draft.placeholder = '输入回复内容，接管后可发送…';
      $('#hint').textContent = '接管后可发送';
    }
    const text = question ?? (customer ? session.customerDraft : session.draft);
    if (draft.value !== text) draft.value = text;
    $('#send').textContent = customer ? '发送客户消息' : '发送';
    updateSend(session, role);
    replyReview.render(session, customer);
  }

  function banner(session, role, tab) {
    const el = $('.request'),
      d = flow.description(session);
    el.hidden = !!session.outgoing;
    if (session.outgoing) return;
    const actor = flow.pending(session);
    el.dataset.mode = session.owner;
    let mark = 'Bot',
      title = 'AI 托管中',
      text = d.label,
      action = '',
      label = '';
    if (session.owner === 'human') {
      mark = 'Headset';
      title = '人工接待中';
      text = session.handoffReason ? '自动转入 · ' + session.handoffReason : 'AI 辅助 · ' + d.label;
      if (['verify', 'ready'].includes(session.phase) && tab !== 'ticket') {
        action = 'openTicket';
        label = '办理工单';
      } else if (session.phase === 'notify' && session.receipt)
        text = flow.canHandBack(session) ? '工单已提交，可交还 AI 跟进' : '工单已提交，请告知客户办理结果';
    } else if (flow.stage(session) === 'done') {
      title = '服务已完成';
      text = '可切换会话，或从头开始演示';
      action = 'restart';
      label = '重新演示';
    }
    if (session.requested || (session.manualResponse && !session.sideQuestion)) {
      text = session.awaitingSupplement ? '等待客户补充信息' : '等待客户澄清';
      action = 'customer';
      label = '模拟客户回复';
    }
    if (session.paused && actor) {
      title = '演示已暂停';
      action = 'pause';
      label = '继续';
    } else if (role === 'customer' && actor) {
      text = '等待您模拟客户回复';
      action = '';
      label = '';
    } else if (actor === 'customer' && session.owner === 'human') text = 'AI 仅分析 · ' + d.label;
    else if (session.requested && session.owner === 'human') text = '请核实客户需求，切换至模拟客户可更正';
    el.innerHTML =
      icon(mark) +
      '<strong>' +
      title +
      '</strong><em></em><span>' +
      html(text) +
      '</span>' +
      (action ? '<button data-act="' + action + '">' + label + icon('ChevronRight') + '</button>' : '');

    if (actor && !session.paused && role === 'staff') {
      el.insertAdjacentHTML(
        'beforeend',
        '<span class="typing" aria-label="' +
          (actor === 'ai' ? 'AI 处理中' : '客户正在输入') +
          '"><b></b><b></b><b></b></span>'
      );
    }
  }
  chat.addEventListener('scroll', () => {
    if (chat.scrollHeight - chat.scrollTop - chat.clientHeight < 36) $('#latest').hidden = true;
  });

  return { messages, bottom, controls, banner, updateSend };
})();
