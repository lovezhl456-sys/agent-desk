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

test('AI 托管及托管暂停均须先接管再交还，每次交还只生效一次',()=>{
  for(const id of [0,1]){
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
