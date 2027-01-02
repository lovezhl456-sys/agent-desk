const graphView = (() => {
  const { $, html, icon, modal } = ui;
  const flow = RelayFlow;
  let zoom = 1,
    signature = '',
    previousId = -1;
  const viewport = $('.viewport'),
    graph = $('#graph');

  function fit() {
    if (!viewport.clientHeight) return;
    const fitScale = Math.min((viewport.clientWidth - 2) / 568, (viewport.clientHeight - 2) / 420, 1.45);
    const scale = fitScale * zoom;
    graph.style.zoom = scale;
    graph.style.left = Math.max(0, (viewport.clientWidth / scale - 568) / 2) + 'px';
    graph.style.top = Math.max(0, (viewport.clientHeight / scale - 420) / 2) + 'px';
    $('#percent').textContent = Math.round(zoom * 100) + '%';
    const active = graph.querySelector('.node.active');
    const cx = active ? parseFloat(active.style.left) : 284,
      cy = active ? parseFloat(active.style.top) : 210;
    viewport.scrollTo(
      Math.max(0, cx * scale - viewport.clientWidth / 2),
      Math.max(0, cy * scale - viewport.clientHeight / 2)
    );
  }
  new ResizeObserver(fit).observe(viewport);

  function resize(delta) {
    zoom = delta ? Math.max(0.75, Math.min(2, zoom + delta * 0.25)) : 1;
    fit();
  }

  function expand() {
    const open = $('.flow').classList.toggle('expanded');
    const btn = $('[data-act="expand"]');
    btn.innerHTML = icon(open ? 'Shrink' : 'Maximize2');
    btn.title = open ? '收起画布' : '放大画布';
    btn.setAttribute('aria-label', btn.title);
    resize(0);
  }

  const layout = workflowLayout;

  function state(session, id) {
    const current = flow.stage(session);
    if (id === current) return 'active';
    if (session.trail.includes(id)) return 'complete';
    return 'future';
  }

  function detail(session, id) {
    const entry = layout(session).steps.find((step) => step[0] === id);
    const status = state(session, id);
    const result = {
      intent: '关联订单 ' + session.order,
      check: '订单状态 · ' + session.status,
      review: flow.taskText(session),
      intercept: flow.taskText(session),
      proof: '已收到尾号 ' + session.provided,
      verify: '核验已完成',
      submit: '工单 ' + session.receipt,
      follow: '已完成跟进',
      answer: '已反馈结果',
    }[id];
    const label = status === 'complete' ? '已完成' : status === 'active' ? '当前节点' : '未执行';
    const note =
      status === 'complete'
        ? result
        : status === 'active'
          ? flow.description(session).instruction
          : '该节点尚未执行或不在当前分支。';
    modal(entry[4], `<p><span class="tag">${label}</span></p><p>${entry[5]}</p><p>${html(note)}</p>`);
  }

  function sop(session) {
    modal(
      session.title + ' · 完整 SOP',
      `<div class="sopGuide">
        <b>办理要点</b><p>${html(flow.description(session).instruction)}</p>
        <b>回复策略</b><p>${html(flow.collaboration.strategy(session))}</p>
        <b>后续跟进</b><p>${html(flow.collaboration.followUp(session))}</p>
      </div><ol>` +
        layout(session)
          .steps.map((step) => `<li><strong>${step[4]}</strong><p>${step[5]}</p></li>`)
          .join('') +
        '</ol>'
    );
  }

  function liveStatus(session) {
    if (session.owner !== 'ai') return 'AI 实时分析';
    if (session.paused) return '演示暂停';
    return flow.stage(session) === 'done' ? '已完成' : '实时同步';
  }

  function render(session, description) {
    const live = $('.live');
    live.innerHTML = '<b class="dot"></b>' + liveStatus(session);
    live.dataset.mode = session.owner;
    const key = [
      session.id,
      session.kind,
      session.phase,
      session.provided,
      description.label,
      flow.stage(session),
      ...session.trail,
    ].join(':');
    if (signature === key) return;
    signature = key;
    const { steps, lines } = layout(session);
    // 先绘未执行的连线，避免分支相交处遮挡实际路径。
    lines.sort(
      (a, b) =>
        Number(state(session, a[0]) === 'complete' && state(session, a[1]) !== 'future') -
        Number(state(session, b[0]) === 'complete' && state(session, b[1]) !== 'future')
    );
    const svg = lines
      .map(([from, to, path]) => {
        const used = state(session, from) === 'complete' && state(session, to) !== 'future';
        const current = used && state(session, to) === 'active';
        return (
          `<path class="wire ${used ? 'traced' : ''}" d="${path}" marker-end="url(#${used ? 'on' : 'off'})"/>` +
          (current ? `<path class="moving" d="${path}"/>` : '')
        );
      })
      .join('');
    const marker = (id) =>
      `<marker id="${id}" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0L5 3L0 6" fill="none" stroke="${id === 'on' ? '#497cff' : '#aab7cf'}" stroke-width="1.8"/></marker>`;
    graph.innerHTML =
      `<svg width="568" height="420" fill="none"><defs>${marker('on')}${marker('off')}</defs>${svg}</svg>` +
      (flow.isAddress(session)
        ? ['未出库', '已出库']
            .map(
              (name, i) =>
                `<span class="route ${state(session, i ? 'intercept' : 'review') === 'future' ? 'future' : 'chosen'} " style="left:${i ? 421 : 147}px">${name}</span>`
            )
            .join('')
        : '') +
      steps
        .map(([id, x, y, ico, name]) => {
          const status = state(session, id);
          const mark =
            status === 'active'
              ? '<span class="pulse"></span>'
              : status === 'complete'
                ? '<span class="done">' + icon('Check') + '</span>'
                : '';
          const hint =
            id === 'verify' && !session.verified && !session.sideQuestion
              ? '待核验 · 尾号 ' + session.provided
              : description.label;
          const caption = status === 'active' && hint !== name ? '<small>' + html(hint) + '</small>' : '';
          return `<button data-node="${id}" class="node ${status}" style="left:${x}px;top:${y}px" title="查看节点详情" aria-current="${status === 'active' ? 'step' : 'false'}"><span class="ico">${icon(ico)}</span><span class="nodeText">${name}${caption}</span>${mark}</button>`;
        })
        .join('');
    const graphId = session.id + ':' + session.kind;
    if (previousId !== graphId) {
      zoom = 1;
      previousId = graphId;
    }
    fit();
  }
  return { render, resize, expand, detail, sop, fit };
})();
