const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('onboardingSeen', '1'));
  await page.goto('/');
  await page.waitForFunction(() => window.__appReady);
});

test('Leere Liste und kurze Pläne bleiben nach dem Neustart erhalten', async ({ page }) => {
  await page.evaluate(() => HomeScheduler.editTasks((store) => store.clear()));
  await page.reload();
  await expect(page.locator('.card-title')).toHaveText('Heute ist nichts geplant');
  await page.locator('#cards-container button').click();
  await page.locator('#task-title').fill('Pflanzen gießen');
  await page.locator('#task-form button[type=submit]').click();
  await expect(page.locator('#plan-progress')).toHaveText('0 von 1 erledigt');
  await page.locator('#complete-task').click();
  await expect(page.locator('#plan-progress')).toHaveText('1 von 1 erledigt');
  await page.reload();
  await expect(page.locator('#plan-progress')).toHaveText('1 von 1 erledigt');
  await expect(page.locator('.card-title')).toHaveText('Alles erledigt');
});

test('Ungültige Importe und doppelte Schlüssel lassen die komplette Datenbank intakt', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const data = await HomeDB.snapshot();
    const before = JSON.stringify(data);
    const cases = [
      {},
      { tasks: [null] },
      { ...data, tasks: [...data.tasks, ...data.tasks] },
      { ...data, taskSwaps: [{ id: 2 }, { id: 2 }] },
      { ...data, dailyPlans: [{ date: '2025-02-29', tasks: [] }] }
    ];
    for (const invalid of cases) {
      try {
        await importData(new Blob([JSON.stringify(invalid)]));
        return false;
      } catch {
        if (JSON.stringify(await HomeDB.snapshot()) !== before) return false;
      }
    }
    await importData(new Blob([JSON.stringify({ data })]));
    return JSON.stringify(await HomeDB.snapshot()) === before;
  });
  expect(result).toBe(true);
});

test('Aufgabe über die Liste öffnen, Löschen abbrechen und mit Tastatur zurückkehren', async ({ page }) => {
  await page.locator('#tab-tasks').click();
  await page.locator('.list-item').first().click();
  await page.locator('#task-delete').click();
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#task-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.list-item')).toHaveCount(6);
  await page.reload();
  await expect(page.locator('.list-item').first()).toBeVisible();
  await page.locator('#tab-tasks').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#tab-week')).toBeFocused();
  await expect(page.locator('.week-day')).toHaveCount(3);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test('Tausch ohne Ersatz, paralleles Abhaken und Reparatur', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const today = todayKey();
    await HomeScheduler.editTasks((store) => store.delete(IDBKeyRange.lowerBound(4)));
    const plan = await HomeScheduler.getOrFixTodayPlan();
    let rejected = false;
    try {
      await HomeScheduler.swapTask(today, plan.tasks[0].id);
    } catch {
      rejected = true;
    }
    await Promise.all(plan.tasks.map((t) => HomeScheduler.completeTask(today, t.id)));
    const before = await HomeScheduler.getOrFixTodayPlan();
    await HomeScheduler.completePlan(today);
    await HomeScheduler.regenerateFuturePlans(today, 35);
    const after = await HomeScheduler.getOrFixTodayPlan();
    return [
      rejected,
      after.swapsRemaining,
      after.tasks.map((t) => t.completedAt),
      before.tasks.map((t) => t.completedAt),
      (await HomeDB.streaks.get('daily')).count,
      (await HomeDB.taskSwaps.list()).length
    ];
  });
  expect(result[0]).toBe(true);
  expect(result[1]).toBe(3);
  expect(result[2]).toEqual(result[3]);
  expect(result[2].every(Boolean)).toBe(true);
  expect(result.slice(4)).toEqual([1, 0]);
});

test('Wochenvorschau bewegt echte Fälligkeiten nicht und zeigt Folgetermine', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const today = todayKey();
    const repeat = {
      kind: 'weekly',
      startDate: today,
      daysOfWeek: [HomeRecurrence.weekdayIndexMonday0(today)]
    };
    await HomeScheduler.editTasks((store) => store.add({ id: 42, title: 'Bad', duration: 30, repeat }));
    await HomeScheduler.ensurePlansForDays(35);
    const first = (await HomeDB.tasks.get(42)).nextDue;
    await HomeScheduler.completeTask(today, 42);
    await HomeScheduler.regenerateFuturePlans(today, 35);
    const next = HomeRecurrence.addDaysKey(today, 7);
    const plans = await HomeDB.dailyPlans.list();
    return [
      first === today,
      (await HomeDB.tasks.get(42)).nextDue === next,
      plans.filter((p) => p.tasks.some((t) => t.id === 42)).length,
      plans[0].tasks.filter((t) => t.status === 'done').length
    ];
  });
  expect(result).toEqual([true, true, 5, 1]);
});

test('Wochenintervall, Datum, Fehler am Feld und erneutes Bearbeiten', async ({ page }) => {
  await page.locator('#tab-tasks').click();
  await page.locator('#add-task').click();
  const save = page.locator('#task-form button[type=submit]');
  await save.click();
  await expect(page.locator('#task-title')).toHaveAttribute('aria-invalid', 'true');
  await page.locator('#task-title').fill('Handtücher wechseln');
  await page.locator('#task-repeat').click();
  await page.locator('#choices [value=multi_week]').click();
  await save.click();
  await expect(page.locator('#task-error')).toBeVisible();
  await page.locator('[data-dow="0"]').click();
  await page.locator('[data-dow="3"]').click();
  await page.locator('#task-start-date').click();
  await page.locator('#choices [aria-label="Nächster Monat"]').click();
  await page.locator('.calendar button').first().click();
  await expect(page.locator('#task-start-date')).toHaveText(/^01\.\d{2}\.\d{4}$/);
  await save.click();
  await page.getByText('Handtücher wechseln', { exact: true }).click();
  await expect(page.locator('.weekday-chip[aria-pressed=true]')).toHaveCount(2);
  await page.locator('#task-delete').click();
  await page.locator('#confirm-action').click();
  await expect(page.locator('#task-modal')).toBeHidden();
  await expect(page.locator('.list-item')).toHaveCount(6);
});

test('Bestehender Datenbestand bleibt bei stillem Versionswechsel verfügbar', async ({ page }) => {
  await expect(page.locator('#release-notes')).toBeHidden();
  await page.evaluate(async () => {
    await HomeDB.settings.put({ key: 'lastAppVersion', value: '2.1.0' });
    const plan = await HomeDB.dailyPlans.get(todayKey());
    plan.tasks[0].status = 'done';
    plan.swapsRemaining = 1;
    await HomeDB.dailyPlans.put(plan);
    await HomeDB.settings.put({ key: 'theme', value: 'light' });
    await HomeDB.settings.put({ key: 'swipeOnly', value: true });
    await HomeDB.dailyPlans.put({ ...plan, date: HomeRecurrence.addDaysKey(todayKey(), -1) });
  });
  await page.reload();
  await expect(page.locator('#release-notes')).toBeHidden();
  await expect(page.locator('#plan-progress')).toHaveText('1 von 3 erledigt');
  await expect(page.locator('#swap-label')).toHaveText('Tauschen (1)');
  await expect(page.locator('.plan-actions')).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(async () => (await HomeDB.dailyPlans.list()).length)).toBe(2);
  expect(await page.evaluate(() => $('#theme-toggle').checked)).toBe(false);
  await page.reload();
  await page.waitForFunction(() => window.__appReady);
  await expect(page.locator('#release-notes')).toBeHidden();
  await expect(page.locator('.plan-actions')).toBeHidden();
});

test('Tagesplan lässt sich auf reine Wischgesten umstellen', async ({ page }) => {
  await expect(page.locator('.plan-actions')).toBeVisible();
  await page.locator('#tab-settings').click();
  await page.locator('label[for="swipe-only-toggle"]').click();
  await expect(page.locator('#swipe-only-toggle')).toBeChecked();
  await page.locator('#tab-plan').click();
  await expect(page.locator('.plan-actions')).toBeHidden();
  const rect = await page.locator('.stack-current').boundingBox();
  await page.mouse.move(rect.x + 50, rect.y + 50);
  await page.mouse.down();
  await page.mouse.move(rect.x + 190, rect.y + 50, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#plan-progress')).toHaveText('1 von 3 erledigt');
  await page.reload();
  await page.waitForFunction(() => window.__appReady);
  await expect(page.locator('.plan-actions')).toBeHidden();
  await expect(page.locator('#plan-progress')).toHaveText('1 von 3 erledigt');
  await page.locator('#tab-settings').click();
  await expect(page.locator('#swipe-only-toggle')).toBeChecked();
  await page.locator('label[for="swipe-only-toggle"]').click();
  await page.locator('#tab-plan').click();
  await expect(page.locator('.plan-actions')).toBeVisible();
});

test('Kleine Displays, lange Titel und eine abgebrochene Geste', async ({ page }) => {
  await page.evaluate(async () => {
    await HomeScheduler.editTasks((store) => {
      store.clear();
      store.add({ title: 'Hausaufgabe'.repeat(30), duration: 15 });
    });
    await renderPlan();
  });
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [768, 1024],
    [844, 390],
    [1024, 768]
  ]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => $('.app-main').scrollWidth <= innerWidth)).toBe(true);
  }
  const rect = await page.locator('.stack-current').boundingBox();
  await page.mouse.move(rect.x + 50, rect.y + 50);
  await page.mouse.down();
  await page.mouse.move(rect.x + 170, rect.y + 50);
  await expect.poll(() => page.evaluate(() => !!cardStackManager.drag)).toBe(true);
  await page.locator('.stack-current').dispatchEvent('pointercancel', { pointerId: 1 });
  await page.mouse.up();
  await expect(page.locator('#plan-progress')).toHaveText('0 von 1 erledigt');
});

test.describe('Offline', () => {
  test.use({ serviceWorkers: 'allow' });
  test('Neustart ohne Netz auch mit URL-Parametern und Speichern', async ({ page, context }) => {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller)
        await new Promise((resolve) =>
          navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })
        );
    });
    await context.setOffline(true);
    await page.goto('/?offline=1');
    await page.locator('#complete-task').click();
    await expect(page.locator('#plan-progress')).toHaveText('1 von 3 erledigt');
    await page.reload();
    await expect(page.locator('#plan-progress')).toHaveText('1 von 3 erledigt');
  });
});

test('Bei vier fälligen Terminen bleibt der vierte im Plan für morgen', async ({ page }) => {
  const values = await page.evaluate(async () => {
    const date = todayKey();
    const repeat = {
      kind: 'weekly',
      startDate: date,
      daysOfWeek: [HomeRecurrence.weekdayIndexMonday0(date)]
    };
    await HomeScheduler.editTasks((store) => {
      for (let id = 51; id <= 54; id++) store.add({ id, title: 'Termin ' + id, duration: 15, repeat });
    });
    const plans = await HomeScheduler.ensurePlansForDays(8);
    const first = plans.get(date).tasks;
    const second = plans.get(HomeRecurrence.addDaysKey(date, 1)).tasks.filter((t) => t.fixed);
    return [
      first.length,
      second.length,
      second[0]?.dueDate === date,
      new Set([...first, ...second].map((t) => t.id)).size
    ];
  });
  expect(values).toEqual([3, 1, true, 4]);
});

test('Seitenwechsel, Statistik und Kurzanleitung nach einem Abschluss', async ({ page }) => {
  await page.locator('#tab-stats').click();
  await expect(page.locator('.stats .empty')).toBeVisible();
  await page.locator('.stats .empty button').click();
  await page.locator('#complete-task').click();
  await expect(page.locator('#plan-progress')).toHaveText('1 von 3 erledigt');
  await page.locator('#tab-stats').click();
  await expect(page.locator('.stats-section')).toHaveCount(4);
  await expect(page.locator('.legend-line')).toHaveText('0 fest1 frei');
  await expect(page.locator('.stats-summary strong').first()).toHaveText('1 / 3');
  await page.locator('#tab-settings').click();
  await page.locator('#open-help').click();
  expect(await page.locator('#help-backdrop').evaluate((d) => d.scrollHeight === d.clientHeight)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#open-help')).toBeFocused();
});

test('Nur ein Abschluss bei schnellem Doppeltippen, keine versteckten Navigationstexte', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect((await page.locator('.tab').allTextContents()).every((t) => !t.trim())).toBe(true);
  await page.evaluate(() => {
    $('#complete-task').click();
    $('#complete-task').click();
  });
  await expect(page.locator('#plan-progress')).toHaveText('1 von 3 erledigt');
  await page.locator('#next-task').click();
  await page.locator('#tab-week').click();
  await page.locator('#week-next').click();
  await page.locator('#week-prev').click();
  await expect(page.locator('.week-day--today')).toBeVisible();
});
