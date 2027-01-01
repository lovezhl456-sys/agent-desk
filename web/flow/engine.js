// 每个会话有自己的接待方、业务阶段和消息。演示时钟只负责触发下一条允许的事件。
const RelayFlow = (() => {
  const cases = [
    ['林晓晴','改址','你好，刚下单的耳机地址填错了，还能改吗？','修改收货地址','待发货','云栖路 88 号 A 座 6 楼'],
    ['陈子豪','退款','退款已经三天了，怎么还没到账？','退款进度催办','退款中','支付渠道仍在处理中，已超过预计时间。'],
    ['小鹿','发货','请问今天下单什么时候发货？','发货时间查询','待发货','订单已进入拣货队列，预计今天 18 点前发出。'],
    ['沈若溪','换货','想把黑色耳机换成白色，能帮我处理一下吗？','申请换货','已签收','白色款有库存，订单在换货期内。'],
    ['周先生','发票','有电子发票吗？','发票指引','已签收','支持开具电子发票。打开订单详情，点击「申请开票」，填写抬头后提交即可。'],
    ['一颗橘子','库存','这个颜色还有库存吗？','库存查询','待支付','曜石黑目前还有 16 件，库存以下单时为准。'],
    ['张宇航','保修','想问一下保修期是多久','保修查询','已签收','这款耳机自签收日起享有 12 个月保修，请保留订单凭证。'],
    ['许安安','改址','订单已经发货了，现在还能改收货地址吗？','修改收货地址','运输中','文一西路 128 号 2 幢 301 室'],
  ];
  const codes=['6824','2739','1862','3960','3207','8394','2148','5026'];
  const makeTime = () => new Date().toTimeString().slice(0,5);
  const isAddress = s => s.kind==='改址';
  const needsReview = s => ['改址','退款','换货'].includes(s.kind);
  const isShipped = s => s.status==='运输中';
  const taskName = s => isShipped(s)?'物流拦截':s.kind;
  const taskText = s => isAddress(s)?s.address:s.kind==='换货'?'同款换为白色':'核查退款到账进度';
  const proofExample = s => '确认无误，手机号后四位是 '+codes[s.id]+'。';
  function create(id, seeded=false){
    const [name,kind,initial,title,status,fact]=cases[id];
    const s={id,name,kind,title,status,fact,order:String(202612310086+id),session:'CS-'+(10982+id),
      phase:'intro',owner:'ai',messages:[],trail:[],draft:'',customerDraft:'',note:'',address:'',
      provided:'',pin:'',verified:false,confirmed:false,receipt:'',requested:false,reason:'',
      started:Date.now(),paused:false,manualResponse:false,sideQuestion:'',unread:0};
    add(s,'customer',initial);
    if(seeded && [1,3].includes(id)){
      while(s.phase!=='review') advance(s);
      if(id===3) take(s);
      else s.unread=1;
    }
    return s;
  }
  function add(s,role,text,card=false){
    s.messages.push({role,text,card,time:makeTime()});
  }
  function stage(s){
    if(s.phase==='done'&&s.sideQuestion) return 'follow';
    if(['intro','confirm'].includes(s.phase)) return 'intent';
    if(['check','details'].includes(s.phase)) return 'check';
    if(['review','proof','verify'].includes(s.phase)) return isShipped(s)?'intercept':'review';
    if(s.phase==='ready') return 'submit';
    if(s.phase==='notify'&&!needsReview(s)) return 'answer';
    if(s.phase==='done') return 'done';
    return 'follow';
  }
  function move(s,phase){
    const prev=stage(s);
    s.phase=phase;
    const next=stage(s);
    if(prev===next) return;
    // 更正地址或撤回确认后，已失效的后续步骤回到未执行状态。
    if(s.trail.includes(next)) s.trail.splice(s.trail.indexOf(next));
    else if(!s.trail.includes(prev)) s.trail.push(prev);
  }
  function wait(s,reason){
    if(s.owner==='human') return;
    s.owner='waiting';
    s.reason=reason;
  }
  function take(s){
    if(s.owner==='human') return;
    s.owner='human';
    s.reason='';
    add(s,'event','苏宁已接管会话 · AI 已暂停回复');
  }
  function handBack(s){
    if(s.owner!=='human') return;
    s.owner='ai';
    s.reason='';
    s.paused=false;
    add(s,'event','已交还 AI · '+description(s).label);
    if(s.requested) wait(s,'客户提出异议，请人工澄清后再继续');
    else if(s.phase==='verify') wait(s,'请先完成人工核验与确认，进度已保留');
  }
  const orderAsk='您好，我帮您查一下。请问是下面这笔订单吗？';
  function checkText(s){
    if(!isAddress(s)) return s.fact;
    const result=isShipped(s)?'包裹已经出库，需要联系承运商尝试拦截。':'这笔订单还没出库，可以申请修改。';
    return result+'请发一下新的收货地址，收件人和手机号需要一起改吗？';
  }
  function proofAsk(s){
    const lead=isAddress(s)?'收到，新地址是'+s.address+'，收件人和电话保持不变。':'本次需要办理'+taskText(s)+'。';
    return lead+'麻烦您确认一下，并提供收件人手机号后四位，方便我为您核验。';
  }
  function outcome(s){
    if(!needsReview(s)) return s.fact;
    const tail=isShipped(s)?'能否拦截成功以承运商反馈为准，请留意短信。':'处理结果会通过短信通知您。';
    return '已为您提交'+taskName(s)+'申请，工单号 '+s.receipt+'。'+tail;
  }
  function description(s){
    const manual=needsReview(s), addr=isAddress(s);
    const label={
      intro:'识别'+s.kind+'意图',confirm:'等待订单确认',check:addr?'判断出库状态':'查询业务系统',
      details:'等待新地址',review:'待人工核验',proof:'等待客户核对',verify:'核验客户信息',
      ready:'提交'+taskName(s)+'申请',notify:manual?'反馈工单进度':'答复客户',ack:'等待客户回复',
      closing:'结束本次服务',done:'本次流程已完成'
    }[s.phase];
    const instruction={
      intro:'根据客户的消息识别业务，发送关联订单，请客户确认。',confirm:'已发出订单卡片。客户确认后，将查询该订单的'+(addr?'出库状态。':'业务记录。'),
      check:addr?'查验出库记录。未出库可申请改址，已出库需联系承运商拦截。':'核对订单状态和'+s.kind+'记录，判断是否需要人工介入。',
      details:(isShipped(s)?'包裹已出库。':'订单尚未出库。')+'等待客户提供新地址。收到后将同步到工单，交由人工核验。',
      review:(addr?(isShipped(s)?'已出库，需拦截。':'订单尚未出库。'):s.fact)+'请发送建议话术，核对手机号后四位，再到「工单 SOP」核验并提交。',
      proof:'等待客户确认申请内容并提供手机号后四位。可切换到「模拟客户」发送示例回复。',
      verify:s.verified?'手机号已核验。请在工单中确认申请内容。':'已收到客户回复。请在「工单 SOP」中核验手机号后四位并确认申请内容。',
      ready:'信息已核验，可在工单中提交申请，也可交还 AI 提交。请勿重复办理。',
      notify:manual?'已提交工单 '+s.receipt+'。请将受理情况告知客户。':'已查到业务结果，请告知客户。',
      ack:'已向客户反馈。等待客户确认是否还有其他问题。',closing:'客户已确认，发送结束语后完成本次服务。',
      done:manual?'已反馈工单 '+s.receipt+' 的受理情况，后续可在系统查询中查看记录。':'客户已收到答复，未产生工单。可模拟客户追问，或重新演示。'
    }[s.phase];
    const script={
      intro:orderAsk,confirm:'麻烦确认一下是这笔订单吗？',check:checkText(s),details:'请提供新的收货地址，收件人和联系电话保持不变吗？',
      review:proofAsk(s),proof:'麻烦您确认信息，并提供收件人手机号后四位。',
      verify:s.verified?'信息核验通过，请稍等，我会为您提交申请。':'收到，我先为您核验信息，请稍等。',
      ready:'信息已经核验通过，正在为您提交申请。',notify:outcome(s),ack:'请问还有其他需要帮助的地方吗？',
      closing:'不客气，很高兴为您服务，祝您生活愉快！',done:'您还有其他问题吗？我可以继续帮您查询。'
    }[s.phase];
    if(s.requested) return {label:'等待客户澄清',instruction:'客户对申请有异议。请先核实需求，切换到「模拟客户」可以补充更正信息。',script:'已暂停办理，请您确认一下需要更正的信息。'};
    if(s.sideQuestion) return {label:'回复客户追问',instruction:'回复后继续原有流程，已处理的步骤会保留。',script:s.sideQuestion};
    return {label,instruction,script};
  }
  function example(s){
    switch(s.phase){
      case 'confirm':return isAddress(s)?'对的，就是这单。想从家里改到公司。':'是的，就是这笔订单。';
      case 'details':return '改到杭州市西湖区'+s.fact+'，收件人和电话都不变。';
      case 'review':case 'proof':case 'verify':return proofExample(s);
      case 'ack':return '明白了，谢谢你的帮助！';
      case 'done':return needsReview(s)?'再帮我看下工单进度。':'麻烦再说一下查询结果。';
      default:return '';
    }
  }
  function invalidate(s){
    s.pin=s.provided='';
    s.confirmed=s.verified=false;
  }
  function enterReview(s){
    move(s,'review');
    wait(s,taskName(s)+'需人工核验，AI 已暂停回复');
  }
  function customer(s,text){
    text=text.trim();
    if(!text) return;
    add(s,'customer',text);
    s.requested=false;
    s.manualResponse=false;
    s.sideQuestion='';
    if(/转人工|人工客服|找人工|真人客服|^人工$/.test(text)){
      wait(s,'客户要求人工服务，AI 已暂停回复');
      return;
    }
    if(s.phase==='ack' || s.phase==='closing' || s.phase==='done'){
      if(/谢谢|多谢|好的|明白|没了|再见|不需要/.test(text)&&!/[?？]|怎么|多久|进度/.test(text)){
        if(s.phase!=='done') move(s,'closing');
      }else s.sideQuestion=outcome(s);
      return;
    }
    if(!s.receipt && /取消|不要改|不改了|先别|等等|等一下|搞错了|不对|有误|不确认|不正确|不办了|地址错了|收件人也改|电话也改/.test(text)){
      invalidate(s);
      if(needsReview(s)&&['verify','proof','ready'].includes(s.phase)) move(s,'review');
      s.requested=true;
      wait(s,'客户对当前申请有异议，请人工确认');
      return;
    }
    if(s.phase==='confirm'){
      if(/不是|不对|别的|换一/.test(text)){
        s.requested=true;
        wait(s,'订单不匹配，请人工核实');
      }else if(!/[?？]|什么|怎么|哪|吗|么|不确定|不清楚/.test(text)&&/^(嗯|是|对|没错|这笔|这单|确认|没问题|好|可以|就是|[Oo][Kk])/.test(text)){
        move(s,'check');
      }else{
        s.sideQuestion='请先确认订单号 '+s.order+'，我们再继续办理。';
        s.manualResponse=true;
      }
      return;
    }
    if(isAddress(s)&&['check','details','review','proof','verify','ready'].includes(s.phase)){
      const address=text.match(/(?:改到|改为|改成|新地址(?:是|为)?[：:]?\s*)?([^，,。；;\n]{2,}(?:路|街|区|巷|小区|大厦|大道|弄|镇|村)[^，,。；;\n]{1,})/);
      if(address){
        const next=address[1].replace(/^(?:请|麻烦|帮我|地址|新地址|是|为|改到|改为|改成|换到|[：: ])+/,'').trim();
        if(next!==s.address){invalidate(s);s.address=next;enterReview(s);return}
      }
      if(s.phase==='details'){
        s.sideQuestion='请提供完整的新地址，例如城市、街道和门牌号。';
        s.manualResponse=true;
        return;
      }
    }
    if(['review','proof','verify','ready'].includes(s.phase)){
      const code=text.match(/(?:^|\D)(\d{4})(?!\d)/)?.[1];
      if(code){
        invalidate(s);
        s.provided=code;
        move(s,'verify');
        wait(s,'客户已回复，请人工核验信息');
      }else if(s.phase==='proof'||s.phase==='review'){
        s.sideQuestion='为确保申请准确，还需要您提供收件人手机号后四位。';
      }
      return;
    }
  }
  function reply(s,text){
    text=text.trim();
    if(!text||s.owner==='waiting') return;
    const card=s.phase==='intro'&&!s.sideQuestion&&/订单|这单|这笔|单号/.test(text);
    add(s,s.owner,text,card);
    if(s.requested) return;
    if(s.sideQuestion){s.sideQuestion='';return}
    if(card) move(s,'confirm');
    else if(s.phase==='confirm' && /确认|订单|这笔/.test(text)) s.requested=false;
    else if(s.phase==='check'&&isAddress(s)&&/地址|改到|收货/.test(text)) move(s,'details');
    else if(s.phase==='check'&&!isAddress(s)&&text.includes(s.fact)){
      if(needsReview(s)) enterReview(s);
      else move(s,'ack');
    }
    else if(['review','proof','verify'].includes(s.phase)&&/后四|后4|尾号|末四|尾数|手机号/.test(text)){
      if(s.phase==='verify') invalidate(s);
      s.requested=false;
      move(s,'proof');
    }
    else if(s.phase==='notify' && (text.includes(s.receipt||s.fact)||/提交|受理|工单|已经帮您|查询结果/.test(text))) move(s,'ack');
    else if(s.phase==='closing' && /不客气|再见|祝您|感谢|没事|应该的/.test(text)) move(s,'done');
  }
  function verify(s){
    if(s.owner!=='human'||s.phase!=='verify'||!s.provided) return '请先接管并向客户索取手机号后四位';
    if(!s.pin||s.pin!==s.provided||s.pin!==codes[s.id]) return '尾号不匹配，请再次向客户确认';
    s.verified=true;
    return '';
  }
  function confirm(s,checked){
    if(s.owner!=='human'||!s.verified||!['verify','ready'].includes(s.phase)) return;
    s.confirmed=checked;
    move(s,checked?'ready':'verify');
  }
  function submit(s){
    if(s.phase!=='ready'||s.owner==='waiting'||!s.confirmed||!s.verified||s.receipt) return false;
    s.receipt='GD-'+s.order.slice(-6);
    s.submittedAt=makeTime();
    add(s,'event',(s.owner==='ai'?'AI':'苏宁')+' 已提交'+taskName(s)+'申请 · '+s.receipt);
    move(s,'notify');
    return true;
  }
  // 接管时只允许已有提问对应的模拟客户作答。所有 AI 输出均在执行时重新检查。
  function pending(s){
    if(s.owner==='waiting'||s.requested) return '';
    if(s.manualResponse&&!s.sideQuestion) return '';
    if(!s.sideQuestion&&['confirm','details','proof','ack'].includes(s.phase)) return 'customer';
    if(s.owner!=='ai') return '';
    if(s.sideQuestion||s.phase!=='done') return 'ai';
    return '';
  }
  function advance(s){
    const actor=pending(s);
    if(!actor) return;
    if(actor==='customer') return customer(s,example(s));
    if(!s.sideQuestion){
      if(s.phase==='check'&&!isAddress(s)){
        if(!needsReview(s)) return move(s,'notify');
        add(s,'ai',s.fact+'我请人工同事为您办理。');
        return enterReview(s);
      }
      if(s.phase==='verify') return wait(s,'还需人工核验，已为您保留客户回复');
      if(s.phase==='ready') return submit(s);
    }
    reply(s,description(s).script);
  }
  return {cases,create,stage,take,handBack,advance,pending,example,customer,reply,description,
    needsReview,isShipped,isAddress,taskName,taskText,verify,confirm,submit,makeTime};
})();
if(typeof module!=='undefined') module.exports=RelayFlow;
