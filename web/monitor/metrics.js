// 业务统计与明细共用同一批记录。技术指标按固定时间片生成，便于在离线环境复盘。
const monitorMetrics = (() => {
  const model = typeof module !== 'undefined' ? require('./model.js') : monitorModel;
  const percent = (n, total) => (total ? ((100 * n) / total).toFixed(1) + '%' : '—');
  const count = (rows, key, value) => rows.filter((row) => (row[key] ?? row.snapshot[key]) === value).length;
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
  function buckets([start, end]) {
    const daily = end > model.day(start, 1);
    const step = daily ? 86400000 : end - start < 10800000 ? 600000 : 3600000;
    const rows = [];
    for (let at = start; at < end; at = daily ? model.day(at, 1) : at + step) {
      rows.push({
        at,
        end: Math.min(end, daily ? model.day(at, 1) : at + step),
        label: daily ? model.date(at).slice(5) : model.time(at).slice(0, 5),
      });
    }
    return rows;
  }

  function business(data, range) {
    const { sessions, approvals, actions } = data;
    const transfers = actions.filter((a) => a.group === '接管');
    const risk = ['高', '中', '低'].map((value) => count(sessions, 'risk', value));
    const timeline = buckets(range).map((b) => {
      const inBucket = (r) => r.at >= b.at && r.at < b.end;
      return {
        ...b,
        values: [
          sessions.filter(inBucket).length,
          transfers.filter(inBucket).length,
          approvals.filter(inBucket).length,
          sessions.filter((r) => inBucket(r) && r.snapshot.risk === '高').length,
        ],
      };
    });
    const scenes = [...new Set(sessions.map((s) => s.snapshot.title))]
      .map((title) => {
        const rows = sessions.filter((s) => s.snapshot.title === title);
        return {
          title,
          total: rows.length,
          high: count(rows, 'risk', '高'),
          taken: count(rows, 'ownership', '接管中'),
          ai: count(rows, 'mode', 'ai'),
        };
      })
      .sort((a, b) => b.total - a.total);
    return {
      risk,
      timeline,
      scenes,
      transfers: transfers.length,
      taken: count(sessions, 'ownership', '接管中'),
      waiting: count(approvals, 'result', '待确认'),
      confirmed: count(approvals, 'result', '已确认'),
      total: sessions.length,
    };
  }

  // 每分钟每条链路一组本地模拟调用。P95 取调用耗时样本的第 95 百分位。
  const services = ['模型推理', '意图识别', '工作流执行', '系统查询'];
  function summarize(rows) {
    const sorted = rows.map((r) => r.ms).sort((a, b) => a - b);
    const calls = sum(rows, 'calls');
    const failed = sum(rows, 'failed');
    return {
      calls,
      failed,
      success: calls ? ((100 * (calls - failed)) / calls).toFixed(2) + '%' : '—',
      p95: sorted[Math.ceil(sorted.length * 0.95) - 1] || 0,
    };
  }
  let lastRange, lastTechnical;
  function technical(range) {
    const id = range[0] + ':' + Math.floor((range[1] - 1) / 60000);
    if (lastRange === id) return lastTechnical;
    lastRange = id;
    lastTechnical = simulate(range);
    return lastTechnical;
  }

  function simulate(range) {
    const groups = services.map(() => []);
    const aggregate = [];
    const timeline = buckets(range).map((b) => {
      const batch = [];
      for (let at = b.at; at < b.end; at += 60000) {
        const tick = Math.floor(at / 60000);
        const date = new Date(at);
        const hour = date.getHours();
        const daily = 1 + 0.18 * Math.sin((tick / 1440) * 1.4) - ([0, 6].includes(date.getDay()) ? 0.27 : 0);
        const load = daily * (1.15 - 0.65 * Math.cos(((hour - 3) * Math.PI) / 12));
        services.forEach((service, i) => {
          const n = (tick * (31 + i * 14) + i * 23) % 997;
          const calls = Math.floor((12 + (n % 14)) * load * [1, 1.3, 1.1, 0.8][i]);
          const threshold = Math.round(9 + 19 * load + i * 3);
          const failed = n < threshold ? Math.min(calls, 1 + (n % 3)) : 0;
          const ms = Math.round([540, 65, 155, 209][i] * (0.6 + n / 1400 + load / 4) + 160 * failed);
          const row = { at, service, ms, calls, failed };
          batch.push(row);
          groups[i].push(row);
          aggregate.push(row);
        });
      }
      const { calls, failed, p95 } = summarize(batch);
      const success = calls ? Number((100 * (1 - failed / calls)).toFixed(2)) : 0;
      return { ...b, values: [calls, failed, p95, success] };
    });
    return {
      ...summarize(aggregate),
      timeline,
      services: groups.map((g, i) => ({ name: services[i], ...summarize(g) })),
      errors: aggregate
        .filter((r) => r.failed)
        .slice(-5)
        .reverse(),
    };
  }
  return { business, technical, percent };
})();
if (typeof module !== 'undefined') module.exports = monitorMetrics;
