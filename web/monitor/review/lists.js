// 两张质检表沿用监控通用表格的搜索、分页、排序、会话和 CSV。
const reviewLists = (() => {
  const { html, icon } = ui;
  const { link, badge, identity } = monitorViews;
  const { stamp } = monitorModel;
  const headings = {
    exceptions: [
      '操作',
      '客户 / 会话 ID',
      '场景意图',
      '异常类型',
      '触发依据',
      '风险等级',
      '归属客服',
      '处理状态',
      '触发时间',
    ],
    annotations: [
      '操作',
      '客户 / 会话 ID',
      '标注来源',
      '正确场景',
      '评价 / 问题标签',
      '处理状态',
      '评测集',
      '标注人',
      '标注时间',
    ],
  };
  const marker = {
    待分析: '中',
    待优化: '场景',
    待验证: '未接管',
    已完成: '已确认',
    无需处理: '未确认',
    场景纠正: '场景',
    话术撤回: '高',
    风险升级: '高',
    再次接管: '未接管',
    确认退回: '中',
    回复拒发: '中',
    话术改写: '未接管',
  };
  const status = (r) =>
    badge(marker[r.gradeState], r.gradeState) +
    (r.saved?.temporary ? '<small class="moLine">仅本页</small>' : '');
  const inspect = (r, label) => link(r, 'grade', icon('PencilLine') + label);
  function cells(page, r) {
    const main = identity(r, true);
    if (page === 'exceptions')
      return [
        inspect(r, r.gradeState === '待分析' ? '去质检' : '查看'),
        main,
        link(r, 'intent', html(r.snapshot.route?.title || r.snapshot.title)) +
          `<small class="moLine">${html(r.businessLine)}</small>`,
        badge(marker[r.issueType], r.issueType),
        link(r, 'grade', html(r.evidence), 'qaEvidence'),
        badge(r.risk, r.risk + '风险'),
        html(r.agent),
        status(r),
        stamp(r.at),
      ];
    const issues = r.issueTags.join('、');
    return [
      inspect(r, '查看'),
      main,
      html(r.origin) + `<small class="moLine">${html(r.issueType || r.author || '操作')}</small>`,
      html(r.correct),
      `<div class="qaIssues">${html(r.answer)}<small class="moLine" title="${html(issues)}">${html(issues || '无问题标签')}</small></div>`,
      status(r),
      r.collection === '已加入' ? badge('已确认', r.collection) : '未加入',
      html(r.reviewer),
      stamp(r.at),
    ];
  }
  function options(page, option) {
    return page === 'exceptions'
      ? option('issueType', '异常类型', Object.keys(reviewModel.rules)) +
          option('risk', '风险等级', ['高', '中', '低']) +
          option('gradeState', '处理状态', reviewModel.states)
      : option('origin', '标注来源', ['常规消息', '异常回收']) +
          option('issue', '问题标签', reviewModel.tags) +
          option('gradeState', '处理状态', reviewModel.states.slice(1));
  }
  function extra(page, option) {
    if (page === 'exceptions')
      return '<button data-rules class="moLink">' + icon('CircleHelp') + '回收规则</button>';
    return (
      option('reviewer', '标注人') +
      option('collection', '评测集', ['已加入', '未加入']) +
      option('answer', '话术评价', ['优秀', '合格', '不合格', '未评价'])
    );
  }
  function counts(rows) {
    return reviewModel.states
      .map(
        (state) =>
          `<button data-state-filter="${state}" class="qaCount">${badge(marker[state], state + ' ' + rows.filter((r) => r.gradeState === state).length)}</button>`
      )
      .join('');
  }
  function rules() {
    ui.modal(
      '回收规则',
      '<p>命中规则的记录进入待分析列表，最终结论由质检人员确认。</p>' +
        Object.entries(reviewModel.rules)
          .map(([key, note]) => `<p><b>${key}</b>　${note}</p>`)
          .join('')
    );
  }
  const columns = {
    exceptions: ['异常类型', '触发依据', '处理状态', '质检对象'],
    annotations: [
      '标注来源',
      '标注人',
      '处理状态',
      '原消息编号',
      '原始内容',
      '意图识别',
      '业务事实',
      '回复话术',
      '处理方向',
      '问题标签',
      '正确场景',
      '标准回复',
      '评测集',
    ],
  };
  function csv(page, r) {
    return page === 'exceptions'
      ? [r.issueType, r.evidence, r.gradeState, r.targetUid]
      : [
          r.origin,
          r.reviewer,
          r.gradeState,
          r.targetUid,
          r.detail,
          ...r.saved.form.answers,
          r.issueTags.join('、'),
          r.correct,
          r.standard,
          r.collection,
        ];
  }
  return { headings, columns, options, extra, cells, inspect, counts, csv, rules };
})();
