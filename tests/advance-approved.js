// 业务流程用例模拟每次由坐席立即确认。真实待发边界由 outbox.test.js 独立覆盖。
const f=require('../web/flow/engine.js');
module.exports=function advanceApproved(s){
  f.advance(s);
  if(s.outgoing) f.approve(s,s.outgoing);
};
