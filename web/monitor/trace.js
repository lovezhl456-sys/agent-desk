// 事件详情和画布共用记录快照，浏览节点时不改变抽屉的选中消息。
const monitorTrace = (() => {
  const { icon, html } = ui;
  const { badge, risk, duration, nodeName } = monitorViews;
  const { date, time } = monitorModel;
  const fullTime = (at) => date(at) + ' ' + time(at);
  const pair = (label, value) => `<div><span>${label}</span><div>${value}</div></div>`;
  const field = (label, text) => pair(label, html(text || '—'));
  const section = (title, content) => `<section class="moBlock"><h3>${title}</h3>${content}</section>`;
  const go = (tab, name) =>
    `<button class="moLink" data-sub="${tab}">${name}${icon('ChevronRight')}</button>`;

  function eventDetail(r) {
    const s = r.snapshot;
    const a = r.task;
    const response = a && monitorObservations.responseMs(r);
    const info = a
      ? pair('确认状态', badge(r.result)) +
        field('处理动作', r.action) +
        field('发起时间', fullTime(r.at)) +
        field('处理时间', a.handledAt ? fullTime(a.handledAt) : '尚未处理') +
        field('首次响应', response == null ? '—' : +(response / 1000).toFixed(1) + ' 秒') +
        field('等待时长', duration((a.handledAt || Date.now()) - r.at)) +
        field('操作人', r.actor)
      : pair('事件类型', badge(r.group)) +
        field('交互动作', r.action) +
        field('发生时间', fullTime(r.at)) +
        field('操作人', r.actor);
    const business = a
      ? field('订单状态', a.status) +
        field(
          a.kind === '退款' ? '退款金额' : '新收货地址',
          a.kind === '退款' ? '¥ 699.00 · 原支付渠道退回' : a.address
        )
      : '';
    const context = a
      ? [
          section('确认依据', `<p>${html(a.reason)}</p><p>${html(a.effect)}</p>`),
          a.outcome === '已退回'
            ? section(
                '追问内容',
                field('AI 原建议', a.question) +
                  field('坐席提交', r.detail) +
                  field('是否修改', r.detail === a.question ? '沿用原文' : '已编辑')
              )
            : section('处理结果', `<p>${html(r.detail || '等待坐席确认，超时不会自动提交。')}</p>`),
        ].join('')
      : section('交互内容', `<p>${html(r.detail || r.action)}</p>`);
    const review = r.delivery
      ? section(
          '回复依据',
          field('处理方向', r.delivery.direction) +
            field(
              '修改情况',
              r.delivery.edited == null ? '坐席自主编写' : r.delivery.edited ? '已修改' : '未修改'
            ) +
            (r.delivery.edited ? field('推荐原稿', r.delivery.original) : '')
        )
      : '';
    const origin = r.replayed ? '运行时预置对话' : r.source;
    return (
      section(
        '记录信息',
        info + field('记录来源', origin) + field('记录编号', r.uid) + field('订单号', r.order) + business
      ) +
      section(
        '关联信息',
        pair('所属会话', go('chat', html(r.sid))) +
          field('归属客服', r.agent) +
          field('业务线', r.businessLine) +
          field('事件场景', s.title) +
          field('触发节点', nodeName(s)) +
          pair('画布版本', go('canvas', s.canvas + ' · ' + s.version)) +
          pair('当时风险', risk(r)) +
          field('风险原因', s.reason)
      ) +
      review +
      context
    );
  }

  function canvas(record, session) {
    const s = record.snapshot;
    const { steps, lines } = workflowLayout(s);
    const status = (name) => (s.node === name ? 'here' : s.trail.includes(name) ? 'past' : 'later');
    const edges = lines
      .map(([from, to, d]) => {
        const used = status(from) === 'past' && status(to) !== 'later';
        return `<path d="${d}" fill="none" stroke="${used ? 'var(--blue)' : 'var(--light)'}"
        stroke-width="1.8" stroke-dasharray="${used ? 'none' : '5 4'}" marker-end="url(#moArrow)"/>`;
      })
      .join('');
    const nodes = steps
      .map(
        ([key, x, y, symbol, name]) =>
          `<button data-mo-node="${key}" class="${status(key)}" aria-haspopup="dialog" title="查看${html(name)}节点详情"
      style="left:${(100 * x) / 568}%;top:${(100 * y) / 420}%">${icon(symbol)}${html(name)}${status(key) === 'past' ? icon('Check') : ''}</button>`
      )
      .join('');
    return `<div class="moCanvasTitle"><div><h3>${html(s.title)} ${badge('未接管', s.version)}</h3>
      <span>${s.canvas} · ${record === session ? '会话' : '事件'}快照 · ${steps.length} 个节点</span></div>
      ${badge('已确认', nodeName(s))}</div>
      <div class="moFlow"><svg viewBox="0 0 568 420" aria-hidden="true">
      <defs><marker id="moArrow" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto">
      <path d="M0 0L5 3L0 6" fill="none" stroke="var(--light)" stroke-width="1.3"/></marker></defs>${edges}</svg>${nodes}</div>
      <div class="moFlowKey"><span>已完成</span><span>快照所在节点</span><span>未执行</span></div>
      <div class="moNodeGuide">${icon('MousePointerClick')}点击节点查看执行详情与关联对话</div>
    `;
  }

  function inspectNode(nodeDialog, record, chronology, key) {
    const s = record.snapshot;
    const { steps, lines } = workflowLayout(s);
    const selected = steps.find((n) => n[0] === key);
    if (!selected) return;
    const name = (id) => steps.find((n) => n[0] === id)?.[4];
    const prev = lines.filter((l) => l[1] === key).map((l) => name(l[0]));
    const next = lines.filter((l) => l[0] === key).map((l) => name(l[1]));
    const status = key === s.node ? '快照所在节点' : s.trail.includes(key) ? '已完成' : '未执行';
    const related = chronology.filter(
      (e) =>
        e.snapshot.canvas === s.canvas &&
        e.snapshot.title === s.title &&
        e.snapshot.version === s.version &&
        e.snapshot.node === key
    );
    const version = s.version === 'v2.0' ? '历史版本' : '当前版本';
    const rule = RelayFlow.needsConfirmation(s)
      ? '提交前核对业务内容' + (s.version === 'v2.0' ? '' : '，等待满一分钟加强提醒')
      : RelayFlow.needsReview(s)
        ? '人工核验后办理'
        : '查询后直接回复';
    const events = related
      .map(
        (e) =>
          `<button data-locate="${e.uid}"><time>${time(e.at)}</time>
        <span>${e.task ? '发起人工二次确认' : html(e.actor + ' · ' + e.action)}</span>
        <span class="space"></span>查看对话${icon('ChevronRight')}</button>`
      )
      .join('');
    nodeDialog.innerHTML = `<div class="moNodeHead">${icon(selected[3])}
      <h2 id="moNodeTitle">${html(selected[4])}</h2>${badge(key === s.node ? '未接管' : status, status)}
      <span class="space"></span><button data-close-node aria-label="关闭节点详情" class="moBtn">${icon('X')}</button></div>
      <div class="moNodeBody"><p>${html(selected[5])}</p>
      ${section(
        '节点详情',
        field('画布版本', s.canvas + ' · ' + s.version) +
          field('节点标识', key) +
          field('上游节点', prev.join('、') || '流程起点') +
          field('下游节点', next.join('、') || '流程终点') +
          field('版本说明', version + ' · ' + rule)
      )}
      <div class="moNodeEvents"><h3>本轮关联事件 · ${related.length}</h3>${events || '<p>本轮对话没有该节点的操作记录。</p>'}</div></div>`;
    nodeDialog.showModal();
  }

  return { eventDetail, canvas, inspectNode };
})();
