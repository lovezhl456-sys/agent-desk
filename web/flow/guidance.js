// 根据当前阶段生成 SOP 和基础话术，再按情绪、风险和追问调整建议。
const RelayGuidance = (() => {
  const { suggest } = typeof module !== 'undefined' ? require('./tone.js') : RelayTone;
  const rules = typeof module !== 'undefined' ? require('./rules.js') : RelayRules;
  const scenes = typeof module !== 'undefined' ? require('./scenes.js') : RelayScenes;
  const { isAddress, isShipped, needsReview, taskName, taskText, canHandBack } = rules;

  const orderAsk = (session) =>
    session.kind === '投诉'
      ? '很抱歉给您带来困扰。请问您要反馈的是下面这笔订单吗？'
      : '您好，我来帮您处理' + session.kind + '问题。请问是下面这笔订单吗？';

  function checkText(session) {
    if (!isAddress(session)) return session.fact;
    const result = isShipped(session)
      ? '包裹已经出库，需要联系承运商尝试拦截。'
      : '这笔订单还没出库，可以申请修改。';
    return result + '请发一下新的收货地址，收件人和手机号需要一起改吗？';
  }

  function proofAsk(session) {
    const lead = isAddress(session)
      ? '收到，新地址是' + session.address + '，收件人和电话保持不变。'
      : '本次需要办理' + taskText(session) + '。';
    return lead + '麻烦您确认一下，并提供收件人手机号后四位，方便我为您核验。';
  }

  function outcome(session) {
    if (!needsReview(session)) return session.fact;
    const tail = isShipped(session)
      ? '能否拦截成功以承运商反馈为准，请留意短信。'
      : '处理结果会通过短信通知您。';
    return '已为您提交' + taskName(session) + '申请，工单号 ' + session.receipt + '。' + tail;
  }

  function description(session) {
    const task = session.approval;
    if (task) return step('待人工确认', task.reason + task.effect, task.question);
    if (session.awaitingSupplement && session.manualResponse && session.owner === 'ai') {
      return step(
        session.outgoing ? '追问待发送' : '等待客户补充',
        '申请已退回，客户补充信息后需重新核验，确认前不会提交。',
        session.awaitingSupplement
      );
    }
    const result = baseDescription(session);
    if (session.sentiment)
      result.script = suggest(session, result.script, scenes.assess(session), taskName(session));
    if (session.earlyAddress && session.phase === 'intro' && !session.sideQuestion && !session.requested)
      result.script = '新地址是' + session.earlyAddress + '。' + result.script.replace(/^您好，/, '');
    return result;
  }

  // 每个业务阶段在同一处给出画布标签、SOP 说明和基础话术。
  function step(label, instruction, script) {
    return { label, instruction, script };
  }

  function checkInstruction(session) {
    if (isAddress(session)) return '查验出库记录。未出库可申请改址，已出库需联系承运商拦截。';
    if (session.kind === '投诉') return '先回应客户的不满，再记录本次投诉并申请专员跟进。';
    return (
      session.check + '，' + (needsReview(session) ? '确认办理内容后转人工核验。' : '向客户说明查询结果。')
    );
  }

  function submitInstruction(session) {
    if (rules.needsConfirmation(session) && session.mode !== 'direct')
      return session.owner === 'ai'
        ? '信息已核验，提交前将发起人工二次确认。'
        : '信息已核验，可自行提交。交还 AI 后，提交前需要人工二次确认。';
    if (session.owner === 'ai') return '信息已核验，AI 将提交申请。';
    if (canHandBack(session)) return '信息已核验，可在工单中提交申请，也可交还 AI 提交。';
    return '信息已核验，请在工单中提交申请。';
  }

  function phaseDescription(session) {
    switch (session.phase) {
      case 'intro':
        return step(
          '识别' + session.kind + '意图',
          '根据客户的消息识别业务，发送关联订单，请客户确认。',
          orderAsk(session)
        );
      case 'confirm':
        return step(
          '等待订单确认',
          '已发出订单卡片。客户确认后，将查询该订单的' + (isAddress(session) ? '出库状态。' : '业务记录。'),
          '麻烦确认一下是这笔订单吗？'
        );
      case 'check':
        return step(
          isAddress(session) ? '判断出库状态' : session.check,
          checkInstruction(session),
          checkText(session)
        );
      case 'details':
        return step(
          '等待新地址',
          (isShipped(session) ? '包裹已出库。' : '订单尚未出库。') +
            '等待客户提供新地址。收到后将同步到工单，交由人工核验。',
          '请提供新的收货地址，收件人和联系电话保持不变吗？'
        );
      case 'review': {
        const shipping = isShipped(session) ? '已出库，需拦截。' : '订单尚未出库。';
        return step(
          '确认申请内容',
          (isAddress(session) ? shipping : session.fact) +
            '请向客户确认手机号后四位，再到「工单 SOP」核验并提交。',
          proofAsk(session)
        );
      }
      case 'proof':
        return step(
          '等待客户提供尾号',
          '已询问手机号后四位。等待客户回复，收到后同步到工单。',
          '只需提供收件人手机号后四位，不必发送完整号码。'
        );
      case 'verify':
        if (session.verified)
          return step(
            '待人工确认',
            '手机号已核验。请在工单中确认申请内容。',
            '信息核验通过，请稍等，我会为您提交申请。'
          );
        return step(
          '核验客户信息',
          '客户提供了尾号 ' + session.provided + '。请在「工单 SOP」中核验并确认申请内容。',
          '收到尾号 ' + session.provided + '，我先为您核验信息，请稍等。'
        );
      case 'ready':
        return step(
          '提交' + taskName(session) + '申请',
          submitInstruction(session),
          '信息已经核验通过，正在为您提交申请。'
        );
      case 'notify':
        if (needsReview(session))
          return step(
            '反馈工单进度',
            '已提交工单 ' + session.receipt + '。请将受理情况告知客户。',
            outcome(session)
          );
        return step('答复客户', '已查到业务结果，请告知客户。', outcome(session));
      case 'ack':
        return step(
          '等待客户回复',
          '已向客户反馈。等待客户确认是否还有其他问题。',
          '请问还有其他需要帮助的地方吗？'
        );
      case 'closing':
        return step(
          '结束本次服务',
          '客户已确认，发送结束语后完成本次服务。',
          '不客气，很高兴为您服务，祝您生活愉快！'
        );
      case 'done':
        return step(
          '本次流程已完成',
          needsReview(session)
            ? '已反馈工单 ' + session.receipt + ' 的受理情况，后续可在系统查询中查看记录。'
            : '客户已收到答复，未产生工单。可模拟客户追问，或重新演示。',
          '您还有其他问题吗？我可以继续帮您查询。'
        );
    }
  }

  function baseDescription(session) {
    if (session.requested)
      return step(
        '等待客户澄清',
        '客户对申请有异议。请先核实需求，切换到「模拟客户」可以补充更正信息。',
        '已暂停办理，请您确认一下需要更正的信息。'
      );
    const current = phaseDescription(session);
    if (session.sideQuestion)
      return step(
        '回复客户追问',
        '先回应客户的问题，再继续「' + current.label + '」。',
        session.sideQuestion
      );
    if (session.holding && session.phase !== 'done') {
      const next =
        session.phase === 'verify' && !session.verified ? '核对完成后，我会马上告诉您结果。' : current.script;
      current.script = '感谢您的耐心等待。' + next;
    }
    return current;
  }

  return { suggest, description, outcome };
})();
if (typeof module !== 'undefined') module.exports = RelayGuidance;
