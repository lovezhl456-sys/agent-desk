// 入口只协调当前会话、角色切换、业务操作与演示调度。
(() => {
  const { $, all, renderIcon, toast, modal } = ui,
    flow = RelayFlow;
  const sessions = flow.cases.map((_, i) => flow.create(i, true));
  const monitor = createMonitor(sessions);
  const draft = $('#draft');
  const { bottom } = chatView;
  const examples = createApprovalExamples(sessions, () => {
    list();
    replyReview.sync(sessions, autoSent);
  });
  let activeSession = sessions[1],
    tab = 'agent',
    role = 'staff',
    filter = '';
  const getSession = () => activeSession;
  const playback = createPlayback({
    getSession,
    blocked: () => role === 'customer' || $('dialog').open,
    update,
    renderComposer,
  });
  const { schedule } = playback;
  const drafts = createDraftActions({ getSession, fill, changed: monitor.changed });
  const services = createServicePanel({
    getSession,
    switchTab,
    update,
    adopt: drafts.adopt,
    onSubmitted() {
      tab = 'agent';
      update();
      bottom();
    },
  });
  const draftKey = () => (role === 'customer' ? 'customerDraft' : 'draft');

  function list(reset = false) {
    conversationList.render(sessions, activeSession, filter, reset);
    approvalInbox.sync(sessions, activeSession);
    monitor.changed();
  }

  function renderComposer() {
    chatView.controls(activeSession, role, playback.speed, approvalPanel.question(activeSession, role));
    chatView.banner(activeSession, role, tab);
    approvalPanel.render(activeSession, role);
  }

  function render() {
    list();
    contactView.render(activeSession);
    all('[data-tab]').forEach((el) => {
      el.classList.toggle('current', el.dataset.tab === tab);
      $('.pane.' + el.dataset.tab).hidden = el.dataset.tab !== tab;
    });
    renderComposer();
    transferView.render(activeSession);
    chatView.messages(activeSession);
    const description = flow.description(activeSession);
    sceneView.render(activeSession, description);
    graphView.render(activeSession, description);
    services.render(tab);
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
    approvalInbox.visit(session);
    approvalPanel.visit(session);
    examples.visit(session);
    activeSession = session;
    activeSession.unread = 0;
    role = 'staff';
    tab = 'agent';
    services.reset();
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
    if (approvalPanel.question(activeSession, role) !== null) return decide('return');
    const text = draft.value.trim();
    if (!text) return;
    const replace = role === 'customer' && !!activeSession.outgoing;
    if (role === 'customer') {
      const before = activeSession.kind;
      const task = activeSession.approval;
      flow.customer(activeSession, text);
      if (task && !activeSession.approval) {
        resetApprovalFilter();
        toast('客户已更新需求，原确认失效');
      }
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

  function theme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    renderIcon('[data-act="theme"]', dark ? 'Sun' : 'Moon');
    try {
      localStorage.setItem('relay-theme', dark ? 'dark' : 'light');
    } catch {}
  }
  const actions = {
    ...playback.actions,
    ...services.actions,
    signals() {
      contactView.explain(activeSession);
    },
    scenes() {
      sceneView.choose(activeSession);
    },
    owner() {
      if (activeSession.approval) {
        if (flow.take(activeSession)) finishDecision();
        return;
      }
      if (flow.canHandBack(activeSession)) return transferView.open(activeSession);
      if (!flow.take(activeSession)) return;
      tab = 'agent';
      role = 'staff';
      update();
      bottom();
    },
    toggleBrief() {
      transferView.toggle(activeSession);
    },
    confirmHandoff() {
      if (!transferView.confirm(activeSession)) return;
      role = 'staff';
      tab = 'agent';
      resetApprovalFilter();
      update();
      bottom();
      toast('已交还 AI，继续当前进度');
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
      monitor.archive(activeSession);
      sessions[activeSession.id] = fresh;
      filter = '';
      $('#search').value = '';
      choose(fresh);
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
      drafts.copy(activeSession.outgoing?.text || flow.description(activeSession).script);
    },
    copyOrder() {
      drafts.copy(activeSession.order);
    },
    fill() {
      if (activeSession.approval) return editQuestion(true);
      if (activeSession.outgoing) {
        const item = activeSession.outgoing;
        if (!flow.decline(activeSession, item, true)) return;
        role = 'staff';
        if (!activeSession.draft) {
          activeSession.draft = item.text;
          activeSession.draftSource = item.source || {
            original: item.text,
            direction: '接管后编辑',
            approvalKey: item.approvalKey,
          };
        } else toast('已接管，保留您之前的草稿');
        update();
        bottom();
        draft.focus();
      } else if (activeSession.owner === 'human') drafts.adopt(flow.description(activeSession).script);
      else {
        const text = flow.description(activeSession).script;
        flow.adoptSuggestion(activeSession, text);
        fill(text);
      }
    },
    replaceDraft: drafts.replaceDraft,
    emoji() {
      fill((draft.value + '😊').slice(0, 600), role);
    },
    quick() {
      drafts.quick(role);
    },
    openAI() {
      switchTab('agent');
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
  function resetApprovalFilter() {
    if (filter === 'tasks' || (filter && filter !== activeSession.owner)) filter = '';
  }

  function editQuestion(editing) {
    approvalPanel.edit(activeSession.approval, editing);
    role = 'staff';
    renderComposer();
    bottom();
    if (editing) {
      draft.focus({ preventScroll: true });
      draft.setSelectionRange(draft.value.length, draft.value.length);
    } else $('[data-gate=reject]').focus({ preventScroll: true });
  }

  function decide(action) {
    const task = activeSession.approval;
    if (flow.resolveApproval(activeSession, task, action, draft.value)) finishDecision();
  }

  function finishDecision() {
    resetApprovalFilter();
    role = 'staff';
    update();
    bottom();
    conversationList.reveal(activeSession);
    if (activeSession.owner === 'human') draft.focus({ preventScroll: true });
  }

  function showTasks(type = '') {
    filter = 'tasks';
    taskView.setType(type);
    $('#search').value = '';
    approvalInbox.close();
    list(true);
  }

  function handleGate({ gate, task: key }, clicks) {
    if (gate === 'open') return showTasks();
    if (gate === 'simulate') return examples.simulate();
    if (['close', 'history', 'inspect', 'follow'].includes(gate)) {
      const id = approvalInbox.handle(gate, key);
      if (id === undefined) return;
      const session = sessions[id];
      if (filter === 'tasks' ? !session.approval : filter !== session.owner) filter = '';
      $('#search').value = '';
      choose(session);
      conversationList.reveal(session);
      return;
    }
    const task = activeSession.approval;
    if (!task || clicks > 1 || (key && key !== task.key)) return;
    if (gate === 'collapse' || gate === 'expand') approvalPanel.collapse(task, gate === 'collapse');
    else if (gate === 'reject' || gate === 'cancelReject') editQuestion(gate === 'reject');
    else if (gate === 'restore') approvalPanel.restoreQuestion(task);
    else if (gate === 'approve' || gate === 'transfer') decide(gate);
  }

  document.addEventListener('mousedown', (event) => {
    if (event.target.closest('#simulate') && document.activeElement === draft) event.preventDefault();
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.gateMenu')) approvalInbox.close();
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const data = button.dataset;
    if (data.workspace) {
      if (data.workspace === 'monitor' && $('.flow.expanded')) graphView.expand();
      monitor.switchView(data.workspace);
      return;
    }
    if ('taskType' in data) return showTasks(data.taskType);
    if (data.taskMark != null) {
      taskView.mark(sessions[Number(data.taskMark)]);
      return list();
    }
    if (data.proof != null) return transferView.locate(Number(data.proof));
    if (data.gate) handleGate(data, event.detail);
    else if (data.review) reviewReply(button, event.detail);
    else if (data.recall !== undefined) recallMessage(Number(data.recall));
    else if (data.scene) chooseScene(button);
    else if (data.act === 'owner' && event.detail > 1) return;
    else if (data.act) actions[data.act]();
    else if (data.tab) switchTab(data.tab);
    else if (data.id) choose(sessions[+data.id]);
    else if ('filter' in data) {
      filter = data.filter;
      if (filter === 'tasks') taskView.setType('');
      list(true);
    } else if (data.role) {
      role = data.role;
      renderComposer();
      schedule();
      draft.focus();
    } else if (data.zoom) graphView.resize(+data.zoom);
    else if (data.node) graphView.detail(activeSession, data.node);
    else if (data.query) services.query(Number(data.query));
    else if ('reply' in data) drafts.pick(button.textContent, data.reply);
    if ($('dialog').open) schedule();
  });
  document.addEventListener('input', ({ target: el }) => {
    if (el === draft) {
      if (approvalPanel.question(activeSession, role) !== null)
        return approvalPanel.save(activeSession.approval);
      activeSession[draftKey()] = el.value;
      if (role === 'staff' && !el.value) activeSession.draftSource = null;
      chatView.updateSend(activeSession, role);
    }
    if (el.id === 'search') list(true);
  });
  document.addEventListener('change', ({ target: el }) => {
    if (el.id === 'taskType' || el.id === 'taskOrder') {
      if (el.id === 'taskType') taskView.setType(el.value);
      else taskView.setOrder(el.value);
      list(true);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.isComposing || monitor.visible()) return;
    if (e.key === 'Enter' && !e.shiftKey && e.target === draft) {
      if (approvalPanel.question(activeSession, role) !== null) return;
      e.preventDefault();
      send();
    }
    if ($('dialog').open) return;
    if (e.key === 'Escape') {
      if (approvalInbox.isOpen()) approvalInbox.handle('close');
      else if ($('.flow.expanded')) graphView.expand();
      else if (approvalPanel.isOpen()) approvalPanel.collapse(activeSession.approval, true);
    }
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
  examples.start();
  for (const row of sessions) flow.prepare(row);
  update();
})();
