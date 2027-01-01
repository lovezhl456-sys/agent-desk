const contactView = (() => {
  const { $, html, modal } = ui,
    flow = RelayFlow;
  const modes = {
    ai: ['s1', 'AI 托管', 'AI 托管中'],
    taken: ['s2', '托管·人工', '人工接管中，可交还 AI'],
    direct: ['s2', '人工', '人工接待'],
  };

  function badge(session) {
    const [style, label, title] = modes[session.mode];
    const detail = session.handoffReason
      ? '自动转人工 · ' + session.handoffReason
      : (session.mode === 'taken' && flow.handBackBlock(session)) || title;
    return `<span class="tag ${style}" title="${html(detail)}">${label}</span>`;
  }

  function tags(session, detail = false) {
    const { mood, risk } = flow.scenes.assess(session);
    const signal =
      risk === '低' && !detail ? '' : `<span class="risk" data-level="${risk}"><b></b>${risk}风险</span>`;
    return `<span class="sentiment" title="客户情绪 · ${mood}">${mood}</span>` + signal;
  }

  function duration(session) {
    const t = Math.floor((Date.now() - session.started) / 1000);
    $('#duration').textContent = [Math.floor(t / 60), t % 60]
      .map((x) => String(x).padStart(2, '0'))
      .join(':');
  }

  function render(session) {
    $('#name').textContent = session.name;
    $('#session').textContent = '会话 ID　' + session.session;
    duration(session);
    $('#serviceMode').innerHTML = badge(session);
    const button = $('#signals');
    button.innerHTML = tags(session);
    button.title = '查看情绪和风险判断依据';
  }

  function explain(session) {
    const { reason, text } = flow.scenes.assess(session);
    modal(
      '客户情绪与风险',
      `<div class="signals">${tags(session, true)}</div>
      <p>当前场景 · ${session.title}</p>
      <p>${reason}。</p>
      ${text ? '<blockquote>“' + html(text) + '”</blockquote>' : ''}
      <p class="muted">根据客户发言和当前业务估计客服升级风险。投诉、维权或强烈不满为高风险，催促、担忧或未解决的退款等为中风险，普通咨询为低风险。风险等级只用于提醒。客户要求人工、对办理有异议或需人工核验时，系统才会自动转人工。</p>`
    );
  }
  return { badge, tags, render, duration, explain };
})();
