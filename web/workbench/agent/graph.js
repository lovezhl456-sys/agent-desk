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

  // 每条分支显示自己的执行记录，未选中的分支不会被标记完成。
  function layout(session) {
    const manual = flow.needsReview(session),
      addr = flow.isAddress(session);
    const answers = {
      发票: '指引申请开票',
      库存: '反馈可售数量',
      保修: '说明保修政策',
      发货: '反馈物流进度',
      改址: '说明改址限制',
    };
    const steps = [
      [
        'intent',
        manual ? 147 : 284,
        44,
        'MessageCircleMore',
        '识别' + session.kind + '意图',
        '确认客户咨询的业务和关联订单。',
      ],
      [
        'check',
        manual ? 421 : 284,
        manual ? 44 : 134,
        'GitBranch',
        addr ? '判断出库状态' : session.check,
        addr
          ? '查验订单是否已出库，收集客户提供的新地址。'
          : '根据已确认的订单查询' + session.kind + '记录。',
      ],
    ];
    const lines = [['intent', 'check', manual ? 'M257 44H311' : 'M284 73V105']];
    if (manual) {
      steps.push([
        'review',
        147,
        157,
        addr ? 'MapPin' : flow.scenes.lookup(session.kind).icon,
        addr ? '核对新地址' : '核对申请内容',
        '向客户核对申请内容，然后收集手机号后四位。',
      ]);
      if (addr) {
        steps.push(['intercept', 421, 157, 'Truck', '核对拦截地址', '订单已出库，核对新地址后再申请拦截。']);
        lines.push(
          ['check', 'review', 'M421 73V81Q421 91 411 91H157Q147 91 147 101V128'],
          ['check', 'intercept', 'M421 73V128'],
          ['intercept', 'proof', 'M421 186V198Q421 208 411 208H157Q147 208 147 218V230']
        );
      } else lines.push(['check', 'review', 'M421 73V90Q421 100 411 100H157Q147 100 147 110V128']);
      lines.push(
        ['review', 'proof', 'M147 186V230'],
        ['proof', 'verify', 'M257 259H311'],
        ['verify', 'submit', 'M421 288V335'],
        ['submit', 'follow', 'M311 364H257']
      );
      steps.push(
        [
          'proof',
          147,
          259,
          'MessageSquareText',
          '收集手机尾号',
          '等待客户提供手机号后四位，坐席说出的数字不作为客户凭证。',
        ],
        [
          'verify',
          421,
          259,
          'UserRoundCheck',
          '人工核验信息',
          '在工单中核验客户提供的尾号，并确认申请信息。',
        ],
        [
          'submit',
          421,
          364,
          'FileText',
          '提交' + flow.taskName(session) + '申请',
          '信息核验且人工确认后，生成唯一工单。' +
            (flow.canHandBack(session) ? '可由坐席提交，或交还 AI 办理。' : ''),
        ]
      );
    } else {
      steps.push([
        'answer',
        284,
        246,
        'MessageSquareText',
        answers[session.kind] || '反馈查询结果',
        '将查询结果回复给客户。此类咨询无需人工审核。',
      ]);
      lines.push(['check', 'answer', 'M284 163V217'], ['answer', 'follow', 'M284 275V328']);
    }
    steps.push([
      'follow',
      manual ? 147 : 284,
      manual ? 364 : 357,
      'MessagesSquare',
      manual ? '跟进处理结果' : '确认已解决',
      '跟进客户反馈，确认是否有其他问题。',
    ]);
    return { steps, lines };
  }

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
      '<ol>' +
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
