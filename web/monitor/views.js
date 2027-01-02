// 监控页使用独立的选择器和事件属性，保持运行时键盘与按钮行为不变。
const monitorViews = (() => {
  const { html, icon } = ui;
  const labels = {
    exceptions: '异常会话回收中心',
    annotations: '标注数据列表',
    sessions: '会话列表',
    messages: '常规消息',
    approvals: '人工二次确认',
    actions: '接管与交互记录',
  };
  const colors = {
    待发送: 'purple',
    确认发送: 'blue',
    已撤回: 'red',
    拒绝发送: 'red',
    重复咨询: 'gold',
    坐席发送: 'green',
    原文采纳: 'green',
    修改后采纳: 'gold',
    高: 'red',
    中: 'gold',
    低: 'green',
    已确认: 'green',
    未确认: 'gray',
    待确认: 'purple',
    接管中: 'gold',
    '已交还 AI': 'green',
    直接人工: 'gray',
    未接管: 'blue',
    接管: 'gold',
    交还: 'green',
    话术审核: 'blue',
    话术采纳: 'purple',
    消息撤回: 'red',
    场景: 'purple',
  };
  const badge = (value, text = value) =>
    `<span class="moBadge ${colors[value] || 'gray'}">${html(text)}</span>`;
  const risk = (row) => badge(row.snapshot.risk, row.snapshot.risk + '风险');
  const link = (row, tab, label, cl = '') =>
    `<button class="moLink ${cl}" data-open="${html(row.uid)}" data-detail="${tab}">${label}</button>`;
  const workflow = (row) => link(row, 'canvas', icon('Workflow') + html(row.snapshot.version), 'moVersion');
  const drill = (page, label, key = '', value = '', cl = 'moLink') =>
    `<button class="${cl}" data-drill="${page}" data-key="${key}" data-value="${html(value)}">${label}</button>`;
  const operator = (row) => `<span class="moOperator">${html(row.actor)}</span>`;
  const duration = (ms) => {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    if (seconds < 60) return seconds + ' 秒';
    if (seconds < 3600) return Math.floor(seconds / 60) + ' 分 ' + (seconds % 60) + ' 秒';
    return Math.floor(seconds / 3600) + ' 时 ' + Math.floor((seconds % 3600) / 60) + ' 分';
  };
  const nodeName = (snapshot) =>
    workflowLayout(snapshot).steps.find((n) => n[0] === snapshot.node)?.[4] ||
    (snapshot.node === 'done' ? '服务完成' : snapshot.node);
  const select = (key, label, choices, value = '', attr = 'criterion') =>
    `<select aria-label="${label}" data-${attr}="${key}">${choices
      .map((choice) => {
        const [v, title] = Array.isArray(choice) ? choice : [choice, choice];
        return `<option value="${html(v)}" ${v === value ? 'selected' : ''}>${html(title)}</option>`;
      })
      .join('')}</select>`;
  const empty = (text = '没有匹配的记录') =>
    `<div class="moEmpty">${icon('Search')}<strong>${html(text)}</strong></div>`;
  const identity = (row, showSource = false) => `<div class="moIdentity">${portrait(row.id)}<div>
    <div>${link(row, 'chat', html(row.name))}${showSource && row.source === '运行时' ? `<b class="moLiveTag">${row.saved?.session ? '快照' : row.closedAt ? '归档' : '本轮'}</b>` : ''}</div><span>${html(row.sid)}</span></div></div>`;
  const source = (row) =>
    `<span class="moOrigin ${row.source === '运行时' ? 'local' : ''}">${row.closedAt && row.source === '运行时' ? '运行时归档' : row.source}</span>`;
  return {
    labels,
    badge,
    risk,
    link,
    workflow,
    drill,
    operator,
    duration,
    nodeName,
    select,
    empty,
    identity,
    source,
  };
})();
