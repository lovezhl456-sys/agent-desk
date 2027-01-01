(() => {
  const {$,all,html,icon,product,toast,modal}=ui, f=RelayFlow;
  const sessions=f.cases.map((_,i)=>f.create(i,true));
  const labels={waiting:'待接管',ai:'AI 接待',human:'人工中'};
  const roles={customer:'模拟客户',ai:'AI 客服',human:'苏宁 · 人工'};
  const draft=$('#draft'), chat=$('.chat');
  let s=sessions[0], tab='agent', role='staff', filter='', timer, generation=0, speed=1;
  let lastMessages=null, rendered=0, queryVersion='', pinnedIds=new Set();
  const draftKey=()=>role==='customer'?'customerDraft':'draft';
  const renderIcon=(sel,name,text='')=>$(sel).innerHTML=icon(name)+text;
  const lastMessage=session=>session.messages.findLast(m=>m.role!=='event');
  function list(pageDelta=0,locate=false){
    const term=$('#search').value.trim().toLowerCase();
    const {ordered,pending}=f.scenes.priorityQueue(sessions);
    // 高风险且仍由 AI 接待的客户也需要提醒，但不改变实际发言权。
    const awaiting=row=>row.owner==='waiting'||pending.includes(row);
    const waiting=sessions.filter(awaiting).length;
    $('.filters').innerHTML=['',...Object.keys(labels)].map(id=>
      `<button data-filter="${id}" aria-pressed="${filter===id}">${labels[id]||'全部'}${id==='waiting'?' <b>'+waiting+'</b>':''}</button>`).join('');
    const matches=ordered.filter(row=>{
      const {mood,risk}=f.scenes.assess(row);
      const words=[row.name,row.order,row.session,row.title,row.short,row.kind,mood,risk+'风险'];
      return (!filter||filter===row.owner||(filter==='waiting'&&awaiting(row)))&&words.join(' ').toLowerCase().includes(term);
    });
    const match=locate?matches.find(row=>pending.includes(row)):undefined;
    const expanded=sceneView.alert(pending,s,pageDelta,match);
    const highIds=new Set(matches.filter(row=>f.scenes.assess(row).risk==='高').map(row=>row.id));
    if([...highIds].some(id=>!pinnedIds.has(id))) $('#list').scrollTop=0;
    pinnedIds=highIds;
    $('.queue small').textContent=matches.length;
    const visible=expanded?matches.filter(row=>!pending.includes(row)):matches;
    $('#list').innerHTML=visible.map(row=>{
      const msg=lastMessage(row);
      const high=pinnedIds.has(row.id);
      return `<button class="row ${high?'pinned':''} ${s===row?'selected':''}" data-id="${row.id}" aria-pressed="${s===row}">
        <span class="avatar">${portrait(row.id)}${row.unread?'<b class="unread">'+row.unread+'</b>':''}</span>
        <div class="summary"><div class="rowTitle"><strong>${row.name}</strong>
          <span class="tag s${Object.keys(labels).indexOf(row.owner)}"${row.outgoing?' data-due="'+row.outgoing.deadline+'"':''}>${row.outgoing?'待发 '+replyReview.seconds(row.outgoing)+'s':labels[row.owner]}</span><time>${msg.time}</time></div>
        <div class="preview">${html(msg.text)}</div>
        <div class="rowMeta"><span class="sceneTag" title="当前场景 · ${row.title}">${row.short}</span>${sceneView.tags(row)}</div></div></button>`;
    }).join('')||(matches.length?'':'<p class="empty">没有匹配的会话</p>');
  }
  function duration(){
    const t=Math.floor((Date.now()-s.started)/1000);
    $('#duration').textContent=[Math.floor(t/60),t%60].map(x=>String(x).padStart(2,'0')).join(':');
  }
  function bubble(msg,index){
    if(msg.role==='event') return '<div class="stamp event">'+html(msg.text)+'</div>';
    const ai=msg.role==='ai', customer=msg.role==='customer';
    const avatar=ai?'<div class="robot">'+icon('Bot')+'</div>':portrait(customer?s.id:8);
    const card=msg.card?`<div class="order"><div class="line">订单号 ${s.order}
      <button data-act="copyOrder" aria-label="复制订单号">${icon('Copy')}</button>
      <span class="space"></span><button class="blue" data-act="openQuery">${s.status}${icon('ChevronRight')}</button></div>${product}</div>`:'';
    return `<div class="msg ${customer?'in':'ai'} ${msg.role}">${avatar}<div>
      <label>${customer?s.name:roles[msg.role]} <time>${msg.time}</time>
      ${customer?'':`<button class="recall" data-recall="${index}" title="撤回此条消息">${icon('Undo2')}撤回</button>`}</label>
      <div class="bubble">${html(msg.text)}</div>${card}</div></div>`;
  }
  function bottom(){chat.scrollTop=chat.scrollHeight;$('#latest').hidden=true}
  function messages(){
    const changed=lastMessages!==s.messages;
    const pin=changed||chat.scrollHeight-chat.scrollTop-chat.clientHeight<68;
    if(changed){
      lastMessages=s.messages;
      rendered=0;
      chat.innerHTML='<div class="stamp">今天 '+s.messages[0].time+'</div>';
    }
    if(rendered===s.messages.length) return;
    chat.insertAdjacentHTML('beforeend',s.messages.slice(rendered).map((msg,i)=>bubble(msg,rendered+i)).join(''));
    rendered=s.messages.length;
    if(pin||s.messages.at(-1).role==='human') bottom();
    else $('#latest').hidden=false;
  }
  function controls(){
    const human=s.owner==='human',customer=role==='customer';
    const available=role==='customer'?'':f.pending(s);
    renderIcon('#owner',human?'Bot':'Headset',human?'交还 AI':'接管会话');
    $('#owner').classList.toggle('return',human);
    renderIcon('#pause',s.paused?'Play':'Pause',s.paused?'继续':'暂停');
    $('#pause').disabled=!available&&!s.paused;
    $('[data-act="step"]').disabled=!available||!!s.outgoing;
    $('#pause').title='暂停后续演示，已在倒计时的回复仍按时发送';
    $('#speed').textContent=speed+'×';
    all('[data-role]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.role===role));
    renderIcon('#quick',customer?'MessageSquarePlus':'MessageSquareText',customer?'填入示例':'快捷回复');
    $('#draft').placeholder=customer?'以客户身份输入消息…':human?'输入回复，Enter 发送，Shift + Enter 换行…':'输入回复内容，接管后可发送…';
    if(draft.value!==s[draftKey()]) draft.value=s[draftKey()];
    $('#send').textContent=customer?'发送客户消息':'发送';
    $('#send').disabled=(!customer&&!human)||!draft.value.trim();
    $('#hint').textContent=customer?(s.outgoing?'发送后将取消原待发回复':'仅在当前会话模拟'):human?'按 Enter 发送':'接管后可发送';
    replyReview.render(s,customer);
  }
  function banner(){
    const el=$('.request'),d=f.description(s);
    el.hidden=!!s.outgoing;
    if(s.outgoing) return;
    el.dataset.mode=s.owner;
    let mark='Bot',title='AI 接待中',text=d.label,action='',label='';
    if(s.owner==='waiting'){
      mark='UserRoundCheck';title='AI 请求接管';text=s.reason;
    }else if(s.owner==='human'){
      mark='Headset';title='人工接待中';text='AI 仅分析 · '+d.label;
      if((s.phase==='review'||s.phase==='intro'||s.sideQuestion)&&!s.requested){
        action='ask';label='发送建议话术';
      }else if(['verify','ready'].includes(s.phase)&&tab!=='ticket'){
        action='openTicket';label='办理工单';
      }else if(s.phase==='notify'&&s.receipt) text='工单已提交，可交还 AI 跟进';
    }else if(f.stage(s)==='done'){
      title='服务已完成';text='可切换会话，或从头开始演示';action='restart';label='重新演示';
    }
    if(s.requested||s.manualResponse&&!s.sideQuestion){text='等待客户澄清';action='customer';label='模拟客户回复'}
    if(s.paused&&f.pending(s)){title='演示已暂停';action='pause';label='继续'}
    else if(role==='customer'&&f.pending(s)){text='等待您模拟客户回复';action='';label=''}
    else if(f.pending(s)==='customer'&&s.owner==='human') text='AI 仅分析 · '+d.label;
    else if(s.requested&&s.owner==='human') text='请核实客户需求，切换至模拟客户可更正';
    el.innerHTML=icon(mark)+'<strong>'+title+'</strong><em></em><span>'+html(text)+'</span>'+
      (action?'<button data-act="'+action+'">'+label+icon('ChevronRight')+'</button>':'');
    const actor=f.pending(s);
    if(actor&&!s.paused&&role==='staff'){
      el.insertAdjacentHTML('beforeend','<span class="typing" aria-label="'+(actor==='ai'?'AI 处理中':'客户正在输入')+'"><b></b><b></b><b></b></span>');
    }
  }
  function render(){
    list();
    $('#name').textContent=s.name;$('#session').textContent='会话 ID　'+s.session;duration();
    all('[data-tab]').forEach(el=>{
      el.classList.toggle('current',el.dataset.tab===tab);
      $('.pane.'+el.dataset.tab).hidden=el.dataset.tab!==tab;
    });
    controls();banner();messages();
    sceneView.render(s);graphView.render(s);
    if(tab==='ticket') toolsView.ticket(s);
    // 保留查询输入框的焦点和未提交内容，回执发生变化时才刷新查询结果。
    const version=[s.id,s.kind,s.tickets.length].join(':');
    if(tab==='query'&&queryVersion!==version){
      toolsView.query(s);
      queryVersion=version;
    }
  }
  // 切换接待方、会话、脚本轮次时立即撤销上一个定时事件，执行前还要核对来源。
  function schedule(){
    clearTimeout(timer);
    const version=++generation, session=s, actor=f.pending(s);
    if(!actor||s.outgoing||s.paused||role==='customer'||$('dialog').open) return;
    timer=setTimeout(()=>{
      if(version!==generation||s!==session||f.pending(s)!==actor) return;
      f.advance(s);
      update();
    },(actor==='ai'?2100:2850)/speed);
  }
  function autoSent(session){
    if(session===s){
      update();
      bottom();
    }else list();
  }
  function update(replace=false){
    if(!s.paused||replace) f.prepare(s);
    render();
    replyReview.sync(sessions,autoSent);
    schedule();
  }
  function choose(session){
    s=session;s.unread=0;
    role='staff';tab='agent';queryVersion='';
    if($('.flow.expanded')) graphView.expand();
    update();
  }
  function switchTab(next){
    tab=next;
    if($('.flow.expanded')) graphView.expand();
    render();
    graphView.fit();
  }
  function fill(text,as='staff'){
    role=as;
    s[draftKey()]=text;
    controls();banner();schedule();draft.focus();
  }
  function send(){
    const text=draft.value.trim();
    if(!text) return;
    const replace=role==='customer'&&!!s.outgoing;
    if(role==='customer'){
      const before=s.kind;
      f.customer(s,text);
      if(s.kind!==before){
        tab='agent';
        toast('已识别新场景 · '+s.title);
      }
      s.customerDraft='';
      role='staff';
    }else{
      if(s.owner!=='human') return toast('请先接管会话');
      f.reply(s,text);
      s.draft='';
    }
    update(replace);bottom();
    if(replace) toast(s.outgoing?'旧回复已取消，已按最新消息重新计时':'旧回复已取消，已更新处理进度');
  }
  function ask(){
    if(s.owner!=='human'||s.requested) return;
    const suggested=f.description(s).script;
    f.reply(s,suggested);
    if(s.draft===suggested) s.draft='';
    role='staff';
    update();bottom();
  }
  async function copy(text){
    try{await navigator.clipboard.writeText(text);toast('已复制')}
    catch{modal('请手动复制','<p>'+html(text)+'</p>')}
  }
  function theme(dark){
    document.documentElement.dataset.theme=dark?'dark':'light';
    renderIcon('[data-act="theme"]',dark?'Sun':'Moon');
    try{localStorage.setItem('relay-theme',dark?'dark':'light')}catch{}
  }
  function showHelp(){
    modal('如何演示人机协同',`<ol>
      <li><strong>审核 AI 拟回复</strong><p>每条拟回复有 20 秒确认时间。可以提前发送，或选「不发送并接管」。客户追加消息时，旧稿立即失效。切换会话、暂停后续演示或调速均不改变已开始的倒计时。</p></li>
      <li><strong>撤回消息</strong><p>点击已发消息旁的「撤回」。撤回最新 AI 回复会转人工，不撤销已办理的工单。</p></li>
      <li><strong>看对话推动流程</strong><p>选择林晓晴，点「重新演示」。AI 先确认订单，再等待新地址。可以暂停、单步，或调节倍速。</p></li>
      <li><strong>观察 AI 识别场景</strong><p>模拟客户说「我还想开发票」，再说「继续修改收货地址」。AI 会随客户诉求更新流程，即使人工已接管也会继续识别。</p></li>
      <li><strong>优先处理高风险会话</strong><p>高风险待接管队列每组显示三位客户。点击姓名可先查看对话，再点该行的「接管」。接管后该客户移到人工会话，其他提醒保留。收起队列后，高风险会话仍在列表顶部。</p></li>
      <li><strong>随时接管</strong><p>接管后 AI 不自动发言，仍会分析双方消息、更新节点与话术。询问客户手机尾号，观察流程转到人工核验。切换到「模拟客户」可亲自输入，或填入当前步骤的示例。</p></li>
      <li><strong>核验并交还 AI</strong><p>在工单 SOP 输入客户提供的尾号并核验，勾选确认。可自行提交，也可交还 AI 提交并跟进。</p></li>
      <li><strong>尝试其他分支</strong><p>许安安演示已出库拦截，小鹿演示自动答复。仅当前会话推进后续演示，其他会话的待发稿仍按时发送。</p></li>
    </ol><p class="muted">本地模拟数据，按业务规则识别消息。刷新后会话重置。</p>`);
  }
  const actions={
    signals(){sceneView.explain(s)},
    toggleRisk(){sceneView.toggleRisk();list()},
    prevRisk(){list(-1)},
    nextRisk(){list(1)},
    urgent(button){
      const target=sessions[Number(button.dataset.target)];
      if(!target||!f.scenes.needsAttention(target)) return;
      $('#search').value='';filter='';
      f.take(target);
      choose(target);
      $('#list .selected').scrollIntoView({block:'nearest'});
      bottom();
    },
    owner(){
      if(s.owner==='human'){
        f.handBack(s);role='staff';tab='agent';
        toast(s.owner==='waiting'?s.reason:'已交还 AI，继续当前进度');
      }else{
        f.take(s);role='staff';
      }
      update();bottom();
    },
    restart(){
      modal('重新演示当前会话？','<p>将清空'+s.name+'的本轮消息、工单和草稿。其他会话保持不变。</p><button class="primary" data-act="start">从头开始</button>');
    },
    start(){
      $('dialog').close();
      const fresh=f.create(s.id);sessions[s.id]=fresh;
      filter='';$('#search').value='';
      choose(fresh);
    },
    pause(){s.paused=!s.paused;update()},
    step(){s.paused=true;f.advance(s);update()},
    speed(){speed=({1:1.5,1.5:2,2:.5,.5:1})[speed];controls();schedule()},
    theme(){theme(document.documentElement.dataset.theme!=='dark')},
    reset(){$('#search').value='';filter='';list(0,true)},
    customer(){fill(f.example(s),'customer')},
    close(){$('dialog').close()},help:showHelp,sop(){graphView.sop(s)},
    expand:graphView.expand,latest:bottom,ask,send,
    copy(){copy(s.outgoing?.text||f.description(s).script)},copyOrder(){copy(s.order)},
    fill(){
      if(s.outgoing){
        const item=s.outgoing;
        if(!f.decline(s,item)) return;
        role='staff';
        if(!s.draft) s.draft=item.text;
        else toast('已接管，保留您之前的草稿');
        update();bottom();draft.focus();
      }else fill(f.description(s).script);
    },
    emoji(){fill((draft.value+'😊').slice(0,600),role)},
    quick(){
      if(role==='customer'){
        const follow=s.kind==='发票'?'我还想查一下保修期。':'我还想问一下怎么开发票？';
        return fill(s.outgoing?follow:f.example(s)||'请转人工客服。','customer');
      }
      modal('快捷回复',[f.description(s).script,'您好，我来为您处理。','请稍等，我正在为您核对订单信息。','不客气，很高兴为您服务，祝您生活愉快！'].map(text=>'<button class="choice" data-reply>'+html(text)+'</button>').join(''));
    },
    openAI(){switchTab('agent')},openQuery(){s.queryTab=0;s.search=s.order;s.bySession=false;queryVersion='';switchTab('query')},
    openTicket(){switchTab('ticket')},
    restoreQuery(){s.search=s.bySession?s.session:s.order;toolsView.query(s)},
    refresh(){toolsView.query(s);toast('已刷新模拟物流记录')},
    verify(){
      const error=f.verify(s);
      if(error){
        toast(error);$('#pin').focus();
        $('.formHint').innerHTML='客户提供的尾号为 '+html(s.provided)+' <button class="blue" data-act="retry">重新询问客户</button>';
        return;
      }
      toast('核验通过，请确认申请内容');update();
    },
    retry(){
      if(s.owner!=='human'||s.phase!=='verify'||s.verified) return;
      f.reply(s,'尾号核对未通过，请再次确认收件人手机号后四位。');
      role='staff';update();bottom();
    },
    submit(){
      if(!f.submit(s)) return toast('请先完成核验与确认');
      toast('工单已受理，可交还 AI 跟进');tab='agent';update();bottom();
    }
  };
  document.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if(!b||b.disabled) return;
    const d=b.dataset;
    if(d.review){
      if(event.detail>1||!s.outgoing||!$('#reviewBox').contains(b)) return;
      const item=s.outgoing;
      const sent=d.review==='approve';
      const applied=sent?f.approve(s,item):f.decline(s,item);
      if(!applied) return;
      role='staff';
      update();bottom();
      if(!sent){draft.focus();toast('未发送，已由您接管')}
    }
    else if(d.recall!==undefined){
      const result=f.recall(s,Number(d.recall));
      if(!result) return;
      if(result.latest) role='staff';
      update();
      toast(result.latest&&result.role==='ai'?'已撤回，转为人工接待':'已撤回消息');
    }
    else if(d.act==='urgent'){
      if(event.detail<=1) actions.urgent(b);
    }
    else if(d.act) actions[d.act]();
    else if(d.tab) switchTab(d.tab);
    else if(d.id) choose(sessions[+d.id]);
    else if('filter' in d){filter=d.filter;list(0,true)}
    else if(d.role){role=d.role;controls();banner();schedule();draft.focus()}
    else if(d.zoom) graphView.resize(+d.zoom);
    else if(d.node) graphView.detail(s,d.node);
    else if(d.query){s.queryTab=+d.query;toolsView.query(s)}
    else if('reply' in d){$('dialog').close();fill(b.textContent)}
    if($('dialog').open) schedule();
  });
  document.addEventListener('input',({target:el})=>{
    if(el===draft){
      s[draftKey()]=el.value;
      $('#send').disabled=(!el.value.trim()||(role==='staff'&&s.owner!=='human'));
    }
    if(el.id==='search') list(0,true);
    if(el.id==='pin'){el.value=el.value.replace(/\D/g,'');s.pin=el.value}
    if(el.id==='note') s.note=el.value;
  });
  document.addEventListener('change',({target:el})=>{
    if(el.id==='confirm'){f.confirm(s,el.checked);update()}
    if(el.id==='by'){s.bySession=el.value==='session';actions.restoreQuery()}
  });
  document.addEventListener('submit',event=>{
    event.preventDefault();
    if(event.target.id==='lookup'){s.search=$('#lookupInput').value;toolsView.query(s)}
  });
  document.addEventListener('keydown',e=>{
    if(e.isComposing) return;
    if(e.key==='Enter'&&!e.shiftKey&&e.target===draft){e.preventDefault();send()}
    if($('dialog').open) return;
    if(e.key==='Escape'&&$('.flow.expanded')) graphView.expand();
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();$('#search').focus()}
  });
  chat.addEventListener('scroll',()=>{if(chat.scrollHeight-chat.scrollTop-chat.clientHeight<36) $('#latest').hidden=true});
  $('dialog').addEventListener('close',schedule);
  let preference;
  try{preference=localStorage.getItem('relay-theme')}catch{}
  theme(preference?preference==='dark':matchMedia('(prefers-color-scheme:dark)').matches);
  setInterval(duration,1000);
  update();
})();
