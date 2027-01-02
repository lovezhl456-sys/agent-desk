// 每一轮会话有独立的消息和场景进度。场景恢复时只替换 newFlow 中声明的字段。
const RelaySession = (() => {
  const scenes = typeof module !== 'undefined' ? require('./scenes.js') : RelayScenes;
  const activity = typeof module !== 'undefined' ? require('./activity.js') : RelayActivity;
  const { isShipped, needsReview, canChooseScene } =
    typeof module !== 'undefined' ? require('./rules.js') : RelayRules;

  const makeTime = () => new Date().toTimeString().slice(0, 5);

  function newFlow(session, kind) {
    return {
      unavailable: false,
      ...scenes.profile(session, kind),
      phase: 'intro',
      trail: [],
      draft: '',
      draftSource: null,
      note: '',
      address: '',
      earlyAddress: '',
      provided: '',
      pin: '',
      verified: false,
      confirmed: false,
      receipt: '',
      submittedAt: '',
      requested: false,
      insight: '客户咨询' + scenes.lookup(kind).title,
      holding: false,
      manualResponse: false,
      awaitingSupplement: '',
      sideQuestion: '',
    };
  }

  function createSession(id, customer, direct) {
    const { name, initial, status, homeFact } = customer;
    const homeKind = scenes.detect(initial);
    if (!homeKind) throw new Error('演示首句没有明确的业务诉求 · ' + name);
    const session = {
      id,
      name,
      status,
      homeKind,
      homeFact,
      order: String(202612310086 + id),
      session: 'CS-' + (10982 + id),
      mode: direct ? 'direct' : 'ai',
      detected: homeKind,
      handoffReason: '',
      get owner() {
        return this.mode === 'ai' ? 'ai' : 'human';
      },
      messages: [],
      interactions: [],
      outgoing: null,
      approval: null,
      approvalHistory: [],
      customerDraft: '',
      started: Date.now(),
      paused: false,
      unread: 0,
      suspended: new Map(),
      tickets: [],
      riskReviewed: false,
      sentiment: scenes.sentiment(initial),
    };
    Object.assign(session, newFlow(session, homeKind));
    add(session, 'customer', initial);
    return session;
  }

  function add(session, role, text, card = false) {
    const msg = { role, text, card, time: makeTime(), at: Date.now(), mode: session.mode };
    session.messages.push(msg);
    msg.snapshot = activity.snapshot(session, stage(session));
    return msg;
  }

  function chooseScene(session, kind) {
    if (!canChooseScene(session) || kind === session.kind || !scenes.lookup(kind)) return false;
    const previous = session.title;
    enterScene(session, kind, 'staff');
    track(session, '场景', '手动切换场景', previous + ' → ' + session.title);
    return true;
  }

  // 两种切换共用进度。消息、推荐意图、情绪和接待权属于会话，不随场景恢复。
  function enterScene(session, kind, source) {
    const next = newFlow(session, kind);
    const saved = Object.fromEntries(Object.keys(next).map((key) => [key, session[key]]));
    session.suspended.set(session.kind, saved);
    const restore = session.suspended.get(kind);
    const knownOrder = session.trail.includes('intent') && !session.requested;
    Object.assign(session, restore || next);
    session.suspended.delete(kind);
    if (!restore && knownOrder) move(session, 'check');
    if (kind === '投诉' && !restore) session.riskReviewed = false;
    if (source === 'staff') {
      session.handoffReason = '';
      session.insight = (restore ? '已恢复' : '已切换至') + session.short;
    } else {
      session.insight = restore ? 'AI 已恢复' + session.short + '进度' : 'AI 识别到' + session.short + '需求';
      add(session, 'event', (restore ? 'AI 恢复流程 · ' : 'AI 识别到新诉求 · ') + session.title);
    }
    return true;
  }

  function stage(session) {
    if (session.phase === 'done' && session.sideQuestion) return 'follow';
    if (['intro', 'confirm'].includes(session.phase)) return 'intent';
    if (['check', 'details'].includes(session.phase)) return 'check';
    if (session.phase === 'review') return isShipped(session) ? 'intercept' : 'review';
    if (['proof', 'verify'].includes(session.phase)) return session.phase;
    if (session.phase === 'ready') return 'submit';
    if (session.phase === 'notify' && !needsReview(session)) return 'answer';
    if (session.phase === 'done') return 'done';
    return 'follow';
  }

  function track(session, group, action, detail, actor, at) {
    return activity.record(session, stage(session), group, action, detail, actor, at);
  }

  function move(session, phase) {
    const prev = stage(session);
    session.phase = phase;
    const next = stage(session);
    if (prev === next) return;
    // 更正地址或撤回确认后，已失效的后续步骤回到未执行状态。
    if (session.trail.includes(next)) session.trail.splice(session.trail.indexOf(next));
    else if (!session.trail.includes(prev)) session.trail.push(prev);
  }

  return { createSession, add, track, stage, move, enterScene, chooseScene, makeTime };
})();
if (typeof module !== 'undefined') module.exports = RelaySession;
