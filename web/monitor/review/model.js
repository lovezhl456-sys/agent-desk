// 质检表单规则，以及消息、异常和标注列表之间的关联。
const reviewModel = (() => {
  const node = typeof module !== 'undefined';
  const { date } = node ? require('../model.js') : monitorModel;
  const { rules, detect } = node ? require('./exceptions.js') : reviewExceptions;
  const ledger = node ? require('./ledger.js') : reviewLedger;
  const fields = [
    ['意图识别', '正确', '错误'],
    ['业务事实', '准确', '有误'],
    ['回复话术', '优秀', '合格', '不合格'],
    ['处理方向', '正确', '错误'],
  ];
  const tags = ['意图偏差', '答非所问', '重复询问', '业务事实错误', '缺少安抚', '错误承诺', '未解决问题'];
  const states = ['待分析', '待优化', '待验证', '已完成', '无需处理'];
  const blank = (scene) => ({
    answers: ['', '', '', ''],
    issues: [],
    correct: scene,
    standard: '',
    collect: false,
    state: '待优化',
  });
  function validate(form) {
    const missing = fields.findIndex((field, i) => !field.slice(1).includes(form.answers[i]));
    if (missing >= 0) return '请选择「' + fields[missing][0] + '」的评价';
    if (!form.correct) return '请选择正确场景';
    if (form.collect && !form.standard.trim()) return '加入评测集前请填写标准回复';
    return '';
  }

  // 每日最多三条演示标注。用户实际保存的标注优先。
  function examples(samples, key) {
    const demos = new Map();
    const days = new Map();
    for (const sample of [...samples].reverse()) {
      if (sample.source !== '模拟历史' || !sample.isMessage || sample.review === '客户来信') continue;
      const day = date(sample.at),
        index = days.get(day) || 0;
      if (index >= 3 || demos.has(key(sample))) continue;
      const state = ['已完成', '待验证', '待优化'][index];
      const form = {
        ...blank(sample.snapshot.title),
        answers: ['正确', '准确', '合格', '正确'],
        standard: sample.detail,
        collect: index === 0,
        state,
      };
      demos.set(key(sample), {
        key: key(sample),
        target: sample,
        form,
        at: sample.at,
        origin: '异常回收',
        reviewer: ['江月', '徐涵', '宋然'][index],
        demo: true,
      });
      days.set(day, index + 1);
    }
    return demos;
  }

  function annotationRow(entry) {
    const { target, form, origin, reviewer } = entry;
    return {
      ...target,
      uid: 'A-' + entry.key,
      targetUid: target.targetUid || target.uid,
      reviewKey: entry.key,
      originalAt: target.originalAt ?? target.at,
      at: entry.at,
      saved: entry,
      origin,
      reviewer,
      gradeState: form.state,
      answer: form.answers[2] || '未评价',
      issueTags: form.issues,
      correct: form.correct,
      collection: form.collect ? '已加入' : '未加入',
      standard: form.standard,
    };
  }

  function create(storage, instance) {
    const { key, get, save, merge, warning } = ledger.open(storage, instance);
    const historicalExceptions = new WeakMap();
    const historicalMessages = new WeakMap();

    function enrich(data, scope) {
      const samples = detect(data, historicalExceptions);
      const all = merge(examples(samples, key));
      data.exceptions = samples.map((sample) => {
        const reviewKey = key(sample);
        const gradeState = all.get(reviewKey)?.form.state || '待分析';
        return { ...sample, reviewKey, gradeState };
      });
      const annotations = [];
      for (const entry of all.values()) {
        if (scope === 'history' && entry.target.source !== '模拟历史') continue;
        if (scope === 'live' && entry.target.source !== '运行时') continue;
        annotations.push(annotationRow(entry));
      }
      data.annotations = annotations.sort((a, b) => b.at - a.at);
      data.messages = data.messages.map((message) => {
        const previous = historicalMessages.get(message);
        const reviewKey = previous?.reviewKey || key(message);
        const gradeState = all.get(reviewKey)?.form.state || '待分析';
        if (previous?.gradeState === gradeState) return previous;
        const row = { ...message, reviewKey, graded: all.has(reviewKey), gradeState };
        if (message.source === '模拟历史') historicalMessages.set(message, row);
        return row;
      });
      return all;
    }
    return { save, enrich, key, get, warning };
  }
  return { fields, tags, states, rules, blank, validate, create, detect };
})();
if (typeof module !== 'undefined') module.exports = reviewModel;
