// 设计稿只切换右栏视图，所有会话和业务信息都是固定示例。
const conversations = [
  ['林晓晴', '改到杭州市西湖区云栖路 88 号 A 座 6 楼，收件人和电话都不变。','14:32',0],
  ['陈子豪', '退款已经三天了，怎么还没到账？','14:31',0],
  ['小鹿', '请问今天下单什么时候发货？','14:30',1],
  ['沈若溪', '好的，那就麻烦你帮我换一下。','14:28',2],
  ['周先生', '有电子发票吗？','14:26',1],
  ['一颗橘子', '这个颜色还有库存吗？','14:25',1],
  ['张宇航', '想问一下保修期是多久','14:23',1],
  ['许安安', '怎么查询我的物流信息呀？','14:20',1],
];
document.querySelector('#list').innerHTML=conversations.map(([name,text,time,status],i)=>`
  <div class="row ${i===0?'selected':''}">
    <span data-person="${i}"></span>
    <div class="summary"><div><strong>${name}</strong><time>${time}</time></div>
    <div class="preview">${text}</div>
    <div><span class="tag s${status}">${['待接管','AI 接待','人工中'][status]}</span>${i===1?'<b class="unread">2</b>':''}</div></div>
  </div>`).join('');
document.querySelectorAll('i').forEach(icon=>{
  const name=icon.textContent;
  icon.innerHTML=`<svg aria-hidden="true" viewBox="0 0 24 24"><use href="#${name}"/></svg>`;
});
function selectPane(){
  const view=['#query','#ticket'].includes(location.hash)?location.hash:'#agent';
  document.querySelectorAll('nav a').forEach(link=>link.classList.toggle('current',link.hash===view));
  document.querySelectorAll('.pane').forEach(pane=>pane.hidden=!pane.classList.contains(view.slice(1)));
}
function fit(){
  document.querySelector('#desk').style.transform=`translate(-50%,-50%) scale(${Math.min(innerWidth/1600,innerHeight/1000)})`;
}
window.addEventListener('hashchange',selectPane);
window.addEventListener('resize',fit);
fit();
selectPane();
