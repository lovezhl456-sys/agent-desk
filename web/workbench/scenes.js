const sceneView=(()=>{
  const {$,icon,html,modal}=ui;
  const f=RelayFlow;
  function tags(s){
    const {mood,risk}=f.scenes.assess(s);
    return `<span class="sentiment" title="客户情绪 · ${mood}">${mood}</span><span class="risk" data-level="${risk}"><b></b>${risk}风险</span>`;
  }
  function alert(pending){
    const el=$('#riskAlert');
    const target=pending[0];
    const label=target?pending.length+' 个高风险会话待接管':'';
    const key=target?[target.id,target.short,label].join(':'):'';
    // 普通消息刷新时保留按钮焦点，也避免读屏软件重复播报同一提醒。
    if(el.dataset.key===key) return;
    el.dataset.key=key;
    el.hidden=!target;
    el.dataset.target=target?target.id:'';
    el.innerHTML=target?`${icon('CircleAlert')}<div><strong>${label}</strong>
      <span>${target.name} · ${target.short}</span></div>
      <button data-act="urgent" aria-label="接管${target.name}的高风险会话">接管</button>`:'';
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
    $('#sceneName').textContent=s.short;
    $('#sceneChooser').title='切换场景 · '+s.title;
  }
  function explain(s){
    const {reason,text}=f.scenes.assess(s);
    modal('客户情绪与风险',`<div class="signals">${tags(s)}</div>
      <p>当前场景 · ${s.title}</p>
      <p>${reason}。</p>
      ${text?'<blockquote>“'+html(text)+'”</blockquote>':''}
      <p class="muted">根据客户发言和当前业务估计客服升级风险。投诉、维权或强烈不满为高风险，催促、担忧或未解决的退款等为中风险，普通咨询为低风险。标签仅供演示，不影响接待权。</p>`);
  }
  function choose(s){
    const items=f.scenes.catalog.map(({kind,icon:pic})=>{
      const current=s.kind===kind;
      const saved=current?s:s.suspended.get(kind);
      const info=f.scenes.profile(s,kind);
      const title=info.short==='物流拦截'?'物流拦截改址':info.title;
      const status=saved?f.description(saved).label:'开始新流程';
      return `<button class="scenario ${current?'chosen':''}" data-scene="${kind}" aria-pressed="${current}">
        <span class="sceneIcon">${icon(pic)}</span><span><strong>${title}</strong>
        <small>${current?'当前 · ':saved?'恢复 · ':''}${html(status)}</small></span>
        ${current?icon('Check'):''}</button>`;
    }).join('');
    modal('切换场景',`<p class="sceneIntro">${s.name} · ${s.session}　当前为${s.title}</p>
      <div class="scenarioGrid">${items}</div>
      <p class="muted sceneTip">切回已办理的场景可继续上次进度。客户明确提出新需求时，工作流也会自动切换。</p>`);
  }
  return {render,tags,choose,explain,alert};
})();
