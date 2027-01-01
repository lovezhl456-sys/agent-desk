const test=require('node:test');
const assert=require('node:assert/strict');
const f=require('../web/flow/engine.js');
const advanceApproved=require('./advance-approved.js');

function advanceUntilIdle(s){
  for(let n=0;n<15&&f.pending(s);n++) advanceApproved(s);
  assert.equal(f.pending(s),'');
}

const requests={
  改址:'我想改收货地址',退款:'我要申请退款',发货:'什么时候能发货？',换货:'能帮我换货吗？',
  发票:'我还想开发票',库存:'现在还有库存吗？',保修:'保修期多久？',投诉:'我要投诉'
};

test('从首条客户消息识别场景，坐席回复中提到的业务不触发自动切换',()=>{
  for(const [id] of f.cases.entries()){
    const s=f.create(id);
    assert.equal(s.kind,f.scenes.detect(s.messages[0].text));
    f.take(s);
    const initial=s.kind;
    f.reply(s,'我可以为您开票、申请退款或者登记投诉。');
    assert.equal(s.kind,initial);
    assert.equal(s.suspended.size,0);
  }
});

test('每位客户都能用自然语言触发八种场景，订单状态保持一致',()=>{
  for(const [id] of f.cases.entries()){
    for(const {kind} of f.scenes.catalog){
      const s=f.create(id);
      const order=s.order,status=s.status;
      if(s.kind!==kind) f.customer(s,requests[kind]);
      advanceUntilIdle(s);
      assert.equal(s.order,order);
      assert.equal(s.status,status);
      assert.equal(s.kind,kind);
      assert.equal(s.phase,f.needsReview(s)?'review':'done');
      if(f.needsReview(s)) assert.equal(s.owner,'human');
      if(s.unavailable) assert.equal(f.needsReview(s),false);
    }
  }
});

test('同一会话切换并恢复核验、草稿与接管权，未处理场景不触发回复',()=>{
  const s=f.create(0);
  advanceUntilIdle(s);assert.equal(s.mode,'taken');
  f.customer(s,'尾号 6824');
  s.note='客户要求改到公司';s.draft='这份草稿只属于改址';s.pin='6824';
  assert.equal(f.verify(s),'');
  f.confirm(s,true);
  const address=s.address;
  const prior=s.messages.length;
  f.customer(s,requests.发票);
  assert.equal(s.kind,'发票');
  assert.equal(s.owner,'human');
  assert.equal(s.phase,'check');
  assert.equal(s.note+s.draft+s.pin+s.address,'');
  assert.equal(s.verified,false);
  assert.equal(f.pending(s),'');
  assert.equal(f.submit(s),false);
  f.reply(s,'您可以在订单详情开票。');
  f.customer(s,'谢谢。');
  f.customer(s,'继续修改收货地址');
  assert.equal(s.kind,'改址');
  assert.equal(s.phase,'ready');
  assert.equal(s.address,address);
  assert.equal(s.draft,'这份草稿只属于改址');
  assert.equal(s.note,'客户要求改到公司');
  assert.equal(s.owner,'human');
  assert.ok(!s.messages.slice(prior).some(m=>m.role==='ai'));
  f.handBack(s);advanceUntilIdle(s);
  assert.equal(s.tickets.length,1);
  assert.equal(s.tickets[0].task,address);
});

test('新的客户诉求自动切换，否定和坐席引用不触发切换',()=>{
  const s=f.create(0);f.take(s);
  f.reply(s,'开票、换货、保修、投诉均可处理。');
  f.customer(s,'我不想退款了。');
  assert.equal(s.kind,'改址');
  f.customer(s,'我不需要退款，能帮忙开张发票吗？');
  assert.equal(s.kind,'发票');
  f.customer(s,'我很着急，请尽快帮我查一下多久能发货');
  assert.equal(s.kind,'发货');
  assert.equal(f.scenes.assess(s).risk,'中');
  f.customer(s,'我要投诉！');
  assert.equal(s.kind,'投诉');
  assert.equal(s.owner,'human');
  assert.equal(f.scenes.assess(s).risk,'高');
  const transitions=s.messages.filter(m=>m.role==='event').length;
  f.customer(s,'我想补充一下情况');
  f.customer(s,'我要投诉');
  assert.equal(s.kind,'投诉');
  assert.equal(s.messages.filter(m=>m.role==='event').length,transitions);
});

test('情绪仅由客户发言更新，客服风险可升级和缓解',()=>{
  const s=f.create(0);f.take(s);
  assert.equal(f.scenes.assess(s).risk,'低');
  f.reply(s,'投诉、曝光和起诉。');
  assert.equal(f.scenes.assess(s).mood,'平静');
  f.customer(s,'很担心寄错');
  assert.equal(f.scenes.assess(s).risk,'中');
  f.customer(s,'这也太离谱了！');
  assert.equal(f.scenes.assess(s).mood,'愤怒');
  f.customer(s,'确认无误，尾号是 6824。');
  assert.equal(f.scenes.assess(s).risk,'高');
  f.customer(s,'已经解决了，谢谢');
  assert.equal(f.scenes.assess(s).risk,'低');
  assert.equal(f.scenes.assess(s).mood,'满意');
  assert.equal(f.scenes.sentiment('我不打算投诉').risk,'低');
  assert.equal(f.scenes.sentiment('还没解决').risk,'中');
});

test('改址和投诉各自核验，工单留在各自场景，历史保留两条记录',()=>{
  const s=f.create(0);advanceUntilIdle(s);assert.equal(s.mode,'taken');
  for(const kind of ['改址','投诉']){
    if(s.kind!==kind) f.customer(s,requests[kind]);
    if(s.phase==='check') f.reply(s,f.description(s).script);
    assert.equal(s.phase,'review');
    assert.equal(s.verified,false);
    assert.equal(s.receipt,'');
    f.customer(s,'尾号是6824');
    s.pin='6824';assert.equal(f.verify(s),'');
    f.confirm(s,true);
    assert.ok(f.submit(s));
  }
  assert.equal(s.tickets.length,2);
  assert.notEqual(s.tickets[0].receipt,s.tickets[1].receipt);
  assert.notEqual(s.tickets[0].task,s.tickets[1].task);
  f.customer(s,'继续修改收货地址');
  assert.equal(s.kind,'改址');
  assert.equal(s.receipt,s.tickets[0].receipt);
  assert.equal(f.submit(s),false);
});

test('切换时明确撤销的申请不可沿旧确认提交',()=>{
  const s=f.create(0);advanceUntilIdle(s);assert.equal(s.mode,'taken');
  f.customer(s,'尾号是6824');s.pin='6824';f.verify(s);f.confirm(s,true);
  f.customer(s,'我不改了，先帮我开票');
  assert.equal(s.kind,'发票');
  f.customer(s,'继续修改收货地址');
  assert.equal(s.kind,'改址');
  assert.ok(!s.verified&&!s.confirmed);
  assert.equal(f.submit(s),false);
});

test('切回改址并同轮更正地址，不能提交旧地址',()=>{
  const s=f.create(0);advanceUntilIdle(s);assert.equal(s.mode,'taken');
  f.customer(s,'尾号6824');s.pin='6824';f.verify(s);f.confirm(s,true);
  f.customer(s,'我要投诉退款太慢');
  assert.equal(s.kind,'投诉');
  f.reply(s,'我会记录并交由专员跟进。');
  assert.equal(s.phase,'review');
  f.customer(s,'继续修改地址，改到杭州市西湖区曙光路 100 号');
  assert.equal(s.kind,'改址');
  assert.equal(s.address,'杭州市西湖区曙光路 100 号');
  assert.equal(s.verified,false);
  assert.equal(f.submit(s),false);
});
