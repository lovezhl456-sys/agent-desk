// 每份草稿绑定消息或异常操作。保存只更新标注库，不调用工作台的接管、发送和提交动作。
const qualityReview = (() => {
  const { html, icon } = ui;
  const { badge } = monitorViews;
  const { fields, tags, states, blank } = reviewModel;
  let storage;
  try {
    storage = window.localStorage;
  } catch {}
  const ledger = reviewModel.create(storage);
  const drafts = new Map();
  let catalog = new Map();
  const scenes = [...new Set([...RelayFlow.scenes.catalog.map((s) => s.title), '物流拦截', '退款申请'])];
  const current = (record) => ledger.get(record) || catalog.get(ledger.key(record));
  function load(data, scope) {
    catalog = ledger.enrich(data, scope);
  }
  function draft(record) {
    const id = ledger.key(record);
    if (!drafts.has(id)) {
      const source = current(record)?.form || blank(record.snapshot.title);
      drafts.set(id, { ...source, answers: [...source.answers], issues: [...source.issues] });
    }
    return drafts.get(id);
  }
  const options = (items, value) =>
    items.map((t) => `<option ${t === value ? 'selected' : ''}>${html(t)}</option>`).join('');
  function cause(record) {
    const entry = current(record);
    const cause = record.issueType ? record : entry?.target || record;
    const label = cause.issueType ? '异常线索' : '常规消息';
    return `<div class="gradeCause">${icon(cause.issueType ? 'CircleAlert' : 'MessageSquareText')}<b>${label}</b>
      ${badge('场景', cause.issueType || record.author || '交互事件')}
      <span>${html(cause.evidence || record.review || record.action)}</span><span class="space"></span>
      <span class="gradeState">${html(entry?.form.state || '待分析')}</span>
      ${record.saved ? '标注时间' : record.issueType ? '触发时间' : '消息时间'} ${monitorModel.stamp(record.at)}</div>`;
  }
  function saveHint(entry, dirty) {
    if (dirty) return '未保存';
    if (!entry) return '待标注';
    if (entry.temporary) return '仅本页 · 未保存';
    return entry.demo ? '模拟标注' : html(entry.reviewer) + ' · 已保存';
  }

  function notice(entry, dirty) {
    if (dirty) return '修改尚未保存';
    if (entry?.temporary) return '浏览器无法写入，标注仅保存在本页';
    if (ledger.warning) return ledger.warning;
    return entry ? '已标注 · ' + html(entry.form.state) : '保存后停留在当前记录';
  }

  function panel(record) {
    const form = draft(record),
      entry = current(record);
    const text = record.delivery?.original || record.detail || '';
    const list = entry && !entry.demo ? states.slice(1, 4) : ['待优化', '已完成'];
    return `<section class="gradePanel" aria-label="AI 质检标注">
      <div class="gradeScroll">
        <h2>${icon('ClipboardCheck')}AI 质检标注<span class="space"></span><span class="moSmall" id="gradeHint">${saveHint(entry, form.dirty)}</span></h2>
        <div class="gradeChecks">${fields
          .map(
            ([title, ...choices], i) => `<div><strong>${title}</strong>
          <span class="space"></span>${choices
            .map(
              (name, j) => `<button class="${j === choices.length - 1 ? 'negative' : 'positive'}"
            data-answer="${i}" data-choice="${name}" aria-pressed="${form.answers[i] === name}">${name}</button>`
            )
            .join('')}</div>`
          )
          .join('')}</div>
        <h3>问题标签 <span class="moSmall">可多选</span></h3>
        <div class="gradeTags">${tags.map((t) => `<button data-issue="${t}" aria-pressed="${form.issues.includes(t)}">${t}${icon('Check')}</button>`).join('')}</div>
        <div class="gradeSelect"><label>正确场景<select id="gradeScene">${options(scenes, form.correct)}</select></label>
        <label>处理状态<select id="gradeStatus">${options(list, form.state)}</select></label></div>
        <h3><label for="gradeText">推荐标准回复</label><span class="space"></span>
          <button data-quote class="moLink" ${!text ? 'disabled' : ''}>${icon('Copy')}引用${record.delivery?.original || record.author === 'AI 客服' ? ' AI ' : ''}原文</button></h3>
        <div class="gradeText"><textarea id="gradeText" rows="4" maxlength="500" placeholder="填写可供后续评测参考的回复">${html(form.standard)}</textarea>
          <small>${form.standard.length} / 500</small></div>
        <label class="gradeCheck"><input type="checkbox" id="gradeCollect" ${form.collect ? 'checked' : ''}>加入评测集</label>
        <p class="moSmall">标注和本次会话快照保存在当前浏览器。</p>
      </div>
      <div class="gradeActions"><span id="gradeNotice" role="status">${notice(entry, form.dirty)}</span>
        <span class="space"></span><button class="moBtn" data-save-grade="skip">无需处理</button>
        <button class="primary" data-save-grade="save">${icon('Check')}保存标注</button></div>
    </section>`;
  }

  function bind(dialog, record, session, events, origin) {
    const host = dialog.querySelector('.gradePanel');
    const find = (s) => host.querySelector(s);
    const form = draft(record);
    function change() {
      form.dirty = true;
      find('#gradeHint').textContent = '未保存';
      find('#gradeNotice').textContent = '修改尚未保存';
    }
    find('#gradeText').oninput = (e) => {
      form.standard = e.target.value;
      find('.gradeText small').textContent = form.standard.length + ' / 500';
      change();
    };
    find('#gradeScene').onchange = (e) => {
      form.correct = e.target.value;
      change();
    };
    find('#gradeCollect').onchange = (e) => {
      form.collect = e.target.checked;
      change();
    };
    find('#gradeStatus').onchange = (e) => {
      form.state = e.target.value;
      change();
    };
    host.onclick = (e) => {
      e.stopPropagation();
      const button = e.target.closest('button');
      if (!button) return;
      const action = button.dataset;
      if (action.answer != null) {
        form.answers[Number(action.answer)] = action.choice;
        button.parentElement
          .querySelectorAll('button')
          .forEach((b) => b.setAttribute('aria-pressed', b === button));
        change();
      }
      if (action.issue) {
        const included = form.issues.includes(action.issue);
        form.issues = included
          ? form.issues.filter((v) => v !== action.issue)
          : [...form.issues, action.issue];
        button.setAttribute('aria-pressed', !included);
        change();
      }
      if (action.quote != null) {
        const box = find('#gradeText');
        box.value = (record.delivery?.original || record.detail || '').slice(0, 500);
        box.dispatchEvent(new Event('input'));
        box.focus();
      }
      if (!action.saveGrade) return;
      const skip = action.saveGrade === 'skip';
      const error = skip ? '' : reviewModel.validate(form);
      if (error) {
        find('#gradeNotice').textContent = error;
        if (!form.standard.trim() && form.collect && !form.answers.includes('')) find('#gradeText').focus();
        else find('.gradeScroll').scrollTop = 0;
        return;
      }
      const result = skip
        ? { ...(current(record)?.form || blank(record.snapshot.title)), state: '无需处理' }
        : { ...form, dirty: false, state: find('#gradeStatus').value };
      const warning = ledger.save(record, session, events, result, origin);
      drafts.delete(ledger.key(record));
      host.outerHTML = panel(record);
      bind(dialog, record, session, events, origin);
      dialog.querySelector('.gradeState').textContent = result.state;
      dialog.querySelector('#gradeNotice').textContent =
        warning || '已保存 · ' + result.state + (result.collect ? ' · 已加入评测集' : '');
      dialog.dispatchEvent(new Event('grade-saved'));
    };
  }
  return { load, cause, panel, bind, current };
})();
