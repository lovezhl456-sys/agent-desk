// 仅演示初始历史与后台来件。用户看过的会话不再用于模拟，正常流程由工作台调度。
function createApprovalExamples(sessions, refresh) {
  const flow = RelayFlow;
  const button = ui.$('#simulate');
  const available = new Set([0, 2]);
  let scheduled;

  function visit(session) {
    available.delete(session.id);
    button.disabled = !available.size;
    button.title = button.disabled ? '本轮示例已用完，刷新页面可重新体验' : '模拟其他客户发起二次确认';
  }

  function simulate() {
    clearTimeout(scheduled);
    const id = available.values().next().value;
    if (id === undefined) return;
    const session = sessions[id];
    visit(session);
    // 小鹿从发货查询转为退款申请，客户的新诉求会让旧待发稿失效。
    if (id === 2 && !flow.replayForApproval(session)) return;
    flow.advance(session);
    refresh();
  }

  function start() {
    const first = sessions[7];
    const created = Date.now() - 36000;
    flow.replayForApproval(first, created);
    first.started = created;
    flow.advance(first, created);
    // 林晓晴已完成核验，稍后抵达提交节点。若主动打开她的会话，交由普通演示时钟推进。
    flow.replayForApproval(sessions[0]);
    scheduled = setTimeout(() => {
      if (available.has(0)) simulate();
    }, 5600);
  }

  return { start, visit, simulate };
}
