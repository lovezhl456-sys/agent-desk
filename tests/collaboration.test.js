const test = require('node:test');
const assert = require('node:assert/strict');
const flow = require('../web/flow/engine.js');
const { task, strategy } = flow.collaboration;

test('高风险只关注，规则转人工和人工待回复分别计时，回复后完成', () => {
  const high = flow.create(4, true);
  assert.equal(task(high).type, 'risk');
  assert.equal(task(high).required, false);
  assert.equal(high.owner, 'ai');
  const s = flow.create(6, true);
  const first = task(s);
  assert.equal(first.type, 'forced');
  assert.equal(first.required, true);
  assert.match(first.reason, /人工/);
  flow.reply(s, '您好，现在由我来帮您。');
  assert.equal(task(s), null);
  flow.customer(s, '还需要什么材料？');
  assert.equal(task(s).type, 'reply');
  assert.equal(task(s).source, s.messages.at(-1));
  assert.notEqual(task(s).source, first.source);
  assert.equal(flow.prepare(s), null);
});

test('人工二次确认只生成一项，接管后更新为待回复，普通人工不能交还', () => {
  const s = flow.create(7);
  flow.replayForApproval(s);
  flow.advance(s);
  assert.equal(task(s).type, 'approval');
  assert.equal(task(s).source, s.approval);
  assert.ok(flow.take(s));
  assert.equal(task(s).type, 'reply');
  assert.ok(s.takeover.progress.includes('核验'));
  const direct = flow.create(3, true);
  assert.equal(direct.takeover, undefined);
  assert.equal(flow.chooseScene(direct, '发货'), false);
  assert.equal(flow.handBack(direct, { watch: true }), false);
  flow.customer(direct, '请尽快处理');
  assert.equal(task(direct).type, 'reply');
});

test('接管摘要可回溯原话，SOP 策略跟随场景，切换不覆盖接管时的摘要', () => {
  const s = flow.create(1, true);
  const brief = s.takeover;
  assert.equal(s.messages[brief.index].text, brief.request);
  assert.match(brief.request, /退款/);
  assert.ok(s.messages[brief.promise.index].text.includes(brief.promise.text));
  assert.match(strategy(s), /到账/);
  assert.ok(flow.chooseScene(s, '发票'));
  assert.match(strategy(s), /开票/);
  assert.equal(brief.title, '退款进度催办');
  assert.equal(s.takeover, brief);
  assert.ok(flow.handBack(s));
  assert.equal(flow.chooseScene(s, '改址'), false);
  assert.equal(s.kind, '发票');
});

test('交还默认不关注，补充说明只进内部交接，下次接管可查看', () => {
  for (const watch of [false, true]) {
    const s = flow.create(4);
    flow.take(s);
    const note = '  内部工单需复核  ';
    assert.ok(flow.handBack(s, watch ? { note, watch } : { note }));
    assert.equal(s.interactions.at(-1).watch, watch);
    const item = flow.prepare(s);
    assert.equal(task(s), null);
    assert.ok(flow.approve(s, item));
    assert.equal(task(s)?.type, watch ? 'watch' : undefined);
    assert.ok(!task(s)?.required);
    assert.ok(s.messages.every((m) => !m.text.includes(note.trim())));
    flow.take(s);
    assert.equal(s.takeover.previous, note.trim());
  }
});
