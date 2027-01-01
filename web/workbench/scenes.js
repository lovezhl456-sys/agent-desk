const sceneView=(()=>{
  const {$,icon,html,modal}=ui;
  const f=RelayFlow;
  const modes={
    ai:['s1','AI 托管','AI 托管中'],
    taken:['s2','托管·人工','人工接管中，可交还 AI'],
    direct:['s2','人工','人工接待']
  };
  function badge(s){
    const [style,label,title]=modes[s.mode];
    const detail=s.handoffReason?'自动转人工 · '+s.handoffReason:(s.mode==='taken'&&f.handBackBlock(s))||title;
    return `<span class="tag ${style}" title="${html(detail)}">${label}</span>`;
  }
  function due(s){
    return s.outgoing?`<span data-due="${s.outgoing.deadline}">待发 ${replyReview.seconds(s.outgoing)}s</span>`:'';
  }
  function tags(s,detail=false){
    const {mood,risk}=f.scenes.assess(s);
    const signal=risk==='低'&&!detail?'':`<span class="risk" data-level="${risk}"><b></b>${risk}风险</span>`;
    return `<span class="sentiment" title="客户情绪 · ${mood}">${mood}</span>`+signal;
  }
  function riskEntry(row,selected){
    const {mood,reason,brief}=f.scenes.assess(row);
    return `<button class="riskOpen" data-id="${row.id}" aria-pressed="${row===selected}" title="查看${row.name}的会话 · ${html(reason)}">
      ${portrait(row.id)}
      <span class="riskInfo">
        <span class="riskIdentity"><strong>${row.name}</strong><span>${row.short}</span>${badge(row)}</span>
        <span class="riskDetail"><span class="riskCause">${mood} · ${html(brief||reason)}</span>${due(row)}</span>
      </span>
    </button>`;
  }
  const pageSize=3;
  // 每个风险等级独立折叠、翻页。分组只显示风险，打开客户不会改变接待方式。
  function riskGroup(group){
    const level=group.dataset.level;
    const bodyId='riskBody'+level;
    group.innerHTML=`<button class="riskToggle" aria-expanded="true" aria-controls="${bodyId}">
      ${icon('CircleAlert')}${level}风险 <b aria-live="polite"></b>
      <span class="space"></span><span class="toggleText">收起</span>${icon('ChevronUp')}
    </button>
    <div id="${bodyId}">
      <div class="riskItems"></div>
      <div class="riskPages" hidden>
        <button aria-label="上一组${level}风险会话">上一组</button><span></span>
        <button aria-label="下一组${level}风险会话">下一组</button>
      </div>
    </div>`;
    const toggle=group.firstElementChild,body=group.lastElementChild;
    const items=body.firstElementChild,pages=body.lastElementChild;
    const prev=pages.firstElementChild,next=pages.lastElementChild;
    let page=0,rows=[],current;
    function expand(open){
      body.hidden=!open;
      toggle.setAttribute('aria-expanded',String(open));
      toggle.querySelector('.toggleText').textContent=open?'收起':'展开';
    }
    function paint(index){
      const last=Math.max(0,Math.ceil(rows.length/pageSize)-1);
      page=Math.max(0,Math.min(index,last));
      const start=page*pageSize;
      const visible=rows.slice(start,start+pageSize);
      const key=JSON.stringify(visible.map(row=>[row.id,row.short,row.mode,row===current,f.scenes.assess(row).reason,row.sentiment.mood,row.outgoing?.deadline]));
      if(items.dataset.key!==key){
        items.dataset.key=key;
        items.innerHTML=visible.map(row=>riskEntry(row,current)).join('');
      }
      pages.hidden=!last;
      if(last){
        const range=visible.length===1?String(start+1):(start+1)+'–'+(start+visible.length);
        pages.querySelector('span').textContent=range+' / '+rows.length;
        prev.disabled=page===0;
        next.disabled=page===last;
      }
    }
    toggle.onclick=()=>expand(body.hidden);
    prev.onclick=()=>paint(page-1);
    next.onclick=()=>paint(page+1);
    return (matches,selected,reset)=>{
      const previous=rows;
      rows=matches.filter(row=>f.scenes.assess(row).risk===level);
      group.hidden=!rows.length;
      if(!rows.length) return;
      if(rows.length!==previous.length) toggle.querySelector('b').textContent=rows.length;
      const changed=rows.some((row,i)=>row!==previous[i]);
      current=selected;
      if(reset||rows.some(row=>!previous.includes(row))) expand(true);
      const locate=changed&&rows.includes(selected)?Math.floor(rows.indexOf(selected)/pageSize):page;
      paint(reset?0:locate);
    };
  }
  const groups=ui.all('.riskGroup').map(riskGroup);
  function risks(rows,selected,reset){
    for(const show of groups) show(rows,selected,reset);
  }
  function renderScene(s){
    const scene=$('#sceneName'),allowed=f.canChooseScene(s);
    const automatic=s.kind===s.detected;
    $('.sopStage button').hidden=!allowed;
    scene.title=(automatic?'AI 识别':'坐席选择')+' · '+s.title;
    if(!allowed){
      scene.textContent=s.short;
      return;
    }
    const source=automatic?'TOP 1':'手动';
    scene.innerHTML=`<button data-act="scenes" aria-haspopup="dialog" aria-label="切换场景，当前为${s.title}，${source}">
      ${s.short}<b>${source}</b>${icon('ChevronDown')}</button>`;
  }
  function choose(s){
    if(!f.canChooseScene(s)) return;
    const ranked=f.scenes.rankIntents(s);
    const option=({kind,icon:mark,title,score,reason},index)=>{
      const current=s.kind===kind,top=index<3;
      return `<button class="intentOption" data-scene="${kind}" aria-pressed="${current}">
        ${top?'<b>TOP '+(index+1)+'</b>':icon(mark)}
        <span class="intentLabel"><strong>${title}</strong>${current?'<span class="chosen">'+icon('Check')+'当前</span>':''}
          ${top?'<span class="intentReason">'+html(reason)+'</span>':''}
        </span>
        <span class="space"></span>
        ${top?'<span class="scoreBar"><span style="width:'+score+'%"></span></span>':''}
        <span class="matchScore">${score}%</span>
      </button>`;
    };
    const rows=ranked.map(option);
    modal('切换场景',`<div id="intentOptions">
      <div class="intentHeading">${icon('Sparkles')}AI 推荐意图<span class="space"></span>相似度</div>
      ${rows.slice(0,3).join('')}
      <div class="intentHeading">其他场景<span class="space"></span>${rows.length-3} 个</div>
      ${rows.slice(3).join('')}
      <p>相似度根据客户对话和订单状态由本地规则估算。切换后更新工作流和建议话术，不会自动发送。</p>
    </div>`);
  }
  function render(s){
    $('#serviceMode').innerHTML=badge(s);
    const button=$('#signals');
    button.innerHTML=tags(s);
    const {risk,reason}=f.scenes.assess(s);
    const line=$('#riskReason');
    line.hidden=risk==='低';
    line.dataset.level=risk;
    line.innerHTML=line.hidden?'':icon('CircleAlert')+
      '<strong>'+risk+'风险</strong><span>'+html(reason)+'</span>'+icon('ChevronRight');
    button.title='查看情绪和风险判断依据';
    renderScene(s);
  }
  function explain(s){
    const {reason,text}=f.scenes.assess(s);
    modal('客户情绪与风险',`<div class="signals">${tags(s,true)}</div>
      <p>当前场景 · ${s.title}</p>
      <p>${reason}。</p>
      ${text?'<blockquote>“'+html(text)+'”</blockquote>':''}
      <p class="muted">根据客户发言和当前业务估计客服升级风险。投诉、维权或强烈不满为高风险，催促、担忧或未解决的退款等为中风险，普通咨询为低风险。风险等级只用于提醒。客户要求人工、对办理有异议或需人工核验时，系统才会自动转人工。</p>`);
  }
  return {render,tags,explain,choose,risks,badge,due};
})();
