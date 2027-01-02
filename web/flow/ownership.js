// 接管与交还同步处理发言权、拟回复、审批失效及内部交接。
const RelayOwnership = (() => {
  const { canTake, canHandBack } = typeof module !== 'undefined' ? require('./rules.js') : RelayRules;
  const scenes = typeof module !== 'undefined' ? require('./scenes.js') : RelayScenes;
  const activity = typeof module !== 'undefined' ? require('./activity.js') : RelayActivity;
  const confirmation = typeof module !== 'undefined' ? require('./confirmation.js') : RelayConfirmation;
  const collaboration = typeof module !== 'undefined' ? require('./collaboration.js') : RelayCollaboration;
  const { description } = typeof module !== 'undefined' ? require('./guidance.js') : RelayGuidance;
  const { stage, add, track } = typeof module !== 'undefined' ? require('./session.js') : RelaySession;
  const { confirm } = typeof module !== 'undefined' ? require('./tickets.js') : RelayTickets;

  function cancellationReason(session, reason, source) {
    if (!reason) return source;
    if (session.requested) return '客户撤回或异议';
    if (session.approval.kind !== session.kind) return '场景变更';
    return session.phase === 'ready' ? '规则转人工' : '信息变更';
  }

  // 手动接管和规则转人工共用一次发言权变更。先废弃待发稿，再开放坐席回复。
  function assignToAgent(session, reason, source = '直接接管') {
    if (!canTake(session)) return false;
    const draft = session.outgoing;
    const pending = draft?.text;
    const task = session.approval;
    const origin = stage(session);
    session.outgoing = null;
    session.mode = 'taken';
    session.handoffReason = reason;
    if (session.approval) {
      const action = cancellationReason(session, reason, source);
      confirmation.finish(
        session,
        reason ? '已失效' : '已转人工',
        Date.now(),
        action,
        reason || '申请未提交，转由坐席处理'
      );
      confirm(session, false);
    }
    add(
      session,
      'event',
      reason ? '已自动转人工 · ' + reason + ' · 苏宁接待' : '苏宁已接管会话 · AI 持续分析，不自动回复'
    );
    const event = activity.record(
      session,
      origin,
      '接管',
      reason ? '规则转人工' : source,
      reason || (pending ? '取消拟回复：' + pending : 'AI 停止自动回复，坐席开始接待'),
      reason ? '系统' : '苏宁'
    );
    event.messageIndex = session.messages.length - 1;
    if (task) event.approvalKey = task.key;
    if (draft) {
      event.reviewId = draft.reviewId;
      event.cancelledDraft = draft.text;
    }
    event.intervention = reason || source;
    session.takeover = collaboration.summarize(session, event.intervention);
    return true;
  }

  function take(session) {
    return assignToAgent(session, '');
  }

  function handBack(session, { note = '', watch = false } = {}) {
    if (!canHandBack(session)) return false;
    session.mode = 'ai';
    session.handoffReason = '';
    session.paused = false;
    session.riskReviewed = scenes.assess(session).risk === '高';
    add(session, 'event', '已交还 AI · ' + description(session).label);
    const event = track(session, '交还', '交还 AI', '从「' + description(session).label + '」继续处理');
    event.handoffNote = note.trim().slice(0, 200);
    event.watch = watch === true;
    if (event.handoffNote) event.detail += ' · 交接说明：' + event.handoffNote;
    if (event.watch) event.detail += ' · 重点关注后续回复';
    event.messageIndex = session.messages.length - 1;
    return true;
  }

  return { take, handBack, assignToAgent };
})();
if (typeof module !== 'undefined') module.exports = RelayOwnership;
