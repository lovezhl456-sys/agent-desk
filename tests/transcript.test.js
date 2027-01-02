const test = require('node:test');
const assert = require('node:assert/strict');
const flow = require('../web/flow/engine.js');
const model = require('../web/monitor/model.js');
const samples = require('../web/monitor/samples.js');
const { assemble } = require('../web/monitor/transcript.js');

function timeline(s) {
  const { row, actions, approvals } = model.project(s, 'T1');
  const items = assemble(row, [...actions, ...approvals]);
  assert.equal(items.filter((item) => item.type === 'message').length, row.messageTotal);
  return items;
}

function waiting() {
  const s = flow.create(7);
  assert.ok(flow.replayForApproval(s));
  flow.advance(s);
  return s;
}

test('确认申请和人工确认发送是两次独立动作，全量对话保留订单和原节点位置', () => {
  const s = waiting();
  assert.ok(flow.resolveApproval(s, s.approval, 'approve'));
  const initial = timeline(s);
  assert.equal(initial.at(-1).event.action, '确认提交');
  assert.equal(initial.at(-1).message.role, 'event');
  assert.ok(flow.approve(s, s.outgoing));
  const items = timeline(s);
  const last = items.at(-1);
  assert.equal(last.event.actor, '苏宁');
  assert.equal(last.event.action, '确认发送');
  assert.equal(last.message.role, 'ai');
  assert.equal(last.message.mode, 'ai');
  assert.equal(last.event.delivery.direction, '采纳 AI 建议');
  assert.equal(last.event.delivery.edited, false);
  assert.equal(last.event.delivery.original, last.message.text);
  assert.equal(items.at(-2).event.action, '确认提交');
  assert.equal(items.at(-3).type, 'request');
  assert.ok(items.some((item) => item.message?.card));
  assert.equal(items.filter((item) => item.event?.group === '交还').length, 1);
});

test('退回澄清原文、改稿和到时发送分别记录，不把坐席选择方向误当成发送方式', () => {
  for (const edited of [true, false]) {
    const s = waiting();
    const original = s.approval.question;
    const sent = edited ? '麻烦再核对一下楼栋。' : original;
    flow.resolveApproval(s, s.approval, 'return', sent, 1000);
    assert.ok(edited ? flow.expire(s, s.outgoing, 21000) : flow.approve(s, s.outgoing));
    const items = timeline(s);
    const last = items.at(-1);
    assert.equal(last.message.text, sent);
    assert.equal(last.event.action, edited ? '到时自动发送' : '确认发送');
    assert.equal(last.event.actor, edited ? 'AI' : '苏宁');
    assert.equal(last.event.delivery.original, original);
    assert.equal(last.event.delivery.direction, '重新询问澄清');
    assert.equal(last.event.delivery.edited, edited);
    assert.equal(items.at(-2).event.action, '退回补充');
  }
});

test('同文案、同一分钟和跨场景草稿按发送位置关联，独立手写不会继承上一份原稿', () => {
  const s = flow.create(1, true);
  flow.adoptSuggestion(s, '这是退款建议');
  flow.chooseScene(s, '发票');
  flow.reply(s, '我来核对一下。');
  flow.chooseScene(s, '退款');
  flow.reply(s, '我来核对一下。');
  flow.reply(s, '我来核对一下。');
  const replies = timeline(s)
    .filter((item) => item.message?.role === 'human')
    .slice(-3);
  assert.deepEqual(
    replies.map((r) => r.event.delivery.edited),
    [null, true, null]
  );
  assert.equal(replies[1].event.delivery.original, '这是退款建议');
  assert.ok(replies.every((r) => r.event.messageIndex === r.index));
});

test('撤回后仍能定位原回复和撤回事件，消息与事件不重复计数', () => {
  const s = flow.create(4);
  flow.approve(s, flow.prepare(s));
  const original = s.messages[1].text;
  assert.ok(flow.recall(s, 1));
  const items = timeline(s);
  assert.equal(items.find((r) => r.recalled).message.text, original);
  assert.equal(items.filter((r) => r.event?.group === '消息撤回').length, 1);
  assert.equal(items.filter((r) => r.event?.group === '接管').length, 1);
});

test('每条历史样例都能按完整消息序列定位全部操作，发起和处理时间前后连贯', () => {
  const history = samples.generate(new Date(2027, 0, 2, 15, 30).getTime());
  let edited = 0;
  for (const { row, actions, approvals } of history) {
    const entries = [...actions, ...approvals];
    const items = assemble(row, entries);
    assert.equal(items.filter((item) => item.message).length, row.messages.length);
    const linked = new Set(items.filter((item) => item.event).map((item) => item.event.uid));
    assert.equal(linked.size, entries.length, row.sid);
    const times = items.filter((item) => item.event).map((item) => item.at ?? item.event.at);
    assert.deepEqual(
      times,
      [...times].sort((a, b) => a - b),
      row.sid
    );
    for (const item of items) {
      if (item.event?.delivery) {
        assert.equal(item.event.detail, item.message.text);
        if (item.event.delivery.edited) edited++;
      }
    }
  }
  assert.ok(edited > 0);
});
