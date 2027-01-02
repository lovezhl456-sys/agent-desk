// 顺序与头像编号一致。演示历史仍通过流程引擎处理，不在此预设节点或风险等级。
const RelayDemo = (() => {
  const { isAddress, needsReview } = typeof module !== 'undefined' ? require('./rules.js') : RelayRules;
  const customers = [
    {
      name: '林晓晴',
      initial: '你好，刚下单的耳机地址填错了，还能改吗？',
      status: '待发货',
      homeFact: '云栖路 88 号 A 座 6 楼',
      code: '6824',
      approvalQuote: '麻烦改到云栖路 88 号 A 座 6 楼，收件人和手机号码都不变。',
    },
    {
      name: '陈子豪',
      initial: '退款已经三天了，怎么还没到账？再拖下去我就要投诉了！',
      status: '退款中',
      homeFact: '支付渠道仍在处理中，已超过预计时间。',
      code: '2739',
      history: 'review',
    },
    {
      name: '小鹿',
      initial: '明天急用，请问今天下单什么时候发货？',
      status: '待发货',
      homeFact: '订单已进入拣货队列，预计今天 18 点前发出。',
      code: '1862',
      approvalQuote: '明天用不上了，请帮我取消这笔订单，按原支付方式退款。',
    },
    {
      name: '沈若溪',
      initial: '想把黑色耳机换成白色，能帮我处理一下吗？',
      status: '已签收',
      homeFact: '白色款有库存，订单在换货期内。',
      code: '3960',
      history: 'direct',
    },
    {
      name: '周先生',
      initial: '有电子发票吗？',
      status: '已签收',
      homeFact: '支持开具电子发票。打开订单详情，点击「申请开票」，填写抬头后提交即可。',
      code: '3207',
      followUp: '开票一直失败，我会向12315反映。',
    },
    {
      name: '一颗橘子',
      initial: '这个颜色还有库存吗？',
      status: '待支付',
      homeFact: '曜石黑目前还有 16 件，库存以下单时为准。',
      code: '8394',
    },
    {
      name: '张宇航',
      initial: '想问一下保修期是多久',
      status: '已签收',
      homeFact: '这款耳机自签收日起享有 12 个月保修，请保留订单凭证。',
      code: '2148',
      followUp: '保修凭证提交了好几次都没通过，太让人生气了！请转人工。',
    },
    {
      name: '许安安',
      initial: '订单已经发货了，担心寄错，现在还能改收货地址吗？',
      status: '运输中',
      homeFact: '文一西路 128 号 2 幢 301 室',
      code: '5026',
      approvalQuote: '请帮我拦截，改寄到文一西路 128 号 2 幢 301 室，其他信息都不变。',
    },
  ];
  // 保留已有案例列表的四元组接口，供页面和 Node 用例枚举。
  const cases = customers.map(({ name, initial, status, homeFact }) => [name, initial, status, homeFact]);

  function example(session) {
    switch (session.phase) {
      case 'confirm':
        return isAddress(session) ? '对的，就是这单。想从家里改到公司。' : '是的，就是这笔订单。';
      case 'details':
        return '改到杭州市西湖区' + session.fact + '，收件人和电话都不变。';
      case 'review':
      case 'proof':
      case 'verify':
        return '确认无误，手机号后四位是 ' + customers[session.id].code + '。';
      case 'ack':
        return '明白了，谢谢你的帮助！';
      case 'done':
        return needsReview(session) ? '再帮我看下工单进度。' : '麻烦再说一下查询结果。';
      default:
        return '';
    }
  }
  return { customers, cases, example };
})();
if (typeof module !== 'undefined') module.exports = RelayDemo;
