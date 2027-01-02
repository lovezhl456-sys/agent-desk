const test = require('node:test');
const assert = require('node:assert/strict');
const samples = require('../web/monitor/samples.js');
const model = require('../web/monitor/model.js');
const review = require('../web/monitor/review/model.js');

function read(now) {
  const history = samples.generate(now);
  return model.create([], () => history).read();
}

test('同一自然日的历史记录在当日追加和跨日加载后，编号、内容与发生时间稳定', () => {
  const start = new Date(2027, 0, 2, 16).getTime();
  const first = read(start);
  const today = first.messages.filter((row) => row.at >= model.day(start));
  assert.ok(today.length > 50);
  const ledger = review.create({ length: 0 });
  for (const hours of [3, 24, 72]) {
    const later = read(start + hours * 3600000);
    const index = new Map(later.messages.map((row) => [ledger.key(row), row]));
    assert.equal(index.size, later.messages.length);
    for (const row of today) {
      const match = index.get(ledger.key(row));
      assert.ok(match, ledger.key(row));
      assert.equal(match.at, row.at);
      assert.equal(match.detail, row.detail);
      assert.equal(match.order, row.order);
      assert.equal(match.snapshot.title, row.snapshot.title);
    }
  }
});

test('跨年和跨日后，历史消息与异常仍关联同一条手工标注，缓存按日期更新', () => {
  const first = new Date(2026, 11, 31, 19).getTime();
  const next = new Date(2027, 0, 1, 11).getTime();
  const history = samples.read(first);
  assert.equal(samples.read(first + 1000), history);
  const before = model.create([], () => history).read();
  const records = new Map();
  const storage = {
    get length() {
      return records.size;
    },
    key: (i) => [...records.keys()][i],
    getItem: (k) => records.get(k),
    setItem: (k, v) => records.set(k, v),
  };
  const ledger = review.create(storage);
  ledger.enrich(before, 'history');
  const row = before.exceptions.find(
    (r) => r.isMessage && r.at >= model.day(first) && r.author === 'AI 客服'
  );
  assert.ok(row);
  const session = before.sessions.find((s) => s.caseId === row.caseId);
  ledger.save(
    row,
    session,
    before.actions.filter((e) => e.caseId === row.caseId),
    { ...review.blank(row.snapshot.title), state: '无需处理' },
    '异常回收'
  );
  const later = samples.read(next);
  assert.ok(later !== history);
  const data = model.create([], () => later).read();
  const reopened = review.create(storage);
  reopened.enrich(data, 'history');
  const id = ledger.key(row);
  assert.equal(data.messages.find((m) => m.reviewKey === id)?.gradeState, '无需处理');
  assert.equal(data.exceptions.find((m) => m.reviewKey === id)?.gradeState, '无需处理');
  assert.equal(data.annotations.filter((m) => m.reviewKey === id).length, 1);
  assert.ok(data.sessions.every((s) => s.at >= model.day(next, -29) && s.at < next));
});

test('不因缓存遗漏新的运行时事件或沿用历史标注状态，切换来源保持隔离', () => {
  const flow = require('../web/flow/engine.js');
  const active = flow.create(4);
  const historical = flow.create(5);
  flow.approve(historical, flow.prepare(historical));
  const batch = [model.project(historical, 'H1', '模拟历史')];
  const store = model.create([active], () => batch);
  const ledger = review.create({ length: 0, setItem() {} });
  const initial = store.read({ scope: 'history' });
  ledger.enrich(initial, 'history');
  assert.equal(initial.messages.length, 1);
  const [message] = initial.messages;
  assert.equal(message.graded, false);
  ledger.save(
    message,
    initial.sessions[0],
    initial.actions,
    { ...review.blank(historical.title), state: '无需处理' },
    '常规消息'
  );
  initial.actions.length = 0;
  flow.decline(active, flow.prepare(active));
  const all = store.read();
  ledger.enrich(all, 'all');
  assert.equal(all.messages.find((row) => row.uid === message.uid).gradeState, '无需处理');
  assert.equal(all.exceptions.filter((row) => row.issueType === '回复拒发').length, 1);
  assert.equal(all.sessions.length, 2);
  assert.equal(store.read({ scope: 'live' }).sessions.length, 1);
  assert.equal(store.read({ scope: 'history' }).actions.length, 1);
  assert.equal(store.read({ scope: 'history', includeMessages: false }).messages.length, 0);
});
