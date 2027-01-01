// 只撰写坐席建议。保留当前节点的业务事实、应答对象和客户待确认事项。
const RelayGuidance=(()=>{
  function opening(s,{risk,mood}){
    if(risk==='高'){
      if(mood==='愤怒') return '这次体验让您很生气，真的很抱歉。';
      if(mood==='焦急') return '很抱歉耽误您的时间，我先说一下处理进度。';
      if(mood==='担忧') return '很抱歉让您一直担心，我来核实具体情况。';
      if(s.kind==='退款'&&s.status==='退款中') return '退款迟迟没到账，让您久等了，很抱歉。';
      if(s.kind==='投诉') return '很抱歉给您带来困扰。';
      return '很抱歉让您有这样的体验，我来跟进。';
    }
    if(risk==='中'){
      if(mood==='焦急') return s.kind==='发货'?'知道您急着用，我先帮您确认发货进度。':'理解您着急，我先帮您核实。';
      if(mood==='担忧') return s.kind==='改址'?'理解您担心寄错，我们先把地址核对清楚。':'理解您的顾虑，我来帮您核实。';
      if(mood==='不满') return '抱歉让您久等了。';
      if(s.kind==='退款') return '我来帮您核实退款进度。';
      if(s.kind==='改址'&&s.status==='运输中') return '包裹已在途中，能否拦截要等承运商确认。';
      return '我们先核对清楚，再继续办理。';
    }
    return mood==='友好'?'不客气。':mood==='满意'?'很高兴能帮到您。':'';
  }
  function suggest(s,base,assessment,task){
    const {risk,mood}=assessment;
    const high=risk==='高';
    const lead=opening(s,assessment);
    if(!lead) return base;
    if(s.requested) return lead+'我已暂停办理。您希望更正哪一项信息？';
    if(s.sideQuestion){
      if(s.kind==='退款'&&s.status==='退款中'&&!s.receipt&&/具体时间|还没有提交/.test(base)){
        const next=s.verified?'信息已核验，可以提交催办。':'核验后我可以帮您催办。';
        return lead+'退款仍在支付渠道处理中，目前还不能确定到账时间。'+next;
      }
      return lead+base.replace(/^我会尽快为您处理。/,'');
    }
    if(s.holding) return (high?'抱歉让您久等了。':lead)+base.replace(/^感谢您的耐心等待。/,'');
    if(s.phase==='closing'||s.phase==='done'){
      if(high) return '感谢您说明情况。'+(s.receipt?'您可以凭刚才的工单号查询后续进度。':'如需补充情况，您可以继续在这里联系我。');
      return mood==='满意'?'很高兴问题已经解决，祝您生活愉快！':base;
    }
    if(risk==='低') return lead+base.replace(/^您好，|^收到，/,'');
    switch(s.phase){
      case 'intro': {
        const topic={改址:'收货地址',退款:'退款',发货:'发货时间',换货:'换货',发票:'开票',库存:'商品库存',保修:'保修',投诉:'投诉'};
        const context=lead.includes(s.kind)?'':'关于'+topic[s.kind]+'，';
        return lead+context+'请问您说的是下面这笔订单吗？';
      }
      case 'confirm': return lead+'为免查错，麻烦您确认一下这笔订单。';
      case 'check':
        if(s.kind==='投诉') return lead+'我会记录本次会话，请专员跟进。';
        if(s.kind==='改址'&&!s.unavailable&&s.status==='运输中')
          return lead+'请发一下新地址，并确认收件人和电话是否有变化。我可以帮您申请拦截。';
        return lead+base;
      case 'details': return lead+'麻烦发一下完整的新地址，并确认收件人和电话是否需要修改。';
      case 'review': {
        let item='请确认您希望'+(s.kind==='投诉'?'登记本次投诉':s.kind==='换货'?'换为同款白色':'申请退款')+'。';
        if(s.kind==='改址') item='请确认新地址是'+s.address+'，收件人和电话不变。';
        if(s.kind==='退款'&&s.status==='退款中') item='款项仍在支付渠道处理中，我可以帮您催办。';
        return lead+item+'麻烦提供收件人手机号后四位，用于核验这笔订单。';
      }
      case 'proof': return (high?'核验后我会继续跟进。':'为保护您的订单信息，')+'只需提供收件人手机号后四位，不必发送完整号码。';
      case 'verify':
        if(s.verified) return high?'核验已通过。我会再核对申请内容，避免您重复办理。':'尾号核验通过，我接着核对申请内容。';
        return '已收到尾号 '+s.provided+'，我正在核对。'+(high?'您不用再提供号码了。':'核对完成后会告知您下一步。');
      case 'ready': return '信息已核验。我会提交'+(s.kind==='投诉'?'投诉记录':task+'申请')+'，受理后把工单号发给您。';
      case 'notify':
        if(s.receipt) return base+(high?'如需追踪进度，提供这个工单号即可。':'');
        return lead+base;
      case 'ack': return high?'刚才的处理是否解决了您的问题？我可以继续跟进。':base;
      default: return base;
    }
  }
  return {suggest};
})();
if(typeof module!=='undefined') module.exports=RelayGuidance;
