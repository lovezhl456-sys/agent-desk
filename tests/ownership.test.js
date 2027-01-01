const test=require('node:test');
const assert=require('node:assert/strict');
const f=require('../web/flow/engine.js');

test('普通人工会话直接接待，风险升高、切换场景或要求人工都不能开启托管',()=>{
  const s=f.create(3,true);
  assert.equal(s.phase,'review');
  assert.ok(s.messages.some(msg=>msg.role==='human'));
  assert.ok(s.messages.every(msg=>msg.role!=='ai'&&msg.role!=='event'));
  for(const text of ['我要投诉，请转人工','我想开发票','回到换货']){
    f.customer(s,text);
    assert.equal(f.scenes.assess(s).risk,'高');
    assert.equal(f.scenes.needsAttention(s),false);
    assert.equal(s.owner,'human');
    assert.equal(f.canTake(s),false);
    assert.equal(f.canHandBack(s),false);
    const count=s.messages.length;
    assert.equal(f.take(s),false);
    assert.equal(f.handBack(s),false);
    assert.equal(f.prepare(s),null);
    assert.equal(s.messages.length,count);
  }
  assert.equal(s.kind,'换货');
  assert.equal(s.phase,'review');
});

test('普通人工会话核验、提交、撤回时保持人工权限，AI 只分析',()=>{
  const s=f.create(3,true);
  f.reply(s,f.description(s).script);
  f.advance(s);
  assert.equal(s.phase,'verify');
  s.pin=s.provided;
  assert.equal(f.verify(s),'');
  f.confirm(s,true);
  assert.doesNotMatch(f.description(s).instruction,/交还/);
  assert.equal(f.handBack(s),false);
  assert.equal(f.submit(s),true);
  f.reply(s,f.description(s).script);
  assert.equal(f.recall(s,s.messages.length-1).latest,true);
  assert.equal(s.tickets.length,1);
  assert.equal(f.handBack(s),false);
  assert.equal(f.pending(s),'');
  assert.ok(s.messages.every(msg=>msg.role!=='ai'));
});

test('托管会话须先接管再交还，每次交还只生效一次',()=>{
  for(const id of [0,4]){
    const s=f.create(id,true);
    const draft=f.prepare(s);
    assert.equal(f.canTake(s),true);
    assert.equal(f.handBack(s),false);
    assert.equal(s.outgoing,draft);
    assert.equal(f.take(s),true);
    assert.equal(f.take(s),false);
    assert.equal(s.outgoing,null);
    assert.equal(f.canTake(s),false);
    assert.equal(f.canHandBack(s),true);
    f.customer(s,'请帮我开发票');
    assert.equal(s.kind,'发票');
    assert.equal(f.prepare(s),null);
    const node=f.stage(s);
    assert.equal(f.handBack(s),true);
    assert.equal(f.stage(s),node);
    assert.equal(f.handBack(s),false);
    assert.equal(f.canHandBack(s),false);
    assert.equal(f.pending(s),'ai');
  }
});

test('拒发和撤回最新 AI 回复都属于接管，原稿失效，可重新交还',()=>{
  const s=f.create(0);
  const draft=f.prepare(s,0);
  assert.equal(f.decline(s,draft),true);
  assert.equal(f.canHandBack(s),true);
  assert.equal(f.handBack(s),true);
  const next=f.prepare(s,3000);
  assert.equal(f.expire(s,draft,20000),false);
  assert.equal(f.approve(s,next),true);
  f.recall(s,s.messages.length-1);
  assert.equal(f.canHandBack(s),true);
  assert.equal(f.handBack(s),true);
  assert.equal(f.prepare(s,5000).deadline,25000);
});

test('风险只提示，投诉、强烈不满或否定转人工仍独立计时，只发送最新一稿',()=>{
  for(const text of ['我要投诉！','你们服务太差了！','我要向12315反映，先不要转人工。','不用转接到人工客服，开票一直失败，我很生气。']){
    const s=f.create(0);
    const stale=f.prepare(s,0);
    f.customer(s,text);
    assert.equal(f.scenes.assess(s).risk,'高');
    assert.equal(s.mode,'ai');
    const current=f.prepare(s,15000);
    assert.equal(current.deadline,35000);
    assert.equal(f.expire(s,stale,20000),false);
    assert.equal(f.expire(s,current,34999),false);
    assert.equal(f.expire(s,current,35000),true);
    assert.equal(s.messages.filter(m=>m.role==='ai').length,1);
  }
});

test('客户要求人工时无论风险高低都即时转接，取消原稿且不重复接管',()=>{
  for(const [text,risk] of [['请帮我转接到人工客服。','低'],['我很着急，给我人工客服！','中'],['我要投诉，请转人工。','高']]){
    const s=f.create(0);
    const stale=f.prepare(s,0);
    f.customer(s,text);
    assert.equal(f.scenes.assess(s).risk,risk);
    assert.equal(s.mode,'taken');
    assert.match(s.handoffReason,/要求人工/);
    assert.ok(f.canChooseScene(s));
    assert.equal(s.outgoing,null);
    assert.equal(f.expire(s,stale,20000),false);
    assert.equal(f.prepare(s),null);
    f.customer(s,'转人工客服');
    assert.equal(s.messages.filter(m=>m.text.includes('已自动转人工')).length,1);
    f.reply(s,'您好，我是客服苏宁，我来帮您处理。');
    assert.equal(s.messages.at(-1).role,'human');
    assert.equal(s.messages.filter(m=>m.role==='ai').length,0);
  }
});

test('客户否认关联订单后由人工澄清，不产生交还后立即转回的空档',()=>{
  const s=f.create(0);
  f.approve(s,f.prepare(s));
  f.customer(s,'不是这单！');
  assert.equal(s.mode,'taken');
  assert.match(s.handoffReason,/否认关联订单/);
  const count=s.messages.length;
  assert.equal(f.handBack(s),false);
  assert.equal(s.messages.length,count);
  assert.equal(f.canChooseScene(s),true);
  f.reply(s,'麻烦再确认一下订单。');
  f.customer(s,'对，就是这单。');
  assert.equal(f.handBack(s),true);
  assert.equal(s.mode,'ai');
  assert.ok(f.prepare(s));
});

test('需要人工核验时直接进入可回复状态，核验并确认后才交还提交',()=>{
  const s=f.create(1);
  f.approve(s,f.prepare(s));
  f.advance(s);
  const offer=f.prepare(s,0);
  assert.equal(f.expire(s,offer,20000),true);
  assert.equal(s.mode,'taken');
  assert.match(s.handoffReason,/退款催办需人工核验/);
  assert.equal(f.take(s),false);
  f.reply(s,f.description(s).script);
  f.advance(s);
  assert.equal(s.phase,'verify');
  assert.equal(f.handBack(s),false);
  s.pin=s.provided;
  assert.equal(f.verify(s),'');
  assert.equal(f.handBack(s),false);
  f.confirm(s,true);
  assert.equal(f.handBack(s),true);
  f.advance(s);
  assert.equal(s.tickets.length,1);
  assert.ok(f.prepare(s));
});
