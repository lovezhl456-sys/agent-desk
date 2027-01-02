// 看板、明细和分析共用时间口径。输入仅在整组时间合法时生效。
function createMonitorPeriod(root, initial, onChange) {
  const { date, day } = monitorModel;
  const { select } = monitorViews;
  let period = initial;
  let start, end;
  const periods = [
    ['today', '今日实时'],
    ['yesterday', '昨日'],
    ['week', '近 7 天'],
    ['month', '近 30 天'],
    ['custom', '自定义'],
  ];

  function range(now) {
    const bounds = monitorModel.range(period, now, start, end);
    if (period !== 'custom') {
      start = date(bounds[0]) + 'T00:00';
      end = date(bounds[1] - 1) + 'T23:59';
    }
    return bounds;
  }

  function render(compact, updated) {
    const preset = select('period', '时间范围', periods, period, 'control');
    if (compact && period !== 'custom') return preset;
    const limits = `min="${date(day(updated, -29))}T00:00" max="${date(updated)}T23:59"`;
    return (
      preset +
      `<div class="moDates">
      <input type="datetime-local" aria-label="开始时间" value="${start}" ${limits} data-date="start">
      至 <input type="datetime-local" aria-label="结束时间" value="${end}" ${limits} data-date="end"></div>`
    );
  }

  function updateRange(fields) {
    const first = fields.querySelector('[data-date=start]');
    const last = fields.querySelector('[data-date=end]');
    const valid =
      first.value &&
      last.value &&
      first.validity.valid &&
      last.validity.valid &&
      first.value <= last.value &&
      Date.parse(first.value) <= Date.now();
    // 手输日期时会产生临时无效值，保留输入直到用户离开整组起止时间。
    if (!valid) {
      fields.dataset.error =
        last.value && first.value > last.value
          ? '开始时间不能晚于结束时间'
          : '请选择近 30 天内已开始的时间段';
      return;
    }
    delete fields.dataset.error;
    start = first.value;
    end = last.value;
    period = 'custom';
    root.querySelector('[data-control="period"]').value = period;
    onChange();
  }

  root.addEventListener('focusout', (e) => {
    const fields = e.target.closest('.moDates[data-error]');
    if (!fields || fields.contains(e.relatedTarget)) return;
    fields.querySelector('[data-date=start]').value = start;
    fields.querySelector('[data-date=end]').value = end;
    ui.toast(fields.dataset.error);
    delete fields.dataset.error;
  });

  return {
    range,
    render,
    updateRange,
    get value() {
      return period;
    },
    set value(next) {
      period = next;
    },
  };
}
