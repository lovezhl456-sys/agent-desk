// 浏览器存储只负责本机手工标注。模拟标注由查询时合并，禁止自动写入。
const reviewLedger = (() => {
  const { date } = typeof module !== 'undefined' ? require('../model.js') : monitorModel;
  // 运行时编号在重开页面后会复用，必须另加本页轮次。历史样例按模拟日期区分。
  function open(storage, instance = String(Date.now())) {
    const prefix = 'relay-annotation-v1:';
    const entries = new Map();
    let warning = '';
    try {
      for (let i = 0; i < storage.length; i++) {
        const name = storage.key(i);
        if (!name.startsWith(prefix)) continue;
        try {
          const item = JSON.parse(storage.getItem(name));
          if (item?.key && item.target && item.form && item.session && Array.isArray(item.timeline))
            entries.set(item.key, item);
        } catch {
          warning = '部分浏览器标注记录无法读取';
        }
      }
    } catch {
      warning = '浏览器标注记录未能全部读取';
    }

    function key(record) {
      if (record.reviewKey) return record.reviewKey;
      const source = record.source === '运行时' ? 'R' + instance : 'H' + date(record.originalAt ?? record.at);
      return source + '-' + (record.targetUid || record.uid);
    }
    const get = (record) => entries.get(key(record));
    const merge = (demos) => new Map([...demos, ...entries]);
    function save(record, session, timeline, form, origin, now = Date.now()) {
      const id = key(record),
        stored = entries.get(id);
      const target = {
        ...record,
        uid: record.targetUid || record.uid,
        at: record.originalAt ?? record.at,
        reviewKey: id,
      };
      delete target.saved;
      // 从常规消息再次编辑时，保留首次回收这条消息的异常线索。
      if (stored?.target.issueType && !target.issueType) {
        target.issueType = stored.target.issueType;
        target.evidence = stored.target.evidence;
        target.risk = stored.target.risk;
      }
      // 关闭线索只改变处理状态，已提交的评分、评测集及标准回复仍属于原标注。
      const previous = stored || record.saved;
      if (form.state === '无需处理' && previous) form = { ...previous.form, state: '无需处理' };
      const entry = {
        key: id,
        target,
        session,
        timeline,
        origin: stored?.origin || origin,
        reviewer: '苏宁',
        at: now,
        form: {
          ...form,
          answers: [...form.answers],
          issues: [...form.issues],
          standard: form.standard.trim(),
        },
      };
      try {
        storage.setItem(prefix + id, JSON.stringify(entry));
      } catch {
        // 保留本次输入供重试，持久化记录仍是上一次成功写入的版本。
        entry.temporary = true;
      }
      entries.set(id, entry);
      return entry.temporary ? '浏览器无法写入，标注仅保存在本页' : '';
    }

    return { key, get, save, merge, warning };
  }
  return { open };
})();
if (typeof module !== 'undefined') module.exports = reviewLedger;
