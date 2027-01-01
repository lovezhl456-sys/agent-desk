const test=require('node:test');
const assert=require('node:assert/strict');
const f=require('../web/flow/engine.js');
const advanceApproved=require('./advance-approved.js');

function run(s){
  for(let n=0;n<16&&f.pending(s);n++) advanceApproved(s);
  assert.equal(f.pending(s),'','不应无限触发回复');
}
function review(id=0){
  const s=f.create(id);
  run(s);
  assert.equal(s.owner,'human');
  assert.equal(s.phase,'review');
  assert.equal(s.mode,'taken');
  f.reply(s,f.description(s).script);
  assert.equal(f.pending(s),'customer');
  advanceApproved(s);
  assert.equal(s.phase,'verify');
  assert.equal(f.pending(s),'');
  return s;
}
function ready(id){
  const s=review(id);
  s.pin=s.provided;
  assert.equal(f.verify(s),'');
  f.confirm(s,true);
  assert.equal(s.phase,'ready');
  return s;
}
for(const id of [0,1,3,7]){
  test(f.cases[id][0]+' · 人工提交后交还，AI 不重复提交',()=>{
    const s=ready(id);
    if(f.isAddress(s)) assert.ok(s.trail.includes(id===0?'review':'intercept'));
    assert.ok(f.submit(s)); assert.ok(!f.submit(s));
    assert.equal(f.pending(s),'');
    f.handBack(s); run(s);
    assert.equal(s.phase,'done');
    assert.equal(s.messages.filter(m=>m.role==='event'&&m.text.includes(s.receipt)).length,1);
    assert.equal(s.messages.filter(m=>m.role==='ai'&&m.text.includes(s.receipt)).length,1);
  });
  test(f.cases[id][0]+' · 人工审核后交还，AI 只提交一次',()=>{
    const s=ready(id);
    f.handBack(s); run(s);
    assert.equal(s.phase,'done');
    assert.equal(s.messages.filter(m=>m.text.startsWith('AI 已提交')).length,1);
    f.customer(s,'工单进度如何？');run(s);
    assert.equal(s.messages.at(-1).role,'ai');
    assert.match(s.messages.at(-1).text,new RegExp(s.receipt));
    assert.equal(s.messages.filter(m=>m.text.startsWith('AI 已提交')).length,1);
  });
}
test('疑问和否定都不能代替订单确认',()=>{
  const s=f.create(0);
  advanceApproved(s);f.customer(s,'这是什么？');run(s);
  assert.equal(f.stage(s),'intent');
  f.customer(s,'不是这单');run(s);
  assert.equal(s.owner,'human');assert.equal(f.stage(s),'intent');
  assert.equal(f.handBack(s),false);run(s);
  assert.equal(s.owner,'human');
  f.customer(s,'对，就是这单');f.handBack(s);run(s);
  assert.equal(f.stage(s),'review');
});
test('手工模拟客户输入可驱动节点，客户提出更正时撤回旧核验',()=>{
  const s=f.create(0);
  f.take(s);f.reply(s,'请核对订单号');f.customer(s,'没错');
  assert.equal(f.stage(s),'check');
  f.reply(s,'请提供新地址');f.customer(s,'新地址是上海市徐汇区东方路 66 号');
  assert.equal(s.address,'上海市徐汇区东方路 66 号');
  assert.equal(f.stage(s),'review');
  f.customer(s,'尾号6824');
  s.pin='6824';assert.equal(f.verify(s),'');f.confirm(s,true);
  f.customer(s,'改到上海市徐汇区东方路 99 号，电话不变');
  assert.equal(s.verified,false);assert.equal(s.confirmed,false);
  assert.deepEqual(s.trail,['intent','check']);assert.ok(!f.submit(s));
  assert.equal(s.address,'上海市徐汇区东方路 99 号');
});
test('未收到尾号、输错、未勾选、交还和取消均不能绕过人工核验',()=>{
  const s=review();
  s.pin='1234';assert.ok(f.verify(s));f.confirm(s,true);assert.ok(!f.submit(s));
  s.pin=s.provided;assert.equal(f.verify(s),'');assert.ok(!f.submit(s));
  assert.equal(f.handBack(s),false);run(s);assert.equal(s.owner,'human');assert.equal(s.receipt,'');
  f.confirm(s,true);f.confirm(s,false);assert.ok(!f.submit(s));
  f.confirm(s,true);f.customer(s,'等一下，我不改了');f.handBack(s);run(s);
  assert.equal(s.receipt,'');assert.equal(s.owner,'human');
});
test('每个阶段都能接管，人工回复期间没有 AI 消息或自动提交',()=>{
  for(let step=0;step<5;step++){
    const s=f.create(0);
    for(let k=0;k<step;k++) advanceApproved(s);
    f.take(s);
    const before=s.messages.filter(m=>m.role==='ai').length;
    f.reply(s,'您好，我来处理。');run(s);
    assert.equal(s.messages.filter(m=>m.role==='ai').length,before);
    f.handBack(s);run(s);
    assert.equal(s.owner,'human');
    assert.equal(s.messages.filter(m=>m.card).length,1);
  }
  for(let step=0;step<4;step++){
    const s=ready();
    f.handBack(s);
    for(let k=0;k<step;k++) advanceApproved(s);
    f.take(s);const before=s.messages.filter(m=>m.role==='ai').length;
    run(s);
    assert.equal(s.messages.filter(m=>m.role==='ai').length,before);
    if(step===0) assert.equal(s.receipt,'');
    f.handBack(s);run(s);assert.equal(s.phase,'done');
    assert.equal(s.messages.filter(m=>m.text.startsWith('AI 已提交')).length,1);
  }
});
test('普通查询自动闭环，独立客户状态互不影响',()=>{
  const other=review();
  const snapshot=structuredClone(other);
  for(const id of [2,4,5,6]){
    const s=f.create(id);run(s);
    assert.equal(s.phase,'done');assert.equal(s.receipt,'');
    assert.ok(s.messages.some(m=>m.role==='ai'&&m.text.includes(s.fact)));
  }
  assert.deepEqual(other,snapshot);
});

test('接管期间每轮分析坐席和客户消息，追问不打断主流程',()=>{
  const s=f.create(0);
  f.take(s);
  f.reply(s,'麻烦核对这笔订单。');
  f.customer(s,'没错');
  f.reply(s,'请把新的收货地址发给我。');
  f.customer(s,'请改到上海市徐汇区星光路 62 号');
  assert.match(f.description(s).script,/星光路/);
  f.reply(s,'请问您手机最后四位是多少？');
  assert.equal(f.stage(s),'proof');
  const ask=f.description(s).script;
  f.customer(s,'为什么要提供手机号？');
  assert.match(f.description(s).script,/保护/);
  assert.equal(f.pending(s),'');
  f.reply(s,'我们仅用于确认身份。');
  assert.equal(f.description(s).script,ask);
  f.customer(s,'后四位是6824');
  assert.equal(f.stage(s),'verify');
  assert.match(f.description(s).script,/6824/);
  f.reply(s,'收到尾号，我先核实一下，请稍等。');
  assert.equal(s.provided,'6824');
  assert.match(f.description(s).script,/耐心等待/);
  assert.equal(s.owner,'human');
  assert.equal(s.messages.filter(m=>m.role==='ai').length,0);
  assert.equal(s.receipt,'');
});
test('人工确认订单后，客户一次性给出新地址和尾号，正常撤销失效凭证',()=>{
  const s=f.create(7);
  f.take(s);
  f.reply(s,'订单已经核实，请给我新的收货地址。');
  assert.equal(s.phase,'details');
  f.customer(s,'改为上海市黄浦区中山路 1200 号，手机号后四位 5026');
  assert.equal(s.address,'上海市黄浦区中山路 1200 号');
  assert.equal(s.provided,'5026');
  assert.deepEqual(s.trail,['intent','check','intercept','proof']);
  assert.equal(f.stage(s),'verify');
  f.customer(s,'换到杭州市西湖区西溪路 1600 号');
  assert.equal(f.stage(s),'intercept');
  assert.equal(s.provided,'');
  f.reply(s,'请确认尾号是5026吗？');
  assert.equal(s.provided,'');
  assert.equal(f.stage(s),'proof');
});
test('交还时已询问尾号，AI 等客户回复，不再重复询问',()=>{
  const s=f.create(0);
  run(s);
  assert.equal(s.mode,'taken');
  f.reply(s,'麻烦告诉我收件人手机号的最后4位。');
  const before=s.messages.length;
  f.handBack(s);
  assert.equal(f.pending(s),'customer');
  run(s);
  assert.equal(s.owner,'human');
  assert.equal(f.stage(s),'verify');
  assert.equal(s.messages.slice(before).filter(m=>m.role==='ai').length,0);
});
test('交还 AI 处理尚未答复的追问，保留人工确认与提交进度',()=>{
  const s=ready();
  f.customer(s,'大概多久能办好？');
  assert.equal(f.pending(s),'');
  assert.equal(f.stage(s),'submit');
  f.handBack(s);advanceApproved(s);
  assert.match(s.messages.at(-1).text,/时间/);
  assert.equal(s.receipt,'');
  run(s);
  assert.equal(s.messages.filter(m=>m.text.startsWith('AI 已提交')).length,1);
});
test('坐席自行反馈后交还，AI 只续办尚未结束的步骤',()=>{
  const s=ready();
  f.submit(s);
  f.reply(s,'已经帮您提交了，记得查看短信。');
  assert.equal(s.phase,'ack');
  f.customer(s,'谢谢！');
  const before=s.messages.length;
  f.handBack(s);run(s);
  const output=s.messages.slice(before).filter(m=>m.role==='ai');
  assert.equal(output.length,1);
  assert.match(output[0].text,/不客气/);
  assert.equal(s.phase,'done');
});
test('普通咨询支持人工改写答复，交还后不会重新回答',()=>{
  const s=f.create(6);
  advanceApproved(s);advanceApproved(s);f.take(s);
  f.reply(s,'这款产品有一年保修，凭订单即可。');
  assert.equal(s.phase,'ack');
  assert.ok(s.trail.includes('answer'));
  f.handBack(s);run(s);
  assert.equal(s.phase,'done');
  assert.ok(!s.messages.some(m=>m.role==='ai'&&m.text.includes(s.fact)));
});
