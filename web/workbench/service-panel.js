// 系统查询与工单共用当前会话。表单在右侧工具区内处理，避免影响聊天及后台筛选。
function createServicePanel({ getSession, switchTab, update, adopt, onSubmitted }) {
  const { $, toast, html } = ui;
  const flow = RelayFlow;
  const work = $('#work');
  let queryVersion = '';

  function render(tab) {
    const activeSession = getSession();
    if (tab === 'ticket') toolsView.ticket(activeSession);
    // 保留查询输入框的焦点和未提交内容，回执发生变化时才刷新查询结果。
    const version = [activeSession.id, activeSession.kind, activeSession.tickets.length].join(':');
    if (tab === 'query' && queryVersion !== version) {
      toolsView.query(activeSession);
      queryVersion = version;
    }
  }
  function query(index) {
    const session = getSession();
    session.queryTab = index;
    toolsView.query(session);
  }
  const actions = {
    openQuery() {
      const activeSession = getSession();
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
      const activeSession = getSession();
      activeSession.search = activeSession.bySession ? activeSession.session : activeSession.order;
      toolsView.query(activeSession);
    },
    refresh() {
      const activeSession = getSession();
      toolsView.query(activeSession);
      toast('已刷新模拟物流记录');
    },
    verify() {
      const activeSession = getSession();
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
      const activeSession = getSession();
      if (activeSession.owner !== 'human' || activeSession.phase !== 'verify' || activeSession.verified)
        return;
      adopt('尾号核对未通过，请再次确认收件人手机号后四位。', '重新询问澄清');
    },
    submit() {
      const activeSession = getSession();
      if (!flow.submit(activeSession)) return toast('请先完成核验与确认');
      toast(
        flow.canHandBack(activeSession) ? '工单已受理，可交还 AI 跟进' : '工单已受理，请告知客户办理结果'
      );
      onSubmitted();
    },
  };

  work.addEventListener('input', ({ target: el }) => {
    const activeSession = getSession();
    if (el.id === 'pin') {
      el.value = el.value.replace(/\D/g, '');
      activeSession.pin = el.value;
    }
    if (el.id === 'note') activeSession.note = el.value;
  });
  work.addEventListener('change', ({ target: el }) => {
    const activeSession = getSession();
    if (el.id === 'confirm') {
      flow.confirm(activeSession, el.checked);
      update();
    }
    if (el.id === 'by') {
      activeSession.bySession = el.value === 'session';
      actions.restoreQuery();
    }
  });
  work.addEventListener('submit', (event) => {
    const activeSession = getSession();
    event.preventDefault();
    if (event.target.id === 'lookup') {
      activeSession.search = $('#lookupInput').value;
      toolsView.query(activeSession);
    }
  });
  return {
    actions,
    query,
    render,
    reset() {
      queryVersion = '';
    },
  };
}
