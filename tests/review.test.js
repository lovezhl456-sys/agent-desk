const test = require('node:test');
const assert = require('node:assert/strict');
const flow = require('../web/flow/engine.js');
const monitor = require('../web/monitor/model.js');
const review = require('../web/monitor/review/model.js');

function storage() {
  const items = new Map();
  return {
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i],
    getItem: (k) => items.get(k),
    setItem: (k, v) => items.set(k, v),
  };
}

function form(title) {
  return {
    ...review.blank(title),
    answers: ['正确', '准确', '合格', '正确'],
    issues: ['缺少安抚'],
    standard: '我会为您跟进发票进度。',
    collect: true,
  };
}

test('撤回关联原回复，普通消息修改同一标注，重开仍可检索且不会误标新一轮', () => {
  const s = flow.create(4);
  flow.approve(s, flow.prepare(s));
  flow.recall(s, 1);
  const db = storage();
  const ledger = review.create(db, 'first');
  const store = monitor.create([s], () => []);
  const data = store.read();
  ledger.enrich(data, 'live');
  const [message] = data.messages;
  const [sample] = data.exceptions;
  assert.equal(sample.issueType, '话术撤回');
  assert.equal(sample.targetUid, message.uid);
  assert.equal(ledger.key(sample), ledger.key(message));
  const f = form(message.snapshot.title);
  assert.equal(ledger.save(sample, data.sessions[0], data.actions, f, '异常回收'), '');
  f.issues.push('答非所问');
  assert.equal(ledger.get(message).form.issues.length, 1);
  ledger.save(message, data.sessions[0], data.actions, { ...f, state: '待验证' }, '常规消息');
  const live = store.read();
  ledger.enrich(live, 'live');
  assert.ok(live.messages[0].graded);
  assert.equal(live.exceptions[0].gradeState, '待验证');
  assert.equal(live.annotations.length, 1);
  assert.equal(db.length, 1);
  const fresh = review.create(db, 'next');
  const reopened = store.read();
  fresh.enrich(reopened, 'live');
  assert.equal(reopened.messages[0].graded, false);
  const matches = monitor.filter(reopened.annotations, {
    search: '发票进度',
    issue: '答非所问',
    origin: '异常回收',
    reviewer: '苏宁',
    collection: '已加入',
    gradeState: '待验证',
  });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].issueType, sample.issueType);
  assert.equal(matches[0].evidence, sample.evidence);
  assert.deepEqual(
    matches[0].saved.session.messages.map((m) => m.text),
    s.messages.map((m) => m.text)
  );
  assert.ok(matches[0].saved.timeline.some((e) => e.recalledIndex === 1));
  assert.equal(monitor.filter(reopened.annotations, { issue: '意图偏差' }).length, 0);
  fresh.enrich(reopened, 'history');
  assert.equal(reopened.annotations.length, 0);
});

test('即使没有异常也能标注普通消息，待发和实际发送沿用相同稿件编号', () => {
  const s = flow.create(4),
    db = storage();
  const item = flow.prepare(s);
  const store = monitor.create([s], () => []);
  const ledger = review.create(db);
  const data = store.read();
  ledger.enrich(data, 'all');
  assert.equal(data.exceptions.length, 0);
  ledger.save(data.messages[0], data.sessions[0], [], form(s.title), '常规消息');
  assert.equal(s.outgoing, item);
  flow.approve(s, item);
  const after = store.read();
  ledger.enrich(after, 'all');
  assert.ok(after.messages[0].graded);
  assert.equal(after.annotations[0].origin, '常规消息');
  assert.equal(after.annotations[0].saved.session.pending.text, item.text);
  assert.equal(after.annotations[0].gradeState, '待优化');
});

test('场景纠正和一分钟内再接管绑定交还后的回复，同时发生时使用真实先后顺序', () => {
  const s = flow.create(4);
  flow.take(s);
  flow.handBack(s);
  flow.approve(s, flow.prepare(s));
  flow.take(s);
  flow.chooseScene(s, '库存');
  const store = monitor.create([s], () => []);
  for (const e of s.interactions) e.at = 1000;
  const data = store.read();
  const samples = review.detect(data);
  assert.deepEqual(samples.map((r) => r.issueType).sort(), ['再次接管', '场景纠正']);
  assert.ok(samples.every((r) => r.targetUid === data.messages[0].uid));
  s.interactions.findLast((e) => e.group === '接管').at += 60001;
  assert.deepEqual(
    review.detect(store.read()).map((r) => r.issueType),
    ['场景纠正']
  );
});

test('风险升级记录按触发时的风险筛选，保留此前消息的原始快照', () => {
  const s = flow.create(4);
  flow.approve(s, flow.prepare(s));
  flow.customer(s, '开票一直失败，我会向12315反映。');
  const rows = review.detect(monitor.create([s], () => []).read());
  assert.equal(rows[0].issueType, '风险升级');
  assert.equal(rows[0].snapshot.risk, '低');
  assert.equal(monitor.filter(rows, { risk: '高' })[0].messageIndex, 1);
  const noReply = flow.create(4, true);
  const [trigger] = review.detect(monitor.create([noReply], () => []).read());
  assert.equal(trigger.author, '客户');
  assert.match(trigger.detail, /12315/);
});

test('评价及评测集标准回复校验，存储不可用时显示提示且本页仍可查看', () => {
  const f = form('发票指引');
  assert.match(review.validate(review.blank(f.correct)), /意图识别/);
  assert.match(review.validate({ ...f, standard: '  ' }), /标准回复/);
  assert.equal(review.validate(f), '');
  const ledger = review.create(null);
  const s = flow.create(4);
  flow.approve(s, flow.prepare(s));
  const data = monitor.create([s], () => []).read();
  assert.match(ledger.save(data.messages[0], data.sessions[0], data.actions, f, '常规消息'), /仅保存在本页/);
  ledger.enrich(data, 'live');
  assert.equal(data.annotations.length, 1);
});

test('无需处理仅更新处理状态，重开后保留已有评价、改选的场景、评测集和标准回复', () => {
  const s = flow.create(4);
  flow.approve(s, flow.prepare(s));
  const { sessions, messages, actions } = monitor.create([s], () => []).read();
  const db = storage();
  const ledger = review.create(db, 'A');
  const original = form('保修查询');
  ledger.save(messages[0], sessions[0], actions, original, '常规消息');
  const skipped = { ...review.blank(s.title), state: '无需处理' };
  ledger.save(messages[0], sessions[0], actions, skipped, '常规消息');
  const reopened = review.create(db, 'A').get(messages[0]);
  assert.equal(db.length, 1);
  assert.deepEqual(reopened.form, { ...original, state: '无需处理' });
});

test('写入失败只在本页展示新值，原持久记录仍可读，重试成功后清除临时状态', () => {
  const s = flow.create(4);
  flow.approve(s, flow.prepare(s));
  const { sessions, messages, actions } = monitor.create([s], () => []).read();
  const db = storage();
  const ledger = review.create(db, 'A');
  const save = (standard) =>
    ledger.save(messages[0], sessions[0], actions, { ...form(s.title), standard }, '常规消息');
  save('第一次');
  const write = db.setItem;
  db.setItem = () => {
    throw new Error('存储已满');
  };
  assert.match(save('第二次'), /仅保存在本页/);
  const temp = ledger.get(messages[0]);
  assert.equal(temp.temporary, true);
  assert.equal(temp.form.standard, '第二次');
  assert.equal(review.create(db, 'A').get(messages[0]).form.standard, '第一次');
  db.setItem = write;
  assert.equal(save('第二次'), '');
  assert.ok(!ledger.get(messages[0]).temporary);
  assert.equal(review.create(db, 'A').get(messages[0]).form.standard, '第二次');
});
