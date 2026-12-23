// In der Browserkonsole auf der lokalen Startseite ausführen.
// Jeder Durchlauf nutzt eine eigene Datenbank. Die echte App bleibt unangetastet.
(async () => {
  if (!['localhost', '127.0.0.1'].includes(location.hostname)) throw Error('Nur lokal ausführen');
  const html = (await (await fetch('./index.html')).text()).replaceAll(
    "'serviceWorker' in navigator",
    'false'
  );
  const samples = [];
  for (let run = 0; run < 8; run++) {
    const name = 'benchmark-' + crypto.randomUUID();
    const frame = document.createElement('iframe');
    const ready = new Promise((resolve) => {
      frame.onload = resolve;
    });
    frame.srcdoc = html.replace(
      '<head>',
      `<head><script>
      const originalOpen = indexedDB.open.bind(indexedDB);
      const connections = [];
      indexedDB.open = (_, version) => {
        const req = originalOpen('${name}',version);
        req.addEventListener('success', () => connections.push(req.result));
        return req;
      };
      window.closeBenchmark = () => connections.forEach(db => db.close());
      Object.defineProperty(window, 'localStorage', {value:{
        getItem: key => key === 'onboardingSeen' ? '1' : null,
        setItem(){}, removeItem(){}
      }});
      document.addEventListener('DOMContentLoaded', () => window.begin = performance.now());
    <\/script>`
    );
    frame.hidden = true;
    document.body.append(frame);
    const w = frame.contentWindow;
    try {
      await ready;
      if (!w.closeBenchmark || !w.indexedDB.open.toString().includes(name))
        throw Error('Keine isolierte Testdatenbank');
      while (!w.__appReady) {
        if (w.performance.now() > 15000) throw Error('Start fehlgeschlagen');
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
      const times = { start: w.performance.now() - w.begin };
      const measure = async (label, fn) => {
        const start = performance.now();
        await fn();
        times[label] = performance.now() - start;
      };
      const today = w.HomeRecurrence.localDateKey?.() ?? w.todayKey();
      const tasks = Array.from({ length: 100 }, (_, i) => ({
        id: i + 1,
        title: 'Aufgabe ' + i,
        duration: [15, 30, 60][i % 3],
        repeat: { kind: 'none' }
      }));
      const dailyPlans = Array.from({ length: 365 }, (_, i) => ({
        date: w.HomeRecurrence.addDaysKey(today, -i - 1),
        tasks: tasks.slice(0, 3).map((t) => ({ ...t, status: 'done', completedAt: '2026-01-01T10:00:00Z' }))
      }));
      const file = new File(
        [
          JSON.stringify({
            tasks,
            dailyPlans,
            settings: [],
            taskSwaps: [],
            streaks: [],
            learningPatterns: []
          })
        ],
        'test.json'
      );
      await measure('import', () => w.importData(file));
      await measure('plan35', () => w.HomeScheduler.ensurePlansForDays(35));
      await measure('existing35', () => w.HomeScheduler.ensurePlansForDays(35));
      await measure('repair35', () => w.HomeScheduler.regenerateFuturePlans(today, 35));
      await measure('stats', () => w.renderStats());
      await measure('week', () => w.renderWeekOverview(0));
      await measure('list', () => w.renderTasks());
      await measure('plan', () => w.renderPlan());
      await measure('statsAgain', () => w.renderStats());
      await measure('listAgain', () => w.renderTasks());
      if (
        (await w.HomeDB.dailyPlans.list()).length !== 400 ||
        w.document.querySelectorAll('.list-item').length !== 100
      )
        throw Error('Unvollständige Messung');
      if (run) samples.push(times);
    } finally {
      w.closeBenchmark?.();
      frame.remove();
      indexedDB.deleteDatabase(name);
    }
  }
  const median = Object.fromEntries(
    Object.keys(samples[0]).map((k) => [k, samples.map((s) => s[k]).sort((a, b) => a - b)[3]])
  );
  return { median, samples };
})();
