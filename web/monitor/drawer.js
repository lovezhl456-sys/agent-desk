// 详情在独立只读抽屉里浏览。切换记录不会调用工作台的会话选择或业务操作。
const monitorDrawer = (() => {
  const { $, icon, html } = ui;
  const { source, risk } = monitorViews;
  const { eventDetail } = monitorTrace;
  const dialog = $('#moDrawer');
  const nodeDialog = $('#moNodeDetail');
  let record,
    session,
    chronology,
    grading = false,
    origin;
  const isReviewRow = (r) => r.isMessage || r.issueType || r.reviewKey;
  let pageIds, position, currentTab, latest;
  // 业务记录和交互列表从事件入口定位，仍可阅读这一轮的全部消息。
  function jump(where) {
    const body = dialog.querySelector('.moDrawerBody');
    if (where === 'first') body.scrollTop = 0;
    else if (where === 'last') body.scrollTop = body.scrollHeight;
    else {
      const target = body.querySelector('[data-current=true]');
      if (target)
        body.scrollTop +=
          target.getBoundingClientRect().top -
          body.getBoundingClientRect().top -
          Math.min(218, body.clientHeight * 0.38);
    }
  }

  function browseControls() {
    if (position < 0) return '';
    return `<div class="moBrowse" role="group" aria-label="浏览当前页">
      <button data-browse="prev" ${position === 0 ? 'disabled' : ''}>${icon('ChevronLeft')}上一个</button>
      <span aria-live="polite" title="当前页内的位置">${position + 1} / ${pageIds.length}</span>
      <button data-browse="next" ${position === pageIds.length - 1 ? 'disabled' : ''}>下一个${icon('ChevronRight')}</button>
    </div>`;
  }

  function paint(tab, focus) {
    currentTab = tab;
    const isSession = record === session;
    const tabs = [];
    dialog.classList.toggle('grading', grading);
    if (!isSession && !grading)
      tabs.push(['event', record.isMessage ? '消息详情' : record.task ? '确认详情' : '交互详情']);
    tabs.push(['chat', '会话详情'], ['intent', '场景意图']);
    if (isSession) tabs.push(['evolution', '情绪与风险演变']);
    if (record.isMessage && !grading) tabs.push(['tools', '工具调用']);
    tabs.push(['canvas', '画布版本详情']);
    const content = {
      chat: () => monitorTranscript.render(session, chronology, record, focus, grading),
      canvas: () => monitorTrace.canvas(record, session),
      intent: () => monitorInspection.intent(record),
      tools: () => monitorInspection.tools(record),
      evolution: () => monitorInspection.evolution(session),
      event: () => (record.isMessage ? monitorInspection.message(record) : eventDetail(record)),
    }[tab]();
    const controls = `<div class="moDrawerTabs">${tabs.map(([key, text]) => `<button data-sub="${key}" aria-pressed="${key === tab}">${text}</button>`).join('')}</div>
      <div class="moDrawerBody">${content}</div>`;
    dialog.innerHTML = `<div class="moDrawerHead">${portrait(session.id)}
        <div><h2 id="moDrawerTitle">${html(session.name)} ${source(session)} ${grading ? risk(session) : ''}</h2>
        <span>${html(session.sid)} · ${html(session.snapshot.title)}${grading ? ' · 归属客服 ' + html(session.agent) : ''}${record.saved?.session ? ' · 标注时快照' : ''}</span></div>
        <span class="space"></span>
        ${!grading && isReviewRow(record) ? `<button class="moLink" data-grade>${icon('PencilLine')}质检</button>` : ''}
        ${browseControls()}
        <button class="moBtn" data-dismiss aria-label="关闭详情">${icon('X')}</button>
      </div>${
        grading
          ? qualityReview.cause(record) +
            `<div class="gradeGrid"><section class="gradeLeft">${controls}</section>
        ${qualityReview.panel(record)}</div>`
          : controls
      }`;
    if (grading) qualityReview.bind(dialog, record, session, chronology, record.saved?.origin || origin);
    if (tab === 'chat' && (!isSession || focus) && dialog.open) jump('current');
  }

  function select(data, uid) {
    const match =
      data.annotations?.find((r) => r.uid === uid) ||
      data.exceptions?.find((r) => r.uid === uid) ||
      data.sessions.find((r) => r.uid === uid) ||
      data.messages.find((r) => r.uid === uid) ||
      data.actions.find((r) => r.uid === uid) ||
      data.approvals.find((r) => r.uid === uid);
    if (!match) return false;
    record = match;
    if (record.saved?.session) {
      session = record.saved.session;
      chronology = record.saved.timeline;
      return true;
    }
    session = data.sessions.find((r) => r.caseId === record.caseId);
    chronology = [...data.actions, ...data.approvals]
      .filter((r) => r.caseId === record.caseId)
      .sort((a, b) => b.at - a.at);
    return true;
  }

  // 打开详情期间也能看到后台到时发送。读历史时不抢滚动，保留已经展开的原稿。
  function sync(data) {
    if (!dialog.open) return;
    latest = data;
    if (grading || record.saved || record.issueType || session.source !== '运行时' || session.closedAt)
      return;
    const previous = session;
    const length = chronology.length;
    const oldReview = record.review;
    if (!select(data, record.uid)) return;
    if (currentTab === 'event' && oldReview !== record.review) paint('event');
    if (!dialog.querySelector('.moTranscript')) return;
    if (
      previous.messages.length === session.messages.length &&
      chronology.length === length &&
      previous.snapshot.node === session.snapshot.node &&
      !session.closedAt
    )
      return;
    const body = dialog.querySelector('.moDrawerBody');
    const y = body.scrollTop;
    const pinned = body.scrollHeight - y - body.clientHeight < 10;
    const open = [...body.querySelectorAll('details')].map((d) => d.open);
    body.innerHTML = monitorTranscript.render(session, chronology, record);
    body.querySelectorAll('details').forEach((d, i) => {
      d.open = !!open[i];
    });
    body.scrollTop = pinned ? body.scrollHeight : y;
  }

  // 固定打开时的页内次序。查看某条关联事件时，翻阅位置仍属于原列表记录。
  function open(data, uid, tab, ids = [], page) {
    grading = tab === 'grade';
    if (grading) tab = 'chat';
    if (!select(data, uid)) return;
    origin = page === 'exceptions' ? '异常回收' : '常规消息';
    latest = data;
    pageIds = ids;
    position = ids.indexOf(uid);
    paint(tab);
    dialog.showModal();
    if (tab === 'chat' && record !== session) jump('current');
  }

  function browse(direction) {
    const next = position + (direction === 'prev' ? -1 : 1);
    if (!pageIds[next] || !select(latest, pageIds[next])) return;
    position = next;
    paint(currentTab === 'event' && record === session ? 'chat' : currentTab);
    const target =
      dialog.querySelector('[data-browse="' + direction + '"]:enabled') ||
      dialog.querySelector('[data-browse]:enabled');
    target?.focus({ preventScroll: true });
  }

  dialog.addEventListener(
    'toggle',
    (e) => {
      if (e.target.matches('details.moCompare[open], details.moRemoved[open]') && e.target.isConnected)
        e.target.scrollIntoView({ block: 'nearest' });
    },
    true
  );

  dialog.addEventListener('click', (e) => {
    e.stopPropagation();
    const button = e.target.closest('button');
    if (!button) {
      if (e.target === dialog && e.clientX < dialog.getBoundingClientRect().left) dialog.close();
      return;
    }
    const data = button.dataset;
    if (data.gradeIndex != null) {
      const replies = latest.messages.filter((m) => m.caseId === session.caseId);
      const target = replies.find((m) => m.messageIndex === Number(data.gradeIndex));
      if (!target) return;
      if (!pageIds.includes(target.uid)) pageIds = replies.map((m) => m.uid);
      position = pageIds.indexOf(target.uid);
      record = target;
      origin = '常规消息';
      grading = true;
      paint('chat');
    } else if ('grade' in data) {
      grading = true;
      paint('chat');
    } else if ('dismiss' in data) dialog.close();
    else if (data.browse) browse(data.browse);
    else if (data.sub) paint(data.sub);
    else if (data.focus != null) paint('chat', session.evolution[Number(data.focus)]);
    else if (data.event) {
      const related = chronology.find((r) => r.uid === data.event);
      if (grading) {
        nodeDialog.innerHTML = `<div class="moNodeHead"><h2 id="moNodeTitle">关联操作</h2>
          <span class="space"></span><button data-close-node aria-label="关闭">${icon('X')}</button></div>
          <div class="moNodeBody">${eventDetail(related)}</div>`;
        nodeDialog.showModal();
      } else {
        record = related;
        paint('event');
      }
    } else if (data.jump) jump(data.jump);
    else if (data.moNode) monitorTrace.inspectNode(nodeDialog, record, chronology, data.moNode);
  });

  nodeDialog.addEventListener('click', (e) => {
    e.stopPropagation();
    const button = e.target.closest('button');
    if (!button) {
      if (e.target === nodeDialog) nodeDialog.close();
      return;
    }
    nodeDialog.close();
    if (grading && button.dataset.sub) return paint(button.dataset.sub);
    if (button.dataset.locate) {
      if (grading) return paint('chat', { eventId: button.dataset.locate });
      record = chronology.find((r) => r.uid === button.dataset.locate);
      paint('chat');
    }
  });
  return {
    open,
    sync,
    close() {
      nodeDialog.close();
      dialog.close();
    },
  };
})();
