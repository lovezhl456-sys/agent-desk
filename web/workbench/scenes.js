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
  return {render,tags,explain,alert};
})();
