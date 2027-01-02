// 工作台只展示同一会话最紧急的一项。关注和稍后处理只改变展示，不干预接待权与计时。
const RelayCollaboration = (() => {
  const node = typeof module !== 'undefined';
  const scenes = node ? require('./scenes.js') : RelayScenes;
  const { description } = node ? require('./guidance.js') : RelayGuidance;
  const { needsConfirmation } = node ? require('./rules.js') : RelayRules;
  const labels = {
    forced: '强制转人工',
    approval: '人工二次确认',
    reply: '人工待回复',
    risk: '高风险关注',
    watch: '交还后关注',
  };
  const priority = { forced: 0, approval: 1, reply: 2, risk: 3, watch: 3 };
  const stamp = (msg) => msg.replayAt ?? msg.at;

  function task(s) {
    const make = (type, source, at, reason) => ({
      type,
      source,
      at,
      reason,
      label: labels[type],
      priority: priority[type],
      required: priority[type] < 3,
    });
    if (s.approval) return make('approval', s.approval, s.approval.created, s.approval.title);
    const last = s.messages.findLast((m) => m.role !== 'event');
    if (s.owner === 'human') {
      const taken = s.mode === 'taken' && s.interactions.findLast((e) => e.group === '接管');
      const answered = !taken || s.messages.slice(taken.messageCount).some((m) => m.role === 'human');
      if (!answered && taken.action === '规则转人工')
        return make('forced', taken, taken.at, taken.intervention);
      if (!answered || last?.role === 'customer') {
        const trigger = answered ? last : taken;
        return make('reply', trigger, stamp(trigger), last?.role === 'customer' ? last.text : '接管后待回复');
      }
      return null;
    }
    const customer = s.messages.findLast((m) => m.role === 'customer');
    if (scenes.needsAttention(s)) return make('risk', customer, stamp(customer), scenes.assess(s).reason);
    const transfer = s.interactions.findLast((e) => e.group === '交还');
    if (transfer?.watch) {
      const reply = s.messages.slice(transfer.messageCount).findLast((m) => m.role === 'ai');
      if (reply) return make('watch', reply, stamp(reply), 'AI 已回复，点击查看后续进展');
    }
    return null;
  }

  function commitment(s) {
    for (let i = s.messages.length - 1; i >= 0; i--) {
      const m = s.messages[i];
      if (!['ai', 'human'].includes(m.role) || m.snapshot?.kind !== s.kind) continue;
      const text = m.text
        .split(/[。！\n]/)
        .find((t) =>
          /(?:点|前|小时内|分钟内|今天|明天|稍后|将|会).{0,15}(?:反馈|回复|同步|联系|通知)|我请人工同事为您办理/.test(
            t
          )
        );
      if (text) return { index: i, text: text.trim() };
    }
    return null;
  }

  function progress(s) {
    const facts = [];
    if (s.phase !== 'intro' && s.phase !== 'confirm' && !s.requested) facts.push('已确认订单');
    if (s.verified) facts.push('身份已核验');
    if (s.receipt) facts.push('已提交工单 ' + s.receipt);
    if (!s.receipt && s.confirmed) facts.push('已核对申请内容');
    if (s.phase === 'check' || ['review', 'details', 'proof', 'verify'].includes(s.phase))
      facts.push('订单状态为' + s.status);
    return facts.join(' · ') || '暂无已核实信息';
  }

  function summarize(s, reason) {
    const last = s.messages.findLastIndex((m) => m.role === 'customer');
    const first = s.messages.findLastIndex(
      (m) => m.role === 'customer' && m.snapshot?.kind === s.kind && scenes.detect(m.text) === s.kind
    );
    const index = first >= 0 ? first : last;
    return {
      title: s.title,
      reason,
      index,
      request: s.messages[index]?.text || s.title,
      progress: progress(s),
      action: description(s).instruction,
      promise: commitment(s),
      previous:
        s.interactions.findLast((e) => e.group === '交还' && e.snapshot.kind === s.kind)?.handoffNote || '',
    };
  }

  function next(s) {
    if (s.receipt) return '跟进处理结果 · 同步工单进度';
    if (s.phase === 'ready' && needsConfirmation(s)) return '发起人工二次确认，获得授权后提交';
    if (s.phase === 'ready') return '提交申请并反馈受理结果';
    return description(s).label + ' · ' + description(s).instruction;
  }

  function strategy(s) {
    const { risk, mood } = scenes.assess(s);
    const intro =
      risk === '高'
        ? '先致歉并回应不满。'
        : mood === '焦急'
          ? '优先说明时效。'
          : mood === '担忧'
            ? '先回应顾虑。'
            : '';
    if (s.approval) return '说明正在核实申请，确认前不承诺办理成功。';
    if (s.requested) return '先澄清有异议的内容，再确认下一步。';
    if (s.receipt) return '同步工单进展，说明反馈方式，避免重复核验。';
    const advice = {
      退款:
        s.status === '退款中'
          ? '说明催办安排，不承诺具体到账时间。'
          : '核对退款范围和金额，说明原路退回规则。',
      改址:
        s.status === '运输中' ? '说明包裹已出库，拦截结果以承运商回执为准。' : '核对新地址，说明修改条件。',
      换货: '核对商品及库存，说明换货流程。',
      投诉: '确认具体诉求，说明受理与反馈安排。',
      发票: '核对开票类型，给出申请或排查步骤。',
      保修: '核对凭证与签收日期，说明保修范围。',
      发货: '说明仓库进度，区分预计和实际发货时间。',
      库存: '确认规格和可售数量，以实际下单结果为准。',
    };
    return intro + (s.unavailable ? '说明当前订单限制，提供可行的下一步。' : advice[s.kind]);
  }

  function followUp(s) {
    if (s.kind === '改址' && s.status === '运输中') return '跟踪承运商回执，拦截失败时联系客户确认后续安排。';
    if (s.kind === '退款') return '跟进支付渠道回执。如在约定时间前仍未到账，主动同步进度并安排人工跟进。';
    if (s.kind === '投诉' || s.kind === '换货' || s.kind === '改址')
      return '跟进工单回执。信息有变化时，先向客户核实再继续。';
    return '确认是否已解决客户问题。仍有疑问时，结合最新查询结果继续说明。';
  }

  return { task, labels, summarize, progress, next, strategy, followUp, commitment };
})();
if (typeof module !== 'undefined') module.exports = RelayCollaboration;
