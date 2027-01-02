const test = require('node:test');
const assert = require('node:assert/strict');
const flow = require('../web/flow/engine.js');
const model = require('../web/monitor/model.js');
const observations = require('../web/monitor/observations.js');

const read = (session) => model.create([session], () => []).read();

test('意图相似度与路由结果分别保留，后续手动改选不会回写历史', () => {
  const s = flow.create(7);
  flow.approve(s, flow.prepare(s));
  const initial = read(s).messages[0];
  assert.equal(initial.snapshot.route.candidates[0].title, '修改收货地址');
  assert.equal(initial.snapshot.route.title, '物流拦截');
  assert.equal(initial.snapshot.route.candidates.length, 8);
  flow.take(s);
  assert.ok(flow.chooseScene(s, '发票'));
  const switched = read(s).sessions[0].snapshot;
  assert.equal(switched.title, '发票指引');
  assert.deepEqual(switched.route, initial.snapshot.route);
  flow.customer(s, '现在想看看保修期');
  assert.equal(read(s).messages[0].snapshot.title, '物流拦截');
  assert.equal(read(s).sessions[0].snapshot.route.title, '保修查询');
});

test('追加消息后旧稿、到时发送和撤回使用各自的稿件编号，无重复计数', () => {
  const s = flow.create(4);
  flow.prepare(s);
  const first = read(s).messages[0];
  flow.customer(s, '开票一直失败，我会向12315反映。');
  const next = flow.prepare(s);
  const pending = read(s).messages.find((m) => m.review === '待发送');
  assert.notEqual(first.uid, pending.uid);
  assert.ok(flow.expire(s, next, next.deadline));
  const { messages } = read(s);
  assert.equal(messages.length, 2);
  assert.equal(messages.find((m) => m.uid === first.uid).review, '新消息取消待发');
  const sent = messages.find((m) => m.uid === pending.uid);
  assert.equal(sent.adoption, '未人工审核');
  assert.equal(sent.review, '到时自动发送');
  assert.ok(sent.calls.some((c) => c.input.includes(s.order)));
  assert.ok(flow.recall(s, sent.messageIndex));
  const after = read(s).messages;
  assert.equal(after.length, 2);
  assert.equal(after.find((m) => m.uid === sent.uid).review, '已撤回');
});

test('拒发与接管、人工采纳、修改后发送各自有来源，坐席回复不伪造工具调用', () => {
  const s = flow.create(4);
  assert.ok(flow.decline(s, flow.prepare(s)));
  flow.adoptSuggestion(s, '建议原文');
  flow.reply(s, '实际回答');
  const { messages } = read(s);
  assert.equal(messages.length, 2);
  const rejected = messages.find((m) => m.review === '拒绝发送');
  assert.equal(rejected.intervention, '不发送并接管');
  const human = messages.find((m) => m.author === '人工坐席');
  assert.equal(human.adoption, '修改后采纳');
  assert.equal(human.delivery.original, '建议原文');
  assert.equal(human.intervention, rejected.intervention);
  assert.deepEqual(human.calls, []);
});

test('提醒响应独立于二次确认，反复打开只计首次，澄清沿用申请归属', () => {
  const s = flow.create(7);
  flow.replayForApproval(s);
  const at = Date.now();
  flow.advance(s, at);
  const task = s.approval;
  flow.markReminder(task, '顶部提醒已展示', at);
  flow.markReminder(task, '坐席打开确认浮窗', at + 1000);
  flow.markReminder(task, '坐席打开确认浮窗', at + 2000);
  assert.ok(flow.resolveApproval(s, task, 'return', '请重新核对门牌号。'));
  const draft = read(s).messages.find((r) => r.review === '待发送');
  assert.equal(draft.intervention, '二次确认退回补充');
  flow.approve(s, s.outgoing);
  const { approvals, messages } = read(s);
  assert.deepEqual(
    approvals[0].task.reminders.map((r) => r.at),
    [at, at + 1000]
  );
  const reply = messages.find((m) => m.uid === draft.uid);
  assert.equal(reply.adoption, '修改后采纳');
  assert.equal(reply.intervention, draft.intervention);
});

test('情绪和风险只在变化时记录，准确关联触发来信并保留降级', () => {
  const s = flow.create(4, true);
  flow.customer(s, '请继续处理。');
  flow.customer(s, '不着急了，谢谢。');
  const steps = read(s).sessions[0].evolution;
  assert.deepEqual(
    steps.map((e) => e.index),
    [0, 1, 3]
  );
  assert.deepEqual(steps[1].delta, ['平静 → 不满', '低风险 → 高风险']);
  assert.deepEqual(steps[2].delta, ['不满 → 平静', '高风险 → 低风险']);
});

test('重复咨询按客户、订单、场景和七天时间窗判断，排除重演与不同订单', () => {
  const first = model.project(flow.create(4), 'R1').row;
  const again = { ...first, sid: 'CS-new', at: first.at + 7 * 86400000 };
  const late = { ...first, sid: 'CS-late', at: again.at + 7 * 86400000 + 1 };
  const other = { ...again, order: 'another' };
  const restart = { ...first, caseId: 'R2' };
  observations.markRepeats([late, again, other, restart, first]);
  assert.equal(again.priorSid, first.sid);
  for (const row of [late, other, restart, first]) assert.equal(row.repeat, '首次咨询');
});
