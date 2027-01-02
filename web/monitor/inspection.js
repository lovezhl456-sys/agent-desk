// 详情按同一条记录的快照展示。候选意图和工具调用均为本地模拟数据。
const monitorInspection = (() => {
  const { html, icon } = ui;
  const { badge } = monitorViews;
  const { date, time } = monitorModel;

  function intent({ snapshot: s }) {
    const route = s.route;
    if (!route) return monitorViews.empty('该记录没有意图快照');
    const reason =
      route.title === '物流拦截'
        ? '客户希望改址，订单已在运输中，转入物流拦截。'
        : route.title === '退款申请'
          ? '当前没有在途退款，进入退款申请。'
          : '采用相似度最高的意图，补充信息沿用已识别的诉求。';
    const candidate = ({ title, reason, score }, i) => `<div class="moRank">
      <b>TOP ${i + 1}</b><div><strong>${html(title)}</strong><span>${html(reason || '其他候选')}</span></div>
      <div class="moScore"><i style="width:${score}%"></i></div><strong>${score}%</strong></div>`;
    return `<section class="moBlock moRoute"><h3>${icon('GitBranch')}路由工作流决策</h3>
      <strong>${html(route.title)}</strong><p>${reason}</p>
      ${route.title !== s.title ? `<p>坐席已手动切换至「${html(s.title)}」，保留原始路由判断。</p>` : ''}
      <div class="moQuote">${html(route.text)}</div></section>
      <section class="moBlock"><h3>候选意图<span class="space"></span>${badge('未接管', 'JEV 相似度 · 模拟')}</h3>
      ${route.candidates.slice(0, 3).map(candidate).join('')}
      <details class="moMore"><summary>查看其余 ${route.candidates.length - 3} 个候选</summary>
      ${route.candidates
        .slice(3)
        .map((c, i) => candidate(c, i + 3))
        .join('')}</details>
      <p class="moSmall">按当前轮次的客户消息和上下文模拟排序。相似度独立计算，未调用真实模型。</p></section>`;
  }

  function evolution(session) {
    return `<section class="moBlock"><h3>客户情绪与风险演变<span class="space"></span>
      <span class="moSmall">${Math.max(0, session.evolution.length - 1)} 次变化</span></h3>
      ${session.evolution
        .map(
          (item, i) => `<button class="moChange" data-focus="${i}">
        <time>${time(item.at)}</time><div><strong>${i ? html(item.delta.join(' · ')) : '初始状态'}</strong>
        ${badge('平静', item.mood)}${badge(item.risk, item.risk + '风险')}
        <p>${html(item.text)}</p><span>${html(item.reason)}</span></div>${icon('ChevronRight')}</button>`
        )
        .join('')}
      <p class="moSmall">点击记录可在完整对话中定位原消息或操作。</p></section>`;
  }

  function tools(r) {
    return `<section class="moBlock"><h3>本条消息的 AI 工具调用<span class="space"></span>
      ${badge('未接管', '模拟调用 · ' + r.calls.length + ' 项')}</h3>
      <div class="moQuote">${html(r.detail)}</div>
      ${
        r.calls
          .map(
            (call, i) => `<div class="moTool"><h3>${icon('Database')}${i + 1}. ${html(call.name)}
      <span class="space"></span>${badge('已确认', '成功')}<span class="moSmall">${call.ms} ms</span></h3>
      <p>请求参数　${html(call.input)}</p><p>返回结果　${html(call.result)}</p></div>`
          )
          .join('') || '<p class="moSmall">该条坐席回复没有发起 AI 工具请求。</p>'
      }</section>`;
  }

  function message(r) {
    const terms = [
      ['消息时间', date(r.at) + ' ' + time(r.at)],
      ['归属客服', r.agent],
      ['话术审核', r.review],
      ['建议话术采纳', r.adoption],
      ['回复方向', r.delivery?.direction || '—'],
      ['人工介入原因', r.intervention],
      ['业务线', r.businessLine],
      ['执行场景', r.snapshot.title],
      ['订单号', r.order],
      ['消息编号', r.uid],
    ];
    return `<section class="moBlock"><h3>${r.author}${badge(r.review)}</h3>
      ${r.delivery?.edited ? `<p class="moSmall">建议原稿</p><div class="moQuote">${html(r.delivery.original)}</div><p class="moSmall">实际回复</p>` : ''}
      <p>${html(r.detail)}</p><button class="moLink" data-sub="tools">${icon('Database')}工具调用 · ${r.calls.length} 项${icon('ChevronRight')}</button></section>
      <section class="moBlock"><h3>消息信息</h3>${terms
        .map(([label, value]) => `<div><span>${label}</span><div>${html(value)}</div></div>`)
        .join('')}</section>`;
  }
  return { intent, evolution, tools, message };
})();
