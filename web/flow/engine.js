// 每个会话有自己的接待方、业务阶段和消息。演示时钟只负责触发下一条允许的事件。
const RelayFlow = (() => {
  const dialogue=typeof module!=='undefined'?require('./dialogue.js'):RelayDialogue;
  const scenes=typeof module!=='undefined'?require('./scenes.js'):RelayScenes;
  const guidance=typeof module!=='undefined'?require('./guidance.js'):RelayGuidance;
  const outbox=typeof module!=='undefined'?require('./outbox.js'):RelayOutbox;
  const cases = [
    ['林晓晴','你好，刚下单的耳机地址填错了，还能改吗？','待发货','云栖路 88 号 A 座 6 楼'],
    ['陈子豪','退款已经三天了，怎么还没到账？再拖下去我就要投诉了！','退款中','支付渠道仍在处理中，已超过预计时间。'],
    ['小鹿','明天急用，请问今天下单什么时候发货？','待发货','订单已进入拣货队列，预计今天 18 点前发出。'],
    ['沈若溪','想把黑色耳机换成白色，能帮我处理一下吗？','已签收','白色款有库存，订单在换货期内。'],
    ['周先生','有电子发票吗？','已签收','支持开具电子发票。打开订单详情，点击「申请开票」，填写抬头后提交即可。'],
    ['一颗橘子','这个颜色还有库存吗？','待支付','曜石黑目前还有 16 件，库存以下单时为准。'],
    ['张宇航','想问一下保修期是多久','已签收','这款耳机自签收日起享有 12 个月保修，请保留订单凭证。'],
    ['许安安','订单已经发货了，担心寄错，现在还能改收货地址吗？','运输中','文一西路 128 号 2 幢 301 室'],
  ];
  const codes=['6824','2739','1862','3960','3207','8394','2148','5026'];
  const makeTime = () => new Date().toTimeString().slice(0,5);
  const isAddress = s => s.kind==='改址'&&!s.unavailable;
  const needsReview = s => isAddress(s)||['退款','换货','投诉'].includes(s.kind);
  const isShipped = s => isAddress(s)&&s.status==='运输中';
  const taskName = s => isShipped(s)?'物流拦截':s.kind==='退款'&&s.status==='退款中'?'退款催办':s.kind;
  const taskText = s => isAddress(s)?s.address:({换货:'同款换为白色',退款:s.status==='退款中'?'核查退款到账进度':'申请订单退款',投诉:'登记本次投诉并由专员联系客户'})[s.kind];
  const proofExample = s => '确认无误，手机号后四位是 '+codes[s.id]+'。';
  function newFlow(s,kind){
    return {unavailable:false,...scenes.profile(s,kind),phase:'intro',trail:[],draft:'',note:'',address:'',earlyAddress:'',
      provided:'',pin:'',verified:false,confirmed:false,receipt:'',submittedAt:'',requested:false,
      insight:'客户咨询'+scenes.lookup(kind).title,holding:false,manualResponse:false,sideQuestion:''};
  }
  // 接待来源属于会话，切换场景、核验工单或改变风险等级都不能授予接管或交还权限。
  const canTake=s=>s.mode==='ai';
  function handBackBlock(s){
    if(s.requested) return '请先澄清客户异议';
    if(s.phase==='verify'&&!s.sideQuestion) return '请先完成人工核验并确认申请';
    return '';
  }
  const canHandBack=s=>s.mode==='taken'&&!handBackBlock(s);
  const canChooseScene=s=>s.mode==='taken';
  function create(id, seeded=false, {direct=seeded&&id===3}={}){
    const [name,initial,status,homeFact]=cases[id];
    const homeKind=scenes.detect(initial);
    if(!homeKind) throw new Error('演示首句没有明确的业务诉求 · '+name);
    const s={id,name,status,homeKind,homeFact,order:String(202612310086+id),session:'CS-'+(10982+id),
      mode:direct?'direct':'ai',detected:homeKind,handoffReason:'',
      get owner(){return this.mode==='ai'?'ai':'human'},
      messages:[],outgoing:null,customerDraft:'',started:Date.now(),paused:false,unread:0,
      suspended:new Map(),tickets:[],riskReviewed:false,sentiment:scenes.sentiment(initial)};
    Object.assign(s,newFlow(s,homeKind));
    add(s,'customer',initial);
    if(seeded&&id===3&&direct){
      // 这条换货会话从第一句起由坐席接待，AI 只分析对话。
      reply(s,description(s).script);
      advance(s);
      reply(s,description(s).script);
    }
    if(seeded&&id===1&&!direct){
      while(pending(s)){
        advance(s);
        if(s.outgoing) approve(s,s.outgoing);
      }
      s.unread=1;
    }
    // 追加的历史消息也走正常的场景识别、风险判断与转人工流程。
    if(seeded&&id===4) customer(s,'开票一直失败，我会向12315反映。');
    if(seeded&&id===6) customer(s,'保修凭证提交了好几次都没通过，太让人生气了！请转人工。');
    return s;
  }
  function add(s,role,text,card=false){
    const msg={role,text,card,time:makeTime()};
    s.messages.push(msg);
    return msg;
  }
  function routeCustomer(s,text,data){
    const kind=scenes.detect(text);
    // 订单确认、尾号等补充信息延续坐席选择。只有新的明确意图更新 AI 推荐。
    if(!kind) return false;
    s.detected=kind;
    if(kind===s.kind) return false;
    if((data.objection||data.wrongOrder)&&!s.receipt){
      invalidate(s);
      if(['verify','proof','ready'].includes(s.phase)) move(s,'review');
      s.requested=true;
    }
    return enterScene(s,kind,false);
  }
  function chooseScene(s,kind){
    if(!canChooseScene(s)||kind===s.kind||!scenes.lookup(kind)) return false;
    return enterScene(s,kind,true);
  }
  // 两种切换共用进度。消息、推荐意图、情绪和接待权属于会话，不随场景恢复。
  function enterScene(s,kind,manual){
    const next=newFlow(s,kind);
    const saved=Object.fromEntries(Object.keys(next).map(key=>[key,s[key]]));
    s.suspended.set(s.kind,saved);
    const restore=s.suspended.get(kind);
    const knownOrder=s.trail.includes('intent')&&!s.requested;
    Object.assign(s,restore||next);
    s.suspended.delete(kind);
    if(!restore&&knownOrder) move(s,'check');
    if(kind==='投诉'&&!restore) s.riskReviewed=false;
    if(manual){
      s.handoffReason='';
      s.insight=(restore?'已恢复':'已切换至')+s.short;
    }else{
      s.insight=restore?'AI 已恢复'+s.short+'进度':'AI 识别到'+s.short+'需求';
      add(s,'event',(restore?'AI 恢复流程 · ':'AI 识别到新诉求 · ')+s.title);
    }
    return true;
  }
  function stage(s){
    if(s.phase==='done'&&s.sideQuestion) return 'follow';
    if(['intro','confirm'].includes(s.phase)) return 'intent';
    if(['check','details'].includes(s.phase)) return 'check';
    if(s.phase==='review') return isShipped(s)?'intercept':'review';
    if(['proof','verify'].includes(s.phase)) return s.phase;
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
  // 手动接管和规则转人工共用一次发言权变更。先废弃待发稿，再开放坐席回复。
  function assignToAgent(s,reason){
    if(!canTake(s)) return false;
    s.outgoing=null;
    s.mode='taken';
    s.handoffReason=reason;
    add(s,'event',reason?'已自动转人工 · '+reason+' · 苏宁接待':'苏宁已接管会话 · AI 持续分析，不自动回复');
    return true;
  }
  function take(s){
    return assignToAgent(s,'');
  }
  function handBack(s){
    if(!canHandBack(s)) return false;
    s.mode='ai';
    s.handoffReason='';
    s.paused=false;
    s.riskReviewed=scenes.assess(s).risk==='高';
    add(s,'event','已交还 AI · '+description(s).label);
    return true;
  }
  const orderAsk=s=>s.kind==='投诉'?'很抱歉给您带来困扰。请问您要反馈的是下面这笔订单吗？':'您好，我来帮您处理'+s.kind+'问题。请问是下面这笔订单吗？';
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
    const d=baseDescription(s);
    if(s.sentiment) d.script=guidance.suggest(s,d.script,scenes.assess(s),taskName(s));
    if(s.earlyAddress&&s.phase==='intro'&&!s.sideQuestion&&!s.requested)
      d.script='新地址是'+s.earlyAddress+'。'+d.script.replace(/^您好，/,'');
    return d;
  }
  function baseDescription(s){
    const manual=needsReview(s), addr=isAddress(s);
    const label={
      intro:'识别'+s.kind+'意图',confirm:'等待订单确认',check:addr?'判断出库状态':s.check,
      details:'等待新地址',review:'确认申请内容',proof:'等待客户提供尾号',verify:s.verified?'待人工确认':'核验客户信息',
      ready:'提交'+taskName(s)+'申请',notify:manual?'反馈工单进度':'答复客户',ack:'等待客户回复',
      closing:'结束本次服务',done:'本次流程已完成'
    }[s.phase];
    const instruction={
      intro:'根据客户的消息识别业务，发送关联订单，请客户确认。',confirm:'已发出订单卡片。客户确认后，将查询该订单的'+(addr?'出库状态。':'业务记录。'),
      check:addr?'查验出库记录。未出库可申请改址，已出库需联系承运商拦截。':s.kind==='投诉'?'先回应客户的不满，再记录本次投诉并申请专员跟进。':s.check+'，'+(manual?'确认办理内容后转人工核验。':'向客户说明查询结果。'),
      details:(isShipped(s)?'包裹已出库。':'订单尚未出库。')+'等待客户提供新地址。收到后将同步到工单，交由人工核验。',
      review:(addr?(isShipped(s)?'已出库，需拦截。':'订单尚未出库。'):s.fact)+'请向客户确认手机号后四位，再到「工单 SOP」核验并提交。',
      proof:'已询问手机号后四位。等待客户回复，收到后同步到工单。',
      verify:s.verified?'手机号已核验。请在工单中确认申请内容。':'客户提供了尾号 '+s.provided+'。请在「工单 SOP」中核验并确认申请内容。',
      ready:s.owner==='ai'?'信息已核验，AI 将提交申请。':canHandBack(s)?'信息已核验，可在工单中提交申请，也可交还 AI 提交。':'信息已核验，请在工单中提交申请。',
      notify:manual?'已提交工单 '+s.receipt+'。请将受理情况告知客户。':'已查到业务结果，请告知客户。',
      ack:'已向客户反馈。等待客户确认是否还有其他问题。',closing:'客户已确认，发送结束语后完成本次服务。',
      done:manual?'已反馈工单 '+s.receipt+' 的受理情况，后续可在系统查询中查看记录。':'客户已收到答复，未产生工单。可模拟客户追问，或重新演示。'
    }[s.phase];
    const script={
      intro:orderAsk(s),confirm:'麻烦确认一下是这笔订单吗？',check:checkText(s),details:'请提供新的收货地址，收件人和联系电话保持不变吗？',
      review:proofAsk(s),proof:'只需提供收件人手机号后四位，不必发送完整号码。',
      verify:s.verified?'信息核验通过，请稍等，我会为您提交申请。':'收到尾号 '+s.provided+'，我先为您核验信息，请稍等。',
      ready:'信息已经核验通过，正在为您提交申请。',notify:outcome(s),ack:'请问还有其他需要帮助的地方吗？',
      closing:'不客气，很高兴为您服务，祝您生活愉快！',done:'您还有其他问题吗？我可以继续帮您查询。'
    }[s.phase];
    if(s.requested) return {label:'等待客户澄清',instruction:'客户对申请有异议。请先核实需求，切换到「模拟客户」可以补充更正信息。',script:'已暂停办理，请您确认一下需要更正的信息。'};
    if(s.sideQuestion) return {label:'回复客户追问',instruction:'先回应客户的问题，再继续「'+label+'」。',script:s.sideQuestion};
    if(s.holding&&s.phase!=='done'){
      const next=s.phase==='verify'&&!s.verified?'核对完成后，我会马上告诉您结果。':script;
      return {label,instruction,script:'感谢您的耐心等待。'+next};
    }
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
    assignToAgent(s,taskName(s)+'需人工核验');
  }
  // 消息到达即分析，与定时调度和接待权无关。记录依据只供坐席查看。
  function customer(s,text){
    text=text.trim();
    if(!text) return;
    // 收到新消息先作废待发稿，即使本轮仍是同一场景或生成相同的文案。
    s.outgoing=null;
    const signal=scenes.sentiment(text,s.sentiment);
    if(signal!==s.sentiment&&(signal.risk!=='高'||signal.text===text)) s.riskReviewed=false;
    s.sentiment=signal;
    const data=dialogue.customer(text);
    const changed=routeCustomer(s,text,data);
    // 订单卡片还没发出时，暂存客户补充的地址，等确认订单后再带入人工核验。
    if(isAddress(s)&&['intro','confirm'].includes(s.phase)){
      if(data.objection||data.wrongOrder) s.earlyAddress='';
      else if(data.address) s.earlyAddress=data.address;
    }
    add(s,'customer',text);
    s.holding=false;
    // 风险等级仅用于排序与提示。转人工由客户的明确要求、办理异议和核验节点决定。
    if(data.wantsHuman) assignToAgent(s,'客户明确要求人工服务');
    if(changed){
      if(data.wrongOrder||data.objection||s.requested) assignToAgent(s,'客户对办理内容有异议');
      else if(['review','verify','ready'].includes(s.phase)) assignToAgent(s,'恢复的申请需要人工确认');
      // 回到原场景时，先处理客户同时提供的新地址，旧核验不得用于修改后的申请。
      if(isAddress(s)&&data.address&&!s.receipt&&!['intro','confirm'].includes(s.phase)){
        s.insight=observeCustomer(s,text,data);
      }
      if(s.phase==='done') s.sideQuestion=outcome(s);
      return;
    }
    s.insight=observeCustomer(s,text,data);
  }
  function observeCustomer(s,text,data){
    s.sideQuestion='';
    if(!s.receipt && (data.objection||data.wrongOrder)){
      invalidate(s);
      if(['verify','proof','ready'].includes(s.phase)) move(s,'review');
      s.requested=true;
      assignToAgent(s,data.wrongOrder?'客户否认关联订单':'客户对办理内容有异议');
      return data.wrongOrder?'客户否认关联订单':'客户提出异议，已暂停办理';
    }
    const addr=isAddress(s)&&!s.receipt&&(data.address||(s.phase==='confirm'&&data.confirms&&s.earlyAddress));
    if(s.requested&&!data.confirms&&!addr&&!data.code) return '仍需客户澄清申请内容';
    s.requested=false;
    s.manualResponse=false;
    if(['ack','closing','done'].includes(s.phase)){
      if(data.thanks){
        if(s.phase!=='done') move(s,'closing');
        return '客户已确认，无其他问题';
      }
      const follow=needsReview(s)&&dialogue.aside(s,text,data);
      s.sideQuestion=follow?follow[1]:outcome(s);
      return follow?follow[0]:'客户追问处理结果';
    }
    // 一条消息可同时确认订单、给出新地址和尾号。只用客户的消息录入核验信息。
    let confirmed=false;
    if(s.phase==='confirm'&&data.confirms){
      move(s,'check');
      confirmed=true;
    }
    let changed=false;
    if(addr&&['check','details','review','proof','verify','ready'].includes(s.phase)){
      if(addr!==s.address){
        changed=!!s.address;
        invalidate(s);
        s.address=addr;
        s.earlyAddress='';
        enterReview(s);
      }
    }
    if(data.code&&['review','proof','verify','ready'].includes(s.phase)){
      if(s.provided!==data.code){
        invalidate(s);
        s.provided=data.code;
        if(s.phase==='review') move(s,'proof');
        move(s,'verify');
        assignToAgent(s,'已收到手机号尾号，需人工核验');
      }
      return (addr?'客户提供地址和尾号 ':'客户提供尾号 ')+data.code;
    }
    if(addr&&s.address===addr) return changed?'客户更正地址，需重新核验':'客户提供了新收货地址';
    const follow=needsReview(s)&&dialogue.aside(s,text,data);
    if(follow){
      s.sideQuestion=follow[1];
      return follow[0];
    }
    if(data.wantsHuman) return '客户要求人工服务';
    if(confirmed) return '客户确认订单，已查到'+s.status+'状态';
    if(s.phase==='confirm'){
      s.sideQuestion='请先确认订单号 '+s.order+'，我们再继续办理。';
      s.manualResponse=true;
      return '客户尚未确认订单';
    }
    if(s.phase==='details'){
      s.sideQuestion='请提供完整的新地址，例如城市、街道和门牌号。';
      s.manualResponse=true;
      return '新地址还不完整';
    }
    if(s.phase==='proof'||s.phase==='review'){
      s.sideQuestion='为确保申请准确，还需要您提供收件人手机号后四位。';
      return data.confirms?'客户已确认内容，尚缺尾号':'客户尚未提供有效尾号';
    }
    return '客户补充说明，保留当前进度';
  }
  function reply(s,text){
    if(s.owner!=='human'||!text.trim()) return;
    deliver(s,text.trim());
  }
  function deliver(s,text){
    const before=outbox.snapshot(s);
    s.handoffReason='';
    const data=dialogue.staff(s,text);
    const card=s.phase==='intro'&&!s.sideQuestion&&data.order&&!data.hasOrder;
    s.holding=data.holding;
    const msg=add(s,s.owner,text,card);
    s.insight=observeStaff(s,data,card);
    if(s.owner==='ai') s.insight=s.insight.replace(/^坐席/,'AI');
    outbox.remember(s,msg,before);
  }
  function observeStaff(s,data,card){
    if(s.requested) return '坐席已回应，等待客户澄清';
    const answeredQuestion=!!s.sideQuestion;
    if(!data.holding||s.owner==='ai') s.sideQuestion='';
    const confirmed=['intro','confirm'].includes(s.phase)&&data.hasOrder;
    if(confirmed) move(s,'check');
    if(card){
      move(s,'confirm');
      return '坐席已发出订单，请客户确认';
    }
    if(s.phase==='confirm'&&data.order&&!answeredQuestion){
      s.manualResponse=false;
      return '坐席再次确认订单';
    }
    if(s.phase==='check'&&isAddress(s)&&data.askAddress){
      move(s,'details');
      return '坐席正在收集新地址';
    }
    if(s.phase==='check'&&!isAddress(s)&&data.answered){
      if(needsReview(s)){
        enterReview(s);
        if(data.askProof) move(s,'proof');
      }else{
        move(s,'notify');
        move(s,'ack');
      }
      return '坐席已说明查询结果';
    }
    if(['review','proof','verify'].includes(s.phase)&&data.askProof&&(s.phase!=='verify'||data.recheck)){
      if(s.phase==='verify') invalidate(s);
      move(s,'proof');
      return '坐席已询问手机号后四位';
    }
    if(s.phase==='notify'&&(s.receipt?data.notified:data.answered)){
      move(s,'ack');
      return s.receipt?'坐席已告知工单受理结果':'坐席已答复客户';
    }
    if(s.phase==='closing'&&data.closing){
      move(s,'done');
      return '坐席已完成跟进';
    }
    if(confirmed) return '坐席已核对关联订单';
    if(data.holding) return '坐席请客户稍候';
    return answeredQuestion?'坐席已回应客户追问':'坐席已回复，保留当前进度';
  }
  function verify(s){
    if(s.owner!=='human') return '请先接管会话';
    if(s.phase!=='verify'||!s.provided) return '请先向客户索取手机号后四位';
    if(!s.pin||s.pin!==s.provided||s.pin!==codes[s.id]) return '尾号不匹配，请再次向客户确认';
    s.verified=true;
    s.holding=false;
    s.insight='工单中的尾号核验通过';
    return '';
  }
  function confirm(s,checked){
    if(s.owner!=='human'||!s.verified||!['verify','ready'].includes(s.phase)) return;
    s.confirmed=checked;
    s.insight=checked?'坐席已确认申请信息':'坐席撤回确认';
    move(s,checked?'ready':'verify');
  }
  function submit(s){
    if(s.phase!=='ready'||!s.confirmed||!s.verified||s.receipt) return false;
    s.receipt='GD-'+s.order.slice(-6)+(s.tickets.length?'-'+(s.tickets.length+1):'');
    s.submittedAt=makeTime();
    s.tickets.push({kind:s.kind,title:s.title,receipt:s.receipt,submittedAt:s.submittedAt,note:s.note,task:taskText(s)});
    s.holding=false;
    s.insight='工单已受理，等待反馈';
    add(s,'event',(s.owner==='ai'?'AI':'苏宁')+' 已提交'+taskName(s)+'申请 · '+s.receipt);
    move(s,'notify');
    return true;
  }
  // 接管时只允许已有提问对应的模拟客户作答。所有 AI 输出均在执行时重新检查。
  function pending(s){
    if(s.handoffReason||s.requested) return '';
    if(s.manualResponse&&!s.sideQuestion) return '';
    if(!s.sideQuestion&&['confirm','details','proof','ack'].includes(s.phase)) return 'customer';
    if(s.owner!=='ai') return '';
    if(s.sideQuestion||s.phase!=='done') return 'ai';
    return '';
  }
  // 只有将要发给客户的话术进入倒计时。查询、提交和转人工仍按原流程执行。
  function prepare(s,now=Date.now()){
    if(pending(s)!=='ai') return null;
    if(s.outgoing) return s.outgoing;
    if(!s.sideQuestion){
      if(['ready','verify'].includes(s.phase)) return null;
      if(s.phase==='check'&&!isAddress(s)&&!needsReview(s)) return null;
    }
    const handoff=!s.sideQuestion&&s.phase==='check'&&!isAddress(s);
    const text=description(s).script+(handoff&&s.kind!=='投诉'?'我请人工同事为您办理。':'');
    return outbox.offer(s,{text,card:s.phase==='intro'&&!s.sideQuestion,handoff},now);
  }
  function approve(s,item){
    if(pending(s)!=='ai'||!outbox.consume(s,item)) return false;
    if(item.handoff){
      const before=outbox.snapshot(s);
      const msg=add(s,'ai',item.text);
      s.insight='AI 已反馈查询结果';
      enterReview(s);
      outbox.remember(s,msg,before);
    }else deliver(s,item.text);
    return true;
  }
  function expire(s,item,now=Date.now()){
    return outbox.valid(s,item)&&now>=item.deadline&&approve(s,item);
  }
  function decline(s,item){
    if(!outbox.consume(s,item)) return false;
    take(s);
    return true;
  }
  function recall(s,index){
    const result=outbox.recall(s,index);
    if(result?.latest&&s.owner!=='human') take(s);
    return result;
  }
  function advance(s,now=Date.now()){
    const actor=pending(s);
    if(!actor||s.outgoing) return;
    if(actor==='customer') return customer(s,example(s));
    if(prepare(s,now)) return;
    if(s.phase==='check') return move(s,'notify');
    if(s.phase==='verify') return assignToAgent(s,'当前申请需人工核验');
    if(s.phase==='ready') return submit(s);
  }
  return {cases,create,stage,scenes,canTake,canHandBack,handBackBlock,canChooseScene,chooseScene,take,handBack,advance,pending,prepare,approve,expire,decline,recall,windowMs:outbox.windowMs,example,customer,reply,description,
    needsReview,isShipped,isAddress,taskName,taskText,verify,confirm,submit,makeTime};
})();
if(typeof module!=='undefined') module.exports=RelayFlow;
