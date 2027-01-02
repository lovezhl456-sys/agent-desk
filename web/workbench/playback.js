// 演示时钟仅调度下一步。20 秒待发由 replyReview 按每个会话的真实截止时间处理。
function createPlayback({ getSession, blocked, update, renderComposer }) {
  const flow = RelayFlow;
  let timer,
    generation = 0,
    speed = 1;
  // 切换接待方、会话、脚本轮次时立即撤销上一个定时事件，执行前还要核对来源。
  function schedule() {
    clearTimeout(timer);
    const activeSession = getSession();
    const version = ++generation,
      actor = flow.pending(activeSession);
    if (!actor || activeSession.outgoing || activeSession.paused || blocked()) return;
    timer = setTimeout(
      () => {
        if (version !== generation || getSession() !== activeSession || flow.pending(activeSession) !== actor)
          return;
        flow.advance(activeSession);
        update();
      },
      (actor === 'ai' ? 2100 : 2850) / speed
    );
  }

  const actions = {
    pause() {
      const activeSession = getSession();
      activeSession.paused = !activeSession.paused;
      update();
    },
    step() {
      const activeSession = getSession();
      activeSession.paused = true;
      flow.advance(activeSession);
      update();
    },
    speed() {
      speed = { 1: 1.5, 1.5: 2, 2: 0.5, 0.5: 1 }[speed];
      renderComposer();
      schedule();
    },
  };
  return {
    actions,
    schedule,
    get speed() {
      return speed;
    },
  };
}
