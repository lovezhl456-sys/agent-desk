const test=require('node:test');
const assert=require('node:assert/strict');
const f=require('../web/flow/engine.js');
const {catalog,rankIntents}=f.scenes;

test('只有托管后人工接管可选场景，非法选择不干扰待发、进度或权限',()=>{
  for(const s of [f.create(0),f.create(4,true),f.create(3,true)]){
    const item=f.prepare(s);
    const before=[s.mode,s.kind,s.phase,s.messages.length];
    assert.equal(f.canChooseScene(s),false);
    assert.equal(f.chooseScene(s,'保修'),false);
    assert.equal(s.outgoing,item);
    assert.deepEqual([s.mode,s.kind,s.phase,s.messages.length],before);
    assert.equal(s.suspended.size,0);
  }
  const s=f.create(0);
  const item=f.prepare(s);
  f.decline(s,item);
  assert.equal(f.canChooseScene(s),true);
  assert.equal(f.chooseScene(s,s.kind),false);
  assert.equal(f.chooseScene(s,'未知'),false);
  assert.equal(f.chooseScene(s,'发票'),true);
  assert.equal(f.expire(s,item,item.deadline),false);
  assert.equal(f.handBack(s),true);
  assert.equal(f.chooseScene(s,'保修'),false);
  assert.equal(s.kind,'发票');
  assert.match(f.prepare(s).text,/发票/);
});

test('八个场景可全部选择，切换生成新建议，既不发送也不篡改推荐',()=>{
  const s=f.create(1,true);
  assert.equal(f.canChooseScene(s),true);
  const count=s.messages.length;
  const ranking=rankIntents(s);
  assert.deepEqual(ranking.slice(0,2).map(row=>row.kind),['退款','投诉']);
  assert.equal(new Set(ranking.map(row=>row.kind)).size,catalog.length);
  for(const [i,row] of ranking.entries()){
    assert.ok(row.score>=0&&row.score<=100);
    if(i) assert.ok(row.score<=ranking[i-1].score);
    if(i<3) assert.ok(row.score>0);
    if(row.kind!==s.kind) assert.equal(f.chooseScene(s,row.kind),true);
    assert.equal(s.title,row.title);
    assert.equal(s.mode,'taken');
    assert.equal(f.prepare(s),null);
    assert.equal(s.messages.length,count);
    assert.deepEqual(rankIntents(s),ranking);
  }
  f.chooseScene(s,'发票');
  assert.match(f.description(s).script,/开票/);
  f.chooseScene(s,'投诉');
  assert.match(f.description(s).script,/记录本次会话/);
  assert.equal(f.stage(s),'check');
});

test('手选场景保留到客户明确提出新诉求，客户消息更新推荐，坐席发言不参与打分',()=>{
  const s=f.create(2);
  f.take(s);
  const ranking=rankIntents(s);
  assert.equal(ranking[0].kind,'发货');
  f.chooseScene(s,'库存');
  assert.match(f.description(s).script,/库存/);
  f.reply(s,'我也可以帮您查退款、开票和保修。');
  f.customer(s,'先不退款，谢谢。');
  f.customer(s,'尾号是 1862。');
  assert.equal(s.kind,'库存');
  assert.deepEqual(rankIntents(s),ranking);
  f.customer(s,'我还想问一下怎么开票？');
  assert.equal(s.kind,'发票');
  const next=rankIntents(s);
  assert.equal(next[0].kind,'发票');
  assert.ok(next.slice(1,3).some(row=>row.kind==='发货'));
  assert.equal(s.mode,'taken');
  assert.equal(f.pending(s),'');
});

test('手动往返时按场景隔离草稿和核验，交还 AI 只执行当前已确认的申请',()=>{
  const s=f.create(1,true);
  assert.equal(f.canChooseScene(s),true);
  f.reply(s,f.description(s).script);
  f.advance(s);
  s.pin=s.provided;
  assert.equal(f.verify(s),'');
  f.confirm(s,true);
  s.draft='催办说明';
  f.chooseScene(s,'换货');
  assert.equal(s.draft,'');
  assert.equal(s.verified,false);
  assert.equal(s.pin,'');
  assert.equal(f.submit(s),false);
  s.draft='换色说明';
  f.chooseScene(s,'退款');
  assert.equal(s.phase,'ready');
  assert.equal(s.draft,'催办说明');
  assert.equal(s.verified,true);
  f.handBack(s);
  f.advance(s);
  assert.equal(s.tickets.length,1);
  assert.equal(s.tickets[0].kind,'退款');
  assert.match(f.prepare(s).text,/催办申请/);
  f.take(s);
  f.chooseScene(s,'换货');
  assert.equal(s.draft,'换色说明');
  assert.equal(s.receipt,'');
  assert.equal(s.tickets.length,1);
});
