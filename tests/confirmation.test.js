const test = require('node:test');
const assert = require('node:assert/strict');
const flow = require('../web/flow/engine.js');

function pending(id = 7) {
  const s = flow.create(id);
  assert.ok(flow.replayForApproval(s));
  assert.equal(flow.submit(s), false, '不得在请求创建前绕过提交节点');
  flow.advance(s, 1000);
  assert.ok(s.approval);
  return s;
}

for (const [id, title] of [
  [7, '物流拦截'],
  [0, '修改收货地址'],
  [2, '退款申请'],
]) {
  test(title + ' · 只有明确授权后才提交一次，另行审核受理通知', () => {
    const s = pending(id);
    const task = s.approval;
    assert.equal(task.title, title);
    assert.equal(task.created, 1000);
    assert.equal(s.owner, 'ai');
    assert.equal(flow.stage(s), 'submit');
    assert.equal(flow.description(s).label, '待人工确认');
    assert.equal(flow.pending(s), '');
    assert.equal(flow.prepare(s, 2000), null);
    flow.advance(s, 600000);
    assert.equal(s.approval, task);
    assert.equal(flow.canSubmit(s), false);
    assert.equal(flow.submit(s), false);
    assert.equal(s.tickets.length, 0);
    assert.equal(flow.resolveApproval(s, { ...task }, 'approve'), false);
    assert.ok(flow.resolveApproval(s, task, 'approve', '', 600001));
    assert.equal(flow.resolveApproval(s, task, 'approve'), false);
    assert.equal(s.tickets.length, 1);
    assert.equal(s.approval, null);
    assert.equal(s.approvalHistory[0].outcome, '已确认');
    assert.match(s.outgoing.text, new RegExp(s.receipt));
    assert.equal(flow.expire(s, s.outgoing, 620000), false);
    assert.ok(flow.expire(s, s.outgoing, 620001));
    assert.equal(s.tickets.length, 1);
  });
}

test('不同会话、重开同一客户或更改订单后，旧确认均无效', () => {
  const a = pending(),
    b = pending(0),
    reopened = pending();
  for (const target of [b, reopened]) {
    assert.equal(flow.resolveApproval(target, a.approval, 'approve'), false);
    assert.ok(target.approval);
  }
  const old = a.approval;
  a.order = '另一笔订单';
  assert.equal(flow.resolveApproval(a, old, 'approve'), false);
  assert.ok(flow.resolveApproval(b, b.approval, 'approve'));
  assert.equal(a.tickets.length + reopened.tickets.length, 0);
});

test('退回时保留坐席草稿、清除旧核验，编辑原文只发送一次，收到补充后可再次核验', () => {
  const s = pending();
  const task = s.approval;
  s.draft = '我稍后会回复。';
  const text = '请再确认新地址。\n收件人和电话有变化吗？';
  assert.equal(flow.resolveApproval(s, task, 'return', '   '), false);
  assert.equal(flow.resolveApproval(s, task, 'return', '追'.repeat(601)), false);
  assert.equal(s.approval, task);
  assert.ok(flow.resolveApproval(s, task, 'return', text, 4000));
  assert.equal(flow.resolveApproval(s, task, 'approve'), false);
  assert.equal(s.draft, '我稍后会回复。');
  assert.equal(s.verified || s.confirmed, false);
  assert.equal(s.pin + s.provided + s.receipt, '');
  assert.equal(flow.stage(s), 'intercept');
  assert.equal(s.outgoing.text, text);
  assert.equal(flow.expire(s, s.outgoing, 23999), false);
  assert.ok(flow.expire(s, s.outgoing, 24000));
  assert.equal(flow.pending(s), '');
  assert.equal(s.messages.at(-1).text, text);
  assert.equal(flow.description(s).label, '等待客户补充');
  flow.customer(s, '已确认，手机号后四位是 5026。');
  assert.equal(s.owner, 'human');
  s.pin = s.provided;
  assert.equal(flow.verify(s), '');
  flow.confirm(s, true);
  assert.ok(flow.handBack(s));
  flow.advance(s);
  assert.ok(s.approval && s.approval !== task);
  assert.equal(flow.resolveApproval(s, task, 'approve'), false);
  assert.ok(flow.resolveApproval(s, s.approval, 'approve'));
  assert.deepEqual(
    s.approvalHistory.map((item) => item.outcome),
    ['已退回', '已确认']
  );
  assert.equal(s.tickets.length, 1);
});

test('客户补充、拒发接管和手动接管都会使退回的待发稿失效', () => {
  for (const action of ['customer', 'decline', 'take']) {
    const s = pending(0);
    assert.ok(flow.resolveApproval(s, s.approval, 'return', '旧追问', 500));
    const item = s.outgoing;
    if (action === 'customer') {
      flow.customer(s, '信息不变，继续办理。');
      assert.ok(flow.prepare(s, 2000));
      assert.equal(s.outgoing.deadline, 22000);
      assert.notEqual(s.outgoing.text, '旧追问');
    } else {
      assert.ok(flow[action](s, item));
      assert.equal(s.owner, 'human');
    }
    assert.equal(flow.expire(s, item, 50000), false);
    assert.equal(s.tickets.length, 0);
  }
});

test('客户撤回、改址、要求转人工或更换场景，旧待办不能再授权', () => {
  for (const text of ['等一下，先不要提交', '更正为云栖路 75 号 6 楼', '请转人工客服', '我还想开个发票']) {
    const s = pending(0);
    const old = s.approval;
    flow.customer(s, text);
    assert.equal(s.approval, null, text);
    assert.equal(flow.resolveApproval(s, old, 'approve'), false);
    assert.equal(s.approvalHistory[0].outcome, '已失效');
    assert.equal(s.tickets.length, 0);
  }
});

test('从浮窗或会话顶部接管，都需要人工重新确认，提交后交还不再重复申请', () => {
  for (const viaPanel of [true, false]) {
    const s = pending();
    const task = s.approval;
    assert.ok(viaPanel ? flow.resolveApproval(s, task, 'transfer') : flow.take(s));
    assert.equal(s.approvalHistory[0].outcome, '已转人工');
    assert.equal(flow.resolveApproval(s, task, 'approve'), false);
    assert.equal(flow.handBack(s), false);
    assert.equal(flow.submit(s), false);
    flow.confirm(s, true);
    assert.ok(flow.submit(s));
    assert.ok(flow.handBack(s));
    assert.ok(flow.prepare(s));
    assert.equal(s.approval, null);
    assert.equal(s.tickets.length, 1);
  }
});
