const test=require('node:test');
const assert=require('node:assert/strict');
const f=require('../web/flow/engine.js');
const advanceApproved=require('./advance-approved.js');
const {assess,priorityQueue,needsAttention}=f.scenes;
const suggestion=s=>f.description(s).script;
const ids=rows=>rows.map(s=>s.id);

test('高风险置顶且未接管优先，不改会话索引和普通会话相对次序',()=>{
  const rows=[0,1,2,3].map(i=>f.create(i,true));
  assert.deepEqual(ids(priorityQueue(rows).ordered),[1,0,2,3]);
  f.customer(rows[2],'这服务太差了！');
  assert.equal(rows[1].mode,'taken');
  const {ordered,pending}=priorityQueue(rows);
  assert.deepEqual(ids(ordered),[2,1,0,3]);
  assert.deepEqual(ids(pending),[2]);
  assert.deepEqual(ids(rows),[0,1,2,3]);
  f.customer(rows[2],'已经解决了，谢谢。');
  assert.deepEqual(ids(priorityQueue(rows).ordered),[1,0,2,3]);
  assert.equal(priorityQueue(rows).pending.length,0);
});
test('接管停止提醒，交还不会因同一风险重复催促，新高风险发言重新提醒',()=>{
  const s=f.create(0);
  f.customer(s,'我很生气！');
  assert.equal(s.owner,'ai');
  assert.ok(needsAttention(s));
  f.take(s);
  assert.ok(!needsAttention(s));
  assert.equal(assess(s).risk,'高');
  f.handBack(s);
  assert.ok(!needsAttention(s));
  f.customer(s,'我会向12315投诉');
  assert.ok(needsAttention(s));
  assert.match(assess(s).reason,/12315/);
  assert.equal(s.owner,'ai');
});
test('同一场景响应最新情绪，保留未解决的高风险证据，不改人工草稿',()=>{
  const s=f.create(0);
  f.take(s);
  s.draft='坐席手写草稿';
  const calm=suggestion(s);
  f.customer(s,'服务太差了！');
  const angry=suggestion(s);
  assert.notEqual(angry,calm);
  assert.match(angry,/抱歉/);
  f.customer(s,'我现在很着急，怎么还没好？');
  assert.equal(assess(s).risk,'高');
  assert.equal(assess(s).mood,'焦急');
  assert.equal(assess(s).text,'服务太差了！');
  assert.notEqual(suggestion(s),angry);
  assert.ok(!suggestion(s).includes('生气'));
  assert.equal(s.draft,'坐席手写草稿');
  assert.equal(s.messages.filter(m=>m.role==='ai').length,0);
});
test('对同一发货场景按情绪和风险分别措辞，保留订单确认',()=>{
  const s=f.create(2);
  const anxious=suggestion(s);
  assert.match(anxious,/急着用/);
  f.customer(s,'我担心寄错');
  const worried=suggestion(s);
  assert.match(worried,/顾虑/);
  assert.notEqual(anxious,worried);
  f.customer(s,'太离谱了！');
  f.customer(s,'我担心寄错');
  const high=suggestion(s);
  assert.notEqual(high,worried);
  for(const text of [high,anxious,worried]){
    assert.match(text,/订单/);
    assert.doesNotMatch(text,/高风险|中风险|情绪|承诺/);
  }
});
test('高风险退款催办建议保留尾号核验、工单事实和编号',()=>{
  const s=f.create(1,true);
  assert.match(assess(s).reason,/退款未到账/);
  assert.equal(s.mode,'taken');
  assert.match(suggestion(s),/催办/);
  assert.match(suggestion(s),/后四位/);
  assert.doesNotMatch(suggestion(s),/已提交|一定到账/);
  f.reply(s,suggestion(s));
  assert.equal(s.phase,'proof');
  advanceApproved(s);
  assert.equal(s.phase,'verify');
  assert.match(suggestion(s),/2739/);
  assert.equal(f.submit(s),false);
  s.pin='2739';assert.equal(f.verify(s),'');f.confirm(s,true);
  assert.match(suggestion(s),/退款催办/);
  assert.ok(f.submit(s));
  const receipt=suggestion(s);
  assert.match(receipt,/退款催办/);
  assert.ok(receipt.includes(s.receipt));
  f.reply(s,receipt);
  assert.equal(s.phase,'ack');
});
test('高风险客户变更地址时，保留新地址且不跳过核验',()=>{
  const s=f.create(7);
  for(let i=0;i<4;i++) advanceApproved(s);
  f.take(s);
  f.customer(s,'太离谱了，改到杭州市西湖区西溪路 88 号');
  assert.equal(assess(s).risk,'高');
  assert.match(suggestion(s),/西溪路 88 号/);
  assert.match(suggestion(s),/后四位/);
  assert.ok(!f.submit(s));
  f.customer(s,'先不要提交');
  assert.match(suggestion(s),/暂停办理/);
  assert.ok(!f.submit(s));
});

test('焦急客户追问退款时效，用当前进度作答，不虚构到账时间',()=>{
  const s=f.create(1,true);
  f.take(s);
  f.customer(s,'我现在很着急，怎么还没好？');
  assert.equal(assess(s).mood,'焦急');
  assert.equal(assess(s).risk,'高');
  const text=suggestion(s);
  assert.match(text,/支付渠道处理中/);
  assert.match(text,/还不能确定到账时间/);
  assert.doesNotMatch(text,/已提交|已核验/);
  f.reply(s,text);
  assert.equal(s.phase,'review');
  assert.equal(f.pending(s),'');
});

test('高风险并列时只提醒的托管会话和规则转人工都置顶，接待方式互相独立',()=>{
  const sessions=f.cases.map((_,i)=>f.create(i,true));
  const queue=()=>priorityQueue(sessions);
  assert.deepEqual(ids(queue().pending),[4]);
  assert.deepEqual(ids(queue().ordered).slice(0,3),[4,1,6]);
  for(const row of queue().ordered.slice(0,3)){
    const assessment=assess(row);
    assert.equal(assessment.risk,'高');
    assert.ok(assessment.brief);
    assert.ok(row.messages.some(m=>m.role==='customer'&&m.text===assessment.text));
  }
  assert.match(sessions[1].handoffReason,/核验/);
  assert.equal(sessions[4].mode,'ai');
  assert.match(sessions[6].handoffReason,/要求人工/);
  f.take(sessions[4]);
  assert.deepEqual(ids(queue().pending),[]);
  assert.deepEqual(ids(queue().ordered).slice(0,3),[1,4,6]);
  assert.equal(queue().ordered.length,sessions.length);
  assert.equal(new Set(queue().ordered).size,sessions.length);
});
test('第四位高风险客户只提示，其他会话接管不影响其待发稿，接管本人时取消',()=>{
  const sessions=f.cases.map((_,i)=>f.create(i,true));
  const s=sessions[0];
  f.customer(s,'我要投诉！');
  const draft=f.prepare(s,500);
  assert.ok(draft);
  assert.deepEqual(ids(priorityQueue(sessions).pending),[0,4]);
  assert.deepEqual(ids(priorityQueue(sessions).ordered).slice(0,4),[0,4,1,6]);
  f.take(sessions[4]);
  assert.deepEqual(ids(priorityQueue(sessions).pending),[0]);
  assert.equal(s.outgoing,draft);
  f.take(s);
  assert.equal(f.expire(s,draft,21000),false);
  assert.deepEqual(ids(priorityQueue(sessions).pending),[]);
});
