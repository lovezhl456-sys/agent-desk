// 先按消息位置合并，再排列同一位置的事件。筛选条件只决定打开哪一条记录，不裁剪会话。
const monitorTranscript = (() => {
  function assemble(session, entries) {
    const bound = new Map();
    const removed = new Map();
    const decisions = new Set();
    const between = Array.from({ length: session.messages.length + 1 }, () => []);
    for (const event of entries) {
      if (event.task) continue;
      if (event.approvalKey) decisions.add(event.approvalKey);
      if (event.recalledIndex != null) removed.set(event.recalledIndex, event);
      if (event.messageIndex != null) bound.set(event.messageIndex, event);
      else between[event.messageCount].push({ type: 'action', event, at: event.at });
    }
    for (const event of entries) {
      const task = event.task;
      if (!task) continue;
      between[event.messageCount].push({ type: 'request', event, at: event.at });
      // 直接接管、确认与退回已有操作记录，只有无对应操作的失效、重置才额外标记。
      if (task.handledAt && !decisions.has(task.key)) {
        between[task.handledCount].push({ type: 'resolved', event, at: task.handledAt });
      }
    }
    const items = [];
    for (const [index, pending] of between.entries()) {
      items.push(...pending.sort((a, b) => a.at - b.at));
      const message = session.messages[index];
      if (!message) continue;
      const event = bound.get(index);
      const recall = removed.get(index);
      if (recall) {
        items.push({
          type: 'message',
          index,
          event,
          recalled: true,
          message: { ...message, role: recall.recalledRole, text: recall.detail },
        });
      } else {
        items.push({ type: message.role === 'event' ? 'system' : 'message', index, message, event });
      }
    }
    return items;
  }

  function render(session, entries, selected, focus, grading = false) {
    const { html, icon } = ui;
    const { badge, risk } = monitorViews;
    const { date, time } = monitorModel;
    const items = assemble(session, entries);
    const focused = focus?.eventId || (selected === session ? '' : selected.eventId || selected.uid);
    const selectedIndex =
      focus && !focus.eventId
        ? focus.index
        : selected.isMessage && !selected.eventId
          ? selected.messageIndex
          : null;
    const changes = session.evolution.filter((e) => e.delta.length);
    const s = session.snapshot;
    const count = items.filter((item) => item.type === 'message').length;
    const meta = [
      ['会话轮次', session.caseId],
      ['订单号', session.order],
      ['归属客服', session.agent],
      ['业务线', session.businessLine],
      ['开始时间', date(session.at) + ' ' + time(session.at)],
      ...(session.closedAt ? [['归档时间', date(session.closedAt) + ' ' + time(session.closedAt)]] : []),
      ['场景', s.title],
      ['重复咨询', session.priorSid ? '是 · 上次会话 ' + session.priorSid : '否'],
      ['风险原因', s.reason],
      ['工单', session.tickets.join('、') || '无'],
      ['工作流节点', monitorViews.nodeName(s)],
    ];
    const summary = `<details class="moCaseInfo">
      <summary><strong>会话信息</strong>${badge(session.ownership)}${risk(session)}<span>${html(s.mood)}</span>
        <span class="space"></span>${icon('ChevronDown')}</summary>
      <dl>${meta.map(([name, text]) => `<dt>${name}</dt><dd>${html(text)}</dd>`).join('')}</dl></details>`;

    function anchor(event, index) {
      const current = event?.uid === focused || (selectedIndex != null && selectedIndex === index);
      return (event ? `data-entry="${event.uid}"` : '') + (current ? ' data-current="true"' : '');
    }
    function change(index, event) {
      const entry = changes.find((c) => (c.eventId ? c.eventId === event?.uid : c.index === index));
      return entry
        ? `<div class="moDelta" title="${html(entry.reason)}">${icon('ArrowRightLeft')}${html(entry.delta.join(' · '))}</div>`
        : '';
    }
    function reminders(task) {
      const items = task.reminders.map(
        (r) =>
          `<span>${time(r.at)} · ${html(r.label)}${
            r.label.includes('打开') ? ' · 首次响应 ' + monitorViews.duration(r.at - task.created) : ''
          }</span>`
      );
      if (task.handledAt)
        items.push(
          `<span>${time(task.handledAt)} · ${html(task.action)} · 共等待 ${monitorViews.duration(task.handledAt - task.created)}</span>`
        );
      return items.length ? `<div class="moReminder">${icon('Bell')}<div>${items.join('')}</div></div>` : '';
    }
    function eventLine({ type, event, message, at, index }) {
      if (!event)
        return `<div class="moSys" ${anchor(null, index)}>${html(message.text)}${change(index)}</div>`;
      const request = type === 'request';
      const resolved = type === 'resolved';
      const label = request
        ? '发起人工二次确认'
        : resolved
          ? event.action
          : event.group === '二次确认' && event.action === '退回补充'
            ? '退回补充 · 重新询问澄清'
            : event.action;
      const body = event.group === '交还' ? event.detail : message?.text || '';
      const actor = request ? 'AI' : event.actor;
      const style = request ? 'requestEvent' : event.group === '二次确认' ? 'decisionEvent' : '';
      return `<div class="moInlineEvent ${style}" ${resolved ? '' : anchor(event, index)}>
        <button data-event="${event.uid}" title="查看事件详情">
          ${icon(request ? 'ClipboardCheck' : 'History')}
          <span>${html(actor)} · <b>${html(label)}</b></span>
          <time>${time(at ?? event.at)}</time>${icon('ChevronRight')}
        </button>${body && !request ? `<span class="moEventNote">${html(body)}</span>` : ''}
      ${grading && event.uid === focused && selected.detail ? `<div class="moQuote">${html(selected.detail)}</div>` : ''}
      ${request ? reminders(event.task) : change(index, event)}</div>`;
    }
    function replyInfo(event) {
      const d = event?.delivery;
      if (!d) return '';
      const changed = d.edited === null ? '' : d.edited ? '已修改' : '未修改';
      const compare = d.edited
        ? `<details class="moCompare">
        <summary>对比原稿 ${icon('ChevronDown')}</summary>
        <div><strong>${d.direction === '快捷回复' ? '快捷回复原文' : 'AI 推荐原稿'}</strong>
        <p>${html(d.original)}</p><strong>实际发送</strong><p>${html(event.detail)}</p></div></details>`
        : '';
      return `<div class="moReplyInfo"><span>${html(d.direction)}</span>
        ${changed ? `<span class="${d.edited ? 'edited' : ''}">${changed}</span>` : ''}${compare}</div>`;
    }
    function messageLine({ message: m, event, recalled, index }) {
      const customer = m.role === 'customer';
      const ai = m.role === 'ai';
      const who = customer ? session.name : ai ? 'AI 客服' : event?.actor || '人工坐席';
      const mode = ai ? 'AI 托管' : m.mode === 'direct' ? '直接人工' : '人工接待';
      const author = ai
        ? event?.action === '确认发送'
          ? event.actor + ' · 人工确认发送'
          : '到时自动发送'
        : '坐席发送';
      const audit =
        !customer && event?.delivery
          ? `<button class="moAudit" data-event="${event.uid}">${icon('CheckCheck')}${html(author)}</button>`
          : '';
      const card = m.card
        ? `<div class="moOrder">${icon('ShoppingBag')}订单 ${html(session.order)} · H1 无线降噪头戴式耳机</div>`
        : '';
      const body = recalled
        ? `<details class="moRemoved"${grading && selected.messageIndex === index ? ' open' : ''}><summary>此消息已撤回 · 查看原文</summary><p>${html(m.text)}</p></details>`
        : `<p class="moBubble">${html(m.text)}</p>${card}`;
      return `<div class="moMsg ${m.role}" data-message="${index}" ${anchor(event, index)}>
        <div class="moAuthor"><strong>${html(who)}</strong>
          ${customer ? '' : badge(ai ? '未接管' : '已确认', mode)}${audit}
          <time>${event ? time(event.at) : html(m.time)}</time>
          ${!customer && !grading && !selected.saved ? `<button class="moAudit" data-grade-index="${index}">${icon('PencilLine')}质检</button>` : ''}</div>
        ${body}${change(index, event)}${replyInfo(event)}</div>`;
    }
    return `${summary}<div class="moStoryTools"><strong>完整对话 · ${count} 条消息</strong>
      <span class="space"></span><button data-jump="first">回到开头</button>
      ${focused || focus ? '<button data-jump="current">定位本次操作</button>' : ''}
      <button data-jump="last">最新消息</button></div>
      <div class="moTranscript">${items.map((item) => (item.type === 'message' ? messageLine(item) : eventLine(item))).join('')}
      ${session.pending ? `<div class="moSys" ${selected.review === '待发送' ? 'data-current="true"' : ''}>待发送 · 客户尚未收到<div class="moQuote">${html(session.pending.text)}</div></div>` : ''}</div>`;
  }
  return { assemble, render };
})();
if (typeof module !== 'undefined') module.exports = monitorTranscript;
