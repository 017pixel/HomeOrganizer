(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./recurrence.js'));
  else root.HomeStats = factory(root.HomeRecurrence);
})(typeof window !== 'undefined' ? window : globalThis, function (R) {
  const weekdays = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const times = ['Morgens', 'Mittags', 'Nachm.', 'Abends', 'Nachts'];
  const durations = ['Bis 20 min', '21 bis 45 min', 'Ab 46 min'];

  function distribution(counts, labels) {
    const max = Math.max(...counts, 1);
    const bars = counts.map((value, i) => ({
      value,
      label: labels[i],
      labelShort: labels[i],
      pct: Math.round((value / max) * 100),
      isBest: value === max
    }));
    return { bars, total: counts.reduce((sum, n) => sum + n, 0) };
  }

  function summarize(plans, today = R.localDateKey()) {
    const days = Array(7).fill(0);
    const blocks = Array(5).fill(0);
    const sizes = [0, 0, 0];
    const monday = R.startOfWeekMondayKey(today);
    const weeks = Array.from({ length: 8 }, (_, i) => {
      const start = R.addDaysKey(monday, (i - 7) * 7);
      return { start, label: 'KW ' + R.isoWeek(start).kw, fixed: 0, free: 0, total: 0, isCurrent: i === 7 };
    });
    for (const plan of plans) {
      if (plan.date > today || !Array.isArray(plan.tasks)) continue;
      const dow = (new Date(plan.date + 'T12:00:00Z').getUTCDay() + 6) % 7;
      const week = plan.date >= weeks[0].start ? weeks.findLast((w) => w.start <= plan.date) : null;
      for (const task of plan.tasks) {
        if (task.status !== 'done' || task.id < 0) continue;
        days[dow]++;
        sizes[task.duration <= 20 ? 0 : task.duration <= 45 ? 1 : 2]++;
        if (week) {
          week[task.fixed ? 'fixed' : 'free']++;
          week.total++;
        }
        if (task.completedAt) {
          const hour = new Date(task.completedAt).getHours();
          if (Number.isFinite(hour))
            blocks[hour < 6 || hour >= 22 ? 4 : hour < 12 ? 0 : hour < 14 ? 1 : hour < 18 ? 2 : 3]++;
        }
      }
    }
    const weekday = distribution(days, weekdays);
    weekday.bestDay = weekday.bars.find((b) => b.isBest)?.label || null;
    const time = distribution(blocks, times);
    time.bestBlock = time.bars.find((b) => b.isBest)?.label || null;
    const total = weekday.total;
    const segments = sizes.map((value, i) => ({
      value,
      label: durations[i],
      key: ['easy', 'medium', 'hard'][i],
      pct: Math.round((value / (total || 1)) * 100),
      color: 'var(--chart-' + (i + 1) + ')'
    }));
    const max = Math.max(1, ...weeks.map((w) => w.total));
    const bars = weeks.map((w) => ({ ...w, value: w.total, pct: Math.round((w.total / max) * 100) }));
    const totalFixed = weeks.reduce((sum, w) => sum + w.fixed, 0);
    const totalFree = weeks.reduce((sum, w) => sum + w.free, 0);
    return {
      weekdayDistribution: weekday,
      difficultyDistribution: { total, segments },
      weeklyTrend: { bars, total: totalFixed + totalFree },
      fixedVsFree: { bars, totalFixed, totalFree },
      timeOfDayDistribution: time
    };
  }
  const api = { summarize };
  for (const name of [
    'weekdayDistribution',
    'difficultyDistribution',
    'weeklyTrend',
    'fixedVsFree',
    'timeOfDayDistribution'
  ]) {
    api[name] = async () => summarize(await HomeDB.dailyPlans.list())[name];
  }
  return api;
});
