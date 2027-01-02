const test = require('node:test');
const assert = require('node:assert/strict');
const flow = require('../web/flow/engine.js');
const model = require('../web/monitor/model.js');
const samples = require('../web/monitor/samples.js');
const metrics = require('../web/monitor/metrics.js');
const layout = require('../web/workbench/agent/layout.js');

function pending(id = 7) {
  const s = flow.create(id);
  assert.ok(flow.replayForApproval(s));
  flow.advance(s);
  return s;
}

test('监控只读原会话，确认后的工单、当时提交节点和当前节点可以分别追溯', () => {
  const s = pending();
  const store = model.create([s], () => []);
  const task = s.approval;
  const waiting = store.read().approvals[0];
  assert.equal(waiting.result, '待确认');
  assert.equal(s.approval, task);
  assert.ok(flow.resolveApproval(s, task, 'approve'));
  const data = store.read();
  assert.equal(data.approvals.length, 1);
  const result = data.approvals[0];
  assert.equal(result.uid, waiting.uid);
  assert.equal(result.result, '已确认');
  assert.equal(result.action, '确认提交');
  assert.ok(result.detail.includes(s.receipt));
  assert.equal(result.snapshot.node, 'submit');
  assert.ok(layout(result.snapshot).steps.find((step) => step[0] === 'intercept'));
  assert.equal(data.sessions[0].snapshot.node, 'follow');
  assert.equal(data.sessions[0].caseId, result.caseId);
  assert.equal(data.actions.filter((a) => a.action === '确认提交').length, 1);
});

test('区分会话顶部直接接管、浮窗转人工、退回编辑和申请失效', () => {
  const sessions = [pending(), pending(), pending(0), pending(2)];
  const [direct, transfer, returned, cancelled] = sessions;
  flow.take(direct);
  flow.resolveApproval(transfer, transfer.approval, 'transfer');
  flow.resolveApproval(returned, returned.approval, 'return', '请确认楼栋');
  flow.customer(cancelled, '先不要提交');
  const data = model.create(sessions, () => []).read();
  assert.equal(model.filter(data.approvals, { result: '未确认' }).length, 4);
  const actions = data.approvals.map((r) => r.action);
  for (const name of ['直接接管', '浮窗转人工', '退回补充', '客户撤回或异议'])
    assert.ok(actions.includes(name), name);
  const entry = data.approvals.find((r) => r.action === '退回补充');
  assert.equal(entry.detail, '请确认楼栋');
  assert.notEqual(entry.task.question, entry.detail);
  assert.equal(entry.snapshot.node, 'submit');
  assert.equal(model.filter(data.actions, { group: '接管', action: '直接接管' }).length, 1);
  assert.equal(flow.stage(returned), 'review');
});

test('重新演示归档旧轮次，旧编号仍能定位原对话和画布', () => {
  const sessions = [pending()];
  const store = model.create(sessions, () => []);
  const before = store.read();
  store.archive(sessions[0]);
  sessions[0] = flow.create(7);
  const after = store.read();
  assert.equal(after.sessions.length, 2);
  assert.equal(new Set(after.sessions.map((s) => s.caseId)).size, 2);
  assert.equal(after.approvals[0].uid, before.approvals[0].uid);
  assert.equal(after.approvals[0].action, '会话重置');
  assert.ok(after.sessions.find((r) => r.caseId === after.approvals[0].caseId).closedAt);
  assert.equal(sessions[0].approvalHistory.length, 0);
});

test('拒发、采纳、坐席编辑、交还、到时发送均可查，未发送的普通草稿不记录', () => {
  const s = flow.create(4);
  const proposal = flow.prepare(s);
  assert.ok(flow.decline(s, proposal));
  s.draft = '这份普通草稿不会发出';
  flow.adoptSuggestion(s, '建议原文');
  flow.reply(s, '实际发送的答复');
  assert.ok(flow.handBack(s));
  const e = flow.create(5);
  assert.ok(flow.expire(e, flow.prepare(e, 0), 20000));
  const data = model.create([s, e], () => []).read();
  for (const name of ['不发送并接管', '采纳建议话术', '坐席发送', '交还 AI', '到时自动发送'])
    assert.equal(data.actions.filter((r) => r.action === name).length, 1);
  assert.equal(model.filter(data.sessions, { ownership: '已交还 AI' }).length, 1);
  assert.ok(!JSON.stringify(data).includes(s.draft));
});

test('归属客服与操作人可独立筛选，跨业务线后仍按当时的场景检索事件', () => {
  const s = flow.create(1, true);
  flow.reply(s, '这边正在核对退款。');
  assert.ok(flow.chooseScene(s, '发票'));
  const { row, actions } = model.project(s, 'R1');
  assert.equal(row.businessLine, '财务开票');
  assert.equal(model.filter([row], { agent: '苏宁', businessLine: '财务开票' }).length, 1);
  assert.equal(model.filter([row], { agent: '江月' }).length, 0);
  const refunds = model.filter(actions, { agent: '苏宁', businessLine: '售后服务', action: '坐席发送' });
  assert.ok(refunds.length);
  assert.ok(refunds.every((r) => r.snapshot.kind === '退款'));
  const { approvals } = model.project(pending(), 'R2');
  assert.equal(model.filter(approvals, { agent: '苏宁', businessLine: '仓储物流', actor: '—' }).length, 1);
  assert.equal(model.filter(approvals, { actor: '苏宁' }).length, 0);
});

test('精确时间跨日连续，首尾分钟完整保留，今天截止到当前时刻', () => {
  const start = '2026-12-31T23:58',
    end = '2027-01-01T00:01';
  const first = Date.parse(start),
    last = Date.parse(end) + 59999;
  const rows = [first - 1, first, last, last + 1].map((at) => ({ at }));
  const bounds = model.range('custom', last + 1000, start, end);
  assert.deepEqual(model.inRange({ sessions: rows }, bounds).sessions, rows.slice(1, 3));
  assert.deepEqual(model.range('custom', last, end, end), [Date.parse(end), last + 1]);
  assert.deepEqual(model.range('custom', first, start, end), [first, first + 1]);
});

test('看板、日期区间、列表和历史样例共享口径，回放不会混入仅运行时', () => {
  const now = new Date(2027, 0, 2, 12, 24, 0).getTime();
  const history = samples.generate(now);
  const store = model.create([], () => history);
  assert.equal(store.read(false).sessions.length, 0);
  const data = store.read();
  assert.equal(new Set(data.sessions.map((r) => r.agent)).size, 4);
  assert.ok(
    history.every(({ row, actions, approvals }) =>
      [...actions, ...approvals].every((r) => r.agent === row.agent && r.businessLine)
    )
  );
  assert.ok(model.filter(data.actions, { agent: '江月', actor: 'AI' }).length);
  const bounds = model.range('week', now);
  const period = model.inRange(data, bounds);
  const result = metrics.business(period, bounds);
  assert.equal(result.timeline.length, 7);
  assert.equal(result.risk[0], model.filter(period.sessions, { risk: '高' }).length);
  assert.equal(result.transfers, model.filter(period.actions, { group: '接管' }).length);
  assert.equal(
    result.timeline.reduce((n, b) => n + b.values[2], 0),
    period.approvals.length
  );
  assert.equal(
    result.scenes.reduce((n, b) => n + b.total, 0),
    period.sessions.length
  );
  const custom = model.range('custom', now, '2026-12-07', '2026-12-07');
  assert.ok(model.inRange(data, custom).approvals.every((r) => r.snapshot.version === 'v2.0'));
  assert.ok(data.approvals.every((r) => r.task.handledAt >= r.at));
  const row = data.sessions[0];
  assert.equal(model.filter(data.sessions, { search: row.sid.toLowerCase() }).length, 1);
  const ids = new Set(data.sessions.map((s) => s.uid));
  assert.ok(data.actions.concat(data.approvals).every((r) => ids.has(r.caseId)));
});

test('技术指标汇总与链路、趋势数据一致，空时间片可以处理', () => {
  const now = new Date(2027, 0, 2, 12, 0).getTime();
  const range = model.range('yesterday', now);
  const tech = metrics.technical(range);
  assert.equal(tech.timeline.length, 24);
  assert.equal(
    tech.services.reduce((n, r) => n + r.calls, 0),
    tech.calls
  );
  assert.equal(
    tech.timeline.reduce((n, r) => n + r.values[1], 0),
    tech.failed
  );
  assert.ok(tech.p95 > 0);
  assert.equal(metrics.percent(0, 0), '—');
});
