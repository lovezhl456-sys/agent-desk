// 纯业务判断。工作流、SOP 和工单视图通过同一组条件判断允许的操作。
const RelayRules = (() => {
  const isAddress = (session) => session.kind === '改址' && !session.unavailable;
  const isShipped = (session) => isAddress(session) && session.status === '运输中';
  const needsReview = (session) => isAddress(session) || ['退款', '换货', '投诉'].includes(session.kind);

  // 已发起的退款催办与发货前首次申请退款是不同的办理动作。
  const needsConfirmation = (session) =>
    isAddress(session) || (session.kind === '退款' && session.status === '待发货');

  function taskName(session) {
    if (isShipped(session)) return '物流拦截';
    if (session.kind === '退款' && session.status === '退款中') return '退款催办';
    return session.kind;
  }

  function taskText(session) {
    if (isAddress(session)) return session.address;
    switch (session.kind) {
      case '换货':
        return '同款换为白色';
      case '退款':
        return session.status === '退款中' ? '核查退款到账进度' : '申请订单退款';
      case '投诉':
        return '登记本次投诉并由专员联系客户';
    }
  }

  // 直接人工接待和接管后的会话都由人回复，只有后者保留托管来源。
  const canTake = (session) => session.mode === 'ai';
  const canChooseScene = (session) => session.mode === 'taken';

  function handBackBlock(session) {
    if (session.requested) return '请先澄清客户异议';
    if (session.phase === 'verify' && !session.sideQuestion) return '请先完成人工核验并确认申请';
    return '';
  }

  const canHandBack = (session) => session.mode === 'taken' && !handBackBlock(session);

  function verifiedApplication(session) {
    return session.phase === 'ready' && session.confirmed && session.verified && !session.receipt;
  }

  function canSubmit(session) {
    return (
      verifiedApplication(session) &&
      !session.approval &&
      (session.owner !== 'ai' || !needsConfirmation(session))
    );
  }

  return {
    isAddress,
    isShipped,
    needsReview,
    needsConfirmation,
    taskName,
    taskText,
    canTake,
    canChooseScene,
    handBackBlock,
    canHandBack,
    verifiedApplication,
    canSubmit,
  };
})();
if (typeof module !== 'undefined') module.exports = RelayRules;
