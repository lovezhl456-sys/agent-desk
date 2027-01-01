const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const flow = require('../web/flow/engine.js');

// 只提供查询面板的输出容器，执行网页实际使用的模板。
function renderQuery(session, tab) {
  const panel = {};
  const ui = { $: () => panel, html: String, icon: () => '', product: '' };
  const script = fs.readFileSync(require.resolve('../web/workbench/tools.js'), 'utf8');
  const view = vm.runInNewContext(script + '\ntoolsView', { RelayFlow: flow, ui });
  view.query({ ...session, queryTab: tab });
  return panel.innerHTML;
}

test('订单与仓储物流显示订单履约信息，切换发票和保修场景不会改变签收状态', () => {
  const session = flow.create(4, true);
  flow.take(session);
  for (const kind of ['发票', '保修']) {
    if (session.kind !== kind) assert.ok(flow.chooseScene(session, kind));
    for (const tab of [0, 2]) {
      const result = renderQuery(session, tab);
      assert.match(result, /class="notice">[^<]*已签收/);
      assert.ok(!result.includes(session.fact));
    }
    assert.ok(renderQuery(session, 1).includes(session.title));
  }
});

test('发货前改址、在途拦截和查询失败仍展示各自的提示', () => {
  assert.match(renderQuery(flow.create(0), 2), /尚未出库/);
  assert.match(renderQuery(flow.create(7), 2), /物流拦截/);
  const session = flow.create(4);
  session.search = '不匹配的订单';
  assert.match(renderQuery(session, 2), /未找到记录/);
});

test('审核面板显示当前订单，拒发并接管后不保留上一稿或倒计时', () => {
  const elements = new Map();
  function $(selector) {
    if (!elements.has(selector)) {
      elements.set(selector, { style: {}, classList: { toggle() {}, remove() {} } });
    }
    return elements.get(selector);
  }
  const ui = { $, all: () => [], icon: () => '', html: String };
  const script = fs.readFileSync(require.resolve('../web/workbench/conversations/review.js'), 'utf8');
  const view = vm.runInNewContext(script + '\nreplyReview', { RelayFlow: flow, ui, setInterval() {} });
  const session = flow.create(0);
  const proposal = flow.prepare(session);
  view.render(session, false);
  assert.ok($('#reviewBox').innerHTML.includes(session.order));
  assert.equal($('#autoClock').hidden, false);
  assert.equal($('#draft').hidden, true);
  flow.decline(session, proposal);
  view.render(session, false);
  assert.equal($('#reviewBox').innerHTML, '');
  assert.equal($('#autoClock').hidden, true);
  assert.equal($('#draft').hidden, false);
});
