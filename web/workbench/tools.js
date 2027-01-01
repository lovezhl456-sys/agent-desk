const toolsView = (() => {
  const {$,html,icon,product}=ui, f=RelayFlow;
  const tabs=['订单中心','客户档案','仓储物流','历史工单'];
  const badge=text=>'<span class="tag">'+html(text)+'</span>';
  const heading=(ico,title,tail='')=>`<h2>${icon(ico)}${title}<span class="space"></span>${tail}</h2>`;
  const panel=(body,cl='')=>`<section class="panel ${cl}">${body}</section>`;
  const list=pairs=>'<dl>'+pairs.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join('')+'</dl>';
  const person=s=>s.name[0]+'**　 138 **** ****';
  const original='浙江省杭州市拱墅区湖滨路 ** 号';
  const action=(id,text,cl='primary',enabled=true)=>`<button class="${cl}" data-act="${id}" ${enabled?'':'disabled'}>${text}</button>`;
  function history(s,current=false){
    const entries=current?s.tickets.filter(item=>item.kind===s.kind):[...s.tickets].reverse();
    if(!entries.length) return panel(heading('TicketCheck','工单记录')+'<p class="muted">当前会话还没有提交工单。</p>');
    return entries.map(item=>panel(heading('TicketCheck',item.title,badge('已受理'))+
      list([['工单编号',item.receipt],['申请内容',html(item.task)],['提交时间',item.submittedAt],['工单备注',html(item.note)||'无']]),'details')).join('');
  }
  function query(s){
    const tab=s.queryTab||0;
    const search=s.search??s.order;
    const bySession=s.bySession;
    const valid=search.trim()===(bySession?s.session:s.order);
    const input=panel(heading('Database','业务系统查询')+
      `<form class="fields" id="lookup"><select class="field" aria-label="查询类型" id="by"><option value="order">订单号</option><option value="session" ${bySession?'selected':''}>会话 ID</option></select>
      <input id="lookupInput" aria-label="查询值" type="search" class="field grow" value="${html(search)}" maxlength="40">
      <button class="primary">${icon('Search')}查询</button></form>
      <div class="subtabs">${tabs.map((name,i)=>`<button data-query="${i}" class="${i===tab?'blue':''}">${name}</button>`).join('')}</div>`);
    const details=panel(heading('ShoppingBag','订单详情','<span class="blue">'+s.status+'</span>')+product+
      list([['订单编号',s.order+action('copyOrder',icon('Copy'),'copy')],['下单时间','2026-12-31 14:22:08'],['收件人',person(s)],['原收货地址',original]]),'details');
    const locations={'待发货':'杭州一号仓已接单，等待拣货','已签收':'客户已签收','运输中':'杭州分拨中心已发车','退款中':'退货已入库','待支付':'等待付款'};
    const logistics=panel(heading('Truck','仓储物流',action('refresh',icon('RotateCw')+'刷新','copy'))+
      `<div class="notice">${icon('CircleCheck')}${f.isAddress(s)?f.isShipped(s)?'商品已出库，可申请物流拦截。':'商品尚未出库，支持申请修改收货地址。':s.fact}</div>
       <div class="track"><div>${locations[s.status]}<time>14:26</time></div>${s.status==='待支付'?'':'<div>订单已支付<time>14:23</time></div>'}<div>订单已创建<time>14:22</time></div></div>`,'logistics');
    const profile=panel(heading('UserRound','客户档案')+list([['微信昵称',s.name],['关联会话',s.session],['收件人',person(s)],['咨询业务',s.title],['订单编号',s.order]]),'details');
    const content=[details+logistics,profile,logistics,history(s)][tab];
    const empty=panel('<p>未找到记录。本演示仅查询当前客户的关联数据。</p>'+action('restoreQuery','恢复关联记录','secondary'));
    $('.query').innerHTML=input+(valid?content:empty)+
      '<div class="actions"><span class="copy">本地模拟 · '+f.makeTime()+'</span>'+action('openTicket','进入工单 SOP '+icon('ArrowRight'))+'</div>';
  }
  function ticket(s){
    const box=$('.ticket');
    if(!f.needsReview(s)){
      box.innerHTML=panel(heading('CircleCheck',s.title)+ '<p>这次咨询可直接回复客户，无需创建工单。</p>'+action('openAI','查看工作流','secondary'));
      return;
    }
    if(s.receipt){
      box.innerHTML=history(s,true)+panel(heading('CircleCheck','已提交'+f.taskName(s)+'申请')+'<p>申请已受理，可在历史工单中查询。'+(f.canHandBack(s)?'交还 AI 后将继续跟进客户。':'')+'</p>'+
        action('openAI','查看工作流','secondary'));
      return;
    }
    const reviewing=['review','proof','verify','ready'].includes(s.phase);
    const own=s.owner==='human';
    const head=panel(heading('TicketCheck',f.isShipped(s)?'申请物流拦截':s.title,badge('草稿'))+
      `<div class="steps"><b>${reviewing?icon('Check'):1}</b>关联订单<em></em><b>${s.phase==='ready'?icon('Check'):2}</b>核验信息<em></em><b>3</b>提交申请</div>`);
    if(!reviewing){
      box.innerHTML=head+panel(heading('Clock3','等待会话推进')+'<p>'+html(f.description(s).instruction)+'</p>'+action('openAI','返回工作流','secondary'));
      return;
    }
    const edit=own&&!s.verified;
    const data=f.isAddress(s)?'新收货地址':'申请内容';
    const prompt=!own?'请先接管会话':!s.provided?'请先向客户索取手机号后四位':s.verified?'手机号核验通过':'客户提供的尾号为 '+s.provided;
    const verify=action('verify',s.verified?'已核验':'核验','secondary',edit&&!!s.provided);
    const controls=panel(heading('ClipboardCheck','核验信息','<span class="blue mini">'+icon('Sparkles')+' 已关联会话</span>')+
      list([['关联订单',s.order+' '+badge(s.status)],['收件人',person(s)],...(f.isAddress(s)?[['原收货地址',original]]:[])])+
      `<label for="target">${data}</label><div class="field target" id="target">${html(f.taskText(s))}</div>
      <label for="pin">收件人手机号后四位</label><div class="fields">
        <input class="field grow" id="pin" inputmode="numeric" maxlength="4" placeholder="请输入四位数字" value="${html(s.pin)}" ${edit&&s.provided?'':'disabled'}>${verify}
      </div><div class="formHint ${s.verified?'ok':''}">${html(prompt)} ${!s.provided&&own?action('fill','采纳核验话术','blue',s.phase!=='proof'):''}</div>
      <label for="note">工单备注</label><textarea id="note" class="field multi" maxlength="300" placeholder="记录客户的补充要求（选填）" ${own?'':'disabled'}>${html(s.note)}</textarea>
      <label class="confirm"><input id="confirm" type="checkbox" ${s.verified&&own?'':'disabled'} ${s.confirmed?'checked':''}>已与客户确认申请内容和收件人信息</label>`,'form');
    const hint=!s.confirmed?'草稿保留至本轮演示结束':!own?'AI 将提交申请':f.canHandBack(s)?'可提交或交还 AI 办理':'已确认，可提交申请';
    box.innerHTML=head+controls+'<div class="actions"><span class="copy">'+html(hint)+'</span>'+
      (own?action('submit','提交申请 '+icon('ArrowRight'),'primary',s.phase==='ready'):action('openAI','查看工作流','secondary'))+'</div>';
  }
  return {query,ticket};
})();
