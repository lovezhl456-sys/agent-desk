const test=require('node:test');
const assert=require('node:assert/strict');
const f=require('../web/flow/engine.js');

function run(s){
  for(let n=0;n<16&&f.pending(s);n++) f.advance(s);
  assert.equal(f.pending(s),'','不应无限触发回复');
}
function review(id=0){
  const s=f.create(id);
  run(s);
  assert.equal(s.owner,'waiting');
  assert.equal(s.phase,'review');
  f.take(s);
  f.reply(s,f.description(s).script);
  assert.equal(f.pending(s),'customer');
  f.advance(s);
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
  f.advance(s);f.customer(s,'这是什么？');run(s);
  assert.equal(f.stage(s),'intent');
  f.customer(s,'不是这单');run(s);
  assert.equal(s.owner,'waiting');assert.equal(f.stage(s),'intent');
  f.take(s);f.handBack(s);run(s);
  assert.equal(s.owner,'waiting');
  f.take(s);f.customer(s,'对，就是这单');f.handBack(s);run(s);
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
  f.handBack(s);run(s);assert.equal(s.owner,'waiting');assert.equal(s.receipt,'');
  f.take(s);f.confirm(s,true);f.confirm(s,false);assert.ok(!f.submit(s));
  f.confirm(s,true);f.customer(s,'等一下，我不改了');f.handBack(s);run(s);
  assert.equal(s.receipt,'');assert.equal(s.owner,'waiting');
});
test('每个阶段都能接管，人工回复期间没有 AI 消息或自动提交',()=>{
  for(let step=0;step<5;step++){
    const s=f.create(0);
    for(let k=0;k<step;k++) f.advance(s);
    f.take(s);
    const before=s.messages.filter(m=>m.role==='ai').length;
    f.reply(s,'您好，我来处理。');run(s);
    assert.equal(s.messages.filter(m=>m.role==='ai').length,before);
    f.handBack(s);run(s);
    assert.equal(s.owner,'waiting');
    assert.equal(s.messages.filter(m=>m.card).length,1);
  }
  for(let step=0;step<4;step++){
    const s=ready();
    f.handBack(s);
    for(let k=0;k<step;k++) f.advance(s);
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
    assert.ok(s.messages.some(m=>m.role==='ai'&&m.text===s.fact));
  }
  assert.deepEqual(other,snapshot);
});
