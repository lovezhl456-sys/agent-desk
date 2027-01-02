const monitorDashboard = (() => {
  const { icon, html } = ui;
  const { badge, drill, empty } = monitorViews;
  const { percent } = monitorMetrics;
  const num = (value) => value.toLocaleString('zh-CN');
  const palette = ['var(--blue)', 'var(--violet)', 'var(--teal)', 'var(--coral)'];

  function sparkline(values, color) {
    const base = Math.min(...values);
    const max = Math.max(0.01, ...values) - base || 1;
    const coords = values.map((v, i) => [
      (i * 96) / Math.max(1, values.length - 1),
      30 - (25 * (v - base)) / max,
    ]);
    const points = coords.map((p) => p.join(',')).join(' ');
    return `<svg class="moSpark" viewBox="0 0 98 34" aria-hidden="true">
      <polygon fill="${color}" opacity=".08" points="0,33 ${points} 96,33"/>
      <polyline points="${points}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/></svg>`;
  }

  function metric(title, value, note, symbol, color, points, target) {
    const body = `<span class="moMetricTitle"><i style="color:${color}">${icon(symbol)}</i>${title}</span>
      <b>${value}</b><span class="moSmall">${note}</span>${sparkline(points, color)}`;
    if (target[0] === 'series')
      return `<button class="moCard moMetric" data-series="${target[1]}" aria-pressed="${target[2] === target[1]}" title="查看${title}趋势">${body}</button>`;
    return drill(target[0], body, target[1], target[2], 'moCard moMetric');
  }

  function trend(rows, series, title, unit = '') {
    const max = Math.max(1, ...rows.flatMap((r) => series.map(([i]) => r.values[i])));
    const floor = unit === '%' ? Math.max(0, Math.floor(Math.min(...rows.map((r) => r.values[3]))) - 1) : 0;
    const ceiling = unit === '%' ? 100 : Math.ceil(max / 4) * 4;
    const x = (i) => (rows.length > 1 ? 48 + (i * 630) / (rows.length - 1) : 360);
    const y = (v) => 184 - (160 * (v - floor)) / (ceiling - floor);
    const labels = rows
      .map((r, i) => {
        const skip = Math.ceil(rows.length / 8);
        if (i !== rows.length - 1 && (i % skip || (rows.length > 2 && rows.length - 1 - i < skip / 2)))
          return '';
        return `<text x="${x(i)}" y="210" text-anchor="middle">${r.label}</text>`;
      })
      .join('');
    const grid = Array.from({ length: 5 }, (_, i) => {
      const v = floor + (i * (ceiling - floor)) / 4;
      return `<line x1="48" x2="678" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)" stroke-dasharray="4 4"/>
        <text x="37" y="${y(v) + 4}" text-anchor="end">${num(v)}${unit}</text>`;
    }).join('');
    const paths = series
      .map(([key, , color], j) => {
        const points = rows.map((r, i) => x(i) + ',' + y(r.values[key])).join(' ');
        return (
          (j ? '' : `<polygon fill="url(#moArea)" points="48,184 ${points} 678,184"/>`) +
          `<polyline fill="none" stroke="${color}" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" points="${points}"/>`
        );
      })
      .join('');
    const zones = rows
      .map((r, i) => {
        const half = 315 / Math.max(1, rows.length - 1);
        const hint = [r.label, ...series.map(([k, t]) => t + ' ' + num(r.values[k]) + unit)].join('　');
        return `<g class="moPoint" data-hint="${hint}">
        <line x1="${x(i)}" x2="${x(i)}" y1="20" y2="185" stroke="var(--light)" stroke-dasharray="4 3"/>
        ${series.map(([key, , color]) => `<circle cx="${x(i)}" cy="${y(r.values[key])}" r="4" fill="${color}" stroke="var(--surface)" stroke-width="2"/>`).join('')}
        <rect x="${x(i) - half}" y="12" width="${half * 2}" height="182" fill="transparent"><title>${hint}</title></rect></g>`;
      })
      .join('');
    return `<section class="moCard moTrend"><h2>${title}<span class="space"></span>
      ${series.map(([, label, color]) => `<span class="moKey"><b style="background:${color}"></b>${label}</span>`).join('')}</h2>
      <div class="moChart"><svg viewBox="0 0 714 220" role="img" aria-label="${title}">
        <defs><linearGradient id="moArea" x1="0" y1="0" x2="0" y2="1">
          <stop stop-color="var(--blue)" stop-opacity=".16"/><stop offset="1" stop-color="var(--blue)" stop-opacity=".01"/>
        </linearGradient></defs>${grid}${labels}${paths}${zones}</svg></div></section>`;
  }

  function distribution(values, labels, colors, title, center, segment, targets) {
    const total = values.reduce((a, b) => a + b, 0);
    let offset = 0;
    const arcs = values
      .map((v, i) => {
        const pct = (v * 100) / (total || 1);
        const action = targets && v ? `data-stat="${html(targets[i])}" class="maArc"` : '';
        const arc = `<circle ${action} cx="65" cy="65" r="53" fill="none" stroke="${colors[i]}" stroke-width="17"
        pathLength="100" stroke-dasharray="${Math.max(0, pct - 0.55)} 100" stroke-dashoffset="${-offset}"/>`;
        offset += pct;
        return arc;
      })
      .join('');
    const legend = values
      .map((v, i) => {
        const body = `<span class="moKey"><b style="background:${colors[i]}"></b>${labels[i]}</span><strong>${num(v)}</strong><span>${percent(v, total)}</span>`;
        return segment ? segment(i, body) : `<div class="moSegment">${body}</div>`;
      })
      .join('');
    return `<section class="moCard moDistribution"><h2>${title}</h2><div class="moDistributionBody">
      <div class="moRing"><svg viewBox="0 0 130 130" aria-hidden="true"><circle cx="65" cy="65" r="53" fill="none" stroke="var(--quiet)" stroke-width="17"/>${arcs}</svg>
      <div><b>${num(total)}</b>${center}</div></div><div class="moLegend">${legend}</div></div></section>`;
  }

  function business(data, range) {
    const b = monitorMetrics.business(data, range);
    const points = (key) => b.timeline.map((t) => t.values[key]);
    const events = [...data.approvals, ...data.actions]
      .sort((a, b) => (b.task?.handledAt || b.at) - (a.task?.handledAt || a.at))
      .slice(0, 5);
    return `<div class="moMetrics">
      ${metric('会话总量', num(b.total), '接管中 ' + b.taken + ' 个', 'MessagesSquare', palette[0], points(0), ['sessions'])}
      ${metric('接管次数', num(b.transfers), '含主动接管与规则转人工', 'Headset', palette[1], points(1), ['actions', 'group', '接管'])}
      ${metric('人工二次确认', num(data.approvals.length), '已确认 ' + b.confirmed + ' · 待确认 ' + b.waiting, 'ClipboardCheck', palette[2], points(2), ['approvals'])}
      ${metric('高风险会话', num(b.risk[0]), '占会话量 ' + percent(b.risk[0], b.total), 'CircleAlert', palette[3], points(3), ['sessions', 'risk', '高'])}
    </div>
    <div class="moGrid">
      ${trend(
        b.timeline,
        [
          [0, '会话量', palette[0]],
          [1, '接管次数', palette[1]],
          [2, '二次确认', palette[2]],
        ],
        '业务趋势'
      )}
      ${distribution(
        b.risk,
        ['高风险', '中风险', '低风险'],
        ['var(--coral)', 'var(--amber)', 'var(--teal)'],
        '会话风险分布',
        '会话总量',
        (i, body) => drill('sessions', body, 'risk', ['高', '中', '低'][i], 'moSegment')
      )}
      <section class="moCard moBreakdown"><h2>场景分布<span class="space"></span>${drill('sessions', '全部会话' + icon('ChevronRight'))}</h2>
      <table><thead><tr><th>业务场景</th><th>会话量</th><th>AI 托管</th><th>接管中</th><th>高风险</th><th>占比</th></tr></thead>
      <tbody>${b.scenes
        .slice(0, 5)
        .map(
          (
            r
          ) => `<tr><td>${drill('sessions', html(r.title), 'title', r.title)}</td><td>${r.total}</td><td>${r.ai}</td><td>${r.taken}</td><td>${r.high}</td>
        <td><div class="moShare"><span><b style="width:${percent(r.total, b.total)}"></b></span>${percent(r.total, b.total)}</div></td></tr>`
        )
        .join('')}</tbody></table>
      ${b.scenes.length ? '' : empty()}</section>
      <section class="moCard moActivity"><h2>最近动态<span class="space"></span>${drill('actions', '交互记录' + icon('ChevronRight'))}</h2>
        ${
          events
            .map(
              (e) => `<button data-open="${e.uid}" data-detail="event" class="moEvent">
          ${badge(e.result || e.group)}<span>${html(e.name)} · ${html(e.action)}</span><time>${monitorModel.time(e.task?.handledAt || e.at)}</time></button>`
            )
            .join('') || empty()
        }</section>
    </div>`;
  }

  function technical(range, series) {
    const m = monitorMetrics.technical(range);
    const points = (key) => m.timeline.map((t) => t.values[key]);
    const option = (key) => ['series', key, series];
    const lines = [
      [0, '调用次数', palette[0]],
      [1, '失败次数', palette[3]],
      [2, 'P95 耗时 (ms)', palette[1]],
      [3, '成功率', palette[2]],
    ];
    return `<div class="moMetrics">
      ${metric('调用总量', num(m.calls), '四条服务链路合计', 'Database', palette[0], points(0), option(0))}
      ${metric('调用成功率', m.success, '成功 ' + num(m.calls - m.failed) + ' 次', 'CircleCheck', palette[2], points(3), option(3))}
      ${metric('P95 响应耗时', num(m.p95) + '<small>ms</small>', '按分钟采样统计', 'Clock3', palette[1], points(2), option(2))}
      ${metric('失败调用', num(m.failed), '失败率 ' + percent(m.failed, m.calls), 'CircleAlert', palette[3], points(1), option(1))}
    </div>
    <div class="moGrid">
      ${trend(m.timeline, [lines[series]], ['服务调用', '失败调用', '响应耗时', '调用成功率'][series] + '趋势', series === 3 ? '%' : '')}
      ${distribution(
        m.services.map((s) => s.calls),
        m.services.map((s) => s.name),
        palette,
        '调用量分布',
        '总调用量'
      )}
      <section class="moCard moBreakdown"><h2>服务链路<span class="space"></span><span class="moSmall">模拟采样 · 每分钟</span></h2>
        <table><thead><tr><th>服务名称</th><th>调用量</th><th>成功率</th><th>P95 耗时</th><th>失败次数</th></tr></thead><tbody>
        ${m.services.map((s) => `<tr><td>${s.name}</td><td>${num(s.calls)}</td><td>${s.success}</td><td>${s.p95} ms</td><td>${s.failed}</td></tr>`).join('')}</tbody></table></section>
      <section class="moCard moActivity"><h2>最近异常采样</h2>${
        m.errors
          .map(
            (r) => `<div class="moEvent">
        ${badge('高', r.failed + ' 次失败')}<span>${r.service} · ${r.ms} ms</span><time>${monitorModel.stamp(r.at).slice(0, -3)}</time></div>`
          )
          .join('') || empty('该时段无异常')
      }</section>
    </div>`;
  }
  return { business, technical, distribution, sparkline };
})();
