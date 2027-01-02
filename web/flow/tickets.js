// 工单字段、核验和受理。人工提交与 AI 获得单次授权后的提交共用受理逻辑。
const RelayTickets = (() => {
  const { customers } = typeof module !== 'undefined' ? require('./demo.js') : RelayDemo;
  const { taskText, taskName, canSubmit } =
    typeof module !== 'undefined' ? require('./rules.js') : RelayRules;
  const { add, stage, move, makeTime } =
    typeof module !== 'undefined' ? require('./session.js') : RelaySession;
  const activity = typeof module !== 'undefined' ? require('./activity.js') : RelayActivity;
  const confirmation = typeof module !== 'undefined' ? require('./confirmation.js') : RelayConfirmation;

  function clearVerification(session) {
    session.pin = session.provided = '';
    session.confirmed = session.verified = false;
  }

  function verify(session) {
    if (session.owner !== 'human') return '请先接管会话';
    if (session.phase !== 'verify' || !session.provided) return '请先向客户索取手机号后四位';
    if (!session.pin || session.pin !== session.provided || session.pin !== customers[session.id].code)
      return '尾号不匹配，请再次向客户确认';
    session.verified = true;
    session.holding = false;
    session.insight = '工单中的尾号核验通过';
    return '';
  }

  function confirm(session, checked) {
    if (session.owner !== 'human' || !session.verified || !['verify', 'ready'].includes(session.phase))
      return;
    session.confirmed = checked;
    session.insight = checked ? '坐席已确认申请信息' : '坐席撤回确认';
    move(session, checked ? 'ready' : 'verify');
  }

  function submit(session) {
    if (!canSubmit(session)) return false;
    return commitTicket(session);
  }

  function approveTicket(session, task, now) {
    if (!confirmation.valid(session, task)) return false;
    const origin = stage(session);
    commitTicket(session);
    const result = '已受理工单 ' + session.receipt;
    confirmation.finish(session, '已确认', now, '确认提交', result);
    const event = activity.record(session, origin, '二次确认', '确认提交', result, '苏宁', now);
    event.messageIndex = session.messages.length - 1;
    event.approvalKey = task.key;
    return true;
  }

  function commitTicket(session) {
    session.receipt =
      'GD-' + session.order.slice(-6) + (session.tickets.length ? '-' + (session.tickets.length + 1) : '');
    session.submittedAt = makeTime();
    session.tickets.push({
      kind: session.kind,
      title: session.title,
      receipt: session.receipt,
      submittedAt: session.submittedAt,
      note: session.note,
      task: taskText(session),
    });
    session.holding = false;
    session.insight = '工单已受理，等待反馈';
    add(
      session,
      'event',
      (session.owner === 'ai' ? 'AI' : '苏宁') + ' 已提交' + taskName(session) + '申请 · ' + session.receipt
    );
    move(session, 'notify');
    return true;
  }

  return { clearVerification, verify, confirm, submit, approveTicket };
})();
if (typeof module !== 'undefined') module.exports = RelayTickets;
