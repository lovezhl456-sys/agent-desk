// 每个会话有自己的接待方、业务阶段和消息。演示时钟只负责触发下一条允许的事件。
const RelayFlow = (() => {
  const dialogue = typeof module !== 'undefined' ? require('./dialogue.js') : RelayDialogue;
  const scenes = typeof module !== 'undefined' ? require('./scenes.js') : RelayScenes;
  const guidance = typeof module !== 'undefined' ? require('./guidance.js') : RelayGuidance;
  const outbox = typeof module !== 'undefined' ? require('./outbox.js') : RelayOutbox;
  const rules = typeof module !== 'undefined' ? require('./rules.js') : RelayRules;
  const {
    isAddress,
    isShipped,
    needsReview,
    taskName,
    taskText,
    canTake,
    canChooseScene,
    handBackBlock,
    canHandBack,
    canSubmit,
  } = rules;
  const { description, outcome } = guidance;
  const collaboration = typeof module !== 'undefined' ? require('./collaboration.js') : RelayCollaboration;
  const activity = typeof module !== 'undefined' ? require('./activity.js') : RelayActivity;
  const confirmation = typeof module !== 'undefined' ? require('./confirmation.js') : RelayConfirmation;
  const { customers, cases, example } = typeof module !== 'undefined' ? require('./demo.js') : RelayDemo;
  const { createSession, add, track, stage, move, enterScene, chooseScene, makeTime } =
    typeof module !== 'undefined' ? require('./session.js') : RelaySession;
  const { clearVerification, verify, confirm, submit, approveTicket } =
    typeof module !== 'undefined' ? require('./tickets.js') : RelayTickets;
  const { take, handBack, assignToAgent } =
    typeof module !== 'undefined' ? require('./ownership.js') : RelayOwnership;

  function create(id, seeded = false, { direct = seeded && customers[id].history === 'direct' } = {}) {
    const session = createSession(id, customers[id], direct);
    if (!seeded) return session;
    const { history, followUp } = customers[id];
    if (history === 'direct' && direct) {
      // 这条换货会话从第一句起由坐席接待，AI 只分析对话。
      sendSuggestedReply(session);
      advance(session);
      sendSuggestedReply(session);
    }
    if (history === 'review' && !direct) {
      while (pending(session)) {
        advance(session);
        if (session.outgoing) approve(session, session.outgoing);
      }
      session.unread = 1;
    }
    // 追加的历史消息也走正常的场景识别、风险判断与转人工流程。
    if (followUp) customer(session, followUp);
    activity.markReplay(session, 0, session.started);
    return session;
  }

  function sendSuggestedReply(session) {
    const text = description(session).script;
    adoptSuggestion(session, text);
    reply(session, text);
  }

  // 只回放演示历史。到达提交节点后的授权和工单均走正常流程。
  function replayForApproval(session, until = Date.now()) {
    const loaded = session.interactions.length;
    const { approvalQuote } = customers[session.id];
    if (!approvalQuote || session.owner !== 'ai' || !['intro', 'confirm'].includes(session.phase))
      return false;
    if (session.kind === '发货') customer(session, '现在不需要了，我想申请退款。');
    for (let i = 0; i < 12 && pending(session); i++) {
      advance(session);
      if (session.outgoing) approve(session, session.outgoing);
    }
    if (session.owner !== 'human' || session.phase !== 'review') return false;
    sendSuggestedReply(session);
    advance(session);
    session.pin = session.provided;
    if (verify(session)) return false;
    confirm(session, true);
    if (!handBack(session)) return false;
    add(session, 'customer', approvalQuote);
    add(session, 'ai', '已收到您的确认，我正在核实办理条件，有结果会在这里通知您。');
    activity.markReplay(session, loaded, until);
    return true;
  }

  function routeCustomer(session, text, data) {
    const kind = scenes.detect(text);
    // 订单确认、尾号等补充信息延续坐席选择。只有新的明确意图更新 AI 推荐。
    if (!kind) return false;
    session.detected = kind;
    if (kind === session.kind) return false;
    if ((data.objection || data.wrongOrder) && !session.receipt) {
      requestClarification(session);
    }
    return enterScene(session, kind, 'customer');
  }

  function requestClarification(session) {
    clearVerification(session);
    if (['verify', 'proof', 'ready'].includes(session.phase)) move(session, 'review');
    session.requested = true;
  }

  function enterReview(session) {
    move(session, 'review');
    assignToAgent(session, taskName(session) + '需人工核验');
  }

  // 消息到达即分析，与定时调度和接待权无关。记录依据只供坐席查看。
  function customer(session, text) {
    text = text.trim();
    if (!text) return;
    session.awaitingSupplement = '';
    if (session.outgoing) {
      const cancelled = track(session, '话术审核', '新消息取消待发', session.outgoing.text, '系统');
      cancelled.reviewId = session.outgoing.reviewId;
    }
    processCustomer(session, text);
    // 异议与订单核验也会影响本轮风险，保留处理完这条消息时的判断。
    session.messages.findLast((m) => m.role === 'customer').snapshot = activity.snapshot(
      session,
      stage(session)
    );
    // 客户改口、换场景或提出新问题时，旧申请不得沿用到下一轮。
    if (session.approval && !confirmation.valid(session, session.approval))
      confirmation.finish(
        session,
        '已失效',
        Date.now(),
        session.approval.kind === session.kind ? '信息变更' : '场景变更',
        text
      );
  }

  function processCustomer(session, text) {
    // 收到新消息先作废待发稿，即使本轮仍是同一场景或生成相同的文案。
    session.outgoing = null;
    const signal = scenes.sentiment(text, session.sentiment);
    if (signal !== session.sentiment && (signal.risk !== '高' || signal.text === text))
      session.riskReviewed = false;
    session.sentiment = signal;
    const data = dialogue.customer(text);
    const changed = routeCustomer(session, text, data);
    // 订单卡片还没发出时，暂存客户补充的地址，等确认订单后再带入人工核验。
    if (isAddress(session) && ['intro', 'confirm'].includes(session.phase)) {
      if (data.objection || data.wrongOrder) session.earlyAddress = '';
      else if (data.address) session.earlyAddress = data.address;
    }
    add(session, 'customer', text);
    if (changed) {
      const event = track(session, '场景', '自动切换场景', '客户新诉求 · ' + session.title, 'AI');
      event.messageIndex = session.messages.length - 2;
    }
    session.holding = false;
    // 风险等级仅用于排序与提示。转人工由客户的明确要求、办理异议和核验节点决定。
    if (data.wantsHuman) assignToAgent(session, '客户明确要求人工服务');
    if (changed) {
      if (data.wrongOrder || data.objection || session.requested)
        assignToAgent(session, '客户对办理内容有异议');
      else if (['review', 'verify', 'ready'].includes(session.phase))
        assignToAgent(session, '恢复的申请需要人工确认');
      // 回到原场景时，先处理客户同时提供的新地址，旧核验不得用于修改后的申请。
      if (
        isAddress(session) &&
        data.address &&
        !session.receipt &&
        !['intro', 'confirm'].includes(session.phase)
      ) {
        session.insight = observeCustomer(session, text, data);
      }
      if (session.phase === 'done') session.sideQuestion = outcome(session);
      return;
    }
    session.insight = observeCustomer(session, text, data);
  }

  function observeCustomer(session, text, data) {
    session.sideQuestion = '';
    if (!session.receipt && (data.objection || data.wrongOrder)) {
      requestClarification(session);
      assignToAgent(session, data.wrongOrder ? '客户否认关联订单' : '客户对办理内容有异议');
      return data.wrongOrder ? '客户否认关联订单' : '客户提出异议，已暂停办理';
    }
    const confirmingOrder = session.phase === 'confirm' && data.confirms;
    const addr =
      isAddress(session) && !session.receipt && (data.address || (confirmingOrder && session.earlyAddress));
    if (session.requested && !data.confirms && !addr && !data.code) return '仍需客户澄清申请内容';
    session.requested = false;
    session.manualResponse = false;
    if (['ack', 'closing', 'done'].includes(session.phase)) {
      if (data.thanks) {
        if (session.phase !== 'done') move(session, 'closing');
        return '客户已确认，无其他问题';
      }
      const follow = needsReview(session) && dialogue.aside(session, text, data);
      session.sideQuestion = follow ? follow[1] : outcome(session);
      return follow ? follow[0] : '客户追问处理结果';
    }
    if (confirmingOrder) move(session, 'check');
    const detail = recordCustomerDetails(session, addr, data.code);
    if (detail) return detail;
    const follow = needsReview(session) && dialogue.aside(session, text, data);
    if (follow) {
      session.sideQuestion = follow[1];
      return follow[0];
    }
    if (data.wantsHuman) return '客户要求人工服务';
    if (confirmingOrder) return '客户确认订单，已查到' + session.status + '状态';
    return missingDetails(session, data);
  }

  // 同一消息可同时更正地址和提供尾号，先撤销旧核验，再录入本轮凭证。
  function recordCustomerDetails(session, addr, code) {
    let changed = false;
    const acceptsAddress = ['check', 'details', 'review', 'proof', 'verify', 'ready'].includes(session.phase);
    if (addr && addr !== session.address && acceptsAddress) {
      changed = !!session.address;
      clearVerification(session);
      session.address = addr;
      session.earlyAddress = '';
      enterReview(session);
    }
    if (code && ['review', 'proof', 'verify', 'ready'].includes(session.phase)) {
      if (session.provided !== code) {
        clearVerification(session);
        session.provided = code;
        if (session.phase === 'review') move(session, 'proof');
        move(session, 'verify');
        assignToAgent(session, '已收到手机号尾号，需人工核验');
      }
      return (addr ? '客户提供地址和尾号 ' : '客户提供尾号 ') + code;
    }
    if (addr && session.address === addr)
      return changed ? '客户更正地址，需重新核验' : '客户提供了新收货地址';
  }

  function missingDetails(session, data) {
    if (session.phase === 'confirm') {
      session.sideQuestion = '请先确认订单号 ' + session.order + '，我们再继续办理。';
      session.manualResponse = true;
      return '客户尚未确认订单';
    }
    if (session.phase === 'details') {
      session.sideQuestion = '请提供完整的新地址，例如城市、街道和门牌号。';
      session.manualResponse = true;
      return '新地址还不完整';
    }
    if (session.phase === 'proof' || session.phase === 'review') {
      session.sideQuestion = '为确保申请准确，还需要您提供收件人手机号后四位。';
      return data.confirms ? '客户已确认内容，尚缺尾号' : '客户尚未提供有效尾号';
    }
    return '客户补充说明，保留当前进度';
  }

  function adoptSuggestion(session, text, direction = '采纳 AI 建议') {
    session.draftSource = { original: text, direction };
    const action = direction === '采纳 AI 建议' ? '采纳建议话术' : direction;
    track(session, '话术采纳', action, text);
  }

  function reply(session, text) {
    if (session.owner !== 'human' || !text.trim()) return;
    const event = track(session, '人工回复', '坐席发送', text.trim());
    event.hadSuggestion = !!description(session).script;
    activity.linkReply(event, session.draftSource);
    session.draftSource = null;
    deliver(session, text.trim());
  }

  function deliver(session, text) {
    const before = outbox.snapshot(session);
    session.handoffReason = '';
    const data = dialogue.staff(session, text);
    const card = session.phase === 'intro' && !session.sideQuestion && data.order && !data.hasOrder;
    session.holding = data.holding;
    const msg = add(session, session.owner, text, card);
    session.insight = observeStaff(session, data, card);
    msg.snapshot = activity.snapshot(session, stage(session));
    if (session.owner === 'ai') session.insight = session.insight.replace(/^坐席/, 'AI');
    outbox.remember(session, msg, before);
  }

  function observeStaff(session, data, card) {
    if (session.requested) return '坐席已回应，等待客户澄清';
    const answeredQuestion = !!session.sideQuestion;
    if (!data.holding || session.owner === 'ai') session.sideQuestion = '';
    const confirmed = ['intro', 'confirm'].includes(session.phase) && data.hasOrder;
    if (confirmed) move(session, 'check');
    if (card) {
      move(session, 'confirm');
      return '坐席已发出订单，请客户确认';
    }
    if (session.phase === 'confirm' && data.order && !answeredQuestion) {
      session.manualResponse = false;
      return '坐席再次确认订单';
    }
    if (session.phase === 'check' && isAddress(session) && data.askAddress) {
      move(session, 'details');
      return '坐席正在收集新地址';
    }
    if (session.phase === 'check' && !isAddress(session) && data.answered) {
      if (needsReview(session)) {
        enterReview(session);
        if (data.askProof) move(session, 'proof');
      } else {
        move(session, 'notify');
        move(session, 'ack');
      }
      return '坐席已说明查询结果';
    }
    if (
      ['review', 'proof', 'verify'].includes(session.phase) &&
      data.askProof &&
      (session.phase !== 'verify' || data.recheck)
    ) {
      if (session.phase === 'verify') clearVerification(session);
      move(session, 'proof');
      return '坐席已询问手机号后四位';
    }
    if (session.phase === 'notify' && (session.receipt ? data.notified : data.answered)) {
      move(session, 'ack');
      return session.receipt ? '坐席已告知工单受理结果' : '坐席已答复客户';
    }
    if (session.phase === 'closing' && data.closing) {
      move(session, 'done');
      return '坐席已完成跟进';
    }
    if (confirmed) return '坐席已核对关联订单';
    if (data.holding) return '坐席请客户稍候';
    return answeredQuestion ? '坐席已回应客户追问' : '坐席已回复，保留当前进度';
  }

  // 只有当前会话仍持有同一次申请，坐席的操作才有效。
  function resolveApproval(session, task, action, text = '', now = Date.now()) {
    if (action === 'approve') {
      if (!approveTicket(session, task, now)) return false;
      prepare(session, now, task.key);
      return true;
    }
    if (!confirmation.valid(session, task)) return false;
    if (action === 'transfer') return assignToAgent(session, '', '浮窗转人工');
    if (action !== 'return' || !text.trim() || text.length > 600) return false;
    const event = track(session, '二次确认', '退回补充', text.trim(), '苏宁', now);
    event.messageIndex = session.messages.length;
    event.approvalKey = task.key;
    confirmation.finish(session, '已退回', now, '退回补充', text.trim());
    clearVerification(session);
    move(session, 'review');
    session.manualResponse = true;
    session.awaitingSupplement = session.sideQuestion = text.trim();
    session.insight = '已退回，等待客户补充信息';
    add(session, 'event', '已退回给 AI 补充信息 · 申请未提交');
    outbox.offer(
      session,
      {
        text: session.awaitingSupplement,
        card: false,
        handoff: false,
        source: { original: task.question, direction: '重新询问澄清', approvalKey: task.key },
      },
      now
    );
    return true;
  }

  // 接管时只允许已有提问对应的模拟客户作答。所有 AI 输出均在执行时重新检查。
  function pending(session) {
    if (session.approval || session.handoffReason || session.requested) return '';
    if (session.manualResponse && !session.sideQuestion) return '';
    if (!session.sideQuestion && ['confirm', 'details', 'proof', 'ack'].includes(session.phase))
      return 'customer';
    if (session.owner !== 'ai') return '';
    if (session.sideQuestion || session.phase !== 'done') return 'ai';
    return '';
  }

  // 只有将要发给客户的话术进入倒计时。查询、提交和转人工仍按原流程执行。
  function prepare(session, now = Date.now(), approvalKey) {
    if (pending(session) !== 'ai') return null;
    if (session.outgoing) return session.outgoing;
    if (!session.sideQuestion) {
      if (['ready', 'verify'].includes(session.phase)) return null;
      if (session.phase === 'check' && !isAddress(session) && !needsReview(session)) return null;
    }
    const handoff = !session.sideQuestion && session.phase === 'check' && !isAddress(session);
    const text =
      description(session).script + (handoff && session.kind !== '投诉' ? '我请人工同事为您办理。' : '');
    return outbox.offer(
      session,
      { text, card: session.phase === 'intro' && !session.sideQuestion, handoff, approvalKey },
      now
    );
  }

  function approve(session, item, automatic = false) {
    if (pending(session) !== 'ai' || !outbox.consume(session, item)) return false;
    const event = track(
      session,
      '话术审核',
      automatic ? '到时自动发送' : '确认发送',
      item.text,
      automatic ? 'AI' : '苏宁'
    );
    event.reviewId = item.reviewId;
    activity.linkReply(
      event,
      item.source || {
        original: item.text,
        direction: automatic ? '按原稿发送' : '采纳 AI 建议',
        approvalKey: item.approvalKey,
      }
    );
    if (item.handoff) {
      const before = outbox.snapshot(session);
      const msg = add(session, 'ai', item.text);
      session.insight = 'AI 已反馈查询结果';
      enterReview(session);
      event.intervention = session.handoffReason;
      outbox.remember(session, msg, before);
    } else deliver(session, item.text);
    return true;
  }

  function expire(session, item, now = Date.now()) {
    return outbox.valid(session, item) && now >= item.deadline && approve(session, item, true);
  }

  function decline(session, item, edit = false) {
    if (!outbox.consume(session, item)) return false;
    const event = track(session, '话术审核', edit ? '取消并编辑' : '拒绝发送', item.text);
    event.reviewId = item.reviewId;
    event.intervention = edit ? '接管后编辑' : '不发送并接管';
    assignToAgent(session, '', edit ? '接管后编辑' : '不发送并接管');
    return true;
  }

  function recall(session, index) {
    const message = session.messages[index];
    const result = outbox.recall(session, index);
    if (result) {
      const event = track(
        session,
        '消息撤回',
        result.role === 'ai' ? '撤回 AI 回复' : '撤回坐席回复',
        message.text
      );
      event.recalledIndex = index;
      event.recalledRole = message.role;
    }
    if (result?.latest && session.owner !== 'human') assignToAgent(session, '', '撤回后接管');
    return result;
  }

  function advance(session, now = Date.now()) {
    const actor = pending(session);
    if (!actor || session.outgoing) return;
    if (actor === 'customer') return customer(session, example(session));
    if (prepare(session, now)) return;
    if (session.phase === 'check') return move(session, 'notify');
    if (session.phase === 'verify') return assignToAgent(session, '当前申请需人工核验');
    if (session.phase === 'ready') {
      if (rules.needsConfirmation(session)) return confirmation.request(session, now);
      return submit(session);
    }
  }
  return {
    cases,
    collaboration,
    create,
    replayForApproval,
    stage,
    scenes,
    canTake,
    canHandBack,
    handBackBlock,
    canChooseScene,
    chooseScene,
    take,
    handBack,
    advance,
    pending,
    prepare,
    approve,
    expire,
    decline,
    recall,
    windowMs: outbox.windowMs,
    example,
    customer,
    reply,
    description,
    needsReview,
    needsConfirmation: rules.needsConfirmation,
    isShipped,
    isAddress,
    taskName,
    taskText,
    verify,
    confirm,
    canSubmit,
    submit,
    resolveApproval,
    markReminder: confirmation.markReminder,
    reminders: confirmation.reminders,
    snapshot: (session) => activity.snapshot(session, stage(session)),
    adoptSuggestion,
    makeTime,
  };
})();
if (typeof module !== 'undefined') module.exports = RelayFlow;
