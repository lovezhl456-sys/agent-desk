const workflowLayout = (() => {
  const flow = typeof module !== 'undefined' ? require('../../flow/engine.js') : RelayFlow;
  // 每条分支显示自己的执行记录，未选中的分支不会被标记完成。
  function layout(session) {
    const manual = flow.needsReview(session),
      addr = flow.isAddress(session);
    const answers = {
      发票: '指引申请开票',
      库存: '反馈可售数量',
      保修: '说明保修政策',
      发货: '反馈物流进度',
      改址: '说明改址限制',
    };
    const steps = [
      [
        'intent',
        manual ? 147 : 284,
        44,
        'MessageCircleMore',
        '识别' + session.kind + '意图',
        '确认客户咨询的业务和关联订单。',
      ],
      [
        'check',
        manual ? 421 : 284,
        manual ? 44 : 134,
        'GitBranch',
        addr ? '判断出库状态' : session.check,
        addr
          ? '查验订单是否已出库，收集客户提供的新地址。'
          : '根据已确认的订单查询' + session.kind + '记录。',
      ],
    ];
    const lines = [['intent', 'check', manual ? 'M257 44H311' : 'M284 73V105']];
    if (manual) {
      steps.push([
        'review',
        147,
        157,
        addr ? 'MapPin' : flow.scenes.lookup(session.kind).icon,
        addr ? '核对新地址' : '核对申请内容',
        '向客户核对申请内容，然后收集手机号后四位。',
      ]);
      if (addr) {
        steps.push(['intercept', 421, 157, 'Truck', '核对拦截地址', '订单已出库，核对新地址后再申请拦截。']);
        lines.push(
          ['check', 'review', 'M421 73V81Q421 91 411 91H157Q147 91 147 101V128'],
          ['check', 'intercept', 'M421 73V128'],
          ['intercept', 'proof', 'M421 186V198Q421 208 411 208H157Q147 208 147 218V230']
        );
      } else lines.push(['check', 'review', 'M421 73V90Q421 100 411 100H157Q147 100 147 110V128']);
      lines.push(
        ['review', 'proof', 'M147 186V230'],
        ['proof', 'verify', 'M257 259H311'],
        ['verify', 'submit', 'M421 288V335'],
        ['submit', 'follow', 'M311 364H257']
      );
      steps.push(
        [
          'proof',
          147,
          259,
          'MessageSquareText',
          '收集手机尾号',
          '等待客户提供手机号后四位，坐席说出的数字不作为客户凭证。',
        ],
        [
          'verify',
          421,
          259,
          'UserRoundCheck',
          '人工核验信息',
          '在工单中核验客户提供的尾号，并确认申请信息。',
        ],
        [
          'submit',
          421,
          364,
          'FileText',
          '提交' + flow.taskName(session) + '申请',
          '信息核验且人工确认后，生成唯一工单。' +
            (flow.canHandBack(session) ? '可由坐席提交，或交还 AI 办理。' : ''),
        ]
      );
    } else {
      steps.push([
        'answer',
        284,
        246,
        'MessageSquareText',
        answers[session.kind] || '反馈查询结果',
        '将查询结果回复给客户。此类咨询无需人工审核。',
      ]);
      lines.push(['check', 'answer', 'M284 163V217'], ['answer', 'follow', 'M284 275V328']);
    }
    steps.push([
      'follow',
      manual ? 147 : 284,
      manual ? 364 : 357,
      'MessagesSquare',
      manual ? '跟进处理结果' : '确认已解决',
      '跟进客户反馈，确认是否有其他问题。',
    ]);
    return { steps, lines };
  }

  return layout;
})();
if (typeof module !== 'undefined') module.exports = workflowLayout;
