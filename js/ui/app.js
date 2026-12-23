const $ = (selector) => document.querySelector(selector);
function todayKey() {
  return HomeRecurrence.localDateKey();
}
let keyboardNavigation = false;
document.addEventListener(
  'keydown',
  () => {
    keyboardNavigation = true;
  },
  true
);
document.addEventListener(
  'pointerdown',
  () => {
    keyboardNavigation = false;
  },
  true
);
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches || keyboardNavigation;
function el(tag, cls) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  return node;
}
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', 'assets/icons/symbols.svg#' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}
function taskIcon(title) {
  const symbols = [
    [/einkauf|besorg/i, 'shopping_cart'],
    [/küche|geschirr/i, 'kitchen'],
    [/bad|dusche/i, 'shower'],
    [/wäsch|bügel/i, 'local_laundry_service'],
    [/saug/i, 'vacuum'],
    [/fenster/i, 'window'],
    [/pflanz|blumen|gieß/i, 'potted_plant'],
    [/putz|reinig|wisch/i, 'cleaning_services']
  ];
  return icon(symbols.find(([pattern]) => pattern.test(title))?.[1] || 'task_alt');
}

function showToast(message) {
  $('.toast')?.remove();
  const toast = el('div', 'toast');
  toast.setAttribute('role', 'status');
  toast.textContent = message;
  (Array.from(document.querySelectorAll('dialog:modal')).at(-1) || document.body).append(toast);
  setTimeout(() => toast.remove(), 3400);
}

const defaultAvailability = {
  key: 'availability',
  montag: 60,
  dienstag: 60,
  mittwoch: 60,
  donnerstag: 60,
  freitag: 60,
  samstag: 90,
  sonntag: 90
};
function setTheme(theme) {
  const light = theme === 'light';
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  $('#theme-toggle').checked = !light;
  $('meta[name=theme-color]').content = getComputedStyle(document.documentElement)
    .getPropertyValue('--bg')
    .trim();
}

let swipeOnly = false;
function setSwipeOnly(value) {
  swipeOnly = Boolean(value);
  $('#swipe-only-toggle').checked = swipeOnly;
  cardStackManager?.draw();
}
async function ensureDefaults() {
  const [availability, theme, swipeSetting] = await Promise.all([
    HomeDB.settings.get('availability'),
    HomeDB.settings.get('theme'),
    HomeDB.settings.get('swipeOnly')
  ]);
  setTheme(theme?.value);
  setSwipeOnly(swipeSetting?.value);
  if (availability) return;
  await HomeDB.transaction(['tasks', 'settings'], 'readwrite', async (store, read) => {
    const settings = store('settings');
    const tasks = store('tasks');
    if (await read(settings.get('availability'))) return;
    settings.put(defaultAvailability);
    if ((await read(tasks.count())) || (await read(settings.get('lastAppVersion')))) return;
    for (const [title, duration] of [
      ['Küche aufräumen', 30],
      ['Bad reinigen', 60],
      ['Wäsche falten', 15],
      ['Boden saugen', 30],
      ['Fenster putzen', 60],
      ['Einkaufsliste erstellen', 15]
    ]) {
      tasks.add({ title, duration });
    }
  });
}

let day;
async function ensureDayRollover() {
  const today = todayKey();
  const version = await HomeDB.settings.get('lastAppVersion');
  const changed = version?.value !== window.APP_VERSION;
  if (changed || day !== today) {
    const streak = await HomeDB.streaks.get('daily');
    if (streak?.lastCompletedDate && streak.lastCompletedDate < HomeRecurrence.addDaysKey(today, -1)) {
      await HomeDB.streaks.put({ id: 'daily', count: 0, lastCompletedDate: null });
    }
    await HomeScheduler.ensurePlansForDays(1, changed && version ? today : undefined);
    if (changed) await HomeDB.settings.put({ key: 'lastAppVersion', value: window.APP_VERSION });
    day = today;
  }
  return changed && Boolean(version?.value);
}
function scheduleMidnightRefresh() {
  const now = new Date();
  const next = new Date(now);
  next.setHours(24, 0, 0, 50);
  setTimeout(async () => {
    try {
      await checkDay();
    } finally {
      scheduleMidnightRefresh();
    }
  }, next - now);
}
async function checkDay() {
  if (day === todayKey()) return;
  try {
    await ensureDayRollover();
    tasksRevision = statsRevision = undefined;
    await refreshTab();
  } catch (e) {
    showToast(e.message);
  }
}

let cardStackManager, planRevision;
async function renderPlan() {
  const revision = HomeDB.revision();
  if (revision === planRevision && cardStackManager?.date === todayKey()) return;
  const plan = await HomeScheduler.getOrFixTodayPlan();
  $('#plan-date').textContent = new Date().toLocaleDateString('de-DE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });
  async function apply(method, task) {
    const date = cardStackManager.date;
    if (date !== todayKey()) {
      await checkDay();
      throw Error('Ein neuer Tag hat begonnen.');
    }
    return method(date, task.id);
  }
  if (!cardStackManager) {
    cardStackManager = new CardStackManager('cards-container', {
      onSwap: (task) => apply(HomeScheduler.swapTask, task),
      onComplete: (task) => apply(HomeScheduler.completeTask, task),
      actionsHidden: () => swipeOnly
    });
  }
  planRevision = revision;
  window.cardStackManager = cardStackManager;
  cardStackManager.loadCards(plan.tasks, plan, cardStackManager.pending?.[0]?.id);
}

async function deleteTask(id) {
  if (
    !(await confirmAction(
      'Aufgabe löschen?',
      'Sie verschwindet aus offenen Plänen. Erledigte Aufgaben bleiben im Verlauf.',
      'Löschen'
    ))
  )
    return false;
  try {
    await HomeScheduler.editTasks((store) => store.delete(id));
    await refreshTab();
    return true;
  } catch (error) {
    showToast(error.message);
    return false;
  }
}

let taskList, tasksRevision, statsRevision;
async function renderTasks() {
  const container = $('#tasks-container');
  const revision = HomeDB.revision();
  if (tasksRevision === revision) return;
  const tasks = await HomeScheduler.listTasks();
  const today = todayKey();
  const dueToday = tasks.some((t) => t.nextDue && t.nextDue < today)
    ? (await HomeDB.dailyPlans.get(today))?.tasks || []
    : [];
  const rows = tasks.map((entry) => {
    const task =
      entry.repeat && entry.repeat.kind !== 'none' ? HomeRecurrence.ensureTaskNextDue(entry, today) : entry;
    const wrapper = el('div', 'list-item-wrapper');
    const row = el('button', 'list-item');
    row.dataset.taskId = task.id;
    const title = el('span', 'list-title');
    title.textContent = task.title;
    const info = el('span', 'duration');
    const dueKey =
      dueToday.find((t) => t.id === task.id && t.fixed && t.status !== 'done')?.dueDate || task.nextDue;
    const due = dueKey ? ' · ' + HomeRecurrence.formatGermanDateTime(dueKey, task.repeat?.time) : '';
    info.textContent = task.duration + ' min' + due + (task.repeatError ? ' · ' + task.repeatError : '');
    row.append(title, info);
    wrapper.append(row);
    return wrapper;
  });
  if (!rows.length) {
    const empty = el('p', 'empty');
    empty.textContent = 'Noch keine Aufgaben. Lege deine erste Aufgabe an.';
    rows.push(empty);
  }
  container.replaceChildren(...rows);
  tasksRevision = revision;
  taskList ||= new ListSwipeManager('tasks-container', {
    onEdit: async (id) => {
      try {
        const task = await HomeDB.tasks.get(id);
        if (task) openTaskModal(task);
      } catch (error) {
        showToast(error.message);
      }
    },
    onDelete: deleteTask
  });
}

let activeTab;
const pages = {
  plan: '.daily-plan',
  tasks: '.tasks',
  week: '.week-overview',
  stats: '.stats',
  settings: '.settings'
};
const renderers = {
  plan: renderPlan,
  tasks: renderTasks,
  stats: renderStats,
  week: () => renderWeekOverview(0)
};
async function refreshTab() {
  await renderers[activeTab]?.();
}
function initTabs() {
  const tabs = Array.from(document.querySelectorAll('.tab'));
  const keys = Object.keys(pages);
  const setActiveTab = async (tab) => {
    const previous = activeTab;
    activeTab = keys.includes(tab) ? tab : 'plan';
    localStorage.setItem('homeorganizer.tab', activeTab);
    const section = $(pages[activeTab]);
    const reverse = keys.indexOf(previous) > keys.indexOf(activeTab);
    for (const button of tabs) {
      const key = button.dataset.tab;
      const selected = key === activeTab;
      $(pages[key]).hidden = !selected;
      button.setAttribute('aria-selected', String(selected));
      button.classList.toggle('active', selected);
      button.tabIndex = selected ? 0 : -1;
    }
    $('#add-task').hidden = activeTab !== 'tasks';
    $('.app-main').scrollTop = 0;
    section.getAnimations().forEach((animation) => animation.cancel());
    if (previous && previous !== activeTab && !reduceMotion()) {
      section.animate(
        [
          { opacity: 0, transform: 'translateX(' + (reverse ? -56 : 56) + 'px)' },
          { opacity: 1, transform: 'translateX(0)' }
        ],
        { duration: 320, easing: 'cubic-bezier(.16,1,.3,1)' }
      );
    }
    try {
      await refreshTab();
    } catch (error) {
      showToast('Ansicht konnte nicht geladen werden. ' + error.message);
    }
  };
  $('.tabbar').setAttribute('role', 'tablist');
  tabs.forEach((button, index) => {
    button.setAttribute('role', 'tab');
    button.title = button.getAttribute('aria-label');
    button.id = 'tab-' + button.dataset.tab;
    const page = $(pages[button.dataset.tab]);
    page.id = 'page-' + button.dataset.tab;
    page.setAttribute('aria-labelledby', button.id);
    button.setAttribute('aria-controls', page.id);
    page.setAttribute('role', 'tabpanel');
    button.onclick = () => setActiveTab(button.dataset.tab);
    button.onkeydown = (event) => {
      const positions = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1
      };
      const next = tabs[positions[event.key]];
      if (next) {
        event.preventDefault();
        next.focus();
        next.click();
      }
    };
  });
  window.__setActiveTab = setActiveTab;
}

async function exportData() {
  const data = await HomeDB.snapshot();
  const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), data })], {
    type: 'application/json'
  });
  const link = el('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'homeorganizer-' + todayKey() + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
async function importData(file) {
  let json;
  try {
    json = JSON.parse(await file.text());
  } catch {
    throw Error('Ungültige JSON-Datei.');
  }
  const data = json?.data ?? json;
  const validTask = (t) =>
    Number.isSafeInteger(t?.id) &&
    t.id > 0 &&
    typeof t.title === 'string' &&
    t.title.trim() &&
    Number.isFinite(t.duration) &&
    t.duration > 0;
  if (
    !Array.isArray(data?.tasks) ||
    !data.tasks.every(validTask) ||
    !['dailyPlans', 'settings', 'learningPatterns', 'streaks', 'taskSwaps'].every(
      (name) => data[name] === undefined || Array.isArray(data[name])
    )
  ) {
    throw Error('Die Datei enthält keine gültige Aufgabensicherung.');
  }
  for (const task of data.tasks) {
    if (task.repeat != null && typeof task.repeat.kind !== 'string') throw Error('Ungültige Wiederholung.');
    HomeRecurrence.normalizeRepeatConfig(task.repeat);
  }
  for (const plan of data.dailyPlans || []) {
    if (
      !HomeRecurrence.isDateKey(plan?.date) ||
      !Array.isArray(plan.tasks) ||
      !plan.tasks.every((t) => validTask(t) || t?.id < 0)
    )
      throw Error('Ungültiger Tagesplan.');
  }
  if (
    !(data.settings || []).every((s) => typeof s?.key === 'string') ||
    !(data.streaks || []).every((s) => typeof s?.id === 'string' && Number.isInteger(s.count) && s.count >= 0)
  )
    throw Error('Ungültige Einstellungen oder Serie.');
  if (!data.settings?.some((setting) => setting.key === 'availability')) {
    data.settings ||= [];
    data.settings.push(defaultAvailability);
  }
  try {
    await HomeDB.replace(data);
  } catch {
    throw Error('Sicherung konnte nicht übernommen werden. Bestehende Daten bleiben erhalten.');
  }
}

function initActions() {
  $('#add-task').onclick = () => openTaskModal();
  $('#theme-toggle').onchange = async (event) => {
    const value = event.target.checked ? 'dark' : 'light';
    setTheme(value);
    try {
      await HomeDB.settings.put({ key: 'theme', value });
    } catch {
      setTheme(value === 'light' ? 'dark' : 'light');
      showToast('Darstellung konnte nicht gespeichert werden.');
    }
  };
  $('#swipe-only-toggle').onchange = async (event) => {
    const value = event.target.checked;
    setSwipeOnly(value);
    try {
      await HomeDB.settings.put({ key: 'swipeOnly', value });
    } catch {
      setSwipeOnly(!value);
      showToast('Einstellung konnte nicht gespeichert werden.');
    }
  };
  $('#open-help').onclick = () => showSheet('#help-backdrop');
  $('#restart-tutorial').onclick = openTutorial;
  $('#export-data').onclick = () => exportData().catch(() => showToast('Export fehlgeschlagen.'));
  $('#import-data').onclick = () => $('#import-file').click();
  $('#import-file').onchange = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (
      !file ||
      !(await confirmAction(
        'Daten ersetzen?',
        'Die Sicherung ersetzt alle lokalen Aufgaben und den Verlauf.',
        'Importieren'
      ))
    )
      return;
    try {
      await importData(file);
      await ensureDefaults();
      day = null;
      await ensureDayRollover();
      showToast('Daten importiert.');
    } catch (error) {
      showToast('Import fehlgeschlagen. ' + error.message);
    }
  };
  $('#danger-reset').onclick = async () => {
    if (
      !(await confirmAction(
        'Alle Daten zurücksetzen?',
        'Aufgaben, Verlauf und Einstellungen werden endgültig gelöscht.',
        'Zurücksetzen'
      ))
    )
      return;
    try {
      await HomeDB.replace({});
      for (const key of ['onboardingSeen', 'gestureHelpDismissed', 'lastSeenDate', 'homeorganizer.tab'])
        localStorage.removeItem(key);
      location.reload();
    } catch {
      showToast('Zurücksetzen fehlgeschlagen.');
    }
  };
  $('#repair-plan').onclick = async () => {
    if (
      !(await confirmAction(
        'Plan reparieren?',
        'Die App plant ab heute neu. Erledigte Aufgaben und die bisherigen Tauschaktionen bleiben erhalten.',
        'Reparieren',
        false
      ))
    )
      return;
    try {
      await HomeScheduler.regenerateFuturePlans(todayKey(), 35);
      showToast('Plan repariert.');
    } catch {
      showToast('Plan konnte nicht repariert werden.');
    }
  };
  $('#week-prev').onclick = () => navigateWeek(-1);
  $('#week-next').onclick = () => navigateWeek(1);
  const grid = $('#week-grid');
  let touch;
  grid.ontouchstart = (event) => {
    touch = event.touches.length === 1 ? event.touches[0] : null;
  };
  grid.ontouchcancel = () => {
    touch = null;
  };
  grid.ontouchend = (event) => {
    if (!touch) return;
    const dx = event.changedTouches[0].clientX - touch.clientX;
    const dy = event.changedTouches[0].clientY - touch.clientY;
    if (Math.abs(dx) > Math.max(50, Math.abs(dy))) navigateWeek(dx < 0 ? 1 : -1);
    touch = null;
  };
  const viewport = window.visualViewport;
  function fitSheet() {
    document.documentElement.style.setProperty('--visible-height', viewport.height + 'px');
    document.documentElement.style.setProperty(
      '--keyboard',
      Math.max(0, innerHeight - viewport.height - viewport.offsetTop) + 'px'
    );
    if (document.activeElement?.matches('dialog input'))
      document.activeElement.scrollIntoView({ block: 'nearest' });
  }
  if (viewport) {
    viewport.addEventListener('resize', fitSheet);
    viewport.addEventListener('scroll', fitSheet);
    fitSheet();
  }
}

let weekOffset = 0;
async function getOrGeneratePlansForDates(dates) {
  const end = dates.at(-1);
  const days = HomeRecurrence.daysBetween(todayKey(), end) + 1;
  const plans = await HomeDB.dailyPlans.list(IDBKeyRange.bound(dates[0], end));
  const map = new Map(plans.map((plan) => [plan.date, plan]));
  if (days > 0 && dates.some((date) => date >= todayKey() && !map.has(date))) {
    for (const [date, plan] of await HomeScheduler.ensurePlansForDays(days)) map.set(date, plan);
  }
  return map;
}

function dayRows(tasks, detail = false) {
  const rows = el('span', 'day-rows');
  if (!tasks.length) {
    rows.textContent = 'Keine Aufgaben';
    return rows;
  }
  for (const task of tasks) {
    const done = task.status === 'done';
    const row = el('span', 'week-task' + (done ? ' done' : ''));
    const title = el('span');
    title.textContent = task.title;
    const duration = el('span', 'duration');
    duration.textContent = task.duration + ' min';
    if (done || task.fixed) {
      const symbol = icon(done ? 'check_circle' : 'calendar_month');
      symbol.setAttribute('aria-hidden', 'false');
      symbol.setAttribute('aria-label', done ? 'Erledigt' : 'Fester Termin');
      symbol.setAttribute('role', 'img');
      row.append(symbol);
    }
    row.append(title, duration);
    rows.append(row);
  }
  if (detail) {
    const total = el('strong', 'day-total');
    total.textContent = 'Gesamt · ' + tasks.reduce((sum, t) => sum + t.duration, 0) + ' min';
    rows.append(total);
  }
  return rows;
}

function showDayModal(date, tasks) {
  $('#day-modal-title').textContent = HomeRecurrence.formatGermanDate(date);
  $('#day-modal-body').replaceChildren(dayRows(tasks, true));
  showSheet('#day-modal-backdrop');
}

async function renderWeekOverview(offset = 0) {
  const previous = weekOffset;
  weekOffset = offset;
  const R = HomeRecurrence;
  const today = todayKey();
  const dates = [-1, 0, 1].map((n) => R.addDaysKey(today, offset * 3 + n));
  const plans = await getOrGeneratePlansForDates(dates);
  if (weekOffset !== offset) return;
  $('#week-prev').disabled = offset <= -10;
  $('#week-next').disabled = offset >= 10;
  const weeks = [...new Set(dates.map((date) => R.isoWeek(date).kw))];
  const range = el('span');
  range.textContent = R.formatGermanDate(dates[0]) + ' – ' + R.formatGermanDate(dates[2]);
  $('#week-nav-label').replaceChildren('KW ' + weeks.join(' / '), range);
  const rows = dates.map((date) => {
    const tasks = plans.get(date)?.tasks || [];
    const button = el('button', 'week-day' + (date === today ? ' week-day--today' : ''));
    if (date === today) button.setAttribute('aria-current', 'date');
    const header = el('span', 'section-line');
    const name = el('strong');
    name.textContent =
      date === today
        ? 'Heute'
        : ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'][
            R.weekdayIndexMonday0(date)
          ];
    header.append(name, R.formatGermanDate(date), icon('chevron_right'));
    button.append(header, dayRows(tasks));
    button.onclick = () => showDayModal(date, tasks);
    return button;
  });
  const grid = $('#week-grid');
  grid.replaceChildren(...rows);
  if (previous !== offset && !reduceMotion())
    grid.animate(
      [
        { opacity: 0, transform: 'translateX(' + (previous < offset ? 32 : -32) + 'px)' },
        { opacity: 1, transform: 'none' }
      ],
      { duration: 280, easing: 'cubic-bezier(.16,1,.3,1)' }
    );
}
function navigateWeek(delta) {
  const offset = weekOffset + delta;
  if (Math.abs(offset) <= 10) renderWeekOverview(offset).catch((error) => showToast(error.message));
}

async function renderStats() {
  const revision = HomeDB.revision();
  if (statsRevision === revision) return;
  const today = todayKey();
  const [plans, streak] = await HomeDB.transaction(['dailyPlans', 'streaks'], 'readonly', (store, read) =>
    Promise.all([
      read(store('dailyPlans').getAll(IDBKeyRange.upperBound(today))),
      read(store('streaks').get('daily'))
    ])
  );
  const tasks = plans.find((plan) => plan.date === today)?.tasks || [];
  const done = tasks.filter((task) => task.status === 'done').length;
  const {
    weekdayDistribution: weekdays,
    difficultyDistribution: difficulty,
    fixedVsFree: split,
    timeOfDayDistribution: times
  } = HomeStats.summarize(plans, today);
  const container = $('#stats-container');
  const summary = el('div', 'stats-summary');
  for (const [value, label] of [
    [done + ' / ' + tasks.length, 'Heute'],
    [weekdays.total, 'Insgesamt'],
    [streak?.count || 0, 'Tage in Serie']
  ]) {
    const entry = el('div');
    const number = el('strong');
    number.textContent = value;
    entry.append(number, label);
    summary.append(entry);
  }
  container.replaceChildren(summary);
  statsRevision = revision;
  if (!weekdays.total) {
    const empty = el('div', 'empty');
    const text = el('p');
    text.textContent = 'Hier siehst du bald deine erledigten Aufgaben.';
    const button = el('button', 'btn');
    button.textContent = 'Zum Tagesplan';
    button.onclick = () => window.__setActiveTab('plan');
    empty.append(icon('bar_chart'), text, button);
    container.append(empty);
    return;
  }

  function chart(title) {
    const section = el('section', 'stats-section');
    const heading = el('h3');
    heading.textContent = title;
    section.append(heading);
    container.append(section);
    return section;
  }
  function bars(title, data, stacked = false) {
    const section = chart(title);
    const columns = el('div', 'bars');
    for (const bar of data.bars) {
      const column = el('div', 'bar');
      if (bar.isCurrent) column.setAttribute('aria-current', 'date');
      const value = el('strong');
      value.textContent = bar.value;
      const track = el('div', 'bar-track');
      const fill = el('div', 'bar-fill');
      fill.style.height = bar.pct + '%';
      if (stacked) {
        const fixed = el('div', 'bar-fixed');
        fixed.style.height = (bar.fixed / (bar.total || 1)) * 100 + '%';
        fill.append(fixed);
        column.title = bar.fixed + ' fest, ' + bar.free + ' frei';
        column.setAttribute('aria-label', bar.label + ', ' + column.title);
      }
      track.append(fill);
      column.append(value, track, stacked ? bar.label.slice(3) : bar.label);
      columns.append(column);
    }
    section.append(columns);
    return section;
  }
  bars('Nach Wochentag', weekdays);
  const duration = chart('Nach Dauer');
  const legend = el('div', 'legend');
  const circle = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  circle.setAttribute('viewBox', '0 0 100 100');
  circle.setAttribute('aria-hidden', 'true');
  let offset = 0;
  for (const segment of difficulty.segments) {
    const row = el('div', 'section-line');
    const dot = el('span', 'dot');
    dot.style.backgroundColor = segment.color;
    const percent = el('strong');
    percent.textContent = segment.pct + ' %';
    row.append(dot, segment.label, percent);
    legend.append(row);
    const ring = document.createElementNS(circle.namespaceURI, 'circle');
    const size = (segment.value / difficulty.total) * 100;
    for (const [attribute, value] of Object.entries({
      cx: 50,
      cy: 50,
      r: 41,
      pathLength: 100,
      stroke: segment.color,
      'stroke-dasharray': size + ' ' + (100 - size),
      'stroke-dashoffset': -offset
    }))
      ring.setAttribute(attribute, value);
    circle.append(ring);
    offset += size;
  }
  const distribution = el('div', 'distribution');
  distribution.append(circle, legend);
  duration.append(distribution);
  const types = bars('Letzte acht Kalenderwochen', split, true);
  const caption = el('div', 'legend-line');
  caption.append(el('span', 'dot'), split.totalFixed + ' fest', el('span', 'dot'), split.totalFree + ' frei');
  types.append(caption);
  bars('Nach Tageszeit', times);
}

async function start() {
  window.__appReady = false;
  try {
    await ensureDefaults();
    const upgraded = await ensureDayRollover();
    initTabs();
    initActions();
    $('#settings-version').textContent = 'HomeOrganizer v' + window.APP_VERSION;
    await window.__setActiveTab(localStorage.getItem('homeorganizer.tab') || 'plan');
    scheduleMidnightRefresh();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) checkDay();
    });
    window.addEventListener('pageshow', checkDay);
    if (localStorage.getItem('onboardingSeen') !== '1') openTutorial();
    else if (upgraded && $('#release-notes')?.dataset.version === window.APP_VERSION) showSheet('#release-notes');
    window.__appReady = true;
  } catch (error) {
    const message = el('p', 'empty');
    message.textContent = 'Deine Daten konnten nicht geladen werden. ' + error.message;
    const retry = el('button', 'btn');
    retry.textContent = 'Erneut versuchen';
    retry.onclick = () => location.reload();
    $('#cards-container').replaceChildren(message, retry);
  }
}
document.addEventListener('DOMContentLoaded', start);
