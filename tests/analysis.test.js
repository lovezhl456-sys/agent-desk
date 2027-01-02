const test = require('node:test');
const assert = require('node:assert/strict');
const flow = require('../web/flow/engine.js');
const model = require('../web/monitor/model.js');
const samples = require('../web/monitor/samples.js');
const analysis = require('../web/monitor/analysis/metrics.js');

const hour = 3600000;
const start = new Date(2027, 0, 1, 9).getTime();
const range = [start, start + 2 * hour];
const empty = () => ({ sessions: [], messages: [], approvals: [], actions: [] });

test('拟回复按稿件计数，审核后撤回保留原处理方向，待发和预置话术不计入', () => {
  const sessions = Array.from({ length: 6 }, () => flow.create(4));
  const drafts = sessions.map((s) => flow.prepare(s));
  flow.approve(sessions[0], drafts[0]);
  assert.ok(flow.recall(sessions[0], 1));
  flow.approve(sessions[1], drafts[1], true);
  flow.decline(sessions[2], drafts[2]);
  flow.customer(sessions[3], '我很着急！');
  flow.take(sessions[4]);
  flow.adoptSuggestion(sessions[4], '原稿');
  flow.reply(sessions[4], '修改后回复');
  flow.reply(sessions[2], '手写回复');
  const data = model.create(sessions, () => []).read();
  const now = Date.now();
  const output = analysis.build('quality', data, [now - 60000, now + 1]);
  const [drafted, confirmed, adopted, recalled] = output.cards;
  assert.deepEqual(
    output.parts.map((s) => s.value),
    [1, 1, 1, 1, 1]
  );
  assert.equal(drafted.rows.length, 5);
  assert.ok(!drafted.rows.some((r) => r.review === '待发送'));
  assert.equal(confirmed.value, 50);
  assert.equal(confirmed.rows[0].review, '已撤回');
  assert.equal(adopted.value, 50);
  assert.equal(adopted.rows[0].detail, '修改后回复');
  assert.equal(recalled.value, 50);
  assert.deepEqual(recalled.rows, confirmed.rows);
  assert.equal(output.reviews[1].rows[0].review, '拒绝发送');
});

test('同一轮多次交还和接管只计一次，直接人工、仅处理确认和其他轮次不串联', () => {
  const data = empty();
  data.sessions = ['R1', 'R2', 'R3', 'R4'].map((caseId) => ({ caseId, at: start, agent: '坐席' }));
  function change(caseId, group, n, action) {
    data.actions.unshift({ caseId, group, action, at: start + n, messageCount: n });
  }
  change('R1', '接管', 1, '直接接管');
  change('R1', '交还', 2);
  change('R1', '接管', 3, '规则转人工');
  change('R1', '交还', 4);
  change('R1', '接管', 5, '直接接管');
  change('R2', '接管', 1, '规则转人工');
  change('R2', '交还', 2);
  change('R3', '二次确认', 1, '确认提交');
  change('旧轮次', '接管', 3, '直接接管');
  const report = analysis.build('efficiency', data, range);
  assert.deepEqual(
    report.cards.map((c) => c.value),
    [4, 50, null, 50]
  );
  assert.deepEqual(
    report.parts.map((c) => c.value),
    [1, 1, 0, 0]
  );
  assert.deepEqual(
    report.targets.get('retaken').rows.map((r) => r.caseId),
    ['R1']
  );
  assert.equal(report.agents[0].fields[5].value, 2);
});

test('首响排除通知及系统失效，峰值同时段跨小时延续，同一毫秒结束与开启不重叠', () => {
  const data = empty();
  const boundary = start + hour;
  function task(uid, at, end, actor, opened) {
    const reminders = [{ label: '顶部提醒已展示', at }];
    if (opened) reminders.push({ label: '坐席打开确认浮窗', at: opened });
    return { uid, agent: '苏宁', actor, at, task: { handledAt: end, reminders } };
  }
  data.approvals = [
    task('A', boundary - 5000, boundary + 40000, '苏宁', boundary + 25000),
    task('B', boundary + 40000, boundary + 70001, '苏宁'),
    task('C', boundary + 1000, boundary + 90000, '系统'),
    task('D', boundary + 95000, null, '—'),
  ];
  const { cards, targets } = analysis.build('efficiency', data, range);
  assert.equal(cards[2].rows.length, 2);
  assert.equal(cards[2].value, 30.0005);
  assert.equal(targets.get('苏宁-quick').value, 50);
  assert.equal(targets.get('peak-09:00').value, 1);
  assert.deepEqual(
    targets
      .get('peak-10:00')
      .rows.map((r) => r.uid)
      .sort(),
    ['A', 'C']
  );
  assert.equal(targets.get('hour-10:00').rows[0].uid, 'B');
});

test('历史样例的分布、趋势、坐席和每个可点击指标均能还原对应的原列表记录', () => {
  const now = new Date(2027, 0, 2, 17).getTime();
  const bounds = model.range('week', now);
  const data = model.create([], () => samples.generate(now)).read();
  const current = model.inRange(data, bounds);
  const ids = Object.fromEntries(
    Object.entries(current).map(([name, rows]) => [name, new Set(rows.map((r) => r.uid))])
  );
  for (const page of ['quality', 'efficiency']) {
    const report = analysis.build(page, current, bounds);
    assert.equal(report.samples.length, 7);
    for (const stat of report.targets.values()) {
      const matches = new Set(stat.rows.map((r) => r.uid));
      assert.equal(matches.size, stat.rows.length);
      assert.ok(
        [...matches].every((id) => ids[stat.page].has(id)),
        stat.key
      );
      if (stat.base) {
        const base = new Set(stat.base.map((r) => r.uid));
        assert.ok([...matches].every((id) => base.has(id)));
        assert.equal(stat.value, base.size ? (100 * matches.size) / base.size : null);
      }
    }
    const total = report.parts.reduce((n, r) => n + r.value, 0);
    assert.equal(total, report.cards[page === 'quality' ? 0 : 1].rows.length);
    if (page === 'quality') {
      const dates = report.series.flatMap((s) => s.points[0].rows.map((r) => r.uid));
      assert.deepEqual(dates.sort(), report.cards[1].rows.map((r) => r.uid).sort());
      assert.ok(report.reviews.every((t) => t.rows.length > 0));
    } else {
      assert.equal(
        report.agents.reduce((n, a) => n + a.fields[0].value, 0),
        current.sessions.length
      );
      assert.equal(
        report.agents.reduce((n, a) => n + a.fields[2].value, 0),
        current.approvals.length
      );
      for (const a of report.agents)
        assert.ok(a.fields.every((f) => f.rows.every((r) => r.agent === a.name)));
    }
    assert.equal(analysis.comparison(page, data, bounds, now).label, '较上周同期');
    assert.equal(analysis.comparison(page, data, model.range('month', now), now), null);
  }
});

test('无记录的窄时间段没有虚假的比率、平均首响或峰值', () => {
  for (const page of ['quality', 'efficiency']) {
    const report = analysis.build(page, empty(), [start, start + 1]);
    assert.deepEqual(
      report.cards.map((c) => c.value),
      [0, null, null, null]
    );
    assert.equal(report.series.length, 1);
    assert.ok([...report.targets.values()].every((t) => t.rows.length === 0));
  }
});
