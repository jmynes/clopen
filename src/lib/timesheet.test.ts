import { describe, expect, it } from 'vitest';
import {
  addDays,
  bucketBreakdown,
  countWorkdays,
  expectedHours,
  goalRateOf,
  hoursBetween,
  isNoteOnlyEntry,
  isOpenEntry,
  loggedHours,
  makeWholeStatus,
  overtimeHours,
  parseTimeInput,
  todayBaselineCounts,
  type WorkSettings,
  weekDates,
  weeklyBreakdown,
  yearStartOf,
} from './timesheet';

// Reference calendar facts used throughout (all dates ISO, local-naive):
//   2026-01-01 = Thursday
//   2026-01-03 = Saturday, 2026-01-04 = Sunday
//   2026-01-05 = Monday  … 2026-01-11 = Sunday
const MON_FRI = [1, 2, 3, 4, 5];
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

const settings: WorkSettings = { hourlyRate: 25, dailyHours: 8, workdays: MON_FRI };

describe('countWorkdays', () => {
  it('counts a single workday inclusively', () => {
    expect(countWorkdays('2026-01-01', '2026-01-01', MON_FRI)).toBe(1); // Thursday
  });

  it('excludes weekends across a Thu→Wed span', () => {
    // Thu,Fri,(Sat,Sun),Mon,Tue,Wed -> 5 workdays
    expect(countWorkdays('2026-01-01', '2026-01-07', MON_FRI)).toBe(5);
  });

  it('counts exactly 5 for a full Mon–Sun week', () => {
    expect(countWorkdays('2026-01-05', '2026-01-11', MON_FRI)).toBe(5);
  });

  it('returns 0 for a weekend-only span', () => {
    expect(countWorkdays('2026-01-03', '2026-01-04', MON_FRI)).toBe(0);
  });

  it('returns 0 when end precedes start', () => {
    expect(countWorkdays('2026-01-10', '2026-01-01', MON_FRI)).toBe(0);
  });

  it('honors a custom workday set (includes Saturday)', () => {
    // Mon–Sat. Jan 1–7: Thu,Fri,Sat,Mon,Tue,Wed = 6 (only Sunday excluded)
    expect(countWorkdays('2026-01-01', '2026-01-07', [1, 2, 3, 4, 5, 6])).toBe(6);
  });

  it('iterates across a leap day (2028-02-29 exists)', () => {
    // Feb 28, Feb 29, Mar 1 — counting all days proves Feb 29 is traversed.
    expect(countWorkdays('2028-02-28', '2028-03-01', ALL_DAYS)).toBe(3);
  });
});

describe('addDays', () => {
  it('moves forward and backward across month/year boundaries', () => {
    expect(addDays('2026-01-01', 1)).toBe('2026-01-02');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-01-05', 7)).toBe('2026-01-12');
  });

  it('lands on a leap day', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('weekDates', () => {
  it('returns the 7 Mon–Sun dates for the week containing a mid-week day', () => {
    // 2026-01-01 is a Thursday; its week starts Mon 2025-12-29.
    expect(weekDates('2026-01-01', 1)).toEqual([
      '2025-12-29',
      '2025-12-30',
      '2025-12-31',
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
      '2026-01-04',
    ]);
  });

  it('starts on Monday when given a Monday', () => {
    const dates = weekDates('2026-01-05', 1);
    expect(dates).toHaveLength(7);
    expect(dates[0]).toBe('2026-01-05');
    expect(dates[6]).toBe('2026-01-11');
  });

  it('can start the week on Sunday', () => {
    // 2026-01-01 is Thursday; the Sunday-start week begins Sun 2025-12-28.
    expect(weekDates('2026-01-01', 7)).toEqual([
      '2025-12-28',
      '2025-12-29',
      '2025-12-30',
      '2025-12-31',
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
    ]);
  });
});

describe('hoursBetween', () => {
  it('computes whole and fractional hours between two HH:MM times', () => {
    expect(hoursBetween('09:00', '17:00')).toBe(8);
    expect(hoursBetween('09:30', '17:00')).toBe(7.5);
    expect(hoursBetween('08:15', '16:45')).toBe(8.5);
  });

  it('wraps past midnight when end precedes start (overnight shift)', () => {
    expect(hoursBetween('17:00', '09:00')).toBe(16);
    expect(hoursBetween('22:35', '00:05')).toBe(1.5);
    expect(hoursBetween('10:35', '00:05')).toBe(13.5);
  });

  it('returns 0 when start and end match (caller rejects it)', () => {
    expect(hoursBetween('09:00', '09:00')).toBe(0);
  });
});

describe('parseTimeInput', () => {
  it('normalizes loose 12-hour input', () => {
    expect(parseTimeInput('2pm')).toBe('14:00');
    expect(parseTimeInput('230pm')).toBe('14:30');
    expect(parseTimeInput('2:30pm')).toBe('14:30');
    expect(parseTimeInput('2:30 PM')).toBe('14:30');
    expect(parseTimeInput('2 pm')).toBe('14:00');
  });

  it('assumes AM when no meridiem is given', () => {
    expect(parseTimeInput('2:00')).toBe('02:00');
    expect(parseTimeInput('9')).toBe('09:00');
    expect(parseTimeInput('230')).toBe('02:30');
  });

  it('accepts 24-hour input and ignores a redundant meridiem', () => {
    expect(parseTimeInput('14:00')).toBe('14:00');
    expect(parseTimeInput('1430')).toBe('14:30');
    expect(parseTimeInput('0930')).toBe('09:30');
    expect(parseTimeInput('14:00 pm')).toBe('14:00');
  });

  it('handles the 12 o’clock edge cases', () => {
    expect(parseTimeInput('12am')).toBe('00:00');
    expect(parseTimeInput('12pm')).toBe('12:00');
    expect(parseTimeInput('12:30am')).toBe('00:30');
  });

  it('returns null for blank or out-of-range input', () => {
    expect(parseTimeInput('')).toBeNull();
    expect(parseTimeInput('  ')).toBeNull();
    expect(parseTimeInput('abc')).toBeNull();
    expect(parseTimeInput('25:00')).toBeNull();
    expect(parseTimeInput('2:99')).toBeNull();
  });
});

describe('expectedHours', () => {
  it('is workdays × dailyHours', () => {
    expect(expectedHours('2026-01-07', '2026-01-01', 8, MON_FRI)).toBe(40); // 5 × 8
  });
});

describe('loggedHours', () => {
  it('sums hours, including multiple entries on one day', () => {
    expect(
      loggedHours([
        { date: '2026-01-01', hours: 5 },
        { date: '2026-01-01', hours: 4 },
      ]),
    ).toBe(9);
  });

  it('is 0 for no entries', () => {
    expect(loggedHours([])).toBe(0);
  });

  it('deducts break/lunch time from the hours that count', () => {
    expect(loggedHours([{ date: '2026-01-05', hours: 9, breakHours: 1 }])).toBe(8);
  });

  it('treats a missing break as zero', () => {
    expect(loggedHours([{ date: '2026-01-05', hours: 8 }])).toBe(8);
  });

  it("never lets an open row's break subtract credit (net floors at 0)", () => {
    expect(loggedHours([{ date: '2026-01-05', hours: 0, breakHours: 0.5 }])).toBe(0);
    expect(
      loggedHours([
        { date: '2026-01-05', hours: 8 },
        { date: '2026-01-06', hours: 0, breakHours: 1 },
      ]),
    ).toBe(8);
  });
});

describe('overtimeHours', () => {
  it('is 0 for no entries or under-baseline days', () => {
    expect(overtimeHours([], 8)).toBe(0);
    expect(overtimeHours([{ date: '2026-01-05', hours: 7 }], 8)).toBe(0);
  });

  it('counts net hours beyond the daily baseline', () => {
    expect(overtimeHours([{ date: '2026-01-05', hours: 10 }], 8)).toBe(2);
  });

  it("ignores an open row's break when totalling a day", () => {
    expect(
      overtimeHours(
        [
          { date: '2026-01-05', hours: 10 },
          { date: '2026-01-05', hours: 0, breakHours: 1 },
        ],
        8,
      ),
    ).toBe(2);
  });

  it('deducts breaks before comparing to the baseline', () => {
    expect(overtimeHours([{ date: '2026-01-05', hours: 10, breakHours: 1 }], 8)).toBe(1);
  });

  it('aggregates multiple entries on the same day', () => {
    expect(
      overtimeHours(
        [
          { date: '2026-01-05', hours: 5 },
          { date: '2026-01-05', hours: 5 },
        ],
        8,
      ),
    ).toBe(2);
  });

  it('never nets a short day against an over day', () => {
    expect(
      overtimeHours(
        [
          { date: '2026-01-05', hours: 10 },
          { date: '2026-01-06', hours: 6 },
        ],
        8,
      ),
    ).toBe(2);
  });
});

describe('yearStartOf', () => {
  it('returns Jan 1 of the as-of year', () => {
    expect(yearStartOf('2026-06-09')).toBe('2026-01-01');
  });
});

describe('makeWholeStatus', () => {
  it('reports a deficit when behind the Mon–Fri baseline', () => {
    // Year-to-date 2026-01-07: expected 40h. Logged 30h.
    const status = makeWholeStatus({
      asOf: '2026-01-07',
      settings,
      entries: [
        { date: '2026-01-01', hours: 8 },
        { date: '2026-01-02', hours: 8 },
        { date: '2026-01-05', hours: 8 },
        { date: '2026-01-06', hours: 6 },
      ],
    });
    expect(status.expected).toBe(40);
    expect(status.logged).toBe(30);
    expect(status.net).toBe(-10);
    expect(status.deficit).toBe(10);
    expect(status.surplus).toBe(0);
    expect(status.owedDollars).toBe(250);
    expect(status.surplusDollars).toBe(0);
  });

  it('counts break time as removed hours toward the deficit', () => {
    const status = makeWholeStatus({
      asOf: '2026-01-07',
      settings,
      entries: [
        { date: '2026-01-01', hours: 9, breakHours: 1 }, // net 8
        { date: '2026-01-02', hours: 8 }, // net 8
      ],
    });
    expect(status.logged).toBe(16); // 9-1 + 8
    expect(status.expected).toBe(40);
    expect(status.deficit).toBe(24);
  });

  it('banks overtime into a surplus', () => {
    const status = makeWholeStatus({
      asOf: '2026-01-07',
      settings,
      entries: [
        { date: '2026-01-01', hours: 12 },
        { date: '2026-01-02', hours: 12 },
        { date: '2026-01-05', hours: 12 },
        { date: '2026-01-06', hours: 9 },
      ], // 45h vs 40 expected
    });
    expect(status.net).toBe(5);
    expect(status.surplus).toBe(5);
    expect(status.deficit).toBe(0);
    expect(status.surplusDollars).toBe(125);
  });

  it('lets later overtime offset an earlier shortfall (net to whole)', () => {
    const status = makeWholeStatus({
      asOf: '2026-01-07',
      settings,
      entries: [
        { date: '2026-01-01', hours: 4 }, // short
        { date: '2026-01-02', hours: 4 }, // short
        { date: '2026-01-05', hours: 16 }, // overtime catch-up
        { date: '2026-01-06', hours: 16 },
      ], // 40h total
    });
    expect(status.net).toBe(0);
    expect(status.deficit).toBe(0);
    expect(status.surplus).toBe(0);
  });

  it('ignores entries before the year start and after the as-of date', () => {
    const status = makeWholeStatus({
      asOf: '2026-01-07',
      settings,
      entries: [
        { date: '2025-12-31', hours: 8 }, // prior year — ignored
        { date: '2026-01-01', hours: 8 },
        { date: '2026-02-01', hours: 8 }, // future — ignored
      ],
    });
    expect(status.logged).toBe(8);
    expect(status.expected).toBe(40);
    expect(status.deficit).toBe(32);
  });
});

describe('weeklyBreakdown', () => {
  it('splits a partial first week from a full second week', () => {
    const weeks = weeklyBreakdown({
      yearStart: '2026-01-01',
      asOf: '2026-01-11',
      settings,
      weekStartsOn: 1,
      entries: [
        { date: '2026-01-02', hours: 8 }, // week 1 (Fri)
        { date: '2026-01-05', hours: 8 }, // week 2 (Mon)
        { date: '2026-01-06', hours: 8 }, // week 2 (Tue)
      ],
    });
    expect(weeks).toHaveLength(2);

    // Week 1: Monday Dec 29 2025; in-range workdays are Thu+Fri = 2 → 16h target.
    expect(weeks[0].weekStart).toBe('2025-12-29');
    expect(weeks[0].target).toBe(16);
    expect(weeks[0].logged).toBe(8);
    expect(weeks[0].net).toBe(-8);

    // Week 2: Jan 5–11, full Mon–Fri = 40h target, 16h logged.
    expect(weeks[1].weekStart).toBe('2026-01-05');
    expect(weeks[1].target).toBe(40);
    expect(weeks[1].logged).toBe(16);
    expect(weeks[1].net).toBe(-24);
  });

  it('groups weeks from Sunday when configured', () => {
    const weeks = weeklyBreakdown({
      yearStart: '2026-01-01',
      asOf: '2026-01-10', // Saturday
      settings,
      entries: [],
      weekStartsOn: 7,
    });
    expect(weeks).toHaveLength(2);
    expect(weeks[0].weekStart).toBe('2025-12-28'); // Sunday
    expect(weeks[1].weekStart).toBe('2026-01-04'); // Sunday
  });

  it('clips the final week target at a mid-week as-of date', () => {
    const weeks = weeklyBreakdown({
      yearStart: '2026-01-05',
      asOf: '2026-01-07', // Wednesday
      settings,
      weekStartsOn: 1,
      entries: [],
    });
    expect(weeks).toHaveLength(1);
    // Mon,Tue,Wed = 3 workdays → 24h target.
    expect(weeks[0].weekStart).toBe('2026-01-05');
    expect(weeks[0].target).toBe(24);
  });
});

describe('goalRateOf', () => {
  it("divides the goal by the year's actual expected hours", () => {
    // 2026: Jan 1 and Dec 31 are both Thursdays → 261 weekdays → 2088h at 8h/day.
    expect(goalRateOf(82_000, 2026, 8, MON_FRI)).toBeCloseTo(82_000 / 2088, 10);
  });

  it('reduces to the salary rate when the goal equals that salary', () => {
    expect(goalRateOf(40 * 2088, 2026, 8, MON_FRI)).toBeCloseTo(40, 10);
  });

  it('handles a leap year whose extra days fall on the weekend', () => {
    // 2028: Jan 1 Sat, Dec 31 Sun → exactly 260 weekdays → 2080h at 8h/day.
    expect(goalRateOf(83_200, 2028, 8, MON_FRI)).toBeCloseTo(40, 10);
  });

  it('returns 0 when no workdays are configured', () => {
    expect(goalRateOf(82_000, 2026, 8, [])).toBe(0);
  });
});

describe('bucketBreakdown', () => {
  const settings: WorkSettings = { hourlyRate: 10, dailyHours: 8, workdays: [1, 2, 3, 4, 5] };
  // Jan 2026: Thu 1, Fri 2; week of Jan 4 (Sun start) runs Sun 04 – Sat 10.
  const entries = [
    { date: '2026-01-02', hours: 8 },
    { date: '2026-01-05', hours: 10 },
    { date: '2026-02-02', hours: 4 },
  ];

  it('weekly granularity matches weeklyBreakdown', () => {
    const buckets = bucketBreakdown({
      entries,
      rangeStart: '2026-01-01',
      asOf: '2026-02-03',
      settings,
      weekStartsOn: 7,
      granularity: 'week',
    });
    const weeks = weeklyBreakdown({ entries, yearStart: '2026-01-01', asOf: '2026-02-03', settings, weekStartsOn: 7 });
    expect(buckets.map((b) => [b.start, b.logged, b.target])).toEqual(
      weeks.map((w) => [w.weekStart, w.logged, w.target]),
    );
  });

  it('daily granularity emits one bucket per day with per-day targets', () => {
    const buckets = bucketBreakdown({
      entries,
      rangeStart: '2026-01-01',
      asOf: '2026-01-04',
      settings,
      granularity: 'day',
    });
    expect(buckets).toHaveLength(4);
    expect(buckets[0]).toMatchObject({ start: '2026-01-01', logged: 0, target: 8 });
    expect(buckets[1]).toMatchObject({ start: '2026-01-02', logged: 8, target: 8 });
    expect(buckets[3]).toMatchObject({ start: '2026-01-04', logged: 0, target: 0 }); // Sunday
  });

  it('monthly granularity clips the open month at asOf', () => {
    const buckets = bucketBreakdown({
      entries,
      rangeStart: '2026-01-01',
      asOf: '2026-02-03',
      settings,
      granularity: 'month',
    });
    expect(buckets).toHaveLength(2);
    expect(buckets[0]).toMatchObject({ start: '2026-01-01', end: '2026-01-31', logged: 18, target: 176 });
    // Feb clipped to Feb 1–3: Mon 2 + Tue 3 are workdays.
    expect(buckets[1]).toMatchObject({ start: '2026-02-01', end: '2026-02-03', logged: 4, target: 16 });
  });

  it('quarterly and yearly granularities bucket by calendar boundaries', () => {
    const q = bucketBreakdown({
      entries,
      rangeStart: '2026-01-01',
      asOf: '2026-04-01',
      settings,
      granularity: 'quarter',
    });
    expect(q.map((b) => b.start)).toEqual(['2026-01-01', '2026-04-01']);
    const y = bucketBreakdown({
      entries,
      rangeStart: '2026-01-01',
      asOf: '2026-02-03',
      settings,
      granularity: 'year',
    });
    expect(y).toHaveLength(1);
    expect(y[0]).toMatchObject({ start: '2026-01-01', logged: 22 });
  });

  it('a mid-year range start clips the first bucket, like the epoch clamp', () => {
    const buckets = bucketBreakdown({
      entries,
      rangeStart: '2026-01-15',
      asOf: '2026-02-03',
      settings,
      granularity: 'month',
    });
    // Jan bucket spans the 15th–31st: 12 workdays, none of the Jan entries (1/2, 1/5) inside.
    expect(buckets[0]).toMatchObject({ start: '2026-01-01', logged: 0, target: 96 });
  });

  it('expectedAsOf drops an in-progress day from target but keeps it in logged', () => {
    const buckets = bucketBreakdown({
      entries: [
        { date: '2026-06-22', hours: 8 }, // Mon, completed
        { date: '2026-06-23', hours: 8 }, // Tue, completed
        { date: '2026-06-24', hours: 2 }, // Wed = today, logged partial
      ],
      rangeStart: '2026-06-22',
      asOf: '2026-06-24', // Wed
      expectedAsOf: '2026-06-23', // today's baseline excluded
      settings,
      weekStartsOn: 1,
      granularity: 'week',
    });
    expect(buckets).toHaveLength(1);
    expect(buckets[0].target).toBe(16); // Mon+Tue only (today dropped)
    expect(buckets[0].logged).toBe(18); // Mon 8 + Tue 8 + Wed 2 (today kept)
    expect(buckets[0].net).toBe(2);
  });

  it('without expectedAsOf, target counts through asOf as before', () => {
    const buckets = bucketBreakdown({
      entries: [{ date: '2026-06-22', hours: 8 }],
      rangeStart: '2026-06-22',
      asOf: '2026-06-24',
      settings,
      weekStartsOn: 1,
      granularity: 'week',
    });
    expect(buckets[0].target).toBe(24); // Mon+Tue+Wed
  });
});

describe('bucketBreakdown · biweek', () => {
  const settings: WorkSettings = { hourlyRate: 10, dailyHours: 8, workdays: [1, 2, 3, 4, 5] };

  it('tiles 14-day buckets phased from the range start week', () => {
    // Sunday-start weeks: Jan 2026 begins mid-week (Thu); the first bi-week
    // bucket starts at the week containing Jan 1 (Sun Dec 28) and runs 14 days.
    const buckets = bucketBreakdown({
      entries: [{ date: '2026-01-05', hours: 8 }],
      rangeStart: '2026-01-01',
      asOf: '2026-02-03',
      settings,
      weekStartsOn: 7,
      granularity: 'biweek',
    });
    expect(buckets[0]).toMatchObject({ start: '2025-12-28', end: '2026-01-10', logged: 8 });
    expect(buckets[1].start).toBe('2026-01-11');
    expect(buckets[1].end).toBe('2026-01-24');
    // Target of a clipped first bucket counts only in-range workdays (Jan 1–10 → 7 workdays).
    expect(buckets[0].target).toBe(56);
  });
});

describe('isOpenEntry / todayBaselineCounts', () => {
  const T = '2026-06-23';
  const work = { hours: 0, entryKind: 'work' as const };

  it('treats an arrival with no departure as open', () => {
    expect(isOpenEntry({ ...work, startTime: '09:00', endTime: null })).toBe(true);
  });
  it('treats a departure with no arrival as open', () => {
    expect(isOpenEntry({ ...work, startTime: null, endTime: '17:00' })).toBe(true);
  });
  it('treats a 0h work row with neither punch but a break (a lone break) as open', () => {
    expect(isOpenEntry({ ...work, breakHours: 0.5, startTime: null, endTime: null })).toBe(true);
  });
  it('a 0h work row with no punches and no break is a note-only day, not open', () => {
    const noteDay = { ...work, breakHours: 0, startTime: null, endTime: null };
    expect(isOpenEntry(noteDay)).toBe(false);
    expect(isNoteOnlyEntry(noteDay)).toBe(true);
    // breakHours omitted entirely reads the same as 0
    expect(isOpenEntry({ ...work, startTime: null, endTime: null })).toBe(false);
    expect(isNoteOnlyEntry({ ...work, startTime: null, endTime: null })).toBe(true);
  });
  it('isNoteOnlyEntry is false for anything with a punch, a break, hours, or a leave kind', () => {
    expect(isNoteOnlyEntry({ ...work, startTime: '09:00', endTime: null })).toBe(false);
    expect(isNoteOnlyEntry({ ...work, breakHours: 0.25, startTime: null, endTime: null })).toBe(false);
    expect(isNoteOnlyEntry({ ...work, hours: 8, startTime: null, endTime: null })).toBe(false);
    expect(isNoteOnlyEntry({ hours: 0, entryKind: 'sick_unpaid', startTime: null, endTime: null })).toBe(false);
  });
  it('a completed clock shift is not open', () => {
    expect(isOpenEntry({ ...work, hours: 8, startTime: '09:00', endTime: '17:00' })).toBe(false);
  });
  it('an hours-mode entry is not open', () => {
    expect(isOpenEntry({ ...work, hours: 8, startTime: null, endTime: null })).toBe(false);
  });
  it('unpaid leave (0h, no times) is not open', () => {
    expect(isOpenEntry({ hours: 0, entryKind: 'sick_unpaid', startTime: null, endTime: null })).toBe(false);
  });

  it("today doesn't count with no entries", () => {
    expect(todayBaselineCounts([], T)).toBe(false);
  });
  it("today doesn't count when its only row is open", () => {
    expect(todayBaselineCounts([{ date: T, hours: 0, entryKind: 'work', startTime: '09:00', endTime: null }], T)).toBe(
      false,
    );
  });
  it('today counts once a shift is completed', () => {
    expect(
      todayBaselineCounts([{ date: T, hours: 8, entryKind: 'work', startTime: '09:00', endTime: '17:00' }], T),
    ).toBe(true);
  });
  it('today counts for a note-only day — it is a deliberate record, like unpaid leave', () => {
    expect(
      todayBaselineCounts([{ date: T, hours: 0, breakHours: 0, entryKind: 'work', startTime: null, endTime: null }], T),
    ).toBe(true);
  });
  it('today counts for an hours-mode entry', () => {
    expect(todayBaselineCounts([{ date: T, hours: 8, entryKind: 'work', startTime: null, endTime: null }], T)).toBe(
      true,
    );
  });
  it('counts when any of several shifts is complete', () => {
    expect(
      todayBaselineCounts(
        [
          { date: T, hours: 2, entryKind: 'work', startTime: '09:00', endTime: '11:00' },
          { date: T, hours: 0, entryKind: 'work', startTime: '13:00', endTime: null },
        ],
        T,
      ),
    ).toBe(true);
  });
  it('ignores other days', () => {
    expect(
      todayBaselineCounts(
        [{ date: '2026-06-22', hours: 8, entryKind: 'work', startTime: '09:00', endTime: '17:00' }],
        T,
      ),
    ).toBe(false);
  });
});
