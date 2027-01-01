const sceneView=(()=>{
  const {$,icon,html,modal}=ui;
  const f=RelayFlow;
  function tags(s){
    const {mood,risk}=f.scenes.assess(s);
    return `<span class="sentiment" title="客户情绪 · ${mood}">${mood}</span><span class="risk" data-level="${risk}"><b></b>${risk}风险</span>`;
  }
  const pageSize=3;
  let page=0;
  function toggleRisk(){
    const body=$('#riskBody');
    body.hidden=!body.hidden;
    $('#riskToggle').setAttribute('aria-expanded',String(!body.hidden));
    $('#riskToggleText').textContent=body.hidden?'展开':'收起';
    page=0;
  }
  function riskEntry(row,selected){
    const {mood,reason,brief}=f.scenes.assess(row);
    const due=row.outgoing?`<span data-due="${row.outgoing.deadline}">待发 ${replyReview.seconds(row.outgoing)}s</span>`:'';
    return `<div class="riskEntry ${row===selected?'currentRisk':''}">
      <button class="riskOpen" data-id="${row.id}" aria-pressed="${row===selected}" title="查看${row.name}的会话 · ${html(reason)}">
        ${portrait(row.id)}
        <span class="riskInfo">
          <span class="riskIdentity"><strong>${row.name}</strong><span>${row.short}</span></span>
          <span class="riskCause">${mood} · ${html(brief)}</span>
        </span>
      </button>
      <span class="riskAction"><button data-act="urgent" data-target="${row.id}" aria-label="接管${row.name}的高风险会话">接管</button>${due}</span>
    </div>`;
  }
  function alert(pending,selected,delta=0,match){
    const el=$('#riskAlert');
    el.hidden=!pending.length;
    const count=$('#riskCount');
    if(count.textContent!==String(pending.length)) count.textContent=pending.length;
    const last=Math.max(0,Math.ceil(pending.length/pageSize)-1);
    page=Math.max(0,Math.min(page+delta,last));
    if(match&&pending.includes(match)) page=Math.floor(pending.indexOf(match)/pageSize);
    const start=page*pageSize;
    const rows=pending.slice(start,start+pageSize);
    const items=$('#riskItems');
    // 普通消息刷新时保留焦点，按会话 ID 绑定接管动作，避免重排后接错客户。
    const key=JSON.stringify(rows.map(row=>[row.id,row.short,row===selected,f.scenes.assess(row).reason,row.sentiment.mood,row.outgoing?.deadline]));
    if(items.dataset.key!==key){
      items.dataset.key=key;
      items.innerHTML=rows.map(row=>riskEntry(row,selected)).join('');
    }
    $('#riskPages').hidden=!last;
    if(last){
      const range=rows.length===1?String(start+1):(start+1)+'–'+(start+rows.length);
      $('#riskRange').textContent=range+' / '+pending.length;
      $('[data-act="prevRisk"]').disabled=page===0;
      $('[data-act="nextRisk"]').disabled=page===last;
    }
    return !el.hidden&&!$('#riskBody').hidden;
  }
  function render(s){
    const button=$('#signals');
    button.innerHTML=tags(s);
    const {risk,reason}=f.scenes.assess(s);
    const line=$('#riskReason');
    line.dataset.level=risk;
    line.innerHTML=icon(risk==='高'?'CircleAlert':'BadgeCheck')+
      '<strong>'+risk+'风险</strong><span>'+html(reason)+'</span>'+icon('ChevronRight');
    button.title='查看情绪和风险判断依据';
    const scene=$('#sceneName');
    if(scene.textContent!==s.short) scene.textContent=s.short;
    scene.title='AI 根据客户消息识别 · '+s.title;
  }
  function explain(s){
    const {reason,text}=f.scenes.assess(s);
    modal('客户情绪与风险',`<div class="signals">${tags(s)}</div>
      <p>当前场景 · ${s.title}</p>
      <p>${reason}。</p>
      ${text?'<blockquote>“'+html(text)+'”</blockquote>':''}
      <p class="muted">根据客户发言和当前业务估计客服升级风险。投诉、维权或强烈不满为高风险，催促、担忧或未解决的退款等为中风险，普通咨询为低风险。标签仅供演示，不影响接待权。</p>`);
  }
  return {render,tags,explain,alert,toggleRisk};
})();
