// 业务场景共用一个客户与订单。每个场景独立保存办理进度，切换不改变客户资料。
const RelayScenes = (() => {
  const catalog = [
    {
      kind: '改址',
      title: '修改收货地址',
      short: '修改地址',
      icon: 'MapPin',
      pattern:
        /改址|改收货地址|改地址|(?:修改|更改|改下|改个|换个|换一下|变更|改一下).{0,5}地址|地址.{0,6}(?:填错|改一下|能改)|物流拦截/,
    },
    {
      kind: '退款',
      title: '退款进度催办',
      short: '退款催办',
      icon: 'History',
      pattern: /退款|退钱|钱.{0,3}没到账|退回款项/,
    },
    {
      kind: '发货',
      title: '发货时间查询',
      short: '发货查询',
      icon: 'Truck',
      pattern:
        /发货时间|物流进度|查.{0,3}物流|快递到哪|(?:什么时候|何时|多久|几时|几天).{0,4}(?:发货|发出|寄出)|什么时候发|催发货|催一下发货|还没发货|发货了[吗么]|能发货吗|^发货$|查.{0,3}发货|发货进度/,
    },
    {
      kind: '换货',
      title: '申请换货',
      short: '申请换货',
      icon: 'ArrowRightLeft',
      pattern: /换货|换个颜色|换成白色|换成黑色/,
    },
    { kind: '发票', title: '发票指引', short: '发票指引', icon: 'FileText', pattern: /发票|开票|开个票/ },
    {
      kind: '库存',
      title: '库存查询',
      short: '库存查询',
      icon: 'ShoppingBag',
      pattern: /库存|现货|有货|还有货/,
    },
    { kind: '保修', title: '保修查询', short: '保修查询', icon: 'BadgeCheck', pattern: /保修|质保|维修期/ },
    {
      kind: '投诉',
      title: '投诉受理',
      short: '投诉受理',
      icon: 'CircleAlert',
      pattern: /我要投诉|我想投诉|我要进行投诉|要求投诉|帮我投诉|正式投诉|投诉你|投诉处理|^投诉[!！。]*$/,
    },
  ];
  const lookup = (kind) => catalog.find((scene) => scene.kind === kind);
  const ignored =
    /不用了|并非|暂不|不想|不用|不要|无需|不需要|不再|取消|不打算|不准备|不是要|不改了|不投诉|不退款|不换货|不开票|不要再|撤销|撤回/;
  const clauses = (text) =>
    text
      .split(/[，,。；;！!？?\n]/)
      .map((t) => t.trim())
      .filter((t) => t && !ignored.test(t));

  function detect(text) {
    // 单纯提及、否定和同句的其他意图不应覆盖用户刚给出的明确要求。
    for (const part of clauses(text).reverse()) {
      const hits = catalog.filter((scene) => scene.pattern.test(part));
      if (hits.some((hit) => hit.kind === '投诉')) return '投诉';
      if (hits.length === 1) return hits[0].kind;
      if (hits.length > 1) return '';
    }
    return '';
  }
  // 本地演示的关联业务和弱信号只参与候选排序，不替代明确诉求或触发切换。
  const related = {
    改址: ['发货', '换货'],
    退款: ['投诉', '换货'],
    发货: ['库存', '改址'],
    换货: ['库存', '退款'],
    发票: ['退款', '保修'],
    库存: ['发货', '换货'],
    保修: ['换货', '退款'],
    投诉: ['退款', '保修'],
  };
  const hints = {
    改址: /收件人|地址|寄错|拦截/,
    退款: /退货|到账|退回款项/,
    发货: /快递|发货|配送|物流|寄出|急用/,
    换货: /换色|换款|换成|颜色/,
    发票: /抬头|税号|报销/,
    库存: /缺货|颜色|有货|白色/,
    保修: /维修|质保|凭证/,
    投诉: /投诉|12315|维权|举报|曝光|生气|太差/,
  };
  const orderCue = { 待发货: '发货', 运输中: '发货', 退款中: '退款', 已签收: '保修', 待支付: '库存' };

  function rankIntents(session) {
    // 分值独立估算，不是概率。客服选中某项不会反向改变模型的推荐顺序。
    const focus = session.detected;
    const turns = [];
    for (let i = session.messages.length - 1; i >= 0 && turns.length < 4; i--) {
      const msg = session.messages[i];
      if (msg.role !== 'customer') continue;
      const parts = clauses(msg.text);
      if (parts.some((t) => catalog.some((c) => c.pattern.test(t) || hints[c.kind].test(t))))
        turns.push(parts);
    }
    const [first, second] = related[focus];
    return catalog
      .map(({ kind, icon, pattern }) => {
        const context = orderCue[session.status] === kind ? 8 : 0;
        const link = kind === first ? 42 : kind === second ? 31 : 0;
        let evidence = 0,
          word = '';
        turns.forEach((parts, i) => {
          for (const text of parts) {
            const direct = text.match(pattern);
            const hit = direct || text.match(hints[kind]);
            if (!hit) continue;
            const weight = (direct ? 76 : 54) - i * 12;
            if (weight > evidence) {
              evidence = weight;
              word = hit[0];
            }
          }
        });
        const score =
          kind === focus
            ? Math.min(99, 87 + Math.round(evidence / 10) + context)
            : Math.min(86, Math.max(link, evidence) + context + (link && evidence ? 9 : 0));
        let reason = '';
        if (word) reason = '客户提到「' + word + '」';
        else if (kind === focus) reason = '延续客户上次明确的诉求';
        else if (link) reason = '与' + lookup(focus).short + '相关';
        else if (context) reason = '订单' + session.status;
        return { kind, icon, title: profile(session, kind).title, score, reason };
      })
      .sort((a, b) => b.score - a.score);
  }
  // 同一订单的物流说明独立于当前咨询场景，供发货流程和业务系统查询共用。
  const shippingByStatus = {
    待发货: '订单已进入拣货队列，预计今天 18 点前发出。',
    运输中: '包裹已发出，最新记录为杭州分拨中心已发车。',
    已签收: '物流显示该订单已签收。',
    待支付: '订单还未付款，付款后会安排发货。',
    退款中: '退货已入库，当前正在办理退款。',
  };

  function shippingSummary(status) {
    return shippingByStatus[status];
  }

  function profile(session, kind) {
    const { title, short } = lookup(kind);
    const home = kind === session.homeKind;
    const checks = {
      发票: '查询开票入口',
      库存: '核对规格与库存',
      保修: '核对保修范围',
      发货: '查询仓储进度',
      退款: '查询退款记录',
      换货: '核对库存与资格',
      投诉: '记录投诉诉求',
      改址: '核对订单状态',
    };
    const info = { kind, title, short, fact: '', check: checks[kind] };
    if (kind === '改址') {
      const allowed = ['待发货', '运输中'].includes(session.status);
      if (!allowed)
        return {
          ...info,
          unavailable: true,
          fact: '这笔订单当前为“' + session.status + '”，暂不支持直接改址，我可以帮您核对其他订单。',
        };
      return {
        ...info,
        short: session.status === '运输中' ? '物流拦截' : short,
        fact: home ? session.homeFact : '云栖路 88 号 A 座 6 楼',
      };
    }
    if (kind === '退款' && session.status !== '退款中')
      return {
        ...info,
        title: '退款申请',
        short: '退款申请',
        fact: '这笔订单没有在途退款，可以登记退款申请，由售后核实。',
      };
    if (kind === '换货' && !home)
      return { ...info, fact: '我可以为您登记同款换色需求，是否可换以售后核实结果为准。' };
    const facts = {
      发货: shippingSummary(session.status),
      发票: '打开订单详情，点击「申请开票」，填写抬头后提交即可。',
      库存: '曜石黑目前还有 16 件，库存以下单时为准。',
      保修: '这款耳机自签收日起享有 12 个月保修，请保留订单凭证。',
      投诉: '很抱歉给您带来不好的体验。我会记录本次会话并请专员跟进。',
    };
    return { ...info, fact: home ? session.homeFact : facts[kind] };
  }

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
  return {
    catalog,
    lookup,
    detect,
    rankIntents,
    profile,
    shippingSummary,
    sentiment,
    assess,
    needsAttention,
    priorityQueue,
  };
})();
if (typeof module !== 'undefined') module.exports = RelayScenes;
