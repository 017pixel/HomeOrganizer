import { describe, expect, it } from 'vitest';
import R from '../js/logic/recurrence.js';
import Stats from '../js/logic/statsEngine.js';
import Core from '../js/logic/plannerCore.js';

describe('Kalender und Verlauf', () => {
  it('unterscheidet echte Schaltjahre und ungültige Kalendertage', () => {
    expect(R.isDateKey('2024-02-29')).toBe(true);
    for (const day of ['2025-02-29', '2026-04-31', '2026-13-01', '2026-06-00']) {
      expect(R.isDateKey(day)).toBe(false);
      expect(() => R.normalizeRepeatConfig({ kind: 'monthly', startDate: day, dayOfMonth: 2 })).toThrow();
    }
  });
  it('ermittelt lokale Tage und die ISO-Woche am Jahreswechsel', () => {
    expect(R.localDateKey(new Date(2026, 1, 1, 0, 1))).toBe('2026-02-01');
    expect(R.isoWeek('2021-01-01')).toEqual({ year: 2020, kw: 53 });
    expect(R.isoWeek('2024-12-30')).toEqual({ year: 2025, kw: 1 });
  });
  it('berechnet Termine nach Pausen und bei sehr langen Intervallen', () => {
    const repeat = { kind: 'weekly', startDate: '2026-01-05', daysOfWeek: [0] };
    expect(R.ensureTaskNextDue({ repeat, lastCompletedDue: '2026-01-05' }, '2026-02-10').nextDue).toBe(
      '2026-02-16'
    );
    expect(R.nextDueAfter('2026-01-05', { ...repeat, intervalWeeks: 365 })).toBe(
      R.addDaysKey('2026-01-05', 365 * 7)
    );
    expect(
      R.nextDueAfter('2026-01-05', {
        kind: 'monthly',
        startDate: '2026-01-05',
        dayOfMonth: 5,
        intervalMonths: 365
      })
    ).toBe('2056-06-05');
    for (const every of [1.5, '1a', 0, 366])
      expect(() => R.normalizeRepeatConfig({ kind: 'custom', unit: 'day', every })).toThrow();
  });
  it('zählt abgeschlossene Wochen statt vorbereiteter Zukunftstage', () => {
    const tasks = [
      { status: 'done', duration: 45, fixed: true },
      { status: 'pending', duration: 30 }
    ];
    const stats = Stats.summarize(
      ['2020-12-28', '2021-01-01', '2021-02-01'].map((date) => ({ date, tasks })),
      '2021-01-02'
    );
    expect(stats.weeklyTrend.bars).toHaveLength(8);
    expect(stats.weeklyTrend.bars.at(-1)).toMatchObject({ label: 'KW 53', value: 2, isCurrent: true });
    expect(stats.fixedVsFree.totalFixed).toBe(2);
    expect(stats.difficultyDistribution.segments[1].value).toBe(2);
    expect(stats.weekdayDistribution.total).toBe(2);
  });
  it('wechselt tägliche Aufgaben und berücksichtigt das Zeitbudget bei gleicher Nutzung', () => {
    const repeat = { kind: 'custom', unit: 'day', every: 1, startDate: '2026-01-05' };
    const tasks = [
      { id: 1, repeat, duration: 15 },
      { id: 2, repeat, duration: 15 },
      { id: 3, duration: 120 },
      { id: 4, duration: 15 }
    ];
    const plan = Core.buildPlanTasks({
      tasks,
      taskUsageCounts: { 1: 1 },
      dateKey: '2026-01-05',
      minutes: 30,
      maxTasks: 2
    });
    expect(plan.tasks.map((t) => t.id)).toEqual([2, 4]);
  });
});
