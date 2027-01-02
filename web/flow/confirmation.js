// 业务确认仅授权一笔已核验的申请，与 20 秒待发话术各自独立。
const RelayConfirmation = (() => {
  const rules = typeof module !== 'undefined' ? require('./rules.js') : RelayRules;
  const activity = typeof module !== 'undefined' ? require('./activity.js') : RelayActivity;
  const profiles = {
    物流拦截: {
      title: '物流拦截',
      action: '确认发起拦截',
      icon: 'Truck',
      reason: '包裹已出库，需经坐席确认后才能向承运商发起拦截。',
      effect: '提交后由承运商处理，拦截结果以物流反馈为准。',
      question: '为避免拦截失败，请您再确认一次收件地址、楼栋和门牌号。',
    },
    改址: {
      title: '修改收货地址',
      action: '确认提交改址',
      icon: 'MapPin',
      reason: '订单已进入仓库拣货环节，变更配送地址前需坐席复核。',
      effect: '确认后将新地址发送至仓库，更新结果以仓库回执为准。',
      question: '请您再核对一下新地址和收件人信息，确认后我会继续为您处理。',
    },
    退款: {
      title: '退款申请',
      action: '确认提交退款',
      icon: 'History',
      reason: '仓库已开始拣货，发货前退款需要坐席核对订单与金额。',
      effect: '将申请停止发货并提交退款审核，到账时间以支付渠道为准。',
      question: '麻烦您再确认一下，是否需要取消整笔订单并申请原路退款？',
    },
  };

  // 只记实际展示和打开的提醒。独立保存观测数据，不修改已冻结的授权请求。
  const notices = new WeakMap();
  function markReminder(task, label, at = Date.now()) {
    if (!notices.has(task)) notices.set(task, new Map());
    const seen = notices.get(task);
    if (!seen.has(label)) seen.set(label, Math.max(at, task.created));
  }
  function reminders(task) {
    return Array.from(notices.get(task) || [], ([label, at]) => ({ label, at }));
  }

  function eligible(session) {
    return (
      session.owner === 'ai' &&
      rules.needsConfirmation(session) &&
      rules.verifiedApplication(session) &&
      !session.outgoing &&
      !session.sideQuestion &&
      !session.requested
    );
  }

  function request(session, now) {
    if (session.approval || !eligible(session)) return;
    const { id, name, order, kind, status, address } = session;
    session.approval = Object.freeze({
      ...profiles[rules.taskName(session)],
      snapshot: activity.snapshot(session, 'submit'),
      messageCount: session.messages.length,
      id,
      name,
      order,
      kind,
      status,
      address,
      created: now,
      key: [id, now, session.approvalHistory.length].join('-'),
    });
    session.insight = '已发起人工二次确认';
  }

  function valid(session, task) {
    return (
      !!task &&
      task === session.approval &&
      eligible(session) &&
      task.id === session.id &&
      task.order === session.order &&
      task.kind === session.kind &&
      task.status === session.status &&
      task.address === session.address
    );
  }

  function finish(session, outcome, now = Date.now(), action = outcome, detail = '') {
    const task = session.approval;
    if (!task) return;
    const actor = outcome === '已失效' ? '系统' : '苏宁';
    session.approvalHistory.push({
      ...task,
      reminders: reminders(task),
      outcome,
      action,
      detail,
      actor,
      handledAt: now,
      handledCount: session.messages.length,
    });
    session.approval = null;
  }

  return { request, valid, finish, markReminder, reminders };
})();
if (typeof module !== 'undefined') module.exports = RelayConfirmation;
