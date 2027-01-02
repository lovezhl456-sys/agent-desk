const monitorRecords = (() => {
  const { html, icon } = ui;
  const {
    labels,
    select,
    link,
    risk,
    identity,
    source,
    badge,
    operator,
    duration,
    workflow,
    nodeName,
    empty,
  } = monitorViews;
  const { stamp } = monitorModel;
  const size = 10;
  const headings = {
    ...reviewLists.headings,
    sessions: [
      '操作',
      '客户 / 会话 ID',
      '场景意图',
      '情绪与风险',
      '重复咨询',
      '接管状态',
      '当前节点',
      '消息数',
      '开始时间',
      '归属客服',
    ],
    messages: [
      '操作',
      '客户 / 会话 ID',
      '消息内容',
      '场景意图',
      '话术审核',
      '建议话术采纳',
      '人工介入原因',
      'AI 工具调用',
      '消息时间',
    ],
    approvals: [
      '操作',
      '客户 / 会话 ID',
      '场景意图',
      '确认状态',
      '处理动作',
      '操作人',
      '等待时长',
      '发起时间',
      '画布版本',
    ],
    actions: [
      '操作',
      '客户 / 会话 ID',
      '事件类型',
      '交互动作',
      '场景意图',
      '风险等级',
      '操作人',
      '发生时间',
      '画布版本',
    ],
  };
  const optionList = (field, title, choices, state) =>
    select(field, title, [['', title], ...choices], state[field]);
  const distinct = (rows, key) => [...new Set(rows.map((r) => r[key] ?? r.snapshot[key]))].sort();

  function filters(page, rows, state, timeControls) {
    const option = (key, title, choices = distinct(rows, key)) => optionList(key, title, choices, state);
    const special = {
      exceptions: () => reviewLists.options(page, option),
      annotations: () => reviewLists.options(page, option),
      sessions: () =>
        option('risk', '风险等级', ['高', '中', '低']) +
        option('ownership', '接管状态', ['未接管', '接管中', '已交还 AI', '直接人工']) +
        option('mood', '客户情绪'),
      messages: () =>
        option('review', '话术审核') +
        option('adoption', '建议话术采纳') +
        option('intervention', '人工介入原因'),
      approvals: () =>
        option('result', '确认状态', ['待确认', '已确认', '未确认']) +
        option('action', '处理动作') +
        option('actor', '操作人'),
      actions: () => option('group', '事件类型') + option('action', '交互动作') + option('actor', '操作人'),
    };
    const extra =
      page === 'sessions'
        ? option('repeat', '咨询类型', ['重复咨询', '首次咨询'])
        : page === 'messages'
          ? option('author', '发送方') + option('toolState', 'AI 工具调用')
          : reviewLists.extra(page, option);
    const timeLabel = {
      exceptions: '触发时间',
      annotations: '标注时间',
      messages: '消息时间',
      sessions: '会话开始时间',
      approvals: '确认发起时间',
      actions: '事件发生时间',
    }[page];
    return `<div class="moFilters moFilter-${page}">
      <div class="moCriteria">
        <label>${icon('Search')}<input id="moSearch" type="search" aria-label="搜索记录" placeholder="${page === 'annotations' ? '客户、会话 ID、原文或标准回复' : '客户、会话 ID、订单号或消息'}" value="${html(state.search || '')}"></label>
        ${option(
          'agent',
          '归属客服',
          distinct(rows, 'agent').map((name) => [name, '客服 · ' + name])
        )}
        ${option('businessLine', '业务线')}${option('title', '业务场景')}${special[page]()}
      </div>
      <div class="moTimeFilter" role="group" aria-label="${timeLabel}">
        <span>${timeLabel}</span>${timeControls}${extra}
        <button class="moLink" data-mo="reset">${icon('RotateCcw')}重置</button>
      </div>
    </div>`;
  }

  // 新动作可能带来首次出现的状态。只补选项，不重建正在输入的查询控件。
  function extendChoices(container, rows) {
    for (const field of container.querySelectorAll('select[data-criterion]')) {
      const key = field.dataset.criterion;
      const existing = new Set([...field.options].map((o) => o.value));
      for (const value of distinct(rows, key)) {
        if (value && !existing.has(value))
          field.add(new Option(key === 'agent' ? '客服 · ' + value : value, value));
      }
    }
  }

  const pageRows = (rows, index) => rows.slice((index - 1) * size, index * size);

  function line(page, r, now) {
    const s = r.snapshot;
    const main = identity(r, page !== 'sessions');
    const intent = s.route?.title || s.title;
    const scene =
      link(r, 'intent', html(intent)) +
      '<small class="moLine">' +
      html(intent === s.title ? r.businessLine : '坐席 · ' + s.title) +
      '</small>';
    const buttons =
      link(r, page === 'sessions' ? 'chat' : 'event', '详情') +
      (page === 'sessions' ? link(r, 'canvas', '画布') : link(r, 'chat', '会话'));
    const columns = {
      exceptions: () => reviewLists.cells(page, r),
      annotations: () => reviewLists.cells(page, r),
      sessions: () => [
        buttons,
        main,
        scene,
        link(r, 'evolution', html(s.mood) + risk(r) + icon('ChevronRight'), 'moEvolutionLink') +
          (r.evolution.length > 1 ? `<small class="moLine">变化 ${r.evolution.length - 1} 次</small>` : ''),
        r.priorSid
          ? `<span title="上次咨询 ${html(r.priorSid)}">${badge(r.repeat)}</span>`
          : '<span class="moSmall">首次</span>',
        badge(r.ownership) +
          (r.firstIntervention
            ? `<small class="moLine">${r.retaken ? '交还后再接管' : html(r.firstIntervention)}</small>`
            : ''),
        html(nodeName(s)),
        r.messageTotal,
        stamp(r.at),
        html(r.agent) + '<small class="moLine">' + source(r) + '</small>',
      ],
      messages: () => [
        buttons + reviewLists.inspect(r, r.graded ? '已标注' : '质检'),
        main,
        `<button data-open="${r.uid}" data-detail="event" class="moSnippet" title="${html(r.detail)}">
         <span>${html(r.detail)}</span><small class="moLine">${r.author}</small></button>`,
        scene,
        badge(r.review) +
          (r.reviewAction !== r.review ? `<small class="moLine">${html(r.reviewAction)}</small>` : ''),
        r.adoption === '—' ? '—' : badge(r.adoption),
        `<span class="moCause" title="${html(r.intervention)}">${html(r.intervention)}</span>`,
        r.calls.length ? link(r, 'tools', icon('Database') + r.calls.length + ' 项') : '—',
        `<time>${stamp(r.at).replace(' ', '<br>')}</time>`,
      ],
      approvals: () => {
        const ms = monitorObservations.responseMs(r);
        return [
          buttons,
          main,
          scene,
          badge(r.result),
          html(r.action),
          operator(r),
          duration((r.task.handledAt || now) - r.at) +
            `<small class="moLine">首响 ${ms == null ? '—' : +(ms / 1000).toFixed(1) + ' 秒'}</small>`,
          stamp(r.at),
          workflow(r),
        ];
      },
      actions: () => [
        buttons,
        main,
        badge(r.group),
        html(r.action),
        scene,
        risk(r),
        operator(r),
        stamp(r.at),
        workflow(r),
      ],
    };
    return `<tr>${columns[page]()
      .map((cell) => '<td>' + cell + '</td>')
      .join('')}</tr>`;
  }

  function render(page, rows, index, now, asc) {
    const count = rows.length;
    const pages = Math.max(1, Math.ceil(count / size));
    const headers = headings[page]
      .map((label) =>
        label.endsWith('时间')
          ? `<th><button data-mo="sort">${label}${icon(asc ? 'ArrowUp' : 'ArrowDown')}</button></th>`
          : '<th>' + label + '</th>'
      )
      .join('');
    const extra =
      page === 'exceptions'
        ? reviewLists.counts(rows)
        : page === 'approvals'
          ? ['待确认', '已确认', '未确认']
              .map((t) => badge(t, t + ' ' + rows.filter((r) => r.result === t).length))
              .join('')
          : '';
    return `<section class="moCard moRecords moTable-${page}">
      <h2>${{ exceptions: '异常样本', annotations: '标注记录', sessions: '会话明细', messages: '回复与审核记录', approvals: '确认记录', actions: '事件明细' }[page]}<span class="moCount">${count.toLocaleString()} 条</span>${extra}
        <span class="space"></span><button class="moBtn" data-mo="csv" ${!count ? 'disabled' : ''}>${icon('ArrowDown')}导出 CSV</button>
      </h2>
      <div class="moTableScroll"><table><thead><tr>${headers}</tr></thead>
        <tbody>${pageRows(rows, index)
          .map((r) => line(page, r, now))
          .join('')}</tbody></table></div>
      ${rows.length ? '' : empty('没有匹配的记录，请调整时间范围或筛选条件')}
      <div class="moPager"><span>共 ${count} 条 · 每页 ${size} 条</span><span class="space"></span>
        <button class="moBtn" data-mo="prev" aria-label="上一页" ${index === 1 ? 'disabled' : ''}>${icon('ChevronLeft')}</button>
        ${index} / ${pages}<button class="moBtn" data-mo="next" aria-label="下一页" ${index >= pages ? 'disabled' : ''}>${icon('ChevronRight')}</button>
      </div></section>`;
  }

  function download(page, rows, now) {
    const datetime = (at) => monitorModel.date(at) + ' ' + monitorModel.time(at);
    const csvCell = (value) => {
      const s = String(value ?? '');
      return '"' + (/^\s*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"';
    };
    const common = [
      '记录编号',
      '会话轮次',
      '会话 ID',
      '客户',
      '订单号',
      '来源',
      '归属客服',
      '时间',
      '业务线',
      '执行场景',
      '场景意图',
      'TOP3 意图与相似度',
      '情绪',
      '风险',
      '画布',
      '版本',
      '节点',
    ];
    const columns = {
      ...reviewLists.columns,
      sessions: ['接管状态', '消息数', '风险原因', '重复咨询', '上次会话', '情绪与风险演变'],
      messages: [
        '发送方',
        '消息内容',
        '话术审核',
        '建议话术采纳',
        '人工介入原因',
        'AI 工具调用',
        '原稿',
        '原审核动作',
      ],
      approvals: [
        '确认状态',
        '动作',
        '操作人',
        '处理时间',
        '等待秒数',
        '申请内容',
        '触发原因',
        '原建议',
        '是否编辑',
        '处理详情',
        '人工提醒响应',
        '首次响应秒数',
      ],
      actions: ['类型', '动作', '操作人', '详情', '回复方向', '推荐原文', '是否修改'],
    };
    const collaboration =
      page === 'sessions' && rows.some((r) => 'returned' in r || 'firstIntervention' in r);
    if (collaboration) columns.sessions.push('首次人工介入原因', '已交还 AI', '交还后再次接管');
    const lines = [common.concat(columns[page])];
    for (const r of rows) {
      const snap = r.snapshot;
      const origin = r.replayed
        ? '运行时预置对话'
        : r.closedAt && r.source === '运行时'
          ? '运行时归档'
          : r.source;
      const data = [
        r.uid,
        r.caseId,
        r.sid,
        r.name,
        r.order,
        origin,
        r.agent,
        datetime(r.at),
        r.businessLine,
        snap.title,
        snap.route?.title,
        snap.route?.candidates
          .slice(0, 3)
          .map((c) => c.title + ' ' + c.score + '%')
          .join(' / '),
        snap.mood,
        r.risk ?? snap.risk,
        snap.canvas,
        snap.version,
        nodeName(snap),
      ];
      if (page === 'sessions')
        data.push(
          r.ownership,
          r.messageTotal,
          snap.reason,
          r.repeat,
          r.priorSid,
          r.evolution.map((e) => datetime(e.at) + ' ' + e.mood + ' ' + e.risk + '风险').join(' / ')
        );
      if (collaboration) data.push(r.firstIntervention, r.returned ? '是' : '否', r.retaken ? '是' : '否');
      if (page === 'messages')
        data.push(
          r.author,
          r.detail,
          r.review,
          r.adoption,
          r.intervention,
          r.calls.map((c) => c.name).join(' / '),
          r.delivery?.original,
          r.reviewAction
        );
      if (page === 'approvals')
        data.push(
          r.result,
          r.action,
          r.actor,
          r.task.handledAt ? datetime(r.task.handledAt) : '',
          Math.floor(((r.task.handledAt || now) - r.at) / 1000),
          r.task.address || r.task.title,
          r.task.reason,
          r.task.question,
          r.action === '退回补充' ? (r.task.question === r.detail ? '否' : '是') : '',
          r.detail,
          r.task.reminders.map((n) => datetime(n.at) + ' ' + n.label).join(' / '),
          monitorObservations.responseMs(r) == null ? '' : monitorObservations.responseMs(r) / 1000
        );
      if (page === 'actions')
        data.push(
          r.group,
          r.action,
          r.actor,
          r.detail,
          r.delivery?.direction,
          r.delivery?.original,
          r.delivery?.edited == null ? '' : r.delivery.edited ? '是' : '否'
        );
      if (reviewLists.columns[page]) data.push(...reviewLists.csv(page, r));
      lines.push(data);
    }
    const text = lines.map((line) => line.map(csvCell).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }));
    a.download = labels[page] + '-' + monitorModel.date(now) + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return { filters, extendChoices, render, download, size, pageRows };
})();
