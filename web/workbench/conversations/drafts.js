// 坐席采纳与快捷回复统一在这里编辑草稿。只有工作台的发送操作才调用消息流转逻辑。
function createDraftActions({ getSession, fill, changed }) {
  const { $, html, modal, toast } = ui;
  const flow = RelayFlow;
  // 采纳只编辑坐席草稿，后续节点由真正发送的内容推进。
  function adopt(text, direction = '采纳 AI 建议') {
    const activeSession = getSession();
    if (activeSession.owner !== 'human') return;
    if (activeSession.draft.trim() && activeSession.draft !== text) {
      modal(
        '替换当前回复草稿？',
        '<p>已有未发送的内容。替换后可以继续编辑，确认前不会发送。</p>' +
          '<blockquote id="replacement" data-direction="' +
          html(direction) +
          '">' +
          html(text) +
          '</blockquote>' +
          '<div class="draftActions"><button data-act="close">保留原稿</button><button class="primary" data-act="replaceDraft">替换草稿</button></div>'
      );
      return;
    }
    flow.adoptSuggestion(activeSession, text, direction);
    changed();
    fill(text);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制');
    } catch {
      modal('请手动复制', '<p>' + html(text) + '</p>');
    }
  }

  function replaceDraft() {
    const activeSession = getSession();
    if (activeSession.owner !== 'human' || !$('dialog').open) return;
    const text = $('#replacement').textContent;
    $('dialog').close();
    flow.adoptSuggestion(activeSession, text, $('#replacement').dataset.direction);
    changed();
    fill(text);
  }

  function quick(role) {
    const activeSession = getSession();
    if (role === 'customer' && activeSession.approval)
      return fill('等一下，先不要提交，我要取消本次申请。', 'customer');
    if (role === 'customer') {
      const follow = activeSession.kind === '发票' ? '我还想查一下保修期。' : '我还想问一下怎么开发票？';
      const example = activeSession.outgoing ? follow : flow.example(activeSession);
      return fill(example || '请转人工客服。', 'customer');
    }
    modal(
      '快捷回复',
      [
        flow.description(activeSession).script,
        '您好，我来为您处理。',
        '请稍等，我正在为您核对订单信息。',
        '不客气，很高兴为您服务，祝您生活愉快！',
      ]
        .map(
          (text, i) =>
            '<button class="choice" data-reply="' +
            (i ? '快捷回复' : '采纳 AI 建议') +
            '">' +
            html(text) +
            '</button>'
        )
        .join('')
    );
  }

  function pick(text, direction) {
    $('dialog').close();
    const session = getSession();
    if (session.owner === 'human') return adopt(text, direction);
    flow.adoptSuggestion(session, text, direction);
    fill(text);
  }

  return { adopt, copy, quick, replaceDraft, pick };
}
