(function () {
  const R = window.HomeRecurrence;
  const weekdays = ['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag'];
  const todayKey = R.localDateKey;
  const difficulty = window.HomePlannerCore.getDifficulty;

  // Reuse the catalogue already read for planning. Projected due dates live on separate objects.
  let catalogueSnapshot;
  async function listTasks() {
    if (catalogueSnapshot?.revision === HomeDB.revision()) return catalogueSnapshot.tasks;
    return HomeDB.tasks.list();
  }

  function normalizeTasks(store, tasks, today, history) {
    return tasks.map((task) => {
      if (!task.repeat || task.repeat.kind === 'none') return task;
      const normalized = R.ensureTaskNextDue({ ...task, nextDue: null }, today);
      // Preserve a missed slot only if the due day's slots really were exhausted.
      const prior = history.get(task.nextDue);
      if (
        normalized.nextDue &&
        prior?.tasks?.length === 3 &&
        !prior.tasks.some((entry) => entry.id === task.id) &&
        R.nextDueOnOrAfter(task.nextDue, normalized.repeat) === task.nextDue
      ) {
        normalized.nextDue = task.nextDue;
      }
      // A projection must never move the source task's actual due date.
      if (
        !normalized.repeatError &&
        (normalized.nextDue !== task.nextDue ||
          JSON.stringify(normalized.repeat) !== JSON.stringify(task.repeat))
      )
        store.put(normalized);
      return normalized;
    });
  }

  function buildDay(date, tasks, availability, recent, counts, previous) {
    const minutes = availability?.[weekdays[R.weekdayIndexMonday0(date)]] ?? 60;
    const saved = (previous?.tasks || []).filter(Boolean);
    const done = [
      ...new Map(
        saved
          .filter((t) => t?.status === 'done' && t.id > 0 && t.title && t.duration > 0)
          .map((t) => [t.id, t])
      ).values()
    ].slice(0, 3);
    const completed = new Set(done.map((t) => t.id));
    const pool = tasks.filter((t) => !completed.has(t.id));
    const free = pool.filter((t) => !t.repeat || t.repeat.kind === 'none');
    const fixed = pool.filter((t) => t.nextDue && t.nextDue <= date);
    let excludeTaskIds = new Set();
    for (let n = recent.length; n > 0; n--) {
      const excluded = new Set(
        recent.slice(-n).flatMap((plan) => plan.tasks.filter((t) => !t.fixed).map((t) => t.id))
      );
      if (free.length - excluded.size >= 3) {
        excludeTaskIds = excluded;
        break;
      }
    }
    // Keep today's untouched cards in their original order when editing the catalogue.
    const preferred = new Set(saved.filter((t) => !t.fixed).map((t) => t.id));
    const usage = { ...counts };
    saved.forEach((t, index) => {
      if (preferred.has(t.id)) usage[t.id] = index - 4;
    });
    const result = HomePlannerCore.buildPlanTasks({
      dateKey: date,
      tasks: fixed.concat(free),
      minutes,
      maxTasks: Math.max(0, 3 - done.length),
      prepared: true,
      excludeTaskIds,
      taskUsageCounts: usage
    });
    return {
      date,
      tasks: [...result.tasks, ...done],
      minutes,
      difficulty: result.targetDifficulty,
      swapsRemaining: previous?.swapsRemaining ?? 3
    };
  }

  const valid = (plan) =>
    Array.isArray(plan?.tasks) &&
    plan.tasks.length <= 3 &&
    new Set(plan.tasks.map((t) => t?.id)).size === plan.tasks.length &&
    plan.tasks.every((t) => t?.id > 0 && t.title && t.duration > 0);

  async function ensurePlansForDays(days = 14, from, edit) {
    const today = todayKey();
    const end = R.addDaysKey(today, days - 1);
    const range = IDBKeyRange.bound(today, end);
    let snapshot;
    const result = await HomeDB.transaction(
      ['dailyPlans', 'tasks', 'settings'],
      'readwrite',
      async (store, read) => {
        const plans = store('dailyPlans');
        const catalogue = store('tasks');
        if (edit) edit(catalogue);
        const existing = await read(plans.getAll(range));
        const byDate = new Map(existing.map((plan) => [plan.date, plan]));
        if (!from && existing.length === days && existing.every(valid)) return byDate;
        const [raw, availability] = await Promise.all([
          read(catalogue.getAll()),
          read(store('settings').get('availability'))
        ]);
        const past = new Set(
          raw.filter((t) => t.nextDue < today && R.isDateKey(t.nextDue)).map((t) => t.nextDue)
        );
        const history = new Map(
          await Promise.all([...past].map(async (date) => [date, await read(plans.get(date))]))
        );
        const tasks = normalizeTasks(catalogue, raw, today, history);
        snapshot = tasks.map((t) => (t.nextDue ? { ...t } : t));
        const repeats = tasks.filter((t) => t.nextDue);
        const counts = {};
        const recent = [];
        if (from) plans.delete(IDBKeyRange.lowerBound(from < today ? today : from));
        for (let i = 0; i < days; i++) {
          const date = R.addDaysKey(today, i);
          let plan = byDate.get(date);
          if (!valid(plan) || (from && date >= from)) {
            plan = buildDay(
              date,
              tasks,
              availability,
              recent,
              counts,
              date === today && Array.isArray(plan?.tasks) ? plan : null
            );
            plans.put(plan);
            byDate.set(date, plan);
          }
          for (const t of plan.tasks) counts[t.id] = (counts[t.id] || 0) + 1;
          recent.push(plan);
          if (recent.length > 3) recent.shift();
          for (const t of repeats) {
            if (t.nextDue <= date && plan.tasks.some((entry) => entry.fixed && entry.id === t.id)) {
              t.nextDue = R.nextDueAfter(date, t.repeat);
            }
          }
        }
        return byDate;
      }
    );
    if (snapshot) catalogueSnapshot = { tasks: snapshot, revision: HomeDB.revision() };
    return result;
  }

  async function getOrFixTodayPlan() {
    const today = todayKey();
    const plan = await HomeDB.dailyPlans.get(today);
    if (valid(plan)) return plan;
    return (await ensurePlansForDays(1)).get(today);
  }

  async function swapTask(date, id) {
    return HomeDB.transaction(['dailyPlans', 'tasks', 'taskSwaps'], 'readwrite', async (store, read) => {
      const plans = store('dailyPlans');
      const plan = await read(plans.get(date));
      const index = plan?.tasks.findIndex((t) => t.id === id);
      if (!plan || index < 0) throw new Error('Aufgabe nicht im Plan');
      if (plan.tasks[index].status === 'done') throw new Error('Aufgabe schon erledigt');
      if (plan.tasks[index].fixed) throw new Error('Feste Termine bleiben im Plan.');
      if ((plan.swapsRemaining ?? 3) <= 0) throw new Error('Heute ist kein Tausch mehr übrig.');
      const current = new Set(plan.tasks.map((t) => t.id));
      const pool = (await read(store('tasks').getAll())).filter(
        (t) => !current.has(t.id) && (!t.repeat || t.repeat.kind === 'none') && !t.repeatError
      );
      const next = pool[Math.floor(Math.random() * pool.length)];
      if (!next) throw new Error('Keine andere freie Aufgabe verfügbar.');
      const timestamp = new Date().toISOString();
      store('taskSwaps').add({ originalTaskId: id, newTaskId: next.id, date, timestamp });
      plan.tasks[index] = {
        id: next.id,
        title: next.title,
        duration: next.duration,
        difficulty: difficulty(next.duration),
        status: 'pending',
        fixed: false,
        swappedAt: timestamp
      };
      plan.swapsRemaining = (plan.swapsRemaining ?? 3) - 1;
      plans.put(plan);
      return plan;
    });
  }

  async function complete(date, id) {
    return HomeDB.transaction(['dailyPlans', 'tasks', 'streaks'], 'readwrite', async (store, read) => {
      const plans = store('dailyPlans');
      const plan = await read(plans.get(date));
      if (!plan) return null;
      const pending = plan.tasks.filter((t) => (id === undefined || t.id === id) && t.status !== 'done');
      if (!pending.length) return plan;
      const now = new Date().toISOString();
      for (const task of pending) {
        task.status = 'done';
        task.completedAt = now;
        if (!task.fixed || !task.dueDate) continue;
        const src = await read(store('tasks').get(task.id));
        if (!src?.repeat || src.repeat.kind === 'none' || src.lastCompletedDue >= task.dueDate) continue;
        store('tasks').put({
          ...src,
          lastCompletedDue: date,
          nextDue: R.nextDueAfter(date, src.repeat)
        });
      }
      plan.tasks.sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done'));
      plans.put(plan);
      if (plan.tasks.length === 3 && plan.tasks.every((t) => t.status === 'done')) {
        const streak = await read(store('streaks').get('daily'));
        if (!streak?.lastCompletedDate || streak.lastCompletedDate < date) {
          const count = streak?.lastCompletedDate === R.addDaysKey(date, -1) ? streak.count + 1 : 1;
          store('streaks').put({ id: 'daily', count, lastCompletedDate: date });
        }
      }
      return plan;
    });
  }
  const generate = async () => (await ensurePlansForDays(1, todayKey())).get(todayKey());
  window.HomeScheduler = {
    listTasks,
    generateDailyPlan: generate,
    generateBalancedPlan: generate,
    getOrFixTodayPlan,
    swapTask,
    completeTask: complete,
    completePlan: (date) => complete(date),
    getNextIndex: (index, total, dir) =>
      total
        ? (index + (['next', 'up'].includes(dir) ? 1 : ['prev', 'down'].includes(dir) ? -1 : 0) + total) %
          total
        : 0,
    ensurePlansForDays,
    regenerateFuturePlans: (from, days) => ensurePlansForDays(days, from),
    editTasks: (edit) => ensurePlansForDays(1, todayKey(), edit)
  };
})();
