const graphView = (() => {
  const { $,html,icon,modal }=ui;
  const f=RelayFlow;
  let zoom=1, signature='', previousId=-1;
  const viewport=$('.viewport'), graph=$('#graph');
  function fit(){
    if(!viewport.clientHeight) return;
    const fitScale=Math.min((viewport.clientWidth-2)/568,(viewport.clientHeight-2)/420,1.45);
    const scale=fitScale*zoom;
    graph.style.zoom=scale;
    graph.style.left=Math.max(0,(viewport.clientWidth/scale-568)/2)+'px';
    graph.style.top=Math.max(0,(viewport.clientHeight/scale-420)/2)+'px';
    $('#percent').textContent=Math.round(zoom*100)+'%';
    const active=graph.querySelector('.node.active');
    const cx=active?parseFloat(active.style.left):284, cy=active?parseFloat(active.style.top):210;
    viewport.scrollTo(Math.max(0,cx*scale-viewport.clientWidth/2),Math.max(0,cy*scale-viewport.clientHeight/2));
  }
  new ResizeObserver(fit).observe(viewport);
  function resize(delta){
    zoom=delta?Math.max(.75,Math.min(2,zoom+delta*.25)):1;
    fit();
  }
  function expand(){
    const open=$('.flow').classList.toggle('expanded');
    const btn=$('[data-act="expand"]');
    btn.innerHTML=icon(open?'Shrink':'Maximize2');
    btn.title=open?'收起画布':'放大画布';
    btn.setAttribute('aria-label',btn.title);
    resize(0);
  }
  // 每条分支显示自己的执行记录，未选中的分支不会被标记完成。
  function layout(s){
    const manual=f.needsReview(s),addr=f.isAddress(s);
    const steps=[
      ['intent',284,44,'MessageCircleMore','识别'+s.kind+'意图','根据客户咨询识别业务，发送订单卡片，请客户确认。'],
      ['check',284,134,'GitBranch',addr?'判断出库状态':'查询'+s.kind+'信息',addr?'查验订单是否已出库，收集客户提供的新地址。':'基于客户确认的订单查询'+s.kind+'记录。'],
    ];
    const lines=[['intent','check','M284 73V105']];
    if(manual){
      steps.push(['review',addr?147:284,257,'UserRoundCheck','人工核验信息','核验客户确认的手机号后四位，并核对申请内容。']);
      if(addr){
        steps.push(['intercept',421,257,'Truck','物流拦截核验','订单已出库，先核验信息，再提交拦截申请。拦截结果以承运商反馈为准。']);
        lines.push(['check','review','M284 163V185Q284 195 274 195H157Q147 195 147 205V228'],
          ['check','intercept','M284 163V185Q284 195 294 195H411Q421 195 421 205V228'],
          ['review','submit','M147 286V328'],
          ['intercept','submit','M421 286V297Q421 307 411 307H157Q147 307 147 317V328']);
      }else{
        lines.push(['check','review','M284 163V228'],['review','submit','M284 286V297Q284 307 274 307H157Q147 307 147 317V328']);
      }
      steps.push(['submit',147,357,'FileText','提交'+f.taskName(s)+'申请','信息核验且人工确认后，生成唯一工单。可由坐席提交，或交还 AI 办理。']);
      lines.push(['submit','follow','M257 357H311']);
    }else{
      steps.push(['answer',284,246,'MessageSquareText','反馈查询结果','将查询结果回复给客户。此类咨询无需人工审核。']);
      lines.push(['check','answer','M284 163V217'],['answer','follow','M284 275V328']);
    }
    steps.push(['follow',manual?421:284,357,'MessagesSquare',manual?'跟进处理结果':'确认已解决','跟进客户反馈，确认是否有其他问题。']);
    return {steps,lines};
  }
  function state(s,id){
    const current=f.stage(s);
    if(id===current) return 'active';
    if(s.trail.includes(id)) return 'complete';
    return 'future';
  }
  function detail(s,id){
    const entry=layout(s).steps.find(step=>step[0]===id);
    const status=state(s,id);
    const result={
      intent:'关联订单 '+s.order,check:'订单状态 · '+s.status,
      review:'核验已完成',intercept:'拦截信息已核验',submit:'工单 '+s.receipt,follow:'已完成跟进',answer:'已反馈结果'
    }[id];
    const label=status==='complete'?'已完成':status==='active'?'当前节点':'未执行';
    const note=status==='complete'?result:status==='active'?f.description(s).instruction:'该节点尚未执行或不在当前分支。';
    modal(entry[4],`<p><span class="tag">${label}</span></p><p>${entry[5]}</p><p>${html(note)}</p>`);
  }
  function sop(s){
    modal(s.title+' · 完整 SOP','<ol>'+layout(s).steps.map(step=>`<li><strong>${step[4]}</strong><p>${step[5]}</p></li>`).join('')+'</ol>');
  }
  function render(s){
    const d=f.description(s);
    $('.sop h3').innerHTML=html(s.title)+' <span class="tag">'+html(d.label)+'</span>';
    $('.sop p').textContent=s.reason&&s.requested?s.reason+'。可切换至模拟客户发送更正信息。':d.instruction;
    $('.script p').textContent=d.script;
    const live=$('.live');
    live.innerHTML='<b class="dot"></b>'+(s.owner==='human'?'人工处理中':s.owner==='waiting'?'等待接管':s.paused?'演示暂停':f.stage(s)==='done'?'已完成':'实时同步');
    live.dataset.mode=s.owner;
    const key=[s.id,f.stage(s),...s.trail].join(':');
    if(signature===key) return;
    signature=key;
    const {steps,lines}=layout(s);
    // 先绘未执行的连线，避免分支相交处遮挡实际路径。
    lines.sort((a,b)=>Number(state(s,a[0])==='complete'&&state(s,a[1])!=='future')-Number(state(s,b[0])==='complete'&&state(s,b[1])!=='future'));
    const svg=lines.map(([from,to,path])=>{
      const used=state(s,from)==='complete'&&state(s,to)!=='future';
      const current=used&&state(s,to)==='active';
      return `<path class="wire ${used?'traced':''}" d="${path}" marker-end="url(#${used?'on':'off'})"/>`+
        (current?`<path class="moving" d="${path}"/>`:'');
    }).join('');
    const marker=id=>`<marker id="${id}" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0L5 3L0 6" fill="none" stroke="${id==='on'?'#497cff':'#aab7cf'}" stroke-width="1.8"/></marker>`;
    graph.innerHTML=`<svg width="568" height="420" fill="none"><defs>${marker('on')}${marker('off')}</defs>${svg}</svg>`+
      (f.isAddress(s)?['未出库','已出库'].map((name,i)=>`<span class="route ${state(s,i?'intercept':'review')==='future'?'future':'chosen'} " style="left:${i?421:147}px">${name}</span>`).join(''):'')+
      steps.map(([id,x,y,ico,name])=>{
        const status=state(s,id);
        const mark=status==='active'?'<span class="pulse"></span>':status==='complete'?'<span class="done">'+icon('Check')+'</span>':'';
        return `<button data-node="${id}" class="node ${status}" style="left:${x}px;top:${y}px" title="查看节点详情" aria-current="${status==='active'?'step':'false'}"><span class="ico">${icon(ico)}</span>${name}${mark}</button>`;
      }).join('');
    if(previousId!==s.id){zoom=1;previousId=s.id}
    fit();
  }
  return {render,resize,expand,detail,sop,fit};
})();
