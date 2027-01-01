// 入口只协调当前会话、角色切换、业务操作与演示调度。
(() => {
  const { $, all, html, renderIcon, toast, modal } = ui,
    flow = RelayFlow;
  const sessions = flow.cases.map((_, i) => flow.create(i, true));
  const draft = $('#draft');
  const { bottom } = chatView;
  let activeSession = sessions[0],
    tab = 'agent',
    role = 'staff',
    filter = '',
    speed = 1;
  let timer,
    generation = 0,
    queryVersion = '';
  const draftKey = () => (role === 'customer' ? 'customerDraft' : 'draft');

  function list(reset = false) {
    conversationList.render(sessions, activeSession, filter, reset);
  }

  function renderComposer() {
    chatView.controls(activeSession, role, speed);
    chatView.banner(activeSession, role, tab);
  }

  function render() {
    list();
    contactView.render(activeSession);
    all('[data-tab]').forEach((el) => {
      el.classList.toggle('current', el.dataset.tab === tab);
      $('.pane.' + el.dataset.tab).hidden = el.dataset.tab !== tab;
    });
    renderComposer();
    chatView.messages(activeSession);
    const description = flow.description(activeSession);
    sceneView.render(activeSession, description);
    graphView.render(activeSession, description);
    if (tab === 'ticket') toolsView.ticket(activeSession);
    // 保留查询输入框的焦点和未提交内容，回执发生变化时才刷新查询结果。
    const version = [activeSession.id, activeSession.kind, activeSession.tickets.length].join(':');
    if (tab === 'query' && queryVersion !== version) {
      toolsView.query(activeSession);
      queryVersion = version;
    }
  }

  // 切换接待方、会话、脚本轮次时立即撤销上一个定时事件，执行前还要核对来源。
  function schedule() {
    clearTimeout(timer);
    const version = ++generation,
      scheduledSession = activeSession,
      actor = flow.pending(activeSession);
    if (!actor || activeSession.outgoing || activeSession.paused || role === 'customer' || $('dialog').open)
      return;
    timer = setTimeout(
      () => {
        if (
          version !== generation ||
          activeSession !== scheduledSession ||
          flow.pending(activeSession) !== actor
        )
          return;
        flow.advance(activeSession);
        update();
      },
      (actor === 'ai' ? 2100 : 2850) / speed
    );
  }

  function autoSent(session) {
    if (session === activeSession) {
      update();
      bottom();
    } else {
      list();
      if (session.handoffReason) toast(session.name + '已转人工 · ' + session.handoffReason);
    }
  }

  function update(replace = false) {
    if (!activeSession.paused || replace) flow.prepare(activeSession);
    render();
    replyReview.sync(sessions, autoSent);
    schedule();
  }

  function choose(session) {
    activeSession = session;
    activeSession.unread = 0;
    role = 'staff';
    tab = 'agent';
    queryVersion = '';
    if ($('.flow.expanded')) graphView.expand();
    update();
  }

  function switchTab(next) {
    tab = next;
    if ($('.flow.expanded')) graphView.expand();
    render();
    graphView.fit();
  }

  function fill(text, as = 'staff') {
    role = as;
    activeSession[draftKey()] = text;
    renderComposer();
    schedule();
    draft.focus();
  }

  function send() {
    const text = draft.value.trim();
    if (!text) return;
    const replace = role === 'customer' && !!activeSession.outgoing;
    if (role === 'customer') {
      const before = activeSession.kind;
      flow.customer(activeSession, text);
      if (activeSession.kind !== before) {
        tab = 'agent';
        toast('已识别新场景 · ' + activeSession.title);
      }
      activeSession.customerDraft = '';
      role = 'staff';
    } else {
      if (activeSession.owner !== 'human') return toast('请先接管会话');
      flow.reply(activeSession, text);
      activeSession.draft = '';
    }
    update(replace);
    bottom();
    if (!replace) return;
    if (activeSession.handoffReason) toast('已自动转人工，原待发回复已取消');
    else if (activeSession.outgoing) toast('旧回复已取消，已按最新消息重新计时');
    else toast('旧回复已取消，已更新处理进度');
  }

  // 采纳只编辑坐席草稿，后续节点由真正发送的内容推进。
  function adopt(text) {
    if (activeSession.owner !== 'human') return;
    if (activeSession.draft.trim() && activeSession.draft !== text) {
      modal(
        '替换当前回复草稿？',
        '<p>已有未发送的内容。替换后可以继续编辑，确认前不会发送。</p>' +
          '<blockquote id="replacement">' +
          html(text) +
          '</blockquote>' +
          '<div class="draftActions"><button data-act="close">保留原稿</button><button class="primary" data-act="replaceDraft">替换草稿</button></div>'
      );
      return;
    }
    fill(text);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制');
    } catch {
      modal('请手动复制', '<p>' + html(text) + '</p>');
    }
  }

  function theme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    renderIcon('[data-act="theme"]', dark ? 'Sun' : 'Moon');
    try {
      localStorage.setItem('relay-theme', dark ? 'dark' : 'light');
    } catch {}
  }
  const actions = {
    signals() {
      contactView.explain(activeSession);
    },
    scenes() {
      sceneView.choose(activeSession);
    },
    owner() {
      if (flow.canHandBack(activeSession)) {
        flow.handBack(activeSession);
        tab = 'agent';
        toast('已交还 AI，继续当前进度');
      } else if (!flow.take(activeSession)) return;
      role = 'staff';
      update();
      bottom();
    },
    restart() {
      modal(
        '重新演示当前会话？',
        '<p>将清空' +
          activeSession.name +
          '的本轮消息、工单和草稿。其他会话保持不变。</p><button class="primary" data-act="start">从头开始</button>'
      );
    },
    start() {
      $('dialog').close();
      const fresh = flow.create(activeSession.id, false, { direct: activeSession.mode === 'direct' });
      sessions[activeSession.id] = fresh;
      filter = '';
      $('#search').value = '';
      choose(fresh);
    },
    pause() {
      activeSession.paused = !activeSession.paused;
      update();
    },
    step() {
      activeSession.paused = true;
      flow.advance(activeSession);
      update();
    },
    speed() {
      speed = { 1: 1.5, 1.5: 2, 2: 0.5, 0.5: 1 }[speed];
      renderComposer();
      schedule();
    },
    theme() {
      theme(document.documentElement.dataset.theme !== 'dark');
    },
    reset() {
      $('#search').value = '';
      filter = '';
      list(true);
    },
    customer() {
      fill(flow.example(activeSession), 'customer');
    },
    close() {
      $('dialog').close();
    },
    help() {
      modal('如何演示人机协同', $('#demoHelp').innerHTML);
    },
    sop() {
      graphView.sop(activeSession);
    },
    expand: graphView.expand,
    latest: bottom,
    send,
    copy() {
      copy(activeSession.outgoing?.text || flow.description(activeSession).script);
    },
    copyOrder() {
      copy(activeSession.order);
    },
    fill() {
      if (activeSession.outgoing) {
        const item = activeSession.outgoing;
        if (!flow.decline(activeSession, item)) return;
        role = 'staff';
        if (!activeSession.draft) activeSession.draft = item.text;
        else toast('已接管，保留您之前的草稿');
        update();
        bottom();
        draft.focus();
      } else if (activeSession.owner === 'human') adopt(flow.description(activeSession).script);
      else fill(flow.description(activeSession).script);
    },
    replaceDraft() {
      if (activeSession.owner !== 'human' || !$('dialog').open) return;
      const text = $('#replacement').textContent;
      $('dialog').close();
      fill(text);
    },
    emoji() {
      fill((draft.value + '😊').slice(0, 600), role);
    },
    quick() {
      if (role === 'customer') {
        const follow = activeSession.kind === '发票' ? '我还想查一下保修期。' : '我还想问一下怎么开发票？';
        const example = activeSession.outgoing ? follow : flow.example(activeSession);
        return fill(example || '请转人工客服。', 'customer');
      }
      modal(
        '快捷回复',
        [
          flow.description(activeSession).script,
          '您好，我来为您处理。',
          '请稍等，我正在为您核对订单信息。',
          '不客气，很高兴为您服务，祝您生活愉快！',
        ]
          .map((text) => '<button class="choice" data-reply>' + html(text) + '</button>')
          .join('')
      );
    },
    openAI() {
      switchTab('agent');
    },
    openQuery() {
      activeSession.queryTab = 0;
      activeSession.search = activeSession.order;
      activeSession.bySession = false;
      queryVersion = '';
      switchTab('query');
    },
    openTicket() {
      switchTab('ticket');
    },
    restoreQuery() {
      activeSession.search = activeSession.bySession ? activeSession.session : activeSession.order;
      toolsView.query(activeSession);
    },
    refresh() {
      toolsView.query(activeSession);
      toast('已刷新模拟物流记录');
    },
    verify() {
      const error = flow.verify(activeSession);
      if (error) {
        toast(error);
        $('#pin').focus();
        $('.formHint').innerHTML =
          '客户提供的尾号为 ' +
          html(activeSession.provided) +
          ' <button class="blue" data-act="retry">填入重询话术</button>';
        return;
      }
      toast('核验通过，请确认申请内容');
      update();
    },
    retry() {
      if (activeSession.owner !== 'human' || activeSession.phase !== 'verify' || activeSession.verified)
        return;
      adopt('尾号核对未通过，请再次确认收件人手机号后四位。');
    },
    submit() {
      if (!flow.submit(activeSession)) return toast('请先完成核验与确认');
      toast(
        flow.canHandBack(activeSession) ? '工单已受理，可交还 AI 跟进' : '工单已受理，请告知客户办理结果'
      );
      tab = 'agent';
      update();
      bottom();
    },
  };

  function reviewReply(button, clickCount) {
    if (clickCount > 1 || !activeSession.outgoing || !$('#reviewBox').contains(button)) return;
    const item = activeSession.outgoing;
    const sent = button.dataset.review === 'approve';
    const applied = sent ? flow.approve(activeSession, item) : flow.decline(activeSession, item);
    if (!applied) return;
    role = 'staff';
    update();
    bottom();
    if (!sent) {
      draft.focus();
      toast('未发送，已由您接管');
    }
  }

  function recallMessage(index) {
    const result = flow.recall(activeSession, index);
    if (!result) return;
    if (result.latest) role = 'staff';
    update();
    toast(result.latest && result.role === 'ai' ? '已撤回，转为人工接待' : '已撤回消息');
  }

  function chooseScene(button) {
    if (!$('dialog').open || !button.closest('#intentOptions')) return;
    $('dialog').close();
    if (flow.chooseScene(activeSession, button.dataset.scene)) {
      role = 'staff';
      update();
      toast('已切换至' + activeSession.title + '，建议话术已更新');
    }
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const data = button.dataset;
    if (data.review) reviewReply(button, event.detail);
    else if (data.recall !== undefined) recallMessage(Number(data.recall));
    else if (data.scene) chooseScene(button);
    else if (data.act === 'owner' && event.detail > 1) return;
    else if (data.act) actions[data.act]();
    else if (data.tab) switchTab(data.tab);
    else if (data.id) choose(sessions[+data.id]);
    else if ('filter' in data) {
      filter = data.filter;
      list(true);
    } else if (data.role) {
      role = data.role;
      renderComposer();
      schedule();
      draft.focus();
    } else if (data.zoom) graphView.resize(+data.zoom);
    else if (data.node) graphView.detail(activeSession, data.node);
    else if (data.query) {
      activeSession.queryTab = +data.query;
      toolsView.query(activeSession);
    } else if ('reply' in data) {
      const text = button.textContent;
      $('dialog').close();
      if (activeSession.owner === 'human') adopt(text);
      else fill(text);
    }
    if ($('dialog').open) schedule();
  });
  document.addEventListener('input', ({ target: el }) => {
    if (el === draft) {
      activeSession[draftKey()] = el.value;
      chatView.updateSend(activeSession, role);
    }
    if (el.id === 'search') list(true);
    if (el.id === 'pin') {
      el.value = el.value.replace(/\D/g, '');
      activeSession.pin = el.value;
    }
    if (el.id === 'note') activeSession.note = el.value;
  });
  document.addEventListener('change', ({ target: el }) => {
    if (el.id === 'confirm') {
      flow.confirm(activeSession, el.checked);
      update();
    }
    if (el.id === 'by') {
      activeSession.bySession = el.value === 'session';
      actions.restoreQuery();
    }
  });
  document.addEventListener('submit', (event) => {
    event.preventDefault();
    if (event.target.id === 'lookup') {
      activeSession.search = $('#lookupInput').value;
      toolsView.query(activeSession);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey && e.target === draft) {
      e.preventDefault();
      send();
    }
    if ($('dialog').open) return;
    if (e.key === 'Escape' && $('.flow.expanded')) graphView.expand();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      $('#search').focus();
    }
  });
  $('dialog').addEventListener('close', schedule);
  let preference;
  try {
    preference = localStorage.getItem('relay-theme');
  } catch {}
  theme(preference ? preference === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches);
  setInterval(() => contactView.duration(activeSession), 1000);
  // 首屏已有多位客户发来消息，未打开的托管会话也要独立审核、按时回复。
  for (const row of sessions) flow.prepare(row);
  update();
})();
