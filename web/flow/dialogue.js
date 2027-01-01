// 本地演示的消息识别规则。只提取信息，不决定回复权限或执行工单操作。
const RelayDialogue = (() => {
  const question = /[?？]|什么|怎么|多久|何时|几天|多长时间|为什么|哪一|吗|不确定|不清楚/;
  const proofWords = /后[四4]|尾[号数]|末[四4]|最后[四4]|手机.{0,4}[四4]位/;

  function addressIn(text) {
    const part = text
      .split(/[，,。；;！!？?\n]/)
      .find((t) => /(路|街|巷|大道|弄|大厦|小区|镇|村|区).*(号|楼|幢|室|栋|单元|\d)/.test(t));
    if (!part) return '';
    const value = part
      .replace(/^.*(?:改到|更正为|改为|改成|换成|换到|寄到|送到|地址[是为：:]?)/, '')
      .replace(/\s*(?:收件人|电话|手机|尾号|后四位|末四位).*$/, '')
      .trim();
    return value.length >= 5 ? value : '';
  }

  // 地址里的门牌数字不能当成手机号尾号，除非客户明确说明数字的用途。
  function phoneSuffix(text, address) {
    return (
      text.match(
        /(?:尾号|末[四4]位|后[四4]位?|最后[四4]位?|手机号码?|电话)(?:是|为|改成|改为)?[：:\s]*(\d{4})(?!\d)/
      )?.[1] ||
      (!address && text.match(/(?:^|[，,。\s])(\d{4})(?=$|[，,。\s！!])/)?.[1]) ||
      ''
    );
  }

  function customer(text) {
    const address = addressIn(text);
    // 过滤对转人工的否定，防止“先不要转人工”同时误命中转接和办理异议。
    const request = text.replace(
      /(?:暂时|暂|先)?(?:不想|不需要|不必|不用|不要|无需|别|取消|不)(?:再)?(?:给我|帮我)?(?:转接?|找|联系|接入|换成|换)?(?:到|给|一下|一个|个)?(?:人工|真人)(?:客服|服务)?/g,
      ''
    );
    const code = phoneSuffix(text, address);
    const asks = question.test(text);
    return {
      address,
      code: asks && !address ? '' : code,
      wantsHuman:
        /(?:转接?|找|联系|接入|换成|换|要|请|让|给我)(?:到|给|一下|一个|个)?(?:人工|真人)|(?:^|[，,。！!？?])(?:人工|真人)(?:客服|服务)?(?:$|[，,。！!？?])/.test(
          request
        ),
      objection:
        /取消|不要改|不改了|先别|等等|等一下|不确认|不办了|收件人也改|电话也改|暂缓|先不要|先不提交/.test(
          request
        ) ||
        (!address && !code && /搞错了|不对|有误|不正确|地址错了|填错了/.test(text)),
      wrongOrder: /不是这|不是那|不是我的|别的订单|换一单|^不是[。！!，,]?$/.test(text),
      confirms:
        !asks &&
        !/不确认|不是|不对|不确定|不可以|没确认/.test(text) &&
        /^(嗯|是|对|没错|这笔|这单|确认|没问题|好|可以|就是|[Oo][Kk])|确认无误|就是这[笔单个]/.test(text),
      thanks: !asks && /谢谢|多谢|好的|明白|没了|再见|不需要|知道了|没有了/.test(text),
      urgent: /着急|急用|快点|尽快|催一下|快一些/.test(text),
      asks,
    };
  }

  function aside(session, text, facts) {
    if (facts.asks && /尾号|后四|手机号|后4|隐私/.test(text))
      return ['客户询问核验方式', '为保护您的订单信息，我们只核对收件人手机号后四位，不需要完整号码。'];
    if (facts.asks && /费用|收费|多少钱|加钱/.test(text))
      return ['客户询问费用', '我会先核实是否涉及额外费用，确认后再为您办理。'];
    if (facts.urgent || (facts.asks && /多久|何时|多长时间|什么时候|几天|快点/.test(text))) {
      const status = session.receipt
        ? '工单 ' + session.receipt + ' 已受理。'
        : session.verified
          ? '信息已核验。'
          : '我会尽快为您处理。';
      return [
        facts.urgent ? '客户希望加快处理' : '客户询问处理时效',
        status +
          (session.status === '运输中'
            ? '拦截进度取决于承运商，请留意短信。'
            : '具体时间以处理结果为准，有进展会通过短信通知您。'),
      ];
    }
    if (facts.asks && /进度|到哪|成功|处理好|提交了|办好/.test(text))
      return [
        '客户追问进度',
        session.receipt
          ? '工单 ' + session.receipt + ' 已受理，最终结果请留意短信。'
          : '目前还没有提交申请，我会继续为您跟进。',
      ];
  }

  function staff(session, text) {
    const request = /请|麻烦|提供|说下|发[我一给]|告诉|报[一下]|多少|确认|核对|是什么|核实|给我|[?？]/.test(
      text
    );
    const askProof =
      proofWords.test(text) &&
      (request || /^(尾号|后四位|末四位)$/.test(text)) &&
      !/已核验|收到[^，。！？,]{0,8}尾号|核验通过|不用|无需|不需要|核验成功|已确认/.test(text);
    const results = {
      发货: /发出|发货|寄出|出库|拣货/,
      发票: /开票|发票|抬头/,
      保修: /个月|一年|年保|12月/,
      库存: /有货|库存|件|现货|剩余/,
      换货: /换货|有库存|白色|可以换/,
      退款: /退款|到账|渠道|催办/,
      投诉: /登记|记录|受理|专员|跟进/,
    };
    const answered =
      text.includes(session.fact) ||
      (!question.test(text) &&
        results[session.kind]?.test(text) &&
        !/稍等|先查|查询一下|查一下|帮您查|还没查/.test(text));
    return {
      askProof,
      answered,
      recheck: /再次|再提供|重新|不匹配|未通过|有误|不一致|再确认/.test(text),
      hasOrder:
        /已.{0,4}(确认|核实|核对).{0,5}(订单|单号)|(订单|单号).{0,5}已.{0,3}(确认|核实|核对)/.test(text) &&
        !question.test(text) &&
        !/未确认|还没|尚未|无法/.test(text),
      order: /订单|这单|这笔|单号|这一单|您下的单/.test(text) && request,
      askAddress: /地址|寄到|发到|收货地点|送到/.test(text) && request,
      notified:
        !!session.receipt &&
        !/未提交|没提交|准备提交|还没|尚未|将提交|待提交|稍后提交/.test(text) &&
        (text.includes(session.receipt) ||
          /已.{0,6}(提交|受理|登记|申请|办理)|提交.{0,4}(了|成功)|受理了|工单.{0,4}(受理|提交|创建)|办好了/.test(
            text
          )),
      closing: /不客气|再见|祝您|感谢|没事|应该的/.test(text),
      holding: /稍等|稍候|请等|等一下|查一下|核实一下|正在核验|帮您查/.test(text),
    };
  }
  return { customer, staff, aside };
})();
if (typeof module !== 'undefined') module.exports = RelayDialogue;
