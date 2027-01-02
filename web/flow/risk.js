// 情绪只由来信更新。风险判断和会话排序不改变接待权。
const RelayRisk = (() => {
  // 只根据客户说过的话更新情绪。没有新情绪线索的业务信息不会覆盖上一次判断。
  function sentiment(text, previous) {
    const plain = text.replace(
      /(?:不想|不再|不用|不会|不需要|不打算|没有|并未|不|撤回|取消)(?:再)?(?:投诉|生气|着急|担心|追究|举报)/g,
      ''
    );
    if (/不着急了|不担心了|不生气了|不投诉了|撤回投诉/.test(text) && !/还没|但是|不过/.test(text))
      return { mood: '平静', risk: '低', reason: '客户明确表示情绪已缓和', text };
    const anger = /气死|生气|愤怒|太差|太过分|忍无可忍|火大|离谱|烂透|垃圾|气愤/;
    const urgent = /着急|急用|急需|很急|赶紧|快点|尽快|催一下|来不及|马上要用/;
    const concern = /担心|焦虑|害怕|怕寄错|怕收不到|不放心/;
    let explicitMood = '';
    if (anger.test(plain)) explicitMood = '愤怒';
    else if (urgent.test(plain)) explicitMood = '焦急';
    else if (concern.test(plain)) explicitMood = '担忧';
    const escalation = /12315|消协|举报|曝光|起诉|维权|欺诈|诈骗/;
    const trigger = plain.match(escalation)?.[0];
    const delayedRefund = /退款.{0,20}(没到账|未到账|没到)/.test(plain);
    const returnedProof = /凭证.{0,12}(退回|没通过)/.test(plain);
    const rules = [
      [escalation, '不满', '高', '客户明确提到“' + trigger + '”', '提到 ' + trigger],
      [
        /投诉/,
        '不满',
        '高',
        delayedRefund ? '客户因退款未到账提出投诉意向' : '客户明确提到投诉',
        delayedRefund ? '退款逾期拟投诉' : '提到投诉',
      ],
      [
        anger,
        '愤怒',
        '高',
        returnedProof ? '凭证未通过，客户表达强烈不满' : '客户表达强烈不满',
        returnedProof ? '凭证未通过' : '强烈不满',
      ],
      [
        /不满意|失望|太慢|一直没|还没到账|怎么还没|等了.{0,4}天|没解决|没有解决|未解决|没处理好|差评|不耐烦/,
        '不满',
        '中',
        '客户表达不满或反复等待',
      ],
      [urgent, '焦急', '中', '客户明确催促处理'],
      [concern, '担忧', '中', '客户表达担忧'],
      [/解决了|处理好了|已解决|很满意|满意了|放心了/, '满意', '低', '客户明确表示问题缓解'],
      [/谢谢|多谢|辛苦了|感谢/, '友好', '低', '客户表达感谢'],
    ];
    for (const [pattern, mood, risk, reason, brief] of rules) {
      if (!pattern.test(plain)) continue;
      // 风险保留触发原话；后续情绪可以变化，无关的订单信息不算解除。
      if (previous?.risk === '高' && risk !== '高' && mood !== '满意')
        return { ...previous, mood: explicitMood || mood };
      return { mood: explicitMood || mood, risk, reason, text, brief };
    }
    return previous || { mood: '平静', risk: '低', reason: '未识别到明显的情绪升级信号', text: '' };
  }

  function assess(session) {
    const { mood, risk, reason, text, brief } = session.sentiment;
    if (session.kind === '投诉' && risk !== '高' && session.phase !== 'done')
      return { mood, risk: '高', reason: '当前正在受理投诉', brief: '投诉处理中', text };
    if (risk === '低' && session.phase !== 'done' && !session.receipt) {
      if (session.requested) return { mood, risk: '中', reason: '客户对办理内容有异议', text };
      if (session.kind === '退款' || (session.kind === '改址' && session.status === '运输中'))
        return {
          mood,
          risk: '中',
          reason: session.kind === '退款' ? '退款申请仍需核实' : '包裹已出库，拦截结果尚未确认',
          text,
        };
    }
    return { mood, risk, reason, text, brief };
  }

  function needsAttention(session) {
    if (
      assess(session).risk !== '高' ||
      session.owner === 'human' ||
      (session.phase === 'done' && !session.sideQuestion)
    )
      return false;
    return !session.riskReviewed;
  }

  // 仅排序展示副本，保持会话 ID 与实际记录的映射不变。
  function priorityQueue(sessions) {
    const pending = [],
      monitored = [],
      regular = [];
    for (const session of sessions) {
      if (needsAttention(session)) pending.push(session);
      else if (assess(session).risk === '高') monitored.push(session);
      else regular.push(session);
    }
    return { ordered: [...pending, ...monitored, ...regular], pending };
  }

  return { sentiment, assess, needsAttention, priorityQueue };
})();
if (typeof module !== 'undefined') module.exports = RelayRisk;
