// 完整路径用例由测试坐席逐次确认业务和话术。二者的独立边界分别在 confirmation、outbox 用例中验证。
const f=require('../web/flow/engine.js');
module.exports=function advanceApproved(s){
  f.advance(s);
  if(s.approval) f.resolveApproval(s,s.approval,'approve');
  if(s.outgoing) f.approve(s,s.outgoing);
};
