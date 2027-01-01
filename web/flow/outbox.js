// 一个会话同时只有一条候选回复。预览与已发消息分开，候选本身也是一次性凭据。
const RelayOutbox=(()=>{
  const windowMs=20000;
  function offer(s,content,now=Date.now()){
    if(s.outgoing||!content||s.owner!=='ai') return s.outgoing;
    s.outgoing=Object.freeze({...content,deadline:now+windowMs});
    return s.outgoing;
  }
  function valid(s,item){
    return !!item&&s.outgoing===item&&s.owner==='ai';
  }
  function consume(s,item){
    if(!valid(s,item)) return false;
    s.outgoing=null;
    return true;
  }
  // 仅在没有下一轮对话、核验或提交时恢复被撤回回复所推进的对话节点。
  const checkpoints=new WeakMap();
  function snapshot(s){
    return {phase:s.phase,trail:[...s.trail],sideQuestion:s.sideQuestion,holding:s.holding,
      insight:s.insight,manualResponse:s.manualResponse,handoffReason:s.handoffReason,provided:s.provided,pin:s.pin};
  }
  function remember(s,msg,before){
    checkpoints.set(msg,{before,kind:s.kind,phase:s.phase,receipt:s.receipt,verified:s.verified});
  }
  function recall(s,index){
    if(!Number.isInteger(index)||index<0) return null;
    const msg=s.messages[index];
    if(!msg||!['human','ai'].includes(msg.role)) return null;
    const state=checkpoints.get(msg);
    const noLaterTurn=s.messages.slice(index+1).every(m=>m.role==='event');
    const latest=state&&noLaterTurn&&s.kind===state.kind&&s.phase===state.phase&&
      s.receipt===state.receipt&&s.verified===state.verified;
    if(latest){
      const pin=s.pin;
      const keepPin=s.provided===state.before.provided;
      Object.assign(s,state.before);
      if(keepPin) s.pin=pin;
      s.outgoing=null;
    }
    const note={role:'event',time:msg.time,text:(msg.role==='ai'?'AI 客服':'苏宁')+' 撤回了一条消息'};
    s.messages=s.messages.with(index,note);
    return {latest:!!latest,role:msg.role};
  }
  return {windowMs,offer,valid,consume,snapshot,remember,recall};
})();
if(typeof module!=='undefined') module.exports=RelayOutbox;
