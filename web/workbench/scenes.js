const sceneView=(()=>{
  const {$,icon,html,modal}=ui;
  const f=RelayFlow;
  function tags(s){
    const {mood,risk}=f.scenes.assess(s);
    return `<span class="sentiment" title="客户情绪 · ${mood}">${mood}</span><span class="risk" data-level="${risk}"><b></b>${risk}风险</span>`;
  }
  function render(s){
    const button=$('#signals');
    button.innerHTML=tags(s);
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
  return {render,tags,choose,explain};
})();
