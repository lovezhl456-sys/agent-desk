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
  const { customers, cases, example } = typeof module !== 'undefined' ? require('./demo.js') : RelayDemo;
  const makeTime = () => new Date().toTimeString().slice(0, 5);

  function newFlow(session, kind) {
    return {
      unavailable: false,
      ...scenes.profile(session, kind),
      phase: 'intro',
      trail: [],
      draft: '',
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
      sideQuestion: '',
    };
  }

  function create(id, seeded = false, { direct = seeded && customers[id].history === 'direct' } = {}) {
    const { name, initial, status, homeFact, history, followUp } = customers[id];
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
      outgoing: null,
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
    if (!seeded) return session;
    if (history === 'direct' && direct) {
      // 这条换货会话从第一句起由坐席接待，AI 只分析对话。
      reply(session, description(session).script);
      advance(session);
      reply(session, description(session).script);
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
    return session;
  }

  function add(session, role, text, card = false) {
    const msg = { role, text, card, time: makeTime() };
    session.messages.push(msg);
    return msg;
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

  function chooseScene(session, kind) {
    if (!canChooseScene(session) || kind === session.kind || !scenes.lookup(kind)) return false;
    return enterScene(session, kind, 'staff');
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

  function move(session, phase) {
    const prev = stage(session);
    session.phase = phase;
    const next = stage(session);
    if (prev === next) return;
    // 更正地址或撤回确认后，已失效的后续步骤回到未执行状态。
    if (session.trail.includes(next)) session.trail.splice(session.trail.indexOf(next));
    else if (!session.trail.includes(prev)) session.trail.push(prev);
  }

  // 手动接管和规则转人工共用一次发言权变更。先废弃待发稿，再开放坐席回复。
  function assignToAgent(session, reason) {
    if (!canTake(session)) return false;
    session.outgoing = null;
    session.mode = 'taken';
    session.handoffReason = reason;
    add(
      session,
      'event',
      reason ? '已自动转人工 · ' + reason + ' · 苏宁接待' : '苏宁已接管会话 · AI 持续分析，不自动回复'
    );
    return true;
  }

  function take(session) {
    return assignToAgent(session, '');
  }

  function handBack(session) {
    if (!canHandBack(session)) return false;
    session.mode = 'ai';
    session.handoffReason = '';
    session.paused = false;
    session.riskReviewed = scenes.assess(session).risk === '高';
    add(session, 'event', '已交还 AI · ' + description(session).label);
    return true;
  }

  function clearVerification(session) {
    session.pin = session.provided = '';
    session.confirmed = session.verified = false;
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

  function reply(session, text) {
    if (session.owner !== 'human' || !text.trim()) return;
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

  // 接管时只允许已有提问对应的模拟客户作答。所有 AI 输出均在执行时重新检查。
  function pending(session) {
    if (session.handoffReason || session.requested) return '';
    if (session.manualResponse && !session.sideQuestion) return '';
    if (!session.sideQuestion && ['confirm', 'details', 'proof', 'ack'].includes(session.phase))
      return 'customer';
    if (session.owner !== 'ai') return '';
    if (session.sideQuestion || session.phase !== 'done') return 'ai';
    return '';
  }

  // 只有将要发给客户的话术进入倒计时。查询、提交和转人工仍按原流程执行。
  function prepare(session, now = Date.now()) {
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
      { text, card: session.phase === 'intro' && !session.sideQuestion, handoff },
      now
    );
  }

  function approve(session, item) {
    if (pending(session) !== 'ai' || !outbox.consume(session, item)) return false;
    if (item.handoff) {
      const before = outbox.snapshot(session);
      const msg = add(session, 'ai', item.text);
      session.insight = 'AI 已反馈查询结果';
      enterReview(session);
      outbox.remember(session, msg, before);
    } else deliver(session, item.text);
    return true;
  }

  function expire(session, item, now = Date.now()) {
    return outbox.valid(session, item) && now >= item.deadline && approve(session, item);
  }

  function decline(session, item) {
    if (!outbox.consume(session, item)) return false;
    take(session);
    return true;
  }

  function recall(session, index) {
    const result = outbox.recall(session, index);
    if (result?.latest && session.owner !== 'human') take(session);
    return result;
  }

  function advance(session, now = Date.now()) {
    const actor = pending(session);
    if (!actor || session.outgoing) return;
    if (actor === 'customer') return customer(session, example(session));
    if (prepare(session, now)) return;
    if (session.phase === 'check') return move(session, 'notify');
    if (session.phase === 'verify') return assignToAgent(session, '当前申请需人工核验');
    if (session.phase === 'ready') return submit(session);
  }
  return {
    cases,
    create,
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
    isShipped,
    isAddress,
    taskName,
    taskText,
    verify,
    confirm,
    canSubmit,
    submit,
    makeTime,
  };
})();
if (typeof module !== 'undefined') module.exports = RelayFlow;
