// 页面只展示统计模块给出的值和记录集合，点击后由监控入口载入原列表。
const analysisView = (() => {
  const { icon, html } = ui;
  const { badge, empty, link } = monitorViews;
  const { percent } = monitorMetrics;
  const titles = { quality: 'AI 话术质量分析', efficiency: '人机协同效率分析' };
  const colors = ['var(--blue)', 'var(--teal)', 'var(--amber)', 'var(--coral)', 'var(--violet)'];
  const num = (value) => value.toLocaleString('zh-CN');
  const text = (item) =>
    item.value == null
      ? '—'
      : item.unit === '%'
        ? item.value.toFixed(1)
        : item.unit === '秒'
          ? String(+item.value.toFixed(1))
          : num(item.value);
  const value = (item) => text(item) + (item.value == null ? '' : item.unit);
  const key = (color, title) => `<span class="moKey"><b style="background:${color}"></b>${title}</span>`;
  const attr = (item) => `data-stat="${html(item.key)}"`;
  function delta(item, before, label, invert) {
    if (
      !before ||
      before.value == null ||
      item.value == null ||
      (!before.value && !['%', '秒'].includes(item.unit))
    )
      return '<span class="moSmall">暂无同期对比</span>';
    let difference = item.value - before.value;
    let unit = '秒';
    if (item.unit === '%') unit = ' 个百分点';
    else if (item.unit !== '秒') {
      difference *= 100 / before.value;
      unit = '%';
    }
    const rounded = +difference.toFixed(1);
    const up = rounded > 0;
    return `<span class="maDelta">${label} ${
      rounded
        ? `<b class="${up === invert ? 'maBad' : ''}">
      ${up ? '↑' : '↓'} ${Math.abs(rounded)}${unit}</b>`
        : '持平'
    }</span>`;
  }

  function cards(report, prior, quality) {
    const symbols = quality
      ? ['MessageSquareText', 'ClipboardCheck', 'Sparkles', 'Undo2']
      : ['MessagesSquare', 'Headset', 'Clock3', 'ArrowRightLeft'];
    const palette = quality ? [0, 1, 4, 3] : [0, 4, 1, 3];
    return `<div class="moMetrics">${report.cards
      .map((m, i) => {
        const color = colors[palette[i]];
        const points = report.samples.map((sample) => sample[i].value).filter((v) => v != null);
        const hint = m.base
          ? `${m.part} ${m.rows.length} / ${m.whole} ${m.base.length}`
          : `${m.rows.length} 条明细`;
        return `<button class="moCard moMetric" ${attr(m)} title="查看明细 · ${hint}">
        <span class="moMetricTitle"><i style="color:${color}">${icon(symbols[i])}</i>${m.label}</span>
        <b>${text(m)}${m.value != null ? `<small>${m.unit}</small>` : ''}</b>
        ${delta(m, prior?.cards[i], prior?.label, quality ? i === 3 : i > 0)}
        ${points.length > 1 ? monitorDashboard.sparkline(points, color) : ''}</button>`;
      })
      .join('')}</div>`;
  }

  function trend({ series, unit }, quality) {
    const labels = quality ? ['人工审核通过率', '建议话术采纳率'] : ['待确认峰值（项）', '平均首响（秒）'];
    const palette = quality ? colors : ['var(--maBar)', colors[0]];
    const values = (i) => series.map((s) => s.points[i].value).filter((n) => n != null);
    const ceiling = [Math.max(1, ...values(0)), Math.max(4, ...values(1))];
    const floor = quality
      ? Math.max(0, Math.floor(Math.min(100, ...values(0), ...values(1)) / 10) * 10 - 10)
      : 0;
    const max = quality ? [100, 100] : [Math.max(2, ceiling[0]), Math.ceil((ceiling[1] * 1.16) / 4) * 4];
    const steps = quality ? 4 : Math.min(4, max[0]);
    const grid = Array.from({ length: steps + 1 }, (_, i) => {
      const left = +(floor + ((max[0] - floor) * i) / steps).toFixed(1);
      return `<div class="maGuide" style="bottom:${(100 * i) / steps}%"><span>${left}${quality ? '%' : ''}</span>
        ${quality ? '' : `<span>${+((max[1] * i) / steps).toFixed(1)}</span>`}</div>`;
    }).join('');
    const x = (i) =>
      series.length === 1
        ? 50
        : quality
          ? (100 * i) / (series.length - 1)
          : (100 * (i + 0.5)) / series.length;
    const y = (v, k) => (100 * (v - floor)) / (max[k] - floor);
    const lines = [],
      dots = [],
      ticks = [];
    const skip = Math.ceil(series.length / (quality ? 8 : 10));
    const highest = Math.max(...values(1));
    let marked = false;
    series.forEach(({ label, points }, i) => {
      if (i % skip === 0) ticks.push(`<time style="left:${x(i)}%">${label}</time>`);
      points.forEach((p, k) => {
        if (p.value == null) return;
        const h = y(p.value, k);
        const bar = !quality && k === 0;
        if (bar && !h) return;
        const previous = series[i - 1]?.points[k].value;
        if (previous != null && !bar)
          lines.push(`<line x1="${x(i - 1)}%" x2="${x(i)}%" y1="${100 - y(previous, k)}%" y2="${100 - h}%"
          stroke="${palette[k]}" stroke-width="2.5"/>`);
        const highlight = !quality && k && !marked && p.value === highest;
        if (highlight) marked = true;
        const hint = `${label} · ${labels[k]}　${value(p)} · 查看明细`;
        const close =
          quality &&
          points.every((q) => q.value != null) &&
          Math.abs(y(points[0].value, 0) - y(points[1].value, 1)) < 8;
        const offset = close ? (k ? 6 : -6) : 0;
        dots.push(`<button class="${bar ? 'maBar' : 'maDot'}" ${attr(p)} data-hint="${hint}" aria-label="${hint}"
          style="left:calc(${x(i)}% + ${offset}px);--maColor:${palette[k]};${bar ? `height:${h}%;width:${Math.min(5, 65 / series.length)}%` : `bottom:${h}%`}">
          ${highlight ? `<span>${value(p)}</span>` : ''}</button>`);
      });
    });
    return `<section class="moCard moTrend maTrend"><h2>${quality ? '审核与采纳趋势' : '待办压力与响应时间'}
      <span class="space"></span><span class="moSmall">${quality ? unit : '按小时汇总'}</span></h2>
      <div class="maKeys">${labels.map((s, i) => key(palette[i], s)).join('')}</div>
      ${
        dots.length
          ? `<div class="maPlot">${grid}${ticks.join('')}<svg aria-hidden="true">${lines.join('')}</svg>${dots.join('')}</div>`
          : empty('该时段暂无可分析的记录')
      }</section>`;
  }

  function distribution(report) {
    const parts = report.parts.filter((r, i) => i < 4 || r.rows.length);
    return monitorDashboard.distribution(
      parts.map((r) => r.value),
      parts.map((r) => r.label),
      colors,
      'AI 拟回复处理分布',
      '全部拟回复',
      (i, body) => `<button class="moSegment" ${attr(parts[i])}>${body}</button>`,
      parts.map((r) => r.key)
    );
  }
  const progress = (share, color) =>
    `<span class="maTrack"><span style="background:${color};width:${share || 0}%"></span></span>`;
  function reasons({ parts, cards }) {
    const total = cards[1].rows.length;
    return `<section class="moCard"><h2>人工介入原因<span class="space"></span>
      <button class="moLink" ${attr(cards[1])}>首次介入 · ${num(total)} 个会话${icon('ChevronRight')}</button></h2>
      <div class="maRanks">${parts
        .map(
          (p, i) => `<button ${attr(p)}><span>${p.label}</span><span class="moSmall">${num(p.value)} 次</span>
        <b>${percent(p.value, total)}</b>${progress(total ? (p.value * 100) / total : 0, colors[[0, 4, 1, 2][i]])}</button>`
        )
        .join('')}</div></section>`;
  }

  // 比对实发文本的公共前后缀，先转义再标注差异。没有补发时不推断替代文案。
  function compare(before, after) {
    if (!after || before === after) return [html(before), html(after || '暂无补发记录')];
    const a = Array.from(before),
      b = Array.from(after);
    let start = 0,
      end = 0;
    while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
    while (end < Math.min(a.length, b.length) - start && a.at(-end - 1) === b.at(-end - 1)) end++;
    const annotate = (chars, tag) => {
      const middle = chars.slice(start, chars.length - end).join('');
      return (
        html(chars.slice(0, start).join('')) +
        (middle ? `<${tag}>${html(middle)}</${tag}>` : '') +
        html(chars.slice(chars.length - end).join(''))
      );
    };
    return [annotate(a, 'del'), annotate(b, 'mark')];
  }

  function reviewRow(r, data, mode) {
    const before = mode === 0 ? r.delivery.original : r.detail;
    const session = data.sessions.find((s) => s.caseId === r.caseId);
    let after = mode === 0 ? r.detail : '';
    if (mode !== 0) {
      for (const m of session.messages.slice(r.followFrom)) {
        if (m.role === 'customer' || m.role === 'ai' || m.snapshot?.title !== r.snapshot.title) break;
        if (m.role === 'human') {
          after = m.text;
          break;
        }
      }
    }
    const [original, final] = compare(before, after);
    const direction = !after
      ? '未补发'
      : before === after
        ? '原文重发'
        : r.delivery?.direction === '重新询问澄清'
          ? '追问澄清'
          : after.endsWith(before)
            ? '补充开场'
            : after.startsWith(before)
              ? '补充说明'
              : '重新编辑';
    return `<tr><td>${link(r, 'intent', html(r.snapshot.route?.title || r.snapshot.title))}<small class="maMeta">${html(r.agent)} · ${r.sid}</small></td>
      <td><div>${original}</div></td><td><div>${final}</div></td><td>${badge(!after ? '未确认' : direction === '追问澄清' ? '场景' : mode ? '接管' : '已确认', direction)}</td>
      <td>${link(r, 'event', '查看详情' + icon('ChevronRight'))}</td></tr>`;
  }

  function samples({ reviews }, mode, data) {
    const selected = reviews[mode];
    return `<section class="moCard maExamples"><h2>话术复盘<div class="moSwitch">${reviews
      .map(
        (t, i) =>
          `<button data-review-tab="${i}" aria-pressed="${mode === i}">${['修改后采纳', '拒绝发送', '发送后撤回'][i]}</button>`
      )
      .join('')}</div>
      <span class="space"></span><button class="moLink" ${attr(selected)}>全部 ${selected.rows.length} 条${icon('ChevronRight')}</button></h2>
      <table><thead><tr><th>场景意图</th><th>AI 推荐原稿</th><th>${mode ? '坐席后续回复' : '实际回复'}</th><th>调整方向</th><th>操作</th></tr></thead>
      <tbody>${selected.rows
        .slice(0, 4)
        .map((r) => reviewRow(r, data, mode))
        .join('')}</tbody></table>
      ${selected.rows.length ? '' : empty('当前条件下没有这类话术')}</section>`;
  }

  function staff({ agents }) {
    const avatars = { 苏宁: 8, 江月: 3, 徐涵: 4, 宋然: 7 };
    const headers = [
      '归属客服',
      '接待会话',
      '人工介入',
      '二次确认',
      '平均首响',
      '30 秒内响应率',
      '交还 AI',
      '再次接管率',
      '操作',
    ];
    return `<section class="moCard maStaff"><h2>客服协同明细<span class="space"></span><span class="moSmall">共 ${agents.length} 名客服 · 按接待会话量排序</span></h2>
      <table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${agents
        .map(
          ({ name, fields }) =>
            `<tr><td><button ${attr(fields[0])}>${portrait(avatars[name] ?? 8)}${html(name)}</button></td>
        ${fields
          .map(
            (f, i) => `<td><button ${attr(f)} title="${html(f.label)} · 查看明细">
          ${i === 4 ? progress(f.value, colors[1]) : ''}${f.unit === '次' || f.unit === '项' ? text(f) : value(f)}</button></td>`
          )
          .join('')}
        <td><button class="moLink" ${attr(fields[0])}>查看详情${icon('ChevronRight')}</button></td></tr>`
        )
        .join('')}</tbody></table>
      ${agents.length ? '' : empty('当前范围内没有接待记录')}</section>`;
  }

  function render(page, report, prior, mode, data) {
    const quality = page === 'quality';
    return `<div class="maPage">${cards(report, prior, quality)}<div class="maCharts">${trend(report, quality)}
      ${quality ? distribution(report) : reasons(report)}</div>${quality ? samples(report, mode, data) : staff(report)}</div>`;
  }
  function context(source, item, base) {
    return `<div class="maContext"><button data-analysis-back class="moLink">${icon('ChevronLeft')}返回 ${titles[source]}</button>
      <strong>${html(item.label)}　${value(item)}</strong><span class="space"></span>
      ${
        item.base
          ? `<div class="moSwitch"><button data-base="0" aria-pressed="${!base}">${item.part} ${item.rows.length}</button>
        <button data-base="1" aria-pressed="${base}">${item.whole} ${item.base.length}</button></div>`
          : ''
      }
      <button data-clear-stat title="移除指标条件" aria-label="移除指标条件">${icon('X')}</button></div>`;
  }
  function definitions(page) {
    const notes =
      page === 'quality'
        ? [
            [
              'AI 拟回复总量',
              '只统计已结束审核的 AI 稿件。待发送和无审核记录的预置回复不计入。客户追加消息后，旧稿和新稿独立计数。',
            ],
            ['人工审核通过率', '坐席确认发送数 ÷ 人工确认或拒绝的稿件数。到时自动发送不计入人工审核。'],
            [
              '建议话术采纳率',
              '原文或修改后采纳数 ÷ 发送时有 AI 建议的坐席回复数。复盘区也包含二次确认退回时改写的追问。',
            ],
            [
              '发送后撤回率',
              '撤回的 AI 回复数 ÷ 通过审核或到时自动发出的 AI 回复数。撤回保留原审核动作，按原回复时间归属。',
            ],
          ]
        : [
            ['接待会话总量', '按会话开始时间筛选，每轮演示单独计算。'],
            [
              '人工介入率',
              '发生接管的会话轮次 ÷ 接待会话轮次。按首次接管原因分类，直接人工和仅确认申请不算接管。',
            ],
            [
              '二次确认平均首响',
              '自申请发起到首次打开浮窗或直接人工处理的平均时长，仅统计有响应的申请。30 秒内响应率使用相同的申请范围。',
            ],
            [
              '交还后再次接管率',
              '交还后又发生接管的会话轮次 ÷ 已交还 AI 的会话轮次。会话内多次往返只计算一次。',
            ],
            [
              '待办压力',
              '按发起时间选取申请。柱形表示相同时段未处理申请的最高并发数，折线表示该小时发起的申请平均首响。点击柱形查看峰值当时的申请。',
            ],
          ];
    ui.modal(
      titles[page] + ' · 指标口径',
      notes.map(([label, body]) => `<p><strong>${label}</strong><br>${body}</p>`).join('') +
        '<p>点击指标可查看明细。同期对比取前一段等长日期的相同时段，缺少同期数据时不计算增降。</p>'
    );
  }
  return { titles, render, context, definitions };
})();
