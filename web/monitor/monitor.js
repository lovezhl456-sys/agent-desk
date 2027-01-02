// 监控状态与运行时的选中会话、工具页和演示时钟彼此独立。
function createMonitor(sessions) {
  const { $, icon } = ui;
  const { day, time } = monitorModel;
  const { select } = monitorViews;
  const root = $('#monitor'),
    scroll = $('.moScroll'),
    content = $('#moContent');
  const store = monitorModel.create(sessions, monitorSamples.read);
  const filters = { exceptions: {}, annotations: {}, sessions: {}, messages: {}, approvals: {}, actions: {} };
  let series = 0,
    page = 'dashboard',
    metric = 'business',
    scope = 'all';
  let data,
    current,
    rows,
    index = 1,
    ascending = false,
    updated = 0,
    timer;
  let deferredTable = false;
  const lists = ['messages', 'approvals', 'actions'];
  const pages = [
    'dashboard',
    'sessions',
    'exceptions',
    'annotations',
    ...lists,
    ...Object.keys(analysisView.titles),
  ];
  const analysis = () => Object.hasOwn(analysisView.titles, page);
  let report,
    drill,
    reviewMode = 0;
  const directAnalysis = ['#monitor/quality', '#monitor/efficiency'].includes(location.hash);
  const period = createMonitorPeriod(root, directAnalysis ? 'week' : 'today', () => {
    index = 1;
    refresh();
  });
  const timeControls = () => period.render(page === 'dashboard' || analysis(), updated);

  // 分享后台链接只包含页签名，不在地址中携带会话信息或搜索内容。
  function syncRoute() {
    const route = visible() ? '#monitor/' + page : '';
    if (location.hash !== route && ['http:', 'https:'].includes(location.protocol))
      history.replaceState(null, '', location.pathname + location.search + route);
  }

  function readRoute() {
    const [space, tab] = location.hash.slice(1).split('/');
    if (space === 'monitor') {
      page = pages.includes(tab) ? tab : 'dashboard';
      if (visible()) changePage(page);
      else switchView('monitor');
    } else if (visible()) switchView('runtime');
  }
  const visible = () => !root.hidden;
  const tech = () => page === 'dashboard' && metric === 'technical';

  function toolbar() {
    const title = analysis()
      ? `<h1>${analysisView.titles[page]}</h1>`
      : page === 'dashboard'
        ? `<div class="moSwitch">
      <button data-metric="business" aria-pressed="${!tech()}">业务指标</button>
      <button data-metric="technical" aria-pressed="${tech()}">技术指标</button></div>`
        : !lists.includes(page)
          ? `<h1>${monitorViews.labels[page]}</h1>`
          : `<h1>消息列表</h1><div class="moSwitch" role="group" aria-label="消息类型">${lists
              .map(
                (key) =>
                  `<button data-list="${key}" aria-pressed="${page === key}">${monitorViews.labels[key]}</button>`
              )
              .join('')}</div>`;
    const source = tech()
      ? '<span class="moSmall">技术指标为模拟采样</span>'
      : select(
          'scope',
          '数据来源',
          [
            ['all', '全部来源'],
            ['live', '仅运行时'],
            ['history', '仅模拟历史'],
          ],
          scope,
          'control'
        );
    $('#moBar').innerHTML =
      `${title}<span class="space"></span>${source}${page === 'dashboard' || analysis() ? timeControls() : ''}
      ${analysis() ? `<button class="moLink" data-definitions>${icon('CircleHelp')}指标口径</button>` : ''}
      <button class="moBtn" data-mo="refresh" title="刷新数据">${icon('RotateCw')}刷新</button>`;
    root
      .querySelectorAll('[data-page]')
      .forEach((b) =>
        b.setAttribute('aria-pressed', b.dataset.page === (lists.includes(page) ? 'messages' : page))
      );
  }

  function drawTable() {
    // 切换范围后，所选坐席或时段可能消失。保留原条件并显示空结果。
    const target = drill && (report.targets.get(drill.key) || drill.empty);
    if (target) $('#moContext').innerHTML = analysisView.context(drill.from, target, drill.base);
    const selected = target ? (drill.base ? target.base : target.rows) : current[page];
    rows = monitorModel.filter(selected, filters[page]);
    if (ascending) rows.reverse();
    index = Math.min(index, Math.ceil(rows.length / monitorRecords.size) || 1);
    content.innerHTML = monitorRecords.render(page, rows, index, updated, ascending);
  }

  function refresh(resetControls = false) {
    if (!visible()) return;
    const now = Date.now();
    const bounds = period.range(now);
    if (updated && day(updated) !== day(now)) resetControls = true;
    updated = now;
    $('#monitorStatus span').textContent =
      (period.value === 'today' ? '实时更新' : '历史查询') + ' · ' + time(now);
    if (resetControls) toolbar();
    if (tech()) {
      $('#moFilters').replaceChildren();
      content.innerHTML = monitorDashboard.technical(bounds, series);
      return;
    }
    data = store.read({ scope, includeMessages: page !== 'efficiency' });
    if (['messages', 'exceptions', 'annotations', 'quality'].includes(page)) qualityReview.load(data, scope);
    monitorDrawer.sync(data);
    if ($('#moDrawer').open && !resetControls) {
      deferredTable = true;
      return;
    }
    current = monitorModel.inRange(data, bounds);
    const source = drill?.from || page;
    if (analysis() || drill) report = monitorAnalysis.build(source, current, bounds);
    if (!drill) $('#moContext').replaceChildren();
    if (analysis()) {
      $('#moFilters').replaceChildren();
      const prior = monitorAnalysis.comparison(page, data, bounds);
      content.innerHTML = analysisView.render(page, report, prior, reviewMode, data);
    } else if (page === 'dashboard') {
      $('#moFilters').replaceChildren();
      content.innerHTML = monitorDashboard.business(current, bounds);
    } else {
      const controls = $('#moFilters');
      if (resetControls)
        controls.innerHTML = monitorRecords.filters(page, data[page], filters[page], timeControls());
      else if (scope !== 'history') monitorRecords.extendChoices(controls, data[page]);
      drawTable();
    }
  }

  function changePage(next, condition = null) {
    drill = condition;
    $('#moContext').replaceChildren();
    page = next;
    syncRoute();
    index = 1;
    ascending = false;
    scroll.scrollTop = 0;
    refresh(true);
  }

  function switchView(view) {
    const show = view === 'monitor';
    if (show === visible()) return;
    $('#desk').classList.toggle('monitoring', show);
    document
      .querySelectorAll('[data-workspace]')
      .forEach((button) => button.setAttribute('aria-pressed', button.dataset.workspace === view));
    $('#runtime').inert = show;
    $('#monitorStatus').hidden = root.hidden = !show;
    clearInterval(timer);
    syncRoute();
    if (show) {
      refresh(true);
      timer = setInterval(() => {
        if (period.value !== 'yesterday' && !$('#moDrawer').open && !content.contains(document.activeElement))
          refresh();
      }, 5000);
    } else monitorDrawer.close();
  }

  root.addEventListener('click', (event) => {
    event.stopPropagation();
    const button = event.target.closest('button, .maArc');
    if (!button || button.disabled) return;
    const d = button.dataset;
    if (d.page || d.list) return changePage(d.page || d.list);
    if ('rules' in d) return reviewLists.rules();
    if (d.stateFilter) {
      filters[page].gradeState = filters[page].gradeState === d.stateFilter ? '' : d.stateFilter;
      index = 1;
      return refresh(true);
    }
    if ('definitions' in d) return analysisView.definitions(page);
    if ('reviewTab' in d) {
      reviewMode = Number(d.reviewTab);
      refresh();
      content.querySelector('[data-review-tab][aria-pressed=true]').focus({ preventScroll: true });
      return;
    }
    if (d.stat) {
      const target = report.targets.get(d.stat);
      filters[target.page] = {};
      const empty = {
        ...target,
        rows: [],
        base: target.base ? [] : undefined,
        value: target.base || target.unit === '秒' ? null : 0,
      };
      return changePage(target.page, {
        from: page,
        key: d.stat,
        base: false,
        scroll: scroll.scrollTop,
        empty,
      });
    }
    if ('analysisBack' in d) {
      const { from, scroll: y } = drill;
      changePage(from);
      scroll.scrollTop = y;
      return;
    }
    if ('base' in d) {
      drill.base = d.base === '1';
      index = 1;
      return drawTable();
    }
    if ('clearStat' in d) {
      drill = null;
      $('#moContext').replaceChildren();
      index = 1;
      return drawTable();
    }
    if ('series' in d) {
      series = Number(d.series);
      return refresh();
    }
    if (d.metric) {
      metric = d.metric;
      return refresh(true);
    }
    if (d.drill) {
      filters[d.drill] = d.key ? { [d.key]: d.value } : {};
      return changePage(d.drill);
    }
    if (d.open) {
      const ids =
        page === 'quality'
          ? report.reviews[reviewMode].rows.slice(0, 4).map((r) => r.uid)
          : page === 'dashboard'
            ? [...content.querySelectorAll('[data-open]')].map((b) => b.dataset.open)
            : monitorRecords.pageRows(rows, index).map((r) => r.uid);
      return monitorDrawer.open(data, d.open, d.detail, ids, page);
    }
    if (d.mo === 'refresh') return refresh(true);
    if (d.mo === 'reset') {
      drill = null;
      filters[page] = {};
      period.value = 'today';
      ascending = false;
      index = 1;
      return refresh(true);
    }
    if (d.mo === 'csv') return monitorRecords.download(page, rows, updated);
    if (d.mo === 'sort') {
      ascending = !ascending;
      index = 1;
    }
    if (d.mo === 'next') index++;
    if (d.mo === 'prev') index--;
    if (d.mo) drawTable();
  });
  root.addEventListener('input', (e) => {
    if (e.target.id !== 'moSearch') return;
    filters[page].search = e.target.value;
    index = 1;
    drawTable();
  });

  root.addEventListener('change', (e) => {
    const d = e.target.dataset;
    const value = e.target.value;
    if (d.criterion) {
      filters[page][d.criterion] = value;
      index = 1;
      return drawTable();
    }
    if (d.date) return period.updateRange(e.target.closest('.moDates'));
    if (!d.control) return;
    if (d.control === 'scope') {
      scope = value;
      for (const key of Object.keys(filters)) filters[key] = {};
    }
    if (d.control === 'period') period.value = value;
    index = 1;
    refresh(true);
  });
  let savedGrade = false;
  $('#moDrawer').addEventListener('grade-saved', () => {
    savedGrade = true;
  });
  $('#moDrawer').addEventListener('close', () => {
    if (deferredTable || savedGrade) refresh(savedGrade);
    savedGrade = false;
    deferredTable = false;
  });
  root.addEventListener('mouseover', (e) => {
    const point = e.target.closest('[data-hint]');
    if (point) root.querySelector('.moTrend h2').dataset.hint = point.dataset.hint;
  });
  root.addEventListener('mouseout', (e) => {
    const point = e.target.closest('[data-hint]');
    if (point) delete root.querySelector('.moTrend h2').dataset.hint;
  });

  window.addEventListener('hashchange', readRoute);
  // 让工作台先建好首屏会话和待办。
  queueMicrotask(readRoute);
  return {
    visible,
    switchView,
    archive: store.archive,
    changed() {
      if (visible() && !tech() && scope !== 'history') refresh();
    },
  };
}
