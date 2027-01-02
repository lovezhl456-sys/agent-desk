// 一个会话同时只有一条候选回复。预览与已发消息分开，候选本身也是一次性凭据。
const RelayOutbox = (() => {
  const windowMs = 20000;

  function offer(session, content, now = Date.now()) {
    if (session.outgoing || !content || session.owner !== 'ai') return session.outgoing;
    session.reviewSerial = (session.reviewSerial || 0) + 1;
    session.outgoing = Object.freeze({
      ...content,
      reviewId: session.reviewSerial,
      deadline: now + windowMs,
    });
    return session.outgoing;
  }

  function valid(session, item) {
    return !!item && session.outgoing === item && session.owner === 'ai';
  }

  function consume(session, item) {
    if (!valid(session, item)) return false;
    session.outgoing = null;
    return true;
  }
  // 仅在没有下一轮对话、核验或提交时恢复被撤回回复所推进的对话节点。
  const checkpoints = new WeakMap();

  function snapshot(session) {
    return {
      phase: session.phase,
      trail: [...session.trail],
      sideQuestion: session.sideQuestion,
      holding: session.holding,
      insight: session.insight,
      manualResponse: session.manualResponse,
      handoffReason: session.handoffReason,
      provided: session.provided,
      pin: session.pin,
    };
  }

  function remember(session, msg, before) {
    checkpoints.set(msg, {
      before,
      kind: session.kind,
      phase: session.phase,
      receipt: session.receipt,
      verified: session.verified,
    });
  }

  function recall(session, index) {
    if (!Number.isInteger(index) || index < 0) return null;
    const msg = session.messages[index];
    if (!msg || !['human', 'ai'].includes(msg.role)) return null;
    const state = checkpoints.get(msg);
    const noLaterTurn = session.messages.slice(index + 1).every((m) => m.role === 'event');
    const sameStep = state && session.kind === state.kind && session.phase === state.phase;
    const latest =
      sameStep && noLaterTurn && session.receipt === state.receipt && session.verified === state.verified;
    if (latest) {
      const pin = session.pin;
      const keepPin = session.provided === state.before.provided;
      Object.assign(session, state.before);
      if (keepPin) session.pin = pin;
      session.outgoing = null;
    }
    const note = {
      role: 'event',
      time: msg.time,
      text: (msg.role === 'ai' ? 'AI 客服' : '苏宁') + ' 撤回了一条消息',
    };
    session.messages = session.messages.with(index, note);
    return { latest: !!latest, role: msg.role };
  }
  return { windowMs, offer, valid, consume, snapshot, remember, recall };
})();
if (typeof module !== 'undefined') module.exports = RelayOutbox;
