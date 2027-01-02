const transferView = (() => {
  const { $, html, icon, modal } = ui;
  const { commitment, progress, next } = RelayFlow.collaboration;
  const collapsed = new WeakSet();
  let target;
  function render(s) {
    const panel = $('#takeoverBrief');
    const brief = s.takeover;
    const previous = s.interactions.findLast((e) => e.group === '交还');
    if (s.mode !== 'taken' || !brief) {
      panel.hidden = s.mode !== 'ai' || !previous || !(previous.handoffNote || previous.watch);
      panel.innerHTML = panel.hidden
        ? ''
        : `<details class="handoffRecord"><summary>${icon('ArrowRightLeft')}已交还 AI · ${html(previous.snapshot.title)}${previous.watch ? ' · 重点关注' : ''}　查看交接</summary>
        <p>${html(previous.handoffNote || '未填写补充说明')}</p></details>`;
      return;
    }
    panel.hidden = false;
    const open = !collapsed.has(brief);
    const link = (index, label) =>
      s.messages[index]?.role !== 'event'
        ? `<button data-proof="${index}">${label}${icon('ChevronRight')}</button>`
        : '';
    panel.innerHTML = `<button class="briefHead" data-act="toggleBrief" aria-expanded="${open}">
      ${icon('Sparkles')}AI 接管摘要 <span class="space"></span><span>接管时 · ${html(brief.title)}</span>${icon(open ? 'ChevronUp' : 'ChevronDown')}</button>
      ${
        open
          ? `<div class="briefBody">
        <b>客户诉求</b><div>${html(brief.request)} ${link(brief.index, '原文')}</div>
        <b>已核实</b><div>${html(brief.progress)}</div>
        <b>待处理</b><div>${html(brief.action)}</div>
        ${brief.previous ? `<b>上次交接</b><div>${html(brief.previous)}</div>` : ''}
        ${brief.promise ? `<div class="briefPromise">${icon('Clock3')}<strong>已承诺</strong><span>${html(brief.promise.text)}</span>${link(brief.promise.index, '查看原话')}</div>` : ''}
      </div>`
          : ''
      }`;
  }
  function toggle(s) {
    if (collapsed.has(s.takeover)) collapsed.delete(s.takeover);
    else collapsed.add(s.takeover);
    render(s);
  }
  function locate(index) {
    const bubble = $('.chat [data-bubble="' + index + '"]');
    if (!bubble) return;
    bubble.scrollIntoView({ block: 'center', behavior: 'smooth' });
    bubble
      .querySelector('.bubble')
      .animate([{ boxShadow: '0 0 0 2px var(--blue)' }, { boxShadow: 'none' }], 2600);
  }
  function open(s) {
    target = s;
    const promise = commitment(s);
    modal(
      '交还 AI',
      `<div id="handoffForm">
      <div class="transferCustomer">${portrait(s.id)}<div><b>${html(s.name)}　${s.title}</b><div>${s.session} · 订单 ${s.order}</div></div>${contactView.tags(s, true)}</div>
      <dl><dt>${icon('CircleCheck')}办理进度</dt><dd>${html(progress(s))}</dd>
      <dt>${icon('Bot')}AI 接下来</dt><dd>${html(next(s))}</dd>
      ${promise ? `<dt>${icon('Clock3')}已承诺</dt><dd>${html(promise.text)}</dd>` : ''}</dl>
      <label for="handoffText">补充交接说明（选填）<span class="space"></span>${icon('LockKeyhole')}仅内部可见</label>
      <textarea id="handoffText" maxlength="200" placeholder="补充已核实的信息或后续注意事项"></textarea>
      <label><input type="checkbox" id="handoffWatch">重点关注后续回复</label>
      <p>勾选后，AI 发出新回复时会在左侧「仅关注」中提醒你。</p>
      <div class="handoffButtons"><button data-act="close">取消</button><button data-act="confirmHandoff" class="primary">${icon('Bot')}确认交还 AI</button></div>
      </div>`
    );
  }
  function confirm(s) {
    if (!$('dialog').open || !$('#handoffForm') || target !== s) return false;
    const ok = RelayFlow.handBack(s, { note: $('#handoffText').value, watch: $('#handoffWatch').checked });
    target = null;
    $('dialog').close();
    return ok;
  }
  return { render, toggle, locate, open, confirm };
})();
