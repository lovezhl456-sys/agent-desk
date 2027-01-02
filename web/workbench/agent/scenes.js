const sceneView = (() => {
  const { $, icon, html, modal } = ui;
  const flow = RelayFlow;

  function renderScene(session) {
    const scene = $('#sceneName'),
      allowed = flow.canChooseScene(session);
    const automatic = session.kind === session.detected;
    $('.sopStage button').hidden = !allowed;
    scene.title = (automatic ? 'AI 识别' : '坐席选择') + ' · ' + session.title;
    if (!allowed) {
      scene.textContent = session.short;
      return;
    }
    const source = automatic ? 'TOP 1' : '手动';
    scene.innerHTML = `<button data-act="scenes" aria-haspopup="dialog" aria-label="切换场景，当前为${session.title}，${source}">
      ${session.short}<b>${source}</b>${icon('ChevronDown')}</button>`;
  }

  function choose(session) {
    if (!flow.canChooseScene(session)) return;
    const ranked = flow.scenes.rankIntents(session);
    const option = ({ kind, icon: mark, title, score, reason }, index) => {
      const current = session.kind === kind,
        top = index < 3;
      return `<button class="intentOption" data-scene="${kind}" aria-pressed="${current}">
        ${top ? '<b>TOP ' + (index + 1) + '</b>' : icon(mark)}
        <span class="intentLabel"><strong>${title}</strong>${current ? '<span class="chosen">' + icon('Check') + '当前</span>' : ''}
          ${top ? '<span class="intentReason">' + html(reason) + '</span>' : ''}
        </span>
        <span class="space"></span>
        ${top ? '<span class="scoreBar"><span style="width:' + score + '%"></span></span>' : ''}
        <span class="matchScore">${score}%</span>
      </button>`;
    };
    const rows = ranked.map(option);
    modal(
      '切换场景',
      `<div id="intentOptions">
      <div class="intentHeading">${icon('Sparkles')}AI 推荐意图<span class="space"></span>相似度</div>
      ${rows.slice(0, 3).join('')}
      <div class="intentHeading">其他场景<span class="space"></span>${rows.length - 3} 个</div>
      ${rows.slice(3).join('')}
      <p>相似度根据客户对话和订单状态由本地规则估算。切换后更新工作流和建议话术，不会自动发送。</p>
    </div>`
    );
  }

  function renderAdoption(session) {
    const button = $('.script [data-act="fill"]');
    const human = session.owner === 'human';
    button.classList.toggle('adopt', human);
    if (session.approval) {
      button.innerHTML = icon('PencilLine') + '编辑追问';
      button.title = '退回补充，在当前会话中编辑追问';
      return;
    }
    if (session.outgoing) {
      button.innerHTML = icon('Headset') + '接管后编辑';
      button.title = '取消待发并接管，转到坐席回复框';
      return;
    }
    button.innerHTML = icon('CornerDownLeft') + (human ? '采纳' : '填入输入框');
    button.title = '填入坐席回复框，编辑后由您发送';
  }

  function render(session, description) {
    renderAdoption(session);
    $('.sop h3').innerHTML =
      html(session.title) + ' <span class="tag">' + html(description.label) + '</span>';
    $('.sopGuide p').textContent = description.instruction;
    $('#strategy').textContent = flow.collaboration.strategy(session);
    const script = $('.script p');
    const suggestion = session.outgoing?.text || description.script;
    if (script.textContent !== suggestion) {
      script.textContent = suggestion;
      script.scrollTop = 0;
    }
    const insight = $('#insight');
    insight.hidden = session.owner !== 'human';
    if (!insight.hidden) insight.textContent = session.insight;
    const { risk, reason } = flow.scenes.assess(session);
    const line = $('#riskReason');
    line.hidden = risk === '低';
    line.dataset.level = risk;
    line.innerHTML = line.hidden
      ? ''
      : icon('CircleAlert') +
        '<strong>' +
        risk +
        '风险</strong><span>' +
        html(reason) +
        '</span>' +
        icon('ChevronRight');
    renderScene(session);
  }
  return { render, choose };
})();
