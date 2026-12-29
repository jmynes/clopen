<script lang="ts">
  import ArrowUpDown from '@lucide/svelte/icons/arrow-up-down';
  import Briefcase from '@lucide/svelte/icons/briefcase';
  import CalendarCheck from '@lucide/svelte/icons/calendar-check';
  import CalendarRange from '@lucide/svelte/icons/calendar-range';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import ChevronUp from '@lucide/svelte/icons/chevron-up';
  import CircleEllipsis from '@lucide/svelte/icons/circle-ellipsis';
  import Download from '@lucide/svelte/icons/download';
  import Eraser from '@lucide/svelte/icons/eraser';
  import Maximize2 from '@lucide/svelte/icons/maximize-2';
  import Minimize2 from '@lucide/svelte/icons/minimize-2';
  import Minus from '@lucide/svelte/icons/minus';
  import Palmtree from '@lucide/svelte/icons/palmtree';
  import PartyPopper from '@lucide/svelte/icons/party-popper';
  import Plane from '@lucide/svelte/icons/plane';
  import Plus from '@lucide/svelte/icons/plus';
  import Thermometer from '@lucide/svelte/icons/thermometer';
  import Upload from '@lucide/svelte/icons/upload';
  import X from '@lucide/svelte/icons/x';
  import { tick, untrack } from 'svelte';
  import { innerWidth } from 'svelte/reactivity/window';
  import { slide } from 'svelte/transition';
  import { deserialize, enhance } from '$app/forms';
  import { invalidate, invalidateAll } from '$app/navigation';
  import DateField from '$lib/components/DateField.svelte';
  import DateJump from '$lib/components/DateJump.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Dialog from '$lib/components/ui/dialog';
  import { Input } from '$lib/components/ui/input';
  import { Label } from '$lib/components/ui/label';
  import * as Select from '$lib/components/ui/select';
  import { Separator } from '$lib/components/ui/separator';
  import * as Table from '$lib/components/ui/table';
  import * as Tooltip from '$lib/components/ui/tooltip';
  import { futureImportDates, type LogActionName, runLogAction } from '$lib/core/log';
  import { toCsv } from '$lib/csv';
  import { formatDay, formatRangeISO, formatTime, formatTimestamp, formatWeekRange, isWeekend, todayISO, weekdayShort } from '$lib/date';
  import type { TimeEntry } from '$lib/db/schema';
  import { isDemo } from '$lib/demo/flag';
  import { classifyGridRow } from '$lib/grid-row';
  import {
    isLeaveKind,
    isOtherKind,
    KIND_LABEL_MAX,
    LEAVE_KINDS,
    LEAVE_META,
    type LeaveKind,
    leaveBadgeOf,
  } from '$lib/leave-kinds';
  import { PERIOD_NOUNS } from '$lib/schemas/settings';
  import {
    addDays,
    hoursBetween,
    isNoteOnlyEntry,
    isOpenEntry,
    netHours,
    parseTimeInput,
    weekDates,
  } from '$lib/timesheet';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  // Demo mode intercepts form posts client-side; results land here and stand
  // in for the server's `form` prop.
  let demoForm = $state<ActionData>(null);
  const actionData = $derived(isDemo ? demoForm : form);

  function actionNameOf(formElement: HTMLFormElement): LogActionName {
    return (formElement.action.split('?/')[1] ?? 'add') as LogActionName;
  }
  async function runDemo(formElement: HTMLFormElement, formData: FormData) {
    const { demoRepo } = await import('$lib/demo/repo');
    return runLogAction(demoRepo, actionNameOf(formElement), formData);
  }
  // Programmatic demo dispatch for the grid's per-row auto-save (no <form> to
  // read the action from — the caller names it), mirroring runDemo's lazy load.
  async function runDemoAction(action: LogActionName, formData: FormData) {
    const { demoRepo } = await import('$lib/demo/repo');
    return runLogAction(demoRepo, action, formData);
  }

  const hrs = (n: number) =>
    `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}h`;

  // Inline field-error lookups for each form on this page.
  function errorsFrom(key: 'fieldErrors' | 'editFieldErrors'): Record<string, string> {
    if (actionData && key in actionData) {
      const v = (actionData as Record<string, unknown>)[key];
      if (v && typeof v === 'object') return v as Record<string, string>;
    }
    return {};
  }
  const addErrors = $derived(errorsFrom('fieldErrors'));
  const editErrors = $derived(errorsFrom('editFieldErrors'));

  // Reformat a free-typed time ("2pm", "230", "14:00") to a friendly label on blur.
  function normalizeTime(e: FocusEvent & { currentTarget: HTMLInputElement }) {
    const parsed = parseTimeInput(e.currentTarget.value);
    if (parsed) e.currentTarget.value = formatTime(parsed, data.timeFormat);
  }
  // Friendly label for an initial HH:MM value (edit dialog); '' stays ''.
  const timeLabel = (hhmm: string | null) => (hhmm ? formatTime(hhmm, data.timeFormat) : '');
  // Mode-aware placeholders for clock inputs.
  const startPlaceholder = $derived(data.timeFormat === '24h' ? '09:00' : '09:00 AM');
  const endPlaceholder = $derived(data.timeFormat === '24h' ? '17:30' : '05:30 PM');

  // Split a formatted clock string into (digits, meridiem) for color-coded rendering.
  function splitMeridiem(formatted: string): { time: string; meridiem: 'AM' | 'PM' | '' } {
    if (formatted.endsWith(' AM')) return { time: formatted.slice(0, -3), meridiem: 'AM' };
    if (formatted.endsWith(' PM')) return { time: formatted.slice(0, -3), meridiem: 'PM' };
    return { time: formatted, meridiem: '' };
  }

  // Per-day totals of *net* worked hours (after breaks) drive the overtime badge.
  const dayTotals = $derived(
    data.entries.reduce<Record<string, number>>((acc, e) => {
      acc[e.date] = (acc[e.date] ?? 0) + netHours(e);
      return acc;
    }, {}),
  );

  // Two toggle options, clock on the left.
  const MODE_OPTIONS = [
    { m: 'clock', label: 'Clock in/out', tip: 'Log days with start and end times' },
    { m: 'hours', label: 'Hours', tip: 'Log days as plain hour totals' },
    { m: 'note', label: 'Note only', tip: 'Record a day with a note and no hours' },
  ] as const;

  let editing = $state<TimeEntry | null>(null);
  let editOpen = $state(false);
  // Blank-day create mode: the same dialog posts to ?/add for that date.
  let creatingDate = $state<string | null>(null);
  function openCreate(date: string) {
    editing = null;
    creatingDate = date;
    editKind = 'work';
    editKindLabel = '';
    editMode = 'clock';
    editOpen = true;
  }

  // The dialog edits (editFieldErrors) or creates via ?/add (fieldErrors).
  const dialogErrors = $derived(editing ? editErrors : addErrors);

  // Delete-confirmation dialog state — populated by the trash button on a row.
  let deleting = $state<TimeEntry | null>(null);
  let deleteForm = $state<HTMLFormElement | null>(null);
  // Focus lands on the destructive button when a confirm dialog opens, so a
  // bare Enter confirms (Tab still reaches Cancel; Escape still closes).
  let deleteConfirmBtn = $state<HTMLElement | null>(null);
  function confirmDelete(entry: TimeEntry) {
    deleting = entry;
  }
  function executeDelete() {
    deleteForm?.requestSubmit();
  }

  // Clear-ledger dialog: wipe the visible period or the whole ledger.
  let clearOpen = $state(false);
  let clearPeriodBtn = $state<HTMLElement | null>(null);
  let clearAllBtn = $state<HTMLElement | null>(null);

  // Conflict-resolution state shared by the add/importCsv forms.
  type ConflictEntry = {
    startTime: string | null;
    endTime: string | null;
    hours: number;
    breakHours: number;
    note: string | null;
  };
  type ConflictRow = { date: string; existing: ConflictEntry[]; proposed: ConflictEntry };
  let conflictForm = $state<HTMLFormElement | null>(null);
  let conflicts = $state<ConflictRow[]>([]);
  // True when every conflict looks like a clean second shift: clock times on
  // both sides and no overlap between the proposed span and any existing one
  // (spans that wrap past midnight extend into the next day).
  const conflictsLookLikeSecondShift = $derived(
    conflicts.length > 0 &&
      conflicts.every((c) => {
        if (!c.proposed.startTime || !c.proposed.endTime) return false;
        const span = (e: { startTime: string | null; endTime: string | null }): [number, number] | null => {
          if (!e.startTime || !e.endTime) return null;
          const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
          const start = toMin(e.startTime);
          let end = toMin(e.endTime);
          if (end <= start) end += 24 * 60;
          return [start, end];
        };
        const p = span(c.proposed);
        if (!p) return false;
        return c.existing.every((e) => {
          const x = span(e);
          if (!x) return false;
          return p[1] <= x[0] || p[0] >= x[1];
        });
      }),
  );

  function clearConflictStrategy(formEl: HTMLFormElement) {
    formEl.querySelector('input[name="conflictStrategy"]')?.remove();
  }
  function resolveConflict(strategy: 'overwrite' | 'skip' | 'append' | 'cancel') {
    const formEl = conflictForm;
    if (!formEl || strategy === 'cancel') {
      conflictForm = null;
      conflicts = [];
      return;
    }
    let input = formEl.querySelector<HTMLInputElement>('input[name="conflictStrategy"]');
    if (!input) {
      input = document.createElement('input');
      input.type = 'hidden';
      input.name = 'conflictStrategy';
      formEl.appendChild(input);
    }
    input.value = strategy;
    conflicts = [];
    formEl.requestSubmit();
  }

  // Future-date confirmation. Future-dating is allowed (scheduling shifts or
  // leave ahead of time), but any save landing past today asks first so it's
  // never an accidental off-by-one. The check runs client-side before the POST
  // in every entry path (grid + add/edit dialog); a `futureConfirmed` marker on
  // the form flags an approved retry so it isn't asked twice, and survives the
  // conflict round-trip but is stripped once the submit settles.
  let futureConfirm = $state<{ form: HTMLFormElement; dates: string[] } | null>(null);
  let futureConfirmBtn = $state<HTMLElement | null>(null);
  function pendingFutureDates(formData: FormData): string[] {
    const today = todayISO();
    const out = new Set<string>();
    const single = formData.get('date');
    if (typeof single === 'string' && single > today) out.add(single);
    // Weekly grid: rows are weekStart + offset; a row is active when any of its
    // worked/leave fields (incl. extra shifts start-{i}-{j}) carries a value.
    const ws = formData.get('weekStart');
    if (typeof ws === 'string' && ws) {
      for (let i = 0; i < 7; i++) {
        const d = addDays(ws, i);
        if (d <= today) continue;
        for (const [k, v] of formData.entries()) {
          if (typeof v !== 'string' || v.trim() === '') continue;
          if (
            k === `start-${i}` ||
            k === `hours-${i}` ||
            k === `leave-${i}` ||
            k.startsWith(`start-${i}-`) ||
            k.startsWith(`hours-${i}-`)
          ) {
            out.add(d);
            break;
          }
        }
      }
    }
    return [...out].sort();
  }
  function needsFutureConfirm(formElement: HTMLFormElement, formData: FormData): boolean {
    if (formData.has('futureConfirmed')) return false;
    const dates = pendingFutureDates(formData);
    if (dates.length === 0) return false;
    futureConfirm = { form: formElement, dates };
    return true;
  }
  function clearFutureConfirmed(formEl: HTMLFormElement) {
    formEl.querySelector('input[name="futureConfirmed"]')?.remove();
  }
  // Mark the form future-approved and resubmit; the marker makes the re-run skip
  // the check and (for import) the async re-parse, so it reaches the POST.
  function submitConfirmedFuture(form: HTMLFormElement) {
    let input = form.querySelector<HTMLInputElement>('input[name="futureConfirmed"]');
    if (!input) {
      input = document.createElement('input');
      input.type = 'hidden';
      input.name = 'futureConfirmed';
      form.appendChild(input);
    }
    input.value = '1';
    form.requestSubmit();
  }
  function confirmFuture() {
    const form = futureConfirm?.form;
    futureConfirm = null;
    if (form) submitConfirmedFuture(form);
  }
  // CSV import can't be checked from FormData synchronously (the dates live in
  // the uploaded file), so it gets its own pass: cancel, read + scan the file,
  // and either prompt or proceed. Once approved (`futureConfirmed`), it delegates
  // straight to the shared conflict-aware flow.
  function importEnhance() {
    const base = conflictAwareEnhance();
    return (params: { formElement: HTMLFormElement; formData: FormData; cancel: () => void }) => {
      if (params.formData.has('futureConfirmed')) return base(params);
      params.cancel();
      void (async () => {
        const file = params.formData.get('file');
        const text = file instanceof File ? await file.text() : '';
        const dates = futureImportDates(text, todayISO());
        if (dates.length > 0) futureConfirm = { form: params.formElement, dates };
        else submitConfirmedFuture(params.formElement);
      })();
    };
  }
  // Re-runnable enhance factory: closes over a `resetOnSuccess` flag so the
  // weekly grid (which resets) and import form (which doesn't) share one path.
  function conflictAwareEnhance(opts: { resetOnSuccess?: boolean; onSuccess?: () => void } = {}) {
    return ({
      formElement,
      formData,
      cancel,
    }: {
      formElement: HTMLFormElement;
      formData: FormData;
      cancel: () => void;
    }) => {
      // Ask before saving any future-dated row; the retry carries the marker.
      if (needsFutureConfirm(formElement, formData)) {
        cancel();
        return;
      }
      // If this is the user's first submit (not a retry), strip any stale
      // conflictStrategy from a previous round so the server re-detects.
      if (!formData.has('conflictStrategy')) clearConflictStrategy(formElement);
      if (isDemo) {
        // Demo: run the same action logic against localStorage instead of
        // letting the POST reach the server.
        cancel();
        void (async () => {
          const out = await runDemo(formElement, formData);
          const conflictList = out.data.conflicts;
          if (!out.ok && Array.isArray(conflictList) && conflictList.length > 0) {
            conflictForm = formElement;
            conflicts = conflictList as ConflictRow[];
            return;
          }
          clearConflictStrategy(formElement);
          clearFutureConfirmed(formElement);
          demoForm = out.data as ActionData;
          if (out.ok) {
            if (opts.resetOnSuccess) formElement.reset();
            opts.onSuccess?.();
          }
          await invalidate('demo:data');
        })();
        return;
      }
      return async ({ result, update }: { result: { type: string; data?: Record<string, unknown> }; update: (o?: { reset?: boolean }) => Promise<void> }) => {
        const data = result.data;
        const conflictList = data?.conflicts;
        if (result.type === 'failure' && Array.isArray(conflictList) && conflictList.length > 0) {
          conflictForm = formElement;
          conflicts = conflictList as ConflictRow[];
          return;
        }
        clearConflictStrategy(formElement);
        clearFutureConfirmed(formElement);
        await update({ reset: opts.resetOnSuccess && result.type === 'success' });
        if (result.type === 'success') opts.onSuccess?.();
      };
    };
  }
  // Edit dialog mirrors the same toggle, defaulting to whichever the entry used.
  let editMode = $state<'hours' | 'clock' | 'note'>('hours');
  // Editable entry kind. 'work' shows the clock/hours fields; leave kinds hide them.
  let editKind = $state<'work' | LeaveKind>('work');
  // Free-text label, shown only while an `other_*` kind is selected.
  let editKindLabel = $state('');

  function openEdit(entry: TimeEntry) {
    editing = entry;
    creatingDate = null;
    editKind = entry.entryKind as 'work' | LeaveKind;
    editKindLabel = entry.kindLabel ?? '';
    // An open row (one punch, or none but a break) edits in clock mode — the
    // dialog is where the missing half gets filled in. A note-only day opens
    // in note mode so saving it doesn't demand hours it never had.
    editMode =
      entry.startTime || entry.endTime || isOpenEntry(entry) ? 'clock' : isNoteOnlyEntry(entry) ? 'note' : 'hours';
    editOpen = true;
  }

  // Weekly grid. Rows are keyed by date, so navigating weeks recreates the
  // inputs (clearing anything typed). Field names hours-0…6 map to the row
  // order, which the server recomputes as weekStart + i days.
  let weekAnchor = $state(todayISO());
  const weekRowDates = $derived(weekDates(weekAnchor, data.weekStartsOn));
  const weekStart = $derived(weekRowDates[0]);
  // Visible grid rows. `i` stays the day offset from weekStart (the server maps
  // field names hours-{i} etc. back to weekStart + i), so hiding weekends must
  // not renumber the remaining rows.
  const weekRows = $derived(
    weekRowDates.map((date, i) => ({ date, i })).filter((r) => !data.hideWeekendsGrid || !isWeekend(r.date)),
  );
  // The weekly grid is clock in/out only (no user-facing mode toggle); the
  // union type is kept so the shared grid helpers still read a `mode`.
  const weekMode: 'hours' | 'clock' = 'clock';

  // Month/year jump for the weekly grid, derived from the current anchor.
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const anchorYear = $derived(Number(weekAnchor.slice(0, 4)));
  const anchorMonth = $derived(Number(weekAnchor.slice(5, 7))); // 1–12
  const epochYear = $derived(Number(data.epoch.slice(0, 4)));
  const epochMonth = $derived(Number(data.epoch.slice(5, 7)));
  // The tracking epoch is the floor here, like the ledger's pagination.
  const yearOptions = $derived.by(() => {
    const ty = Number(todayISO().slice(0, 4));
    const set = new Set<number>([anchorYear]);
    for (let y = Math.max(epochYear, ty - 5); y <= ty + 1; y++) set.add(y);
    return [...set].filter((y) => y >= epochYear).sort((a, b) => a - b);
  });
  function jumpTo(year: number, month: number) {
    void goToWeek(`${year}-${String(month).padStart(2, '0')}-01`);
  }
  const weekAtEpoch = $derived(weekStart <= data.epoch);
  // "This week" has nowhere to jump when the grid already shows today's week.
  const weekIsCurrent = $derived(weekStart === weekDates(todayISO(), data.weekStartsOn)[0]);
  const weekIsFuture = $derived(weekStart > todayISO());

  // Export every entry as CSV (gross hours + break + clock times round-trip).
  function exportCsv() {
    const header = ['Date', 'Hours', 'Break', 'Clock In', 'Clock Out', 'Note'];
    const rows = data.entries.map((e) => [e.date, e.hours, e.breakHours, e.startTime ?? '', e.endTime ?? '', e.note ?? '']);
    const blob = new Blob([toCsv([header, ...rows])], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clopen-${todayISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  let csvInput = $state<HTMLInputElement | null>(null);

  // ── Entries pagination ───────────────────────────────────────────────────
  type Period = 'week' | 'biweek' | 'month' | 'quarter' | 'year';
  const PERIOD_LABELS: Record<Period, string> = {
    week: 'Weekly',
    biweek: 'Bi-weekly',
    month: 'Monthly',
    quarter: 'Quarterly',
    year: 'Yearly',
  };
  // Initial-only read of data.ledgerPeriod; the selector mutates it per visit.
  // svelte-ignore state_referenced_locally
  let entriesPeriod = $state<Period>(data.ledgerPeriod);
  let entriesAnchor = $state(todayISO());
  // Ledger sort: earliest → latest by default (chronological, like a timesheet);
  // the Date column header toggles it.
  let ledgerAsc = $state(true);
  // Multi-shift days collapse to just their total row; the date's chevron
  // expands the per-shift breakdown. Collapsed by default (date absent from set).
  let expandedDays = $state<Set<string>>(new Set());
  function toggleDay(date: string) {
    // The date sits inside this toggle button but is `select-text`; if the click
    // ended a text selection (highlighting the date), don't also toggle.
    const sel = typeof window !== 'undefined' ? window.getSelection() : null;
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
    const next = new Set(expandedDays);
    if (next.has(date)) next.delete(date);
    else next.add(date);
    expandedDays = next;
  }
  // The entries table (md+) and stacked list (below md) are alternates; with
  // hundreds of rows per period, rendering both and hiding one via CSS doubles
  // the work. SSR/hydration (width unknown) renders both — the md:/md:hidden
  // classes pick one visually — then the first client measure tears down the
  // unused view.
  const showEntriesTable = $derived(innerWidth.current === undefined || innerWidth.current >= 768);
  const showEntriesList = $derived(innerWidth.current === undefined || innerWidth.current < 768);

  // Entry-row action buttons are plain elements (ghost icon-button classes
  // inlined) — with ~365 rows in a year view, per-row components are the
  // difference between an instant and a multi-second period switch.
  const ROW_BTN =
    'inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-transparent transition-all outline-none select-none hover:bg-muted hover:text-foreground active:translate-y-px focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-35 dark:hover:bg-muted/50';

  // Shift add/remove (+/−). Unlike ROW_BTN's icon-only ledger actions, these
  // read as real buttons on both desktop and mobile: visible border + fill.
  const SHIFT_BTN =
    'inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/50 text-muted-foreground shadow-sm transition-all outline-none select-none hover:bg-muted hover:text-foreground active:translate-y-px focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-35';

  // Per-entry note accordion. Rows without an override follow the expandNotes
  // setting, so toggling the setting flips every untouched row at once.
  let noteOverrides = $state<Map<string, boolean>>(new Map());
  const isNoteOpen = (id: string) => noteOverrides.get(id) ?? data.expandNotes;
  function toggleNote(id: string) {
    const next = new Map(noteOverrides);
    next.set(id, !isNoteOpen(id));
    noteOverrides = next;
  }

  // Fullscreen takeover for the entries section. Escape collapses it unless a
  // dialog is open on top (those own the Escape key).
  let entriesExpanded = $state(false);
  function onWindowKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    if (
      entriesExpanded &&
      !editOpen &&
      deleting === null &&
      conflicts.length === 0 &&
      fillPlan === null &&
      futureConfirm === null
    )
      entriesExpanded = false;
  }

  function shiftMonth(anchor: string, n: number): string {
    const [y, m] = anchor.slice(0, 7).split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    return d.toISOString().slice(0, 10);
  }
  function lastDayOf(yearMonth01: string): string {
    const [y, m] = yearMonth01.slice(0, 7).split('-').map(Number);
    const d = new Date(Date.UTC(y, m, 0));
    return d.toISOString().slice(0, 10);
  }

  // Pure, so the nav coupling can ask "which block would this anchor give?"
  // without depending on when a $derived happens to recompute.
  function entriesBucketOf(anchor: string, period: Period): { start: string; end: string; label: string } {
    const wsOn = data.weekStartsOn;
    switch (period) {
      case 'week': {
        const start = weekDates(anchor, wsOn)[0];
        const end = addDays(start, 6);
        return { start, end, label: formatWeekRange(start, true) };
      }
      case 'biweek': {
        const wk = weekDates(anchor, wsOn)[0];
        const start = addDays(wk, -7);
        const end = addDays(wk, 6);
        return { start, end, label: formatRangeISO(start, end, true) };
      }
      case 'month': {
        const start = `${anchor.slice(0, 7)}-01`;
        const end = lastDayOf(start);
        const y = Number(anchor.slice(0, 4));
        return { start, end, label: `${MONTHS[Number(anchor.slice(5, 7)) - 1]} ${y}` };
      }
      case 'quarter': {
        const y = Number(anchor.slice(0, 4));
        const m = Number(anchor.slice(5, 7));
        const qm = Math.floor((m - 1) / 3) * 3 + 1;
        const start = `${y}-${String(qm).padStart(2, '0')}-01`;
        const end = lastDayOf(`${y}-${String(qm + 2).padStart(2, '0')}-01`);
        return { start, end, label: `Q${Math.floor((m - 1) / 3) + 1} ${y}` };
      }
      case 'year': {
        const y = Number(anchor.slice(0, 4));
        return { start: `${y}-01-01`, end: `${y}-12-31`, label: String(y) };
      }
    }
  }
  const entriesBucket = $derived(entriesBucketOf(entriesAnchor, entriesPeriod));

  const pagedEntries = $derived(
    data.entries.filter((e) => e.date >= entriesBucket.start && e.date <= entriesBucket.end),
  );

  // Worked/break totals for the visible period, mirroring the weekly grid's
  // footer. Worked is net of breaks and matches the sum of the Worked column
  // (leave entries included — their credited hours show there too).
  const ledgerSummary = $derived.by(() => {
    let worked = 0;
    let breakHrs = 0;
    for (const e of pagedEntries) {
      worked += netHours(e);
      breakHrs += e.breakHours;
    }
    return { worked, breakHrs };
  });

  // The tracking epoch is the floor: once the current bucket reaches it there's
  // nothing older to page back to.
  const entriesAtEpoch = $derived(entriesBucket.start <= data.epoch);
  // Same for the Ledger's jump-home button: today is already on screen.
  const entriesAtCurrent = $derived(todayISO() >= entriesBucket.start && todayISO() <= entriesBucket.end);
  const entriesBucketIsFuture = $derived(entriesBucket.start > todayISO());

  // Pad missing days with blank rows for every period so unlogged days stand
  // out at a glance. The scrollable container keeps long quarters/years usable.
  // Either weekend setting suppresses the blank Sat/Sun padding; days with
  // actual entries always show.
  const hideBlankWeekends = $derived(data.hideWeekendsEntries || data.hideWeekendsGrid);
  type DisplayRow =
    | { kind: 'entry'; entry: TimeEntry; dayIdx: number; shiftNo: number; dayCount: number }
    | { kind: 'daytotal'; date: string; dayIdx: number; shifts: number; worked: number; breakHrs: number; expanded: boolean }
    | { kind: 'blank'; date: string; dayIdx: number };
  const displayRows = $derived.by<DisplayRow[]>(() => {
    const byDate = new Map<string, TimeEntry[]>();
    for (const e of pagedEntries) {
      const list = byDate.get(e.date) ?? [];
      list.push(e);
      byDate.set(e.date, list);
    }
    // Visit every day in the bucket, oldest → newest, then flip for descending.
    // Days with entries always render — including future ones, now that
    // future-dating is allowed; only the *blank* padding is capped at today, so
    // the unlogged rest of a period (e.g. the rest of the year) isn't listed.
    const today = todayISO();
    const dates: string[] = [];
    for (let c = entriesBucket.start; c <= entriesBucket.end; c = addDays(c, 1)) dates.push(c);
    if (!ledgerAsc) dates.reverse();
    const rows: DisplayRow[] = [];
    // dayIdx drives zebra striping per *day*, so a multi-shift day (its total
    // row plus each shift) reads as one block. A day with 2+ shifts leads with
    // a daytotal summary row and stays collapsed until expanded — its shift
    // rows (labelled "Shift N" in place of the date) only render then. Single-
    // shift days stay one plain row.
    let dayIdx = 0;
    for (const date of dates) {
      const dayEntries = byDate.get(date);
      if (dayEntries && dayEntries.length > 0) {
        if (dayEntries.length > 1) {
          const worked = dayEntries.reduce((s, e) => s + netHours(e), 0);
          const breakHrs = dayEntries.reduce((s, e) => s + e.breakHours, 0);
          const expanded = expandedDays.has(date);
          rows.push({ kind: 'daytotal', date, dayIdx, shifts: dayEntries.length, worked, breakHrs, expanded });
          if (expanded) {
            dayEntries.forEach((entry, k) => {
              rows.push({ kind: 'entry', entry, dayIdx, shiftNo: k + 1, dayCount: dayEntries.length });
            });
          }
        } else {
          rows.push({ kind: 'entry', entry: dayEntries[0], dayIdx, shiftNo: 1, dayCount: 1 });
        }
        dayIdx++;
      } else if (date <= today && date >= data.epoch && (!hideBlankWeekends || !isWeekend(date))) {
        rows.push({ kind: 'blank', date, dayIdx });
        dayIdx++;
      }
    }
    return rows;
  });

  // Mounting a whole year at once (~5k DOM nodes) blocks navigation for
  // hundreds of ms — and even off-thread streaming kept browsers busy
  // re-laying the table long after first paint. So the ledger renders two
  // screenfuls with the page and grows only on demand: a sentinel row at the
  // bottom of the scroll container appends the next chunk as it comes into
  // view (the observer re-fires while it stays in view, so a yanked scrollbar
  // chains chunks without further input). Rows never scrolled to never mount.
  // Week and bi-week periods are short enough to sit on the page whole, and the
  // weekly grid above them doesn't scroll either — so only the periods that can
  // run long (month and up) get a capped, scrolling container.
  const entriesCapped = $derived(entriesPeriod !== 'week' && entriesPeriod !== 'biweek');

  const LEDGER_CHUNK = 28;
  let ledgerLimit = $state(LEDGER_CHUNK);
  const visibleRows = $derived(displayRows.slice(0, ledgerLimit));
  $effect(() => {
    void entriesBucket; // changing page/period restarts from the top
    ledgerLimit = LEDGER_CHUNK;
  });
  function growWhenVisible(node: Element) {
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) ledgerLimit += LEDGER_CHUNK;
      },
      { rootMargin: '600px' },
    );
    io.observe(node);
    return { destroy: () => io.disconnect() };
  }

  // The weekly grid is ~40% of the page's mount cost (its seven rows of
  // inputs and selects), so it mounts one frame after the rest: the page
  // paints first, the grid replaces its placeholder on the next frame.
  let gridReady = $state(false);
  $effect(() => {
    const id = requestAnimationFrame(() => {
      gridReady = true;
      void seedGrid();
    });
    return () => cancelAnimationFrame(id);
  });

  function nextEntriesAnchor(dir: -1 | 1): string {
    switch (entriesPeriod) {
      case 'week':
        return addDays(entriesAnchor, 7 * dir);
      case 'biweek':
        return addDays(entriesAnchor, 14 * dir);
      case 'month':
        return shiftMonth(entriesAnchor, dir);
      case 'quarter':
        return shiftMonth(entriesAnchor, 3 * dir);
      case 'year':
        return shiftMonth(entriesAnchor, 12 * dir);
    }
  }
  // Single exit point, so the grid coupling can't be bypassed by a caller.
  function shiftEntriesPage(dir: -1 | 1) {
    // entriesAnchor is assigned synchronously inside goToEntriesAnchor, so the
    // next click already reads the moved value — no thunk needed here.
    void goToEntriesAnchor(nextEntriesAnchor(dir));
  }

  // ── Spreadsheet-style editing for the weekly grid ────────────────────────
  let weekForm = $state<HTMLFormElement | null>(null);
  // Column order per mode; paste/fill distribute across these (notes included).
  const gridCols = $derived(weekMode === 'clock' ? ['start', 'end', 'break', 'note'] : ['hours', 'break', 'note']);
  // Paste anchors on the focused cell in BOTH axes, so a two-column in/out
  // block dropped on an Out cell writes in→Out and out→Break. The tip names
  // the first column by its header so the advice can't drift from gridCols.
  const pasteAnchorLabel = $derived(weekMode === 'clock' ? 'In' : 'Worked');

  // Inline extra shifts per day (offset-indexed). Unlike the main rows these
  // are controlled state: paste and Fill deliberately ignore sub-rows, so
  // bindings keep add/remove/renumber simple. Field names submit as
  // `start-{i}-{j}` (shift j >= 1); the server probes those suffixes.
  type SubShift = { start: string; end: string; hours: string; brk: string; note: string };
  const emptySubShifts = (): SubShift[][] => Array.from({ length: 7 }, () => []);
  let subShifts = $state<SubShift[][]>(emptySubShifts());
  const MAX_EXTRA_SHIFTS = 5;

  // Per-row save bookkeeping: the entry id once persisted, what kind of row the
  // last save left it as (open, leave or note-only — the throwaway kinds that
  // auto-delete when the user clears them, since nothing of substance remains),
  // and a small status for the inline indicator. `rowMeta` is the seven main
  // rows; `subMeta` parallels `subShifts`.
  type RowSave = {
    id: string | null;
    wasOpen: boolean;
    wasLeave: boolean;
    wasNote: boolean;
    save: 'idle' | 'saving' | 'saved' | 'error';
    error: string;
  };
  const emptyMeta = (): RowSave => ({
    id: null,
    wasOpen: false,
    wasLeave: false,
    wasNote: false,
    save: 'idle',
    error: '',
  });
  let rowMeta = $state<RowSave[]>(Array.from({ length: 7 }, emptyMeta));
  let subMeta = $state<RowSave[][]>(Array.from({ length: 7 }, () => []));
  // Trailing sync: after saves settle, refresh the ledger/dashboard once.
  let syncTimer: ReturnType<typeof setTimeout> | null = null;
  function scheduleSync() {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      if (isDemo) void invalidate('demo:data');
      else void invalidateAll();
    }, 600);
  }

  function addSubShift(i: number) {
    if (subShifts[i].length >= MAX_EXTRA_SHIFTS) return;
    subShifts[i].push({ start: '', end: '', hours: '', brk: '', note: '' });
    subMeta[i].push(emptyMeta());
  }
  function removeSubShift(i: number, j: number) {
    if (subMeta[i][j]?.id) void deleteSubShiftEntry(i, j);
    subShifts[i].splice(j, 1);
    subMeta[i].splice(j, 1);
  }

  // Programmatic POST to a route action, deserializing SvelteKit's reply into
  // the same { ok, data } shape the demo path returns.
  async function postAction(
    action: 'add' | 'update' | 'delete',
    body: FormData,
  ): Promise<{ ok: boolean; data: Record<string, unknown> }> {
    const res = await fetch(`?/${action}`, { method: 'POST', body });
    const result = deserialize(await res.text());
    if (result.type === 'success') return { ok: true, data: (result.data ?? {}) as Record<string, unknown> };
    if (result.type === 'failure') return { ok: false, data: (result.data ?? {}) as Record<string, unknown> };
    return { ok: false, data: { error: 'Could not reach the server' } };
  }

  // Read a main row's typed values from the uncontrolled inputs (same source as
  // recomputeWeekTotals) and decide what to persist.
  function buildRow(i: number): { mode: 'leave' | 'clock' | 'open' | 'hours' | 'note'; form: FormData } | 'empty' {
    const date = weekRowDates[i];
    const leave = String(inputByName(`leave-${i}`)?.value ?? '');
    const note = inputByName(`note-${i}`)?.value ?? '';
    const form = new FormData();
    form.set('date', date);
    if (note.trim()) form.set('note', note.trim());

    if (isLeaveKind(leave)) {
      form.set('mode', 'leave');
      form.set('kind', leave);
      if (isOtherKind(leave)) {
        const label = inputByName(`kindLabel-${i}`)?.value ?? '';
        if (label.trim()) form.set('kindLabel', label.trim());
      }
      return { mode: 'leave', form };
    }
    const brk = inputByName(`break-${i}`)?.value ?? '';
    if (brk.trim()) form.set('breakHours', brk.trim());

    const startParsed = parseTimeInput(inputByName(`start-${i}`)?.value ?? '');
    const endParsed = parseTimeInput(inputByName(`end-${i}`)?.value ?? '');
    const hours = inputByName(`hours-${i}`)?.value ?? '';

    switch (classifyGridRow({ mode: weekMode, leave, startParsed, endParsed, hours, brk, note })) {
      case 'clock':
        form.set('mode', 'clock');
        if (startParsed) form.set('startTime', startParsed);
        if (endParsed) form.set('endTime', endParsed);
        return { mode: 'clock', form };
      case 'open':
        // Whichever half exists — an in, an out, or just the break already on
        // the form — goes up; the row lands in the Ledger as "In progress".
        form.set('mode', 'open');
        if (startParsed) form.set('startTime', startParsed);
        if (endParsed) form.set('endTime', endParsed);
        return { mode: 'open', form };
      case 'hours':
        form.set('mode', 'hours');
        form.set('hours', hours.trim());
        return { mode: 'hours', form };
      case 'note':
        // The note is already on the form; nothing else is sent, and the
        // server records a 0h day with no punches.
        form.set('mode', 'note');
        return { mode: 'note', form };
      default:
        return 'empty';
    }
  }

  async function doSaveRow(i: number): Promise<void> {
    const meta = rowMeta[i];
    const built = buildRow(i);
    if (built === 'empty') {
      // Cleared a row. Auto-delete a throwaway open row, or a leave entry whose
      // type was just switched back to Work (a deliberate change). A logged work
      // day still needs the explicit trash button.
      if (meta.id && (meta.wasOpen || meta.wasLeave || meta.wasNote)) {
        await deleteRowEntry(i);
      } else {
        meta.save = 'idle';
        meta.error = '';
      }
      return;
    }
    meta.save = 'saving';
    meta.error = '';
    const action = meta.id ? 'update' : 'add';
    if (meta.id) built.form.set('id', meta.id);
    const out = isDemo ? await runDemoAction(action, built.form) : await postAction(action, built.form);
    if (out.ok) {
      if (!meta.id && Array.isArray(out.data.ids) && typeof out.data.ids[0] === 'string') {
        meta.id = out.data.ids[0];
      }
      meta.wasOpen = built.mode === 'open';
      meta.wasLeave = built.mode === 'leave';
      meta.wasNote = built.mode === 'note';
      meta.save = 'saved';
      scheduleSync();
    } else {
      meta.save = 'error';
      meta.error = firstError(out.data);
    }
  }

  async function deleteRowEntry(i: number): Promise<void> {
    const meta = rowMeta[i];
    if (!meta.id) return;
    const form = new FormData();
    form.set('id', meta.id);
    const out = isDemo ? await runDemoAction('delete', form) : await postAction('delete', form);
    if (out.ok) {
      meta.id = null;
      meta.wasOpen = false;
      meta.wasLeave = false;
      meta.wasNote = false;
      meta.save = 'idle';
      scheduleSync();
    }
  }

  // First error message from a core-action failure payload (fieldErrors or a flat error).
  function firstError(data: Record<string, unknown>): string {
    const fe = data.fieldErrors ?? data.editFieldErrors;
    if (fe && typeof fe === 'object') {
      const first = Object.values(fe as Record<string, string>)[0];
      if (typeof first === 'string') return first;
    }
    return typeof data.error === 'string' ? data.error : 'Could not save';
  }

  async function doSaveSubShift(i: number, j: number): Promise<void> {
    const shift = subShifts[i][j];
    const meta = subMeta[i][j];
    if (!shift || !meta) return;
    const date = weekRowDates[i];
    const form = new FormData();
    form.set('date', date);
    if (shift.note.trim()) form.set('note', shift.note.trim());
    if (shift.brk.trim()) form.set('breakHours', shift.brk.trim());

    const startParsed = parseTimeInput(shift.start);
    const endParsed = parseTimeInput(shift.end);
    const kind = classifyGridRow({
      mode: weekMode,
      leave: '',
      startParsed,
      endParsed,
      hours: shift.hours,
      brk: shift.brk,
      note: shift.note,
    });
    let mode: 'clock' | 'open' | 'hours' | 'note';
    switch (kind) {
      case 'clock':
        mode = 'clock';
        if (startParsed) form.set('startTime', startParsed);
        if (endParsed) form.set('endTime', endParsed);
        break;
      case 'open':
        mode = 'open';
        if (startParsed) form.set('startTime', startParsed);
        if (endParsed) form.set('endTime', endParsed);
        break;
      case 'hours':
        mode = 'hours';
        form.set('hours', shift.hours.trim());
        break;
      case 'note':
        mode = 'note';
        break;
      default:
        // Cleared sub-shift: auto-delete only a throwaway row (open or note-only).
        if (meta.id && (meta.wasOpen || meta.wasNote)) {
          await deleteSubShiftEntry(i, j);
        } else {
          meta.save = 'idle';
          meta.error = '';
        }
        return;
    }
    form.set('mode', mode);
    meta.save = 'saving';
    meta.error = '';
    const action = meta.id ? 'update' : 'add';
    if (meta.id) form.set('id', meta.id);
    // An extra shift is by definition a second entry on a day that already has
    // one, so a bare `add` always comes back 409. "Keep both" is exactly what
    // this row means — say so rather than tripping the conflict flow.
    else form.set('conflictStrategy', 'append');
    const out = isDemo ? await runDemoAction(action, form) : await postAction(action, form);
    if (out.ok) {
      if (!meta.id && Array.isArray(out.data.ids) && typeof out.data.ids[0] === 'string') meta.id = out.data.ids[0];
      meta.wasOpen = mode === 'open';
      meta.wasNote = mode === 'note';
      meta.save = 'saved';
      scheduleSync();
    } else {
      meta.save = 'error';
      meta.error = firstError(out.data);
    }
  }

  async function deleteSubShiftEntry(i: number, j: number): Promise<void> {
    const meta = subMeta[i][j];
    if (!meta?.id) return;
    const form = new FormData();
    form.set('id', meta.id);
    const out = isDemo ? await runDemoAction('delete', form) : await postAction('delete', form);
    if (out.ok) {
      meta.id = null;
      meta.wasOpen = false;
      meta.wasLeave = false;
      meta.wasNote = false;
      meta.save = 'idle';
      scheduleSync();
    }
  }

  // Serialize saves per row so a second save for the same key awaits the first.
  // Without this, two adds for a still-id-less row could both run before the
  // first returns its id — a duplicate ledger entry (or a 409 that overwrites
  // "saved"). The chain guarantees the first add captures `meta.id` before the
  // next save runs, so it becomes an update. A plain (non-reactive) Map holds
  // the promise chain; storing Promises in $state would be a reactivity hazard.
  const rowSavePromises = new Map<string, Promise<void>>();
  function saveRow(i: number): Promise<void> {
    const key = `m${i}`;
    const prev = rowSavePromises.get(key) ?? Promise.resolve();
    const run = prev.then(() => doSaveRow(i)).catch(() => {});
    rowSavePromises.set(key, run);
    return run;
  }
  function saveSubShift(i: number, j: number): Promise<void> {
    const key = `s${i}.${j}`;
    const prev = rowSavePromises.get(key) ?? Promise.resolve();
    const run = prev.then(() => doSaveSubShift(i, j)).catch(() => {});
    rowSavePromises.set(key, run);
    return run;
  }

  // Populate the (uncontrolled) main rows + (controlled) sub-shifts from saved
  // entries for the visible week, recording ids so blur-saves become updates.
  async function seedGrid(): Promise<void> {
    const byDate = new Map<string, TimeEntry[]>();
    for (const e of data.entries) {
      const list = byDate.get(e.date) ?? [];
      list.push(e);
      byDate.set(e.date, list);
    }
    const nextSub: SubShift[][] = Array.from({ length: 7 }, () => []);
    const nextSubMeta: RowSave[][] = Array.from({ length: 7 }, () => []);
    const nextRowMeta: RowSave[] = Array.from({ length: 7 }, emptyMeta);
    const nextLeave = new Map<number, LeaveKind>();
    const nextOtherLabels = new Map<number, string>();

    // Main-row cell writes are collected, not applied: a row that renders as
    // leave has no start/end/hours/break inputs at all, so writing before
    // `leaveRows` is updated (and the DOM re-rendered) would silently no-op —
    // blanking every work row that happened to be a leave row in the week we
    // just navigated away from.
    const cellWrites = new Map<string, string>();

    weekRowDates.forEach((date, i) => {
      const dayEntries = (byDate.get(date) ?? []).slice().sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? ''));
      const setVal = (name: string, v: string) => {
        cellWrites.set(name, v);
      };
      // Reset main-row inputs for this offset first.
      setVal(`start-${i}`, '');
      setVal(`end-${i}`, '');
      setVal(`hours-${i}`, '');
      setVal(`break-${i}`, '');
      setVal(`note-${i}`, '');

      const [main, ...extras] = dayEntries;
      if (main) {
        nextRowMeta[i] = {
          id: main.id,
          wasOpen: isOpenEntry(main),
          wasLeave: main.entryKind !== 'work',
          wasNote: isNoteOnlyEntry(main),
          save: 'saved',
          error: '',
        };
        if (main.entryKind !== 'work') {
          // Leave row — drive the leave Select state for this offset (the hidden
          // leave-{i} input is bound to leaveRows, so buildRow reads it too).
          nextLeave.set(i, main.entryKind);
          if (isOtherKind(main.entryKind)) nextOtherLabels.set(i, main.kindLabel ?? '');
        } else if (main.startTime || main.endTime) {
          // Either punch alone still belongs in the time cells (an open row).
          if (main.startTime) setVal(`start-${i}`, formatTime(main.startTime, data.timeFormat));
          if (main.endTime) setVal(`end-${i}`, formatTime(main.endTime, data.timeFormat));
        } else if (main.hours > 0) {
          setVal(`hours-${i}`, String(main.hours));
        }
        if (main.breakHours > 0) setVal(`break-${i}`, String(main.breakHours));
        if (main.note) setVal(`note-${i}`, main.note);
      }
      extras.forEach((e) => {
        nextSub[i].push({
          start: e.startTime ? formatTime(e.startTime, data.timeFormat) : '',
          end: e.endTime ? formatTime(e.endTime, data.timeFormat) : '',
          hours: e.startTime || e.endTime || e.hours === 0 ? '' : String(e.hours),
          brk: e.breakHours > 0 ? String(e.breakHours) : '',
          note: e.note ?? '',
        });
        nextSubMeta[i].push({
          id: e.id,
          wasOpen: isOpenEntry(e),
          wasLeave: false,
          wasNote: isNoteOnlyEntry(e),
          save: 'saved',
          error: '',
        });
      });
    });

    subShifts = nextSub;
    subMeta = nextSubMeta;
    rowMeta = nextRowMeta;
    leaveRows = nextLeave;
    otherLabels = nextOtherLabels;
    // Let the rows re-render for the new leave/work shape, then fill the cells.
    await tick();
    for (const [name, value] of cellWrites) {
      const el = inputByName(name);
      if (el) el.value = value;
    }
    recomputeWeekTotals();
  }

  // Re-seed only when the visible week changes (plus the initial gridReady
  // mount, handled where gridReady flips true). It deliberately does NOT depend
  // on data.entries: the trailing invalidateAll after any save would otherwise
  // rerun this and blank a DIFFERENT row the user has since focused and is
  // typing in. The grid tracks ids locally in rowMeta/subMeta, so it needs no
  // reseed on data refresh; the Ledger table below updates from data.entries
  // independently.
  $effect(() => {
    void weekStart;
    if (gridReady) untrack(() => void seedGrid());
  });

  // Per-row computed Worked totals, read from the DOM (the grid is deliberately
  // uncontrolled: paste and fill write input values directly). Recomputed on
  // every input event and after any programmatic write.
  let weekTotals = $state<(number | null)[]>(Array(7).fill(null));
  // Per-main-row break (parallel to weekTotals; 0 on unfilled/leave rows) so the
  // week summary can total breaks without re-reading the DOM.
  let weekBreaks = $state<number[]>(Array(7).fill(0));
  function recomputeWeekTotals() {
    // Build into locals and assign once — recompute runs inside a tracking
    // $effect, so reading weekTotals here would make the effect re-run on its
    // own write and loop. Sub-shifts carry their own per-row Worked fields
    // (subShiftWorked), so the main row shows only its own shift.
    const nets: (number | null)[] = [];
    const breaks: number[] = [];
    weekRowDates.forEach((_, i) => {
      if (leaveRows.has(i)) {
        nets.push(null);
        breaks.push(0);
        return;
      }
      const brk = Number(inputByName(`break-${i}`)?.value) || 0;
      let net: number | null = null;
      if (weekMode === 'clock') {
        const start = parseTimeInput(inputByName(`start-${i}`)?.value ?? '');
        const end = parseTimeInput(inputByName(`end-${i}`)?.value ?? '');
        if (start && end) net = Math.max(0, hoursBetween(start, end) - brk);
      } else {
        const h = Number(inputByName(`hours-${i}`)?.value);
        if (h) net = Math.max(0, h - brk);
      }
      nets.push(net);
      // An open row has no Worked total yet, but any break typed on it is real
      // and saved — count it so the footer matches the Ledger.
      breaks.push(brk);
    });
    weekTotals = nets;
    weekBreaks = breaks;
  }

  // Week-wide worked/break totals across main rows and every extra shift, shown
  // in the grid footer so the running tally is visible before saving.
  const weekSummary = $derived.by(() => {
    let worked = 0;
    let breakHrs = 0;
    for (const n of weekTotals) if (n !== null) worked += n;
    for (const b of weekBreaks) breakHrs += b;
    for (const list of subShifts) {
      for (const sh of list) {
        const net = subShiftWorked(sh);
        if (net !== null) {
          worked += net;
          breakHrs += Number(sh.brk) || 0;
        }
      }
    }
    return { worked, breakHrs };
  });

  // Per-sub-shift Worked, computed from the controlled state.
  function subShiftWorked(sh: SubShift): number | null {
    const brk = Number(sh.brk) || 0;
    if (weekMode === 'clock') {
      const start = parseTimeInput(sh.start);
      const end = parseTimeInput(sh.end);
      if (!start || !end) return null;
      return Math.max(0, hoursBetween(start, end) - brk);
    }
    const h = Number(sh.hours);
    if (!h) return null;
    return Math.max(0, h - brk);
  }
  // Week navigation recreates the inputs; re-read once the new DOM is in place.
  $effect(() => {
    void weekRowDates;
    void leaveRows;
    recomputeWeekTotals();
  });

  function inputByName(name: string): HTMLInputElement | null {
    const el = weekForm?.querySelector(`[name="${name}"]`);
    return el instanceof HTMLInputElement ? el : null;
  }

  // Write a cell, normalizing clock columns ("2pm" → "2:00 PM") like on blur.
  function setCell(col: string, row: number, raw: string) {
    const cell = inputByName(`${col}-${row}`);
    if (!cell) return;
    if (col === 'start' || col === 'end') {
      const parsed = parseTimeInput(raw);
      cell.value = parsed ? formatTime(parsed, data.timeFormat) : raw.trim();
    } else {
      cell.value = raw.trim();
    }
  }

  // Wipe every editable cell in the weekly grid (form.reset would also clear
  // the hidden weekStart/mode inputs, so we walk the named inputs directly).
  function clearWeek() {
    if (!weekForm) return;
    const inputs = weekForm.querySelectorAll<HTMLInputElement>('input[name]');
    inputs.forEach((el) => {
      if (/^(start|end|break|hours|note)-\d$/.test(el.name)) el.value = '';
    });
    leaveRows = new Map();
    otherLabels = new Map();
    subShifts = emptySubShifts();
    // Only ever called once the week's entries are actually gone from the
    // ledger, so dropping the row ids is safe: the next thing typed into a row
    // has nothing left to collide with. (Wiping cells while the entries
    // survived used to strand every row — the save turned back into an `add`
    // and the server answered 409 for the still-logged day.)
    subMeta = Array.from({ length: 7 }, () => []);
    rowMeta = Array.from({ length: 7 }, emptyMeta);
    recomputeWeekTotals();
  }

  // The Ledger's Clear can delete entries the grid is showing. seedGrid
  // deliberately ignores data.entries (see the re-seed $effect), so after a
  // ledger clear refreshes the data we rebuild the grid explicitly: days the
  // clear removed come back blank with their ids dropped, days it left alone
  // keep their cells.
  async function reseedGrid(): Promise<void> {
    if (!gridReady) return;
    await tick();
    await seedGrid();
  }

  // The grid's Clear is destructive: it deletes the visible week's entries from
  // the ledger (audit-logged, like every other deletion) and then wipes the
  // cells. Guarded by a confirm dialog, and disabled when the week is empty.
  let clearWeekOpen = $state(false);
  let clearWeekBtn = $state<HTMLElement | null>(null);
  const weekEnd = $derived(weekRowDates[6]);
  const weekEntryCount = $derived(data.entries.filter((e) => e.date >= weekStart && e.date <= weekEnd).length);

  // Per-row leave selection. Rows present in this map render in leave mode
  // and submit a hidden leave-{i} value (one of LEAVE_KINDS) on form submit.
  let leaveRows = $state<Map<number, LeaveKind>>(new Map());
  function setLeaveRow(i: number, kind: LeaveKind | '') {
    const next = new Map(leaveRows);
    if (kind === '') next.delete(i);
    else next.set(i, kind);
    leaveRows = next;
    // Leaving the catch-all kinds drops the label with them, so switching back
    // doesn't resurrect a name for a day that no longer has one.
    if ((kind === '' || !isOtherKind(kind)) && otherLabels.has(i)) {
      const labels = new Map(otherLabels);
      labels.delete(i);
      otherLabels = labels;
    }
  }

  // Free-text labels for the `other_*` rows. Controlled (unlike the rest of the
  // grid) so the row's badge can re-render as the label is typed; the input
  // still carries a `kindLabel-{i}` name so buildRow reads it the usual way.
  let otherLabels = $state<Map<number, string>>(new Map());
  function setOtherLabel(i: number, value: string) {
    const next = new Map(otherLabels);
    next.set(i, value);
    otherLabels = next;
  }

  // Lucide icon per leave kind (paid/unpaid share the same icon).
  const LEAVE_ICON = {
    pto: Palmtree,
    pto_unpaid: Palmtree,
    sick_paid: Thermometer,
    sick_unpaid: Thermometer,
    holiday_paid: PartyPopper,
    holiday_unpaid: PartyPopper,
    vacation_paid: Plane,
    vacation_unpaid: Plane,
    other_paid: CircleEllipsis,
    other_unpaid: CircleEllipsis,
  } satisfies Record<LeaveKind, typeof Palmtree>;

  // All class strings are spelled out so Tailwind's JIT picks them up. Paid
  // variants use a filled background; unpaid variants use a dashed outline
  // with a lighter wash to call out "no pay".
  const KIND_CLASSES: Record<
    LeaveKind,
    { badge: string; row: string; button: string; activeButton: string }
  > = {
    pto: {
      badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
      row: 'bg-emerald-500/10 hover:bg-emerald-500/20! ring-1 ring-inset ring-emerald-500/30',
      button:
        'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400',
      activeButton: 'bg-emerald-500/25 ring-2 ring-inset ring-emerald-500/60',
    },
    pto_unpaid: {
      badge:
        'bg-emerald-500/10 text-emerald-700 border border-dashed border-emerald-500/60 dark:text-emerald-300',
      row: 'bg-emerald-500/5 hover:bg-emerald-500/15! ring-1 ring-inset ring-emerald-500/25',
      button:
        'border-dashed border-emerald-500/50 bg-emerald-500/5 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400',
      activeButton: 'bg-emerald-500/15 ring-2 ring-inset ring-emerald-500/50',
    },
    sick_paid: {
      badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
      row: 'bg-rose-500/10 hover:bg-rose-500/20! ring-1 ring-inset ring-rose-500/30',
      button: 'border-rose-500/40 bg-rose-500/10 text-rose-700 hover:bg-rose-500/20 dark:text-rose-400',
      activeButton: 'bg-rose-500/25 ring-2 ring-inset ring-rose-500/60',
    },
    sick_unpaid: {
      badge: 'bg-rose-500/10 text-rose-700 border border-dashed border-rose-500/60 dark:text-rose-300',
      row: 'bg-rose-500/5 hover:bg-rose-500/15! ring-1 ring-inset ring-rose-500/25',
      button:
        'border-dashed border-rose-500/50 bg-rose-500/5 text-rose-700 hover:bg-rose-500/15 dark:text-rose-400',
      activeButton: 'bg-rose-500/15 ring-2 ring-inset ring-rose-500/50',
    },
    holiday_paid: {
      badge: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
      row: 'bg-violet-500/10 hover:bg-violet-500/20! ring-1 ring-inset ring-violet-500/30',
      button:
        'border-violet-500/40 bg-violet-500/10 text-violet-700 hover:bg-violet-500/20 dark:text-violet-400',
      activeButton: 'bg-violet-500/25 ring-2 ring-inset ring-violet-500/60',
    },
    holiday_unpaid: {
      badge:
        'bg-violet-500/10 text-violet-700 border border-dashed border-violet-500/60 dark:text-violet-300',
      row: 'bg-violet-500/5 hover:bg-violet-500/15! ring-1 ring-inset ring-violet-500/25',
      button:
        'border-dashed border-violet-500/50 bg-violet-500/5 text-violet-700 hover:bg-violet-500/15 dark:text-violet-400',
      activeButton: 'bg-violet-500/15 ring-2 ring-inset ring-violet-500/50',
    },
    vacation_paid: {
      badge: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
      row: 'bg-sky-500/10 hover:bg-sky-500/20! ring-1 ring-inset ring-sky-500/30',
      button: 'border-sky-500/40 bg-sky-500/10 text-sky-700 hover:bg-sky-500/20 dark:text-sky-400',
      activeButton: 'bg-sky-500/25 ring-2 ring-inset ring-sky-500/60',
    },
    vacation_unpaid: {
      badge: 'bg-sky-500/10 text-sky-700 border border-dashed border-sky-500/60 dark:text-sky-300',
      row: 'bg-sky-500/5 hover:bg-sky-500/15! ring-1 ring-inset ring-sky-500/25',
      button:
        'border-dashed border-sky-500/50 bg-sky-500/5 text-sky-700 hover:bg-sky-500/15 dark:text-sky-400',
      activeButton: 'bg-sky-500/15 ring-2 ring-inset ring-sky-500/50',
    },
    other_paid: {
      badge: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
      row: 'bg-slate-500/10 hover:bg-slate-500/20! ring-1 ring-inset ring-slate-500/30',
      button: 'border-slate-500/40 bg-slate-500/10 text-slate-700 hover:bg-slate-500/20 dark:text-slate-400',
      activeButton: 'bg-slate-500/25 ring-2 ring-inset ring-slate-500/60',
    },
    other_unpaid: {
      badge:
        'bg-slate-500/10 text-slate-700 border border-dashed border-slate-500/60 dark:text-slate-300',
      row: 'bg-slate-500/5 hover:bg-slate-500/15! ring-1 ring-inset ring-slate-500/25',
      button:
        'border-dashed border-slate-500/50 bg-slate-500/5 text-slate-700 hover:bg-slate-500/15 dark:text-slate-400',
      activeButton: 'bg-slate-500/15 ring-2 ring-inset ring-slate-500/50',
    },
  };

  // The grid cell that last received focus — fill-down's source.
  let lastTouched = $state<{ col: string; row: number; shift?: number } | null>(null);
  function onGridFocusIn(e: FocusEvent) {
    const t = e.target;
    if (!(t instanceof HTMLInputElement)) return;
    const m = t.name.match(/^(start|end|break|hours|note)-(\d+)(?:-(\d+))?$/);
    if (m) lastTouched = { col: m[1], row: Number(m[2]), shift: m[3] ? Number(m[3]) : undefined };
  }

  // Per-cell debounce: blurring a cell schedules its row's save, coalescing
  // rapid tab-throughs into one POST per row.
  const rowSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  function scheduleRowSave(i: number): void {
    const key = `m${i}`;
    const t = rowSaveTimers.get(key);
    if (t) clearTimeout(t);
    rowSaveTimers.set(key, setTimeout(() => void saveRow(i), 500));
  }
  function scheduleSubSave(i: number, j: number): void {
    const key = `s${i}.${j}`;
    const t = rowSaveTimers.get(key);
    if (t) clearTimeout(t);
    rowSaveTimers.set(key, setTimeout(() => void saveSubShift(i, j), 500));
  }

  /**
   * Run every debounced row save NOW, and resolve once they've all landed.
   *
   * This is what makes typing safe across navigation. The grid is uncontrolled
   * and `buildRow` reads both the cell values and `weekRowDates[i]` at the
   * moment the save fires — so if the week changed inside the 500ms debounce,
   * `seedGrid` would have already overwritten the cells and the save would
   * apply the NEW week's values under the NEW week's dates, silently dropping
   * what was typed. Every programmatic week change therefore flushes first,
   * while the DOM still holds the week the user actually typed into.
   */
  function flushPendingRowSaves(): Promise<void> {
    const keys = [...rowSaveTimers.keys()];
    if (keys.length === 0) return Promise.resolve();
    const runs: Promise<void>[] = [];
    for (const key of keys) {
      const t = rowSaveTimers.get(key);
      if (t) clearTimeout(t);
      rowSaveTimers.delete(key);
      const main = /^m(\d+)$/.exec(key);
      const sub = /^s(\d+)\.(\d+)$/.exec(key);
      if (main) runs.push(saveRow(Number(main[1])));
      else if (sub) runs.push(saveSubShift(Number(sub[1]), Number(sub[2])));
    }
    return Promise.all(runs).then(() => undefined);
  }

  // ── Grid ↔ Ledger nav coupling ───────────────────────────────────────────
  // With data.linkLogNavs on (the default) the two date navs move together.
  // Both directions re-POINT rather than counting steps, so a calendar jump or
  // a "today" press can never leave them disagreeing.
  //
  // Every week change goes through here so the flush above is unskippable.
  // `to` may be a thunk: a relative step has to be computed AFTER the flush, or
  // two quick arrow clicks both read the pre-move weekStart and collapse into
  // one. Awaiting first means the second click's continuation sees the first's
  // assignment (microtasks run in call order).
  async function goToWeek(to: string | (() => string), { couple = true } = {}): Promise<void> {
    await flushPendingRowSaves();
    const iso = typeof to === 'function' ? to() : to;
    const target = iso < data.epoch ? data.epoch : iso;
    weekAnchor = target;
    // The Ledger re-derives its block from the week we landed on; for a period
    // coarser than a week that usually leaves it where it was.
    if (couple && data.linkLogNavs) entriesAnchor = weekDates(target, data.weekStartsOn)[0];
  }

  // The grid follows to the FIRST week of the Ledger's block — not to its
  // anchor, which for a month/quarter/year sits at the start of some month
  // inside the block rather than at its edge.
  //
  // Bi-week is the one period whose blocks aren't calendar-aligned (a block is
  // "the anchor's week plus the one before"), so stepping the grid through one
  // re-phases it a week at a time. That's inherent to a relative block, not a
  // bug to chase.
  async function goToEntriesAnchor(iso: string): Promise<void> {
    entriesAnchor = iso;
    if (!data.linkLogNavs) return;
    await goToWeek(entriesBucketOf(iso, entriesPeriod).start, { couple: false });
  }
  function onGridFocusOut(e: FocusEvent): void {
    const el = e.target;
    if (!(el instanceof HTMLInputElement)) return;
    const m = el.name.match(/^(?:start|end|hours|break|note)-(\d+)(?:-(\d+))?$/);
    if (!m) return;
    const i = Number(m[1]);
    if (m[2]) scheduleSubSave(i, Number(m[2]) - 1);
    else scheduleRowSave(i);
  }
  // Fill = copy the last touched field to every other visible row (same
  // shift slot for extra-shift cells, adding rows where missing; blanks
  // propagate but never conjure rows). Fallback with nothing touched: the
  // first visible day's time fields copy down the week. A confirmation
  // dialog previews the exact changes before anything is written.
  type SubKey = 'start' | 'end' | 'hours' | 'brk' | 'note';
  const subKey = (col: string): SubKey => (col === 'break' ? 'brk' : col) as SubKey;
  const FIELD_LABELS: Record<string, string> = { start: 'In', end: 'Out', hours: 'Hours', break: 'Break', note: 'Note' };
  type FillChange = { i: number; date: string; field: string; shift?: number; from: string; to: string; addsShift?: boolean };
  let fillPlan = $state<FillChange[] | null>(null);
  let fillSourceLabel = $state('');

  function planFill(): { label: string; changes: FillChange[] } | null {
    const rows = weekRows.map((r) => r.i);
    const dateOf = (i: number) => addDays(weekStart, i);
    if (lastTouched?.shift) {
      const { col, row, shift } = lastTouched;
      const source = subShifts[row]?.[shift - 1];
      if (source && rows.includes(row)) {
        const value = source[subKey(col)];
        const changes: FillChange[] = [];
        for (const r of rows) {
          if (r === row || leaveRows.has(r)) continue;
          const exists = subShifts[r].length >= shift;
          if (!value && !exists) continue;
          const from = exists ? subShifts[r][shift - 1][subKey(col)] : '';
          if (exists && from === value) continue;
          changes.push({ i: r, date: dateOf(r), field: col, shift, from, to: value, addsShift: !exists });
        }
        return { label: `${FIELD_LABELS[col]} from ${weekdayShort(dateOf(row))}, shift ${shift + 1}`, changes };
      }
    }
    if (lastTouched) {
      const { col, row } = lastTouched;
      const src = inputByName(`${col}-${row}`);
      if (src && rows.includes(row)) {
        const changes: FillChange[] = [];
        for (const r of rows) {
          if (r === row) continue;
          const target = inputByName(`${col}-${r}`);
          if (!target || target.value === src.value) continue;
          changes.push({ i: r, date: dateOf(r), field: col, from: target.value, to: src.value });
        }
        return { label: `${FIELD_LABELS[col]} from ${weekdayShort(dateOf(row))}`, changes };
      }
    }
    if (rows.length < 2) return null;
    const changes: FillChange[] = [];
    for (const col of gridCols) {
      if (col === 'note') continue;
      const first = inputByName(`${col}-${rows[0]}`);
      if (!first?.value) continue;
      for (const r of rows.slice(1)) {
        const target = inputByName(`${col}-${r}`);
        if (!target || target.value === first.value) continue;
        changes.push({ i: r, date: dateOf(r), field: col, from: target.value, to: first.value });
      }
    }
    return { label: `${weekdayShort(dateOf(rows[0]))} (first day)`, changes };
  }

  function openFill() {
    const plan = planFill();
    fillSourceLabel = plan?.label ?? '';
    fillPlan = plan?.changes ?? [];
  }

  function applyFill() {
    const subShiftFill = lastTouched?.shift !== undefined;
    // Main-row offsets the fill wrote, so their auto-save can be scheduled (the
    // grid is uncontrolled — without this, filled cells wouldn't persist until a
    // manual blur). Sub-shift changes are handled by removeSubShift/blur, not here.
    const touchedRows = new Set<number>();
    for (const ch of fillPlan ?? []) {
      if (ch.shift) {
        while (subShifts[ch.i].length < ch.shift) {
          subShifts[ch.i].push({ start: '', end: '', hours: '', brk: '', note: '' });
        }
        subShifts[ch.i][ch.shift - 1][subKey(ch.field)] = ch.to;
      } else {
        setCell(ch.field, ch.i, ch.to);
        touchedRows.add(ch.i);
      }
    }
    // When a sub-shift fill blanks a section out entirely, retract the
    // now-empty shift rows — the source row included, once it too is fully
    // blank (trailing only, so surviving shifts keep their slots).
    if (subShiftFill) {
      const isEmpty = (sh: SubShift) => !sh.start && !sh.end && !sh.hours && !sh.brk && !sh.note;
      for (const list of subShifts) {
        while (list.length > 0 && isEmpty(list[list.length - 1])) list.pop();
      }
    }
    recomputeWeekTotals();
    for (const i of touchedRows) scheduleRowSave(i);
    fillPlan = null;
  }

  // Enter behaves like Tab inside the weekly grid: blurs the current cell
  // (which normalizes clock values) and moves to the next input instead of
  // submitting the form. Mirrors the Add-an-entry implicit behavior.
  function onGridKeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter') return;
    const t = e.target;
    if (!(t instanceof HTMLInputElement)) return;
    if (!/^(start|end|break|hours|note)-\d(?:-\d)?$/.test(t.name)) return;
    e.preventDefault();
    const inputs = Array.from(weekForm?.querySelectorAll<HTMLInputElement>('input[name]') ?? []).filter((el) =>
      /^(start|end|break|hours|note)-\d(?:-\d)?$/.test(el.name),
    );
    const i = inputs.indexOf(t);
    if (i >= 0 && i + 1 < inputs.length) inputs[i + 1].focus();
    else t.blur();
  }

  // Paste a block copied from Excel/Sheets (TSV) anchored at the focused cell.
  function onGridPaste(e: ClipboardEvent) {
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!text.includes('\t') && !text.includes('\n')) return; // single value → default paste
    const target = e.target;
    if (!(target instanceof HTMLInputElement)) return;
    const match = target.name.match(/^(start|end|break|hours|note)-(\d)$/);
    if (!match) return;
    const startCol = gridCols.indexOf(match[1]);
    const startRow = Number(match[2]);
    if (startCol < 0) return;

    e.preventDefault();
    const matrix = text
      .replace(/\r\n/g, '\n')
      .replace(/\n+$/, '')
      .split('\n')
      .map((line) => line.split('\t'));
    // Track which main rows the paste wrote so each gets an auto-save scheduled;
    // the grid is uncontrolled, so without this pasted cells wouldn't persist
    // until a manual blur. Paste anchors and writes main rows only (no sub-shifts).
    const touchedRows = new Set<number>();
    matrix.forEach((cells, r) => {
      const row = startRow + r;
      if (row > 6) return;
      cells.forEach((value, c) => {
        const col = gridCols[startCol + c];
        if (col) {
          setCell(col, row, value);
          touchedRows.add(row);
        }
      });
    });
    recomputeWeekTotals();
    for (const i of touchedRows) scheduleRowSave(i);
  }
</script>

<svelte:window onkeydown={onWindowKeydown} />

<div class="flex flex-col gap-8">
  <div class="max-md:text-center">
    <h1 class="text-2xl font-semibold tracking-tight">Log time</h1>
    <p class="mt-1 text-sm text-muted-foreground">
      Record hours per day. Multiple entries per day are fine — they add up.
    </p>
  </div>

  <!-- weekly grid -->
  {#if gridReady}
  <Card.Root>
    <Card.Header
      class="relative flex flex-col items-stretch gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-2"
    >
      <div class="max-md:text-center">
        <Card.Title>Log a week</Card.Title>
        <Card.Description>Rows save as you fill them.</Card.Description>
      </div>
      <!-- Mobile: week nav on its own full-width row, then month/year/This week
           sharing a line. md:order-* restores the desktop sequence
           (month, year, nav, This week) once the md:contents wrapper dissolves.
           md:ml-auto keeps this block hard right whether it shares the header's
           line with the title or wraps below it: an auto margin eats the free
           space either way, where justify-between would drop a solo line back
           to the left. The title stays left in both cases. -->
      <div class="flex flex-col gap-2 md:ml-auto md:flex-row md:flex-wrap md:items-center">
        <div class="flex items-center gap-2 md:order-4">
          <!-- First in the group, so from md the calendar sits left of the
               previous-week arrow with the rest of the date controls. On phones
               it's absolute instead, parked in the header's top-right beside the
               (centred) title, which hands its width back to the label and
               arrows that otherwise fill the row exactly — so this DOM position
               is desktop-only in effect. -->
          <div class="max-md:absolute max-md:top-0 max-md:right-4 md:contents">
            <DateJump
              value={weekStart}
              min={data.epoch}
              label="Jump to week"
              onpick={(iso) => void goToWeek(iso)}
            />
          </div>
          <Tooltip.Root>
            <Tooltip.Trigger>
              {#snippet child({ props })}
                <Button
                  {...props}
                  variant="outline"
                  size="icon-lg"
                  class={weekAtEpoch ? 'opacity-50' : ''}
                  aria-label="Previous week"
                  aria-disabled={weekAtEpoch}
                  onclick={() => {
                    if (!weekAtEpoch) void goToWeek(() => addDays(weekStart, -7));
                  }}
                >
                  <ChevronLeft class="size-4" />
                </Button>
              {/snippet}
            </Tooltip.Trigger>
            <Tooltip.Content>
              {weekAtEpoch ? `Tracking starts ${data.epoch} — your epoch in Settings` : 'Previous week'}
            </Tooltip.Content>
          </Tooltip.Root>
          <!-- The badge sits above the range rather than beside it: inline it
               pushed the row ~68px wider on exactly the future weeks whose
               labels are already the longest, and the stack keeps the date
               itself on one predictable line. -->
          <span
            class="flex min-w-44 flex-1 flex-col items-center justify-center font-mono text-sm font-medium uppercase tabular-nums md:flex-none"
          >
            {#if weekIsFuture}
              <span
                class="rounded bg-muted px-1.5 text-[10px] font-medium uppercase leading-4 tracking-wider text-muted-foreground"
              >
                Upcoming
              </span>
            {/if}
            <!-- text-balance so a label too wide for a phone splits either side
                 of the dash instead of orphaning the trailing year. -->
            <span class="text-balance leading-5">{formatWeekRange(weekStart, true)}</span>
          </span>
          <Tooltip.Root>
            <Tooltip.Trigger>
              {#snippet child({ props })}
                <Button
                  {...props}
                  variant="outline"
                  size="icon-lg"
                  aria-label="Next week"
                  onclick={() => void goToWeek(() => addDays(weekStart, 7))}
                >
                  <ChevronRight class="size-4" />
                </Button>
              {/snippet}
            </Tooltip.Trigger>
            <Tooltip.Content>Next week</Tooltip.Content>
          </Tooltip.Root>
        </div>
        <div class="flex items-center gap-2 md:contents">
          <Tooltip.Root>
            <Tooltip.Trigger>
              {#snippet child({ props })}
                <!-- aria-disabled, not disabled: a disabled button drops pointer
                     events and the explanatory tooltip could never show -->
                <Button
                  {...props}
                  variant="outline"
                  size="lg"
                  class="md:order-1 {weekIsCurrent ? 'opacity-50' : ''}"
                  aria-disabled={weekIsCurrent}
                  onclick={() => {
                    if (!weekIsCurrent) void goToWeek(todayISO());
                  }}
                >
                  <CalendarRange class="size-4" /> This week
                </Button>
              {/snippet}
            </Tooltip.Trigger>
            <Tooltip.Content>{weekIsCurrent ? 'Already on this week' : 'Jump back to the current week'}</Tooltip.Content>
          </Tooltip.Root>
          <select
            aria-label="Month"
            value={String(anchorMonth)}
            onchange={(e) => jumpTo(anchorYear, Number(e.currentTarget.value))}
            class="h-9 flex-1 rounded-md border border-input bg-transparent px-2 font-mono text-sm uppercase focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:order-2 md:flex-none"
          >
            {#each MONTHS as label, idx (label)}
              <option value={String(idx + 1)} disabled={anchorYear === epochYear && idx + 1 < epochMonth}>
                {label}
              </option>
            {/each}
          </select>
          <select
            aria-label="Year"
            value={String(anchorYear)}
            onchange={(e) => jumpTo(Number(e.currentTarget.value), anchorMonth)}
            class="h-9 flex-1 rounded-md border border-input bg-transparent px-2 font-mono text-sm tabular-nums focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:order-3 md:flex-none"
          >
            {#each yearOptions as y (y)}
              <option value={String(y)}>{y}</option>
            {/each}
          </select>

        </div>
      </div>
    </Card.Header>
    <Card.Content class="flex flex-col gap-4">
      <!-- Rule where the Hours/Clock toggle used to sit, spacing the controls
           off the column labels below. -->
      <Separator />
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <!-- Each cell auto-saves on blur (onGridFocusOut → saveRow/saveSubShift);
           the form no longer submits as a unit, so it carries no action. -->
      <form
        bind:this={weekForm}
        onpaste={onGridPaste}
        onfocusin={onGridFocusIn}
        onfocusout={onGridFocusOut}
        oninput={recomputeWeekTotals}
        onkeydown={onGridKeydown}
        class="flex flex-col gap-3"
      >
        <input type="hidden" name="weekStart" value={weekStart} />
        <input type="hidden" name="mode" value={weekMode} />
        <div
          class="hidden items-center gap-3 px-2 text-xs font-medium uppercase tracking-wider text-muted-foreground lg:flex"
        >
          <span class="w-24 shrink-0 text-sky-600 dark:text-sky-400">Day</span>
          {#if weekMode === 'clock'}
            <span class="w-28 shrink-0">In</span>
            <span class="w-28 shrink-0">Out</span>
          {:else}
            <span class="w-20 shrink-0">Hours</span>
          {/if}
          <span class="w-20 shrink-0">Break</span>
          <span class="w-28 shrink-0 text-sky-600 dark:text-sky-400">Worked</span>
          <span class="flex-1">Note</span>
          <span class="w-40 shrink-0">Type</span>
        </div>
        <!-- The entry-type picker is rendered twice per row from one snippet: in
             the mobile header bar (lg:hidden) and, at lg, as the row's LAST flex
             item (max-lg:hidden) so keyboard tab order ends each row on Type
             instead of jumping to the next row's picker. Both drive the same
             leaveRows[i] state, so they stay in lockstep. -->
        {#snippet typeSelect(i: number, date: string, leaveKind: LeaveKind | null, triggerClass: string)}
          {@const isLeave = leaveKind !== null}
          <Select.Root
            type="single"
            value={leaveKind ?? 'work'}
            onValueChange={(v) => {
              setLeaveRow(i, v === 'work' ? '' : (v as LeaveKind));
              scheduleRowSave(i);
            }}
          >
            <Select.Trigger
              aria-label="Entry type for {weekdayShort(date)}"
              class="h-8 {triggerClass} {isLeave ? KIND_CLASSES[leaveKind].button : ''}"
            >
              {#if isLeave}
                {@const Icon = LEAVE_ICON[leaveKind]}
                {@const meta = LEAVE_META[leaveKind]}
                <span class="inline-flex min-w-0 items-center gap-1.5">
                  <Icon class="size-3.5 shrink-0" />
                  <span class="min-w-0 truncate text-xs">{meta.short}{meta.paid ? '' : ' (unpaid)'}</span>
                </span>
              {:else}
                <span class="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
                  <Briefcase class="size-3.5 shrink-0" />
                  <span class="min-w-0 truncate text-xs">Work</span>
                </span>
              {/if}
            </Select.Trigger>
            <Select.Content>
              <Select.Item value="work">
                <span
                  class="inline-flex items-center gap-2 rounded-md bg-zinc-500/15 px-1 py-0.5 text-zinc-700 dark:text-zinc-300"
                >
                  <Briefcase class="size-3.5" />
                  Work
                </span>
              </Select.Item>
              {#each LEAVE_KINDS as k (k)}
                {@const ItemIcon = LEAVE_ICON[k]}
                <Select.Item value={k}>
                  <span class="inline-flex items-center gap-2 rounded-md px-1 py-0.5 {KIND_CLASSES[k].badge}">
                    <ItemIcon class="size-3.5" />
                    {LEAVE_META[k].label}
                  </span>
                </Select.Item>
              {/each}
            </Select.Content>
          </Select.Root>
        {/snippet}
        <div class="grid gap-3 md:grid-cols-2 lg:contents">
          {#each weekRows as { date, i }, idx (date)}
            {@const isFuture = date > todayISO()}
            {@const rowWorked = weekTotals[i]}
            {@const leaveKind = leaveRows.get(i) ?? null}
            {@const isLeave = leaveKind !== null}
            {@const rowUnpaid = isLeave ? !LEAVE_META[leaveKind].paid : false}
            {@const weekendHasData = isWeekend(date) && (isLeave || rowWorked !== null || date in dayTotals)}
            <div
              class="flex flex-col rounded-md max-lg:overflow-hidden max-lg:rounded-lg lg:flex-row lg:flex-wrap lg:items-start lg:gap-3 lg:px-2 lg:py-1 {isLeave
                ? KIND_CLASSES[leaveKind].row + (rowUnpaid ? ' unpaid-hatch' : '')
                : isWeekend(date)
                  ? weekendHasData
                    ? 'bg-amber-500/5 ring-1 ring-inset ring-amber-500/20'
                    : 'opacity-50 transition-opacity focus-within:opacity-100 hover:opacity-100 max-lg:ring-1 max-lg:ring-inset max-lg:ring-border/50 lg:bg-muted/30'
                  : idx % 2 === 1
                    ? 'max-lg:ring-1 max-lg:ring-inset max-lg:ring-border lg:bg-muted/70'
                    : 'max-lg:ring-1 max-lg:ring-inset max-lg:ring-border'}"
            >
              <!-- card header below lg: day + entry-type select; dissolves into the flat row at lg -->
              <div class="flex items-center justify-between gap-2 border-b border-border/40 bg-muted/40 px-2.5 py-1.5 lg:contents">
                <div
                  class="flex h-8 items-center font-mono text-sm uppercase tabular-nums lg:w-24 lg:shrink-0 lg:rounded-md lg:bg-sky-500/10 lg:px-2"
                  title={isFuture ? 'Future date' : undefined}
                >
                  <span class="font-medium">{weekdayShort(date)}</span>
                  <span class="ml-1 text-muted-foreground">{formatDay(date).replace(/^\w+,\s/, '')}</span>
                </div>
                {@render typeSelect(i, date, leaveKind, 'w-44 lg:hidden')}
              </div>
              <!-- card body below lg -->
              <div class="flex flex-col gap-2 p-2.5 lg:contents">
                {#if isLeave}
                  {@const meta = LEAVE_META[leaveKind]}
                  {@const isOther = isOtherKind(leaveKind)}
                  <input type="hidden" name="leave-{i}" value={leaveKind} />
                  <div
                    class="flex min-h-8 items-center justify-center rounded-md px-2 font-mono text-xs font-medium uppercase tracking-wider lg:h-8 lg:w-40 lg:shrink-0 {KIND_CLASSES[leaveKind].badge}"
                  >
                    <span class="min-w-0 truncate">{leaveBadgeOf(leaveKind, otherLabels.get(i))}</span>
                    <span class="shrink-0">&nbsp;· {meta.paid ? '8.00h paid' : 'unpaid'}</span>
                  </div>
                  {#if isOther}
                    <!-- On the catch-all kinds the row's one text field names the
                         day rather than annotating it: it drives the badge. -->
                    <Input
                      type="text"
                      name="kindLabel-{i}"
                      maxlength={KIND_LABEL_MAX}
                      bind:value={
                        () => otherLabels.get(i) ?? '', (v) => setOtherLabel(i, v)
                      }
                      placeholder="What was it? (e.g. Jury duty)"
                      aria-label="Label for {weekdayShort(date)}"
                      class="lg:flex-1"
                    />
                  {:else}
                    <Input
                      type="text"
                      name="note-{i}"
                      placeholder="Reason (optional)"
                      aria-label="Leave note for {weekdayShort(date)}"
                      class="lg:flex-1"
                    />
                  {/if}
                {:else}
                  {#if subShifts[i].length > 0}
                    <span
                      class="w-fit rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden"
                    >
                      Shift 1
                    </span>
                  {/if}
                  <div class="grid grid-cols-6 gap-2 lg:contents">
                    {#if weekMode === 'clock'}
                      <div class="col-span-3 flex flex-col gap-1 lg:w-28 lg:shrink-0">
                        <span class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden">In</span>
                        <Input
                          type="text"
                          name="start-{i}"
                          inputmode="numeric"
                          autocomplete="off"
                          placeholder={startPlaceholder}
                          onblur={normalizeTime}
                          aria-label="Clock in for {weekdayShort(date)}"
                          aria-invalid={rowMeta[i].save === 'error' ? 'true' : undefined}
                          class="font-mono tabular-nums"
                        />
                      </div>
                      <div class="col-span-3 flex flex-col gap-1 lg:w-28 lg:shrink-0">
                        <span class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden">Out</span>
                        <Input
                          type="text"
                          name="end-{i}"
                          inputmode="numeric"
                          autocomplete="off"
                          placeholder={endPlaceholder}
                          onblur={normalizeTime}
                          aria-label="Clock out for {weekdayShort(date)}"
                          aria-invalid={rowMeta[i].save === 'error' ? 'true' : undefined}
                          class="font-mono tabular-nums"
                        />
                      </div>
                    {:else}
                      <div class="col-span-2 flex flex-col gap-1 lg:w-20 lg:shrink-0">
                        <span class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden">Hours</span>
                        <Input
                          type="number"
                          name="hours-{i}"
                          step="0.25"
                          min="0.25"
                          max="24"
                          placeholder={isWeekend(date) ? '—' : '0'}
                          aria-label="Hours for {weekdayShort(date)}"
                          aria-invalid={rowMeta[i].save === 'error' ? 'true' : undefined}
                          class="font-mono tabular-nums"
                        />
                      </div>
                    {/if}
                    <div class="{weekMode === 'clock' ? 'col-span-3' : 'col-span-2'} flex flex-col gap-1 lg:w-20 lg:shrink-0">
                      <span class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden">Break</span>
                      <Input
                        type="number"
                        name="break-{i}"
                        step="0.25"
                        min="0"
                        max="24"
                        placeholder="0.0h"
                        aria-label="Break for {weekdayShort(date)}"
                        aria-invalid={rowMeta[i].save === 'error' ? 'true' : undefined}
                        class="font-mono tabular-nums"
                      />
                    </div>
                    <div class="{weekMode === 'clock' ? 'col-span-3' : 'col-span-2'} flex flex-col gap-1 lg:w-28 lg:shrink-0">
                      <span class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden">Worked</span>
                      <div class="flex items-center gap-1">
                        <output
                          aria-label="Worked hours for {weekdayShort(date)}"
                          class="flex h-8 min-w-0 flex-1 items-center rounded-lg bg-sky-500/10 px-2.5 font-mono text-sm tabular-nums text-sky-700 dark:text-sky-300"
                        >
                          {rowWorked === null ? '—' : hrs(rowWorked)}
                        </output>
                        <Tooltip.Root>
                          <Tooltip.Trigger
                            type="button"
                            class={SHIFT_BTN}
                            aria-label="Add a shift for {weekdayShort(date)}"
                            onclick={() => addSubShift(i)}
                          >
                            <Plus class="size-4" />
                          </Tooltip.Trigger>
                          <Tooltip.Content>Add a shift</Tooltip.Content>
                        </Tooltip.Root>
                      </div>
                    </div>
                    <div class="col-span-6 flex flex-col gap-1 lg:flex-1">
                      <span class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden">Note</span>
                      <Input
                        type="text"
                        name="note-{i}"
                        placeholder="Note (optional)"
                        aria-label="Note for {weekdayShort(date)}"
                      />
                    </div>
                  </div>
                {/if}
              </div>
              <!-- Desktop-only Type picker: last flex item on the row, so tab lands here after Note. -->
              {@render typeSelect(i, date, leaveKind, 'max-lg:hidden lg:w-40 lg:shrink-0 lg:self-center')}
              {#if !isLeave}
                {#each subShifts[i] as shift, j (j)}
                  {@const shiftWorked = subShiftWorked(shift)}
                  <div class="flex flex-col gap-2 px-2.5 pb-2.5 max-lg:mt-1 max-lg:border-t max-lg:border-border/40 max-lg:pt-2.5 lg:order-last lg:basis-full lg:flex-row lg:items-start lg:gap-3 lg:p-0 lg:pb-1">
                    <div class="flex items-center lg:hidden">
                      <span
                        class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground"
                      >
                        Shift {j + 2}
                      </span>
                    </div>
                    <div class="grid grid-cols-6 gap-2 lg:contents">
                      <div class="hidden lg:block lg:w-24 lg:shrink-0"></div>
                      {#if weekMode === 'clock'}
                        <div class="col-span-3 flex flex-col gap-1 lg:w-28 lg:shrink-0">
                          <span class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden">In</span>
                          <Input
                            type="text"
                            name="start-{i}-{j + 1}"
                            inputmode="numeric"
                            autocomplete="off"
                            placeholder={startPlaceholder}
                            bind:value={shift.start}
                            onblur={() => {
                              const parsed = parseTimeInput(shift.start);
                              if (parsed) shift.start = formatTime(parsed, data.timeFormat);
                            }}
                            aria-label="Clock in for {weekdayShort(date)} shift {j + 2}"
                            class="font-mono tabular-nums"
                          />
                        </div>
                        <div class="col-span-3 flex flex-col gap-1 lg:w-28 lg:shrink-0">
                          <span class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden">Out</span>
                          <Input
                            type="text"
                            name="end-{i}-{j + 1}"
                            inputmode="numeric"
                            autocomplete="off"
                            placeholder={endPlaceholder}
                            bind:value={shift.end}
                            onblur={() => {
                              const parsed = parseTimeInput(shift.end);
                              if (parsed) shift.end = formatTime(parsed, data.timeFormat);
                            }}
                            aria-label="Clock out for {weekdayShort(date)} shift {j + 2}"
                            class="font-mono tabular-nums"
                          />
                        </div>
                      {:else}
                        <div class="col-span-2 flex flex-col gap-1 lg:w-20 lg:shrink-0">
                          <span class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden">Hours</span>
                          <Input
                            type="number"
                            name="hours-{i}-{j + 1}"
                            step="0.25"
                            min="0.25"
                            max="24"
                            placeholder="0"
                            bind:value={shift.hours}
                            aria-label="Hours for {weekdayShort(date)} shift {j + 2}"
                            class="font-mono tabular-nums"
                          />
                        </div>
                      {/if}
                      <div class="{weekMode === 'clock' ? 'col-span-3' : 'col-span-2'} flex flex-col gap-1 lg:w-20 lg:shrink-0">
                        <span class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden">Break</span>
                        <Input
                          type="number"
                          name="break-{i}-{j + 1}"
                          step="0.25"
                          min="0"
                          max="24"
                          placeholder="0.0h"
                          bind:value={shift.brk}
                          aria-label="Break for {weekdayShort(date)} shift {j + 2}"
                          class="font-mono tabular-nums"
                        />
                      </div>
                      <div class="{weekMode === 'clock' ? 'col-span-3' : 'col-span-2'} flex flex-col gap-1 lg:w-28 lg:shrink-0">
                        <span class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden">Worked</span>
                        <div class="flex items-center gap-1">
                          <output
                            aria-label="Worked hours for {weekdayShort(date)} shift {j + 2}"
                            class="flex h-8 min-w-0 flex-1 items-center rounded-lg bg-sky-500/10 px-2.5 font-mono text-sm tabular-nums text-sky-700 dark:text-sky-300"
                          >
                            {shiftWorked === null ? '—' : hrs(shiftWorked)}
                          </output>
                          <Tooltip.Root>
                            <Tooltip.Trigger
                              type="button"
                              class={SHIFT_BTN}
                              aria-label="Remove shift {j + 2} for {weekdayShort(date)}"
                              onclick={() => removeSubShift(i, j)}
                            >
                              <Minus class="size-4" />
                            </Tooltip.Trigger>
                            <Tooltip.Content>Remove this shift</Tooltip.Content>
                          </Tooltip.Root>
                        </div>
                      </div>
                      <div class="col-span-6 flex flex-col gap-1 lg:flex-1">
                        <span class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:hidden">Note</span>
                        <Input
                          type="text"
                          name="note-{i}-{j + 1}"
                          placeholder="Note (optional)"
                          bind:value={shift.note}
                          aria-label="Note for {weekdayShort(date)} shift {j + 2}"
                        />
                      </div>
                    </div>
                  </div>
                {/each}
              {/if}
            </div>
          {/each}
        </div>
        <div
          class="mt-1 flex flex-wrap items-center justify-end gap-x-4 gap-y-1 border-t border-border/40 px-2 pt-2 font-mono text-sm tabular-nums"
        >
          <span class="mr-auto text-xs font-medium uppercase tracking-wider text-muted-foreground">Week total</span>
          <span>
            <span class="text-xs uppercase tracking-wider text-muted-foreground">Break</span>
            {hrs(weekSummary.breakHrs)}
          </span>
          <span class="font-medium">
            <span class="text-xs uppercase tracking-wider text-muted-foreground">Worked</span>
            {hrs(weekSummary.worked)}
          </span>
        </div>
        <div class="mt-1 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="destructive"
            onclick={() => (clearWeekOpen = true)}
            disabled={weekEntryCount === 0}
            class="w-24"
          >
            <X class="size-4" /> Clear
          </Button>
          <!-- The tip carries the right-push at lg (where it's visible); below
               lg it's hidden, so Fill takes over the ml-auto. -->
          <span class="hidden text-xs text-muted-foreground lg:ml-auto lg:inline">
            Tip: paste a spreadsheet block into an {pasteAnchorLabel} cell — it fills right and down.
          </span>
          <Tooltip.Root>
            <Tooltip.Trigger>
              {#snippet child({ props })}
                <Button {...props} type="button" variant="outline" onclick={openFill} class="ml-auto lg:ml-0">
                  <ArrowUpDown class="size-4" /> Fill
                </Button>
              {/snippet}
            </Tooltip.Trigger>
            <Tooltip.Content side="bottom">Copy the last touched field to the whole week</Tooltip.Content>
          </Tooltip.Root>
        </div>
      </form>
    </Card.Content>
  </Card.Root>
  {:else}
    <!-- placeholder holds the title and roughly the desktop grid height so the
         ledger below doesn't jump when the grid lands a frame later -->
    <Card.Root>
      <Card.Header class="max-md:text-center">
        <Card.Title>Log a week</Card.Title>
        <Card.Description>Rows save as you fill them.</Card.Description>
      </Card.Header>
      <Card.Content><div class="h-96 md:h-[26rem]"></div></Card.Content>
    </Card.Root>
  {/if}

  <!-- entries -->
  {#if entriesExpanded}
    <!-- h is explicit: Chrome won't stretch an abs-positioned <button> from top/bottom constraints -->
    <button
      type="button"
      class="fixed inset-x-0 top-0 z-40 h-dvh cursor-default bg-black/70"
      onclick={() => (entriesExpanded = false)}
      aria-label="Collapse ledger"
      tabindex={-1}
    ></button>
  {/if}
  <!-- Rendered twice: in the header cluster from md, and on the phone sort row
       below, where there's slack the header's four buttons didn't have. -->
  {#snippet expandLedger(cls: string)}
    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet child({ props })}
          <Button
            {...props}
            variant="outline"
            size="sm"
            type="button"
            class={cls}
            aria-label={entriesExpanded ? 'Collapse ledger' : 'Expand ledger'}
            onclick={() => (entriesExpanded = !entriesExpanded)}
          >
            {#if entriesExpanded}
              <Minimize2 class="size-4" />
            {:else}
              <Maximize2 class="size-4" />
            {/if}
          </Button>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content>{entriesExpanded ? 'Exit fullscreen' : 'Fullscreen ledger'}</Tooltip.Content>
    </Tooltip.Root>
  {/snippet}

  <!-- relative: the phone-parked calendar below is absolute against this card. -->
  <Card.Root
    class={entriesExpanded
      ? 'fixed inset-0 z-50 overflow-hidden max-md:rounded-none max-md:ring-0 md:inset-6 2xl:inset-x-[calc((100vw-84rem)/2)]'
      : 'relative'}
  >
    <Card.Header class="relative flex flex-row flex-wrap items-center justify-between gap-2">
      <div>
        <Card.Title>Ledger</Card.Title>
        <Card.Description>
          {pagedEntries.length} in this {entriesPeriod === 'biweek' ? 'bi-week' : entriesPeriod} · {data.entries.length} total
        </Card.Description>
      </div>
      <!-- max-md:flex-wrap: four buttons plus shrink-0 overran the card edge on a
           phone, clipping the fullscreen toggle. -->
      <div class="flex shrink-0 items-center gap-2 max-md:flex-wrap">
        <Button variant="outline" size="sm" onclick={exportCsv} disabled={data.entries.length === 0}>
          <Download class="size-4" /> Export CSV
        </Button>
        <form
          method="POST"
          action="?/importCsv"
          enctype="multipart/form-data"
          use:enhance={importEnhance()}
        >
          <input
            bind:this={csvInput}
            type="file"
            name="file"
            accept=".csv,text/csv"
            class="hidden"
            onchange={(e) => e.currentTarget.form?.requestSubmit()}
          />
          <Button variant="outline" size="sm" type="button" onclick={() => csvInput?.click()}>
            <Upload class="size-4" /> Import CSV
          </Button>
        </form>
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <Button
                {...props}
                variant="outline"
                size="sm"
                class="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                disabled={data.entries.length === 0}
                onclick={() => (clearOpen = true)}
              >
                <Eraser class="size-4" /> Clear
              </Button>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content>Delete this period's entries, or the whole ledger</Tooltip.Content>
        </Tooltip.Root>
        {@render expandLedger('max-md:hidden')}
      </div>
    </Card.Header>
    <Card.Content class={entriesExpanded ? 'flex min-h-0 flex-1 flex-col' : ''}>
      <!-- pagination controls: always a single dedicated row above the table -->
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <select
          aria-label="Pagination period"
          value={entriesPeriod}
          onchange={(e) => {
            entriesPeriod = e.currentTarget.value as Period;
          }}
          class="h-9 shrink-0 basis-full rounded-md border border-input bg-transparent px-2 text-sm focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:basis-auto"
        >
          {#each Object.entries(PERIOD_LABELS) as [v, label] (v)}
            <option value={v}>{label}</option>
          {/each}
        </select>
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <!-- aria-disabled, not disabled: a disabled button drops pointer
                   events and the explanatory tooltip could never show -->
              <Button
                {...props}
                variant="outline"
                size="lg"
                class="shrink-0 {entriesAtCurrent ? 'opacity-50' : ''}"
                aria-disabled={entriesAtCurrent}
                onclick={() => {
                  if (!entriesAtCurrent) void goToEntriesAnchor(todayISO());
                }}
              >
                <CalendarCheck class="size-4" /> This {PERIOD_NOUNS[entriesPeriod]}
              </Button>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content>
            {entriesAtCurrent ? `Already on this ${PERIOD_NOUNS[entriesPeriod]}` : 'Jump back to the current period'}
          </Tooltip.Content>
        </Tooltip.Root>
        <!-- Ahead of the previous-period arrow, so from md the calendar sits
             with the rest of the date controls. On phones it's absolute instead,
             parked in the card header's top-right beside the Ledger title, which
             hands its width back to the period label and arrows — so this DOM
             position is desktop-only in effect. -->
        <div class="max-md:absolute max-md:top-4 max-md:right-4 md:contents">
          <DateJump
            value={entriesAnchor}
            min={data.epoch}
            label="Jump to date"
            onpick={(iso) => void goToEntriesAnchor(iso < data.epoch ? data.epoch : iso)}
          />
        </div>
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <!-- aria-disabled, not disabled: a disabled button drops pointer
                   events and the explanatory tooltip could never show -->
              <Button
                {...props}
                variant="outline"
                size="icon-lg"
                class="shrink-0 {entriesAtEpoch ? 'opacity-50' : ''}"
                aria-label="Previous period"
                aria-disabled={entriesAtEpoch}
                onclick={() => {
                  if (!entriesAtEpoch) shiftEntriesPage(-1);
                }}
              >
                <ChevronLeft class="size-4" />
              </Button>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content>
            {entriesAtEpoch ? `Tracking starts ${data.epoch} — your epoch in Settings` : 'Previous period'}
          </Tooltip.Content>
        </Tooltip.Root>
        <!-- Badge above the label, as in the weekly grid: inline it widened the
             row on exactly the future periods whose labels are longest, and on a
             phone it wrapped underneath, which read as a different component. -->
        <span
          class="flex flex-1 flex-col items-center justify-center font-mono text-sm font-medium uppercase tabular-nums"
        >
          {#if entriesBucketIsFuture}
            <span
              class="rounded bg-muted px-1.5 font-mono text-[10px] font-medium leading-4 tracking-wider text-muted-foreground"
            >
              Upcoming
            </span>
          {/if}
          <span class="text-balance leading-5">{entriesBucket.label}</span>
        </span>
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet child({ props })}
              <Button
                {...props}
                variant="outline"
                size="icon-lg"
                class="shrink-0"
                aria-label="Next period"
                onclick={() => shiftEntriesPage(1)}
              >
                <ChevronRight class="size-4" />
              </Button>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content>Next period</Tooltip.Content>
        </Tooltip.Root>
      </div>
      {#if actionData?.imported}
        <p class="mb-3 text-sm text-success">
          Imported {actionData.imported} {actionData.imported === 1 ? 'entry' : 'entries'}{actionData.skipped
            ? ` · skipped ${actionData.skipped}`
            : ''}.
        </p>
      {:else if actionData && 'importError' in actionData && actionData.importError}
        <p class="mb-3 text-sm text-destructive">{actionData.importError}</p>
      {/if}
      {#if data.entries.length === 0}
        <p class="py-8 text-center text-sm text-muted-foreground">No entries yet. Add your first above.</p>
      {:else if pagedEntries.length === 0}
        <p class="py-8 text-center text-sm text-muted-foreground">No entries in this {entriesPeriod}.</p>
      {:else}
        {#if showEntriesTable}
        <div
          class="hidden overflow-y-auto rounded-md border border-input md:block {entriesExpanded
            ? 'min-h-0 flex-1'
            : entriesCapped
              ? 'max-h-[calc(14*2.75rem+2.5rem)]'
              : ''}"
        >
        <Table.Root class="table-fixed">
          <Table.Header class="sticky top-0 z-10 bg-background">
            <Table.Row>
              <!-- expand/collapse gutter for multi-shift days -->
              <Table.Head class="w-7 p-0"></Table.Head>
              <Table.Head class="w-28 p-0">
                <button
                  type="button"
                  onclick={() => (ledgerAsc = !ledgerAsc)}
                  title={ledgerAsc ? 'Sorted earliest first — click for latest first' : 'Sorted latest first — click for earliest first'}
                  class="flex h-full w-full items-center gap-1 px-2 py-2 text-left font-medium transition-colors outline-none hover:text-foreground focus-visible:text-foreground"
                >
                  Date
                  {#if ledgerAsc}
                    <ChevronUp class="size-3.5 text-muted-foreground" />
                  {:else}
                    <ChevronDown class="size-3.5 text-muted-foreground" />
                  {/if}
                </button>
              </Table.Head>
              <Table.Head class="w-24 font-mono">In</Table.Head>
              <Table.Head class="w-20 font-mono">Out</Table.Head>
              <Table.Head class="w-16 font-mono">Break</Table.Head>
              <Table.Head class="w-24 text-right font-mono">Worked</Table.Head>
              <Table.Head class="w-14 text-center">OT</Table.Head>
              <Table.Head class="w-36 text-center">Leave</Table.Head>
              <Table.Head class="w-32 pr-4 text-center">Actions</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each visibleRows as row, idx (row.kind === 'entry' ? row.entry.id : `${row.kind}-${row.date}`)}
              {#if row.kind === 'blank'}
                <Table.Row
                  class={`text-muted-foreground/60 ${isWeekend(row.date) ? 'bg-amber-500/10' : row.dayIdx % 2 === 1 ? 'bg-muted/70' : ''}`}
                >
                  <Table.Cell class="p-0"></Table.Cell>
                  <Table.Cell class="font-mono text-sm uppercase tabular-nums">
                    <span>{weekdayShort(row.date)}</span>
                    <span class="ml-1">{formatDay(row.date).replace(/^\w+,\s/, '')}</span>
                  </Table.Cell>
                  <Table.Cell class="font-mono text-sm tabular-nums">—</Table.Cell>
                  <Table.Cell class="font-mono text-sm tabular-nums">—</Table.Cell>
                  <Table.Cell class="font-mono text-sm tabular-nums">—</Table.Cell>
                  <Table.Cell class="text-right font-mono tabular-nums">—</Table.Cell>
                  <Table.Cell class="text-center"></Table.Cell>
                  <Table.Cell class="text-center"></Table.Cell>
                  <Table.Cell class="pr-4 text-right">
                    <div class="flex justify-end gap-1">{@render blankActions(row.date)}</div>
                  </Table.Cell>
                </Table.Row>
              {:else if row.kind === 'daytotal'}
                {@const dayOT = dayTotals[row.date] > data.dailyHours}
                <Table.Row class={row.dayIdx % 2 === 1 ? 'bg-muted/70 hover:bg-muted!' : 'hover:bg-muted/30!'}>
                  <Table.Cell class="p-0">
                    <button
                      type="button"
                      onclick={() => toggleDay(row.date)}
                      aria-expanded={row.expanded ? 'true' : 'false'}
                      title={row.expanded ? 'Collapse shifts' : 'Show shifts'}
                      class="group flex h-full min-h-12 w-full cursor-pointer items-center justify-center outline-none"
                    >
                      {#if row.expanded}
                        <ChevronDown class="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
                      {:else}
                        <ChevronRight class="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
                      {/if}
                    </button>
                  </Table.Cell>
                  <Table.Cell class="font-mono text-sm font-medium uppercase tabular-nums">
                    <span class="text-muted-foreground">{weekdayShort(row.date)}</span>
                    <span class="ml-1">{formatDay(row.date).replace(/^\w+,\s/, '')}</span>
                  </Table.Cell>
                  <Table.Cell class="font-mono text-sm tabular-nums text-muted-foreground">{row.shifts} shifts</Table.Cell>
                  <Table.Cell class="font-mono text-sm tabular-nums text-muted-foreground">—</Table.Cell>
                  <Table.Cell class="font-mono text-sm tabular-nums text-muted-foreground">
                    {row.breakHrs > 0 ? hrs(row.breakHrs) : '—'}
                  </Table.Cell>
                  <Table.Cell class="text-right font-mono font-medium tabular-nums">{hrs(row.worked)}</Table.Cell>
                  <Table.Cell class="text-center">
                    {#if dayOT}
                      <span
                        title="Worked past the daily baseline" class="inline-flex items-center rounded-md bg-amber-500/15 px-1.5 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400"
                      >
                        OT
                      </span>
                    {/if}
                  </Table.Cell>
                  <Table.Cell class="text-center"></Table.Cell>
                  <Table.Cell class="pr-4 text-right"></Table.Cell>
                </Table.Row>
              {:else}
                {@const entry = row.entry}
                {@const entryLeave = entry.entryKind !== 'work' ? (entry.entryKind as LeaveKind) : null}
                {@const leaveIsUnpaid = entryLeave ? !LEAVE_META[entryLeave].paid : false}
                <Table.Row
                  class={entryLeave
                    ? KIND_CLASSES[entryLeave].row + (leaveIsUnpaid ? ' unpaid-hatch' : '')
                    : row.dayIdx % 2 === 1
                      ? 'bg-muted/70 hover:bg-muted!'
                      : 'hover:bg-muted/30!'}
                >
                <Table.Cell class="p-0"></Table.Cell>
                <Table.Cell class="font-mono text-sm uppercase tabular-nums">
                  {#if row.dayCount === 1}
                    <span class="text-muted-foreground">{weekdayShort(entry.date)}</span>
                    <span class="ml-1">{formatDay(entry.date).replace(/^\w+,\s/, '')}</span>
                  {:else}
                    <span class="text-xs text-muted-foreground" title="Shift {row.shiftNo} on {entry.date}">
                      Shift {row.shiftNo}
                    </span>
                  {/if}
                </Table.Cell>
                <Table.Cell class="font-mono text-sm tabular-nums">
                  {#if entry.startTime}
                    {@render clockTime(entry.startTime)}
                  {:else}
                    —
                  {/if}
                </Table.Cell>
                <Table.Cell class="font-mono text-sm tabular-nums">
                  {#if entry.endTime}
                    {@render clockTime(entry.endTime)}
                    {#if entry.startTime && entry.endTime < entry.startTime}
                      <span title="Ends the next day" class="ml-1 text-xs text-muted-foreground">+1d</span>
                    {/if}
                  {:else}
                    —
                  {/if}
                </Table.Cell>
                <Table.Cell class="font-mono text-sm tabular-nums text-muted-foreground">
                  {entry.breakHours > 0 ? hrs(entry.breakHours) : '—'}
                </Table.Cell>
                <Table.Cell class="text-right font-mono tabular-nums">
                  {isOpenEntry(entry) ? '—' : hrs(netHours(entry))}
                </Table.Cell>
                <Table.Cell class="text-center">
                  {#if isOpenEntry(entry)}
                    <span
                      class="inline-flex items-center rounded-md border border-dashed border-amber-500/60 px-1.5 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400"
                      title={entry.startTime
                        ? 'Shift in progress — add a clock-out to finish it'
                        : entry.endTime
                          ? 'Shift in progress — add a clock-in to finish it'
                          : 'Shift in progress — add clock times to finish it'}
                    >
                      In progress
                    </span>
                  {:else if !entryLeave && row.dayCount === 1 && dayTotals[entry.date] > data.dailyHours}
                    <span
                      title="Worked past the daily baseline" class="inline-flex items-center rounded-md bg-amber-500/15 px-1.5 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400"
                    >
                      OT
                    </span>
                  {/if}
                </Table.Cell>
                <Table.Cell class="text-center">
                  {#if entryLeave}
                    {@const Icon = LEAVE_ICON[entryLeave]}
                    {@const meta = LEAVE_META[entryLeave]}
                    <span
                      class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium uppercase tracking-wide {KIND_CLASSES[entryLeave].badge}"
                      title={meta.label}
                    >
                      <Icon class="size-3" /> {leaveBadgeOf(entryLeave, entry.kindLabel)}{meta.paid ? '' : ' (Unpaid)'}
                    </span>
                  {/if}
                </Table.Cell>
                <Table.Cell class="pr-4 text-right">
                  <div class="flex justify-end gap-1">
                    {@render rowActions(entry)}
                  </div>
                </Table.Cell>
              </Table.Row>
              {#if entry.note && isNoteOpen(entry.id)}
                <Table.Row
                  class={entryLeave
                    ? KIND_CLASSES[entryLeave].row + (leaveIsUnpaid ? ' unpaid-hatch' : '')
                    : row.dayIdx % 2 === 1
                      ? 'bg-muted/70 hover:bg-muted/70!'
                      : 'hover:bg-transparent!'}
                >
                  <Table.Cell class="p-0"></Table.Cell>
                  <Table.Cell colspan={8} class="py-2">
                    <div transition:slide={{ duration: 150 }} class="flex items-start gap-2 text-sm text-muted-foreground">
                      {@render iconNote('mt-0.5 size-3.5 shrink-0')}
                      <span class="whitespace-pre-wrap">{entry.note}</span>
                    </div>
                  </Table.Cell>
                </Table.Row>
              {/if}
              {/if}
            {/each}
            {#if ledgerLimit < displayRows.length}
              <tr use:growWhenVisible>
                <td colspan="9" class="p-2 text-center text-xs text-muted-foreground">…</td>
              </tr>
            {/if}
          </Table.Body>
        </Table.Root>
        </div>
        {/if}

        <!-- mobile entries list: same rows, stacked layout -->
        {#if showEntriesList}
        <div class="mb-2 flex items-center justify-between gap-2 md:hidden">
          <button
            type="button"
            onclick={() => (ledgerAsc = !ledgerAsc)}
            class="inline-flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:text-foreground"
          >
            {ledgerAsc ? 'Earliest first' : 'Latest first'}
            {#if ledgerAsc}
              <ChevronUp class="size-3.5" />
            {:else}
              <ChevronDown class="size-3.5" />
            {/if}
          </button>
          {@render expandLedger('')}
        </div>
        <div
          class="divide-y divide-input overflow-y-auto rounded-md border border-input md:hidden {entriesExpanded
            ? 'min-h-0 flex-1'
            : entriesCapped
              ? 'max-h-[calc(14*2.75rem+2.5rem)]'
              : ''}"
        >
          {#each visibleRows as row, idx (row.kind === 'entry' ? row.entry.id : `${row.kind}-${row.date}`)}
            {#if row.kind === 'blank'}
              <div
                class="flex items-center justify-between px-3 py-2 text-muted-foreground/60 {isWeekend(row.date)
                  ? 'bg-amber-500/10'
                  : row.dayIdx % 2 === 1
                    ? 'bg-muted/70'
                    : ''}"
              >
                <span class="flex items-center gap-2 font-mono text-sm uppercase tabular-nums">
                  <span>
                    <span>{weekdayShort(row.date)}</span>
                    <span class="ml-1">{formatDay(row.date).replace(/^\w+,\s/, '')}</span>
                  </span>
                </span>
                <div class="flex gap-1">{@render blankActions(row.date)}</div>
              </div>
            {:else if row.kind === 'daytotal'}
              <button
                type="button"
                onclick={() => toggleDay(row.date)}
                aria-expanded={row.expanded ? 'true' : 'false'}
                class="group flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left outline-none focus-visible:bg-muted/40 {row.dayIdx % 2 === 1 ? 'bg-muted/70' : ''}"
              >
                <span class="flex flex-wrap items-center gap-2 font-mono text-sm font-medium uppercase tabular-nums">
                  {#if row.expanded}
                    <ChevronDown class="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
                  {:else}
                    <ChevronRight class="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
                  {/if}
                  <span class="cursor-text select-text">
                    <span class="text-muted-foreground">{weekdayShort(row.date)}</span>
                    <span class="ml-1">{formatDay(row.date).replace(/^\w+,\s/, '')}</span>
                  </span>
                  <span class="text-xs font-normal normal-case text-muted-foreground">{row.shifts} shifts</span>
                  {#if dayTotals[row.date] > data.dailyHours}
                    <span
                      title="Worked past the daily baseline" class="inline-flex items-center rounded-md bg-amber-500/15 px-1.5 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400"
                    >
                      OT
                    </span>
                  {/if}
                </span>
                <span class="shrink-0 font-mono text-sm font-medium tabular-nums">
                  {hrs(row.worked)}{#if row.breakHrs > 0}<span class="ml-1 text-xs font-normal text-muted-foreground">· {hrs(row.breakHrs)} break</span>{/if}
                </span>
              </button>
            {:else}
              {@const entry = row.entry}
              {@const entryLeave = entry.entryKind !== 'work' ? (entry.entryKind as LeaveKind) : null}
              {@const leaveIsUnpaid = entryLeave ? !LEAVE_META[entryLeave].paid : false}
              <div
                class={entryLeave
                  ? KIND_CLASSES[entryLeave].row + (leaveIsUnpaid ? ' unpaid-hatch' : '')
                  : row.dayIdx % 2 === 1
                    ? 'bg-muted/70'
                    : ''}
              >
                <div class="flex items-center justify-between gap-3 px-3 py-2">
                <!-- No chevron gutter here. The date used to carry a size-3.5
                     spacer so it lined up with the disclosure arrow on multi-shift
                     day rows, which left it indented 22px past the times beneath
                     it. Spending those 22px on the whole block instead aligned the
                     two but squeezed the times onto three lines on a phone, so both
                     now sit flush: the arrow on a day row is its own affordance and
                     doesn't need every other row reserving space for it. -->
                <div class="flex min-w-0 flex-col gap-1">
                  <div class="flex flex-wrap items-center gap-2 font-mono text-sm uppercase tabular-nums">
                    {#if row.dayCount === 1}
                      <span>
                        <span class="text-muted-foreground">{weekdayShort(entry.date)}</span>
                        <span class="ml-1">{formatDay(entry.date).replace(/^\w+,\s/, '')}</span>
                      </span>
                    {:else}
                      <span class="text-xs text-muted-foreground">Shift {row.shiftNo}</span>
                    {/if}
                    {#if !entryLeave && row.dayCount === 1 && dayTotals[entry.date] > data.dailyHours}
                      <span
                        title="Worked past the daily baseline" class="inline-flex items-center rounded-md bg-amber-500/15 px-1.5 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400"
                      >
                        OT
                      </span>
                    {/if}
                    {#if entryLeave}
                      {@const Icon = LEAVE_ICON[entryLeave]}
                      {@const meta = LEAVE_META[entryLeave]}
                      <span
                        class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium uppercase tracking-wide {KIND_CLASSES[entryLeave].badge}"
                        title={meta.label}
                      >
                        <Icon class="size-3" /> {leaveBadgeOf(entryLeave, entry.kindLabel)}{meta.paid ? '' : ' (Unpaid)'}
                      </span>
                    {/if}
                  </div>
                  {#if entry.startTime && entry.endTime}
                    <div class="font-mono text-sm tabular-nums text-muted-foreground">
                      {@render clockTime(entry.startTime)}
                      <span class="mx-0.5">→</span>
                      {@render clockTime(entry.endTime)}
                      {#if entry.endTime < entry.startTime}
                        <span title="Ends the next day" class="ml-1 text-xs">+1d</span>
                      {/if}
                      {#if entry.breakHours > 0}
                        <span class="ml-1 text-xs">· {hrs(entry.breakHours)} break</span>
                      {/if}
                    </div>
                  {:else if isOpenEntry(entry)}
                    <div class="font-mono text-sm tabular-nums text-amber-600 dark:text-amber-400">
                      {#if entry.startTime}
                        {@render clockTime(entry.startTime)}<span class="mx-0.5">→</span> … in progress
                      {:else if entry.endTime}
                        … in progress <span class="mx-0.5">→</span>{@render clockTime(entry.endTime)}
                      {:else}
                        … in progress
                      {/if}
                      {#if entry.breakHours > 0}
                        <span class="ml-1 text-xs">· {hrs(entry.breakHours)} break</span>
                      {/if}
                    </div>
                  {:else if entry.breakHours > 0}
                    <div class="font-mono text-sm tabular-nums text-muted-foreground">{hrs(entry.breakHours)} break</div>
                  {/if}
                </div>
                <div class="flex shrink-0 flex-col items-end gap-1">
                  <span class="font-mono text-sm font-medium tabular-nums">
                    {isOpenEntry(entry) ? '—' : hrs(netHours(entry))}
                  </span>
                  <div class="flex gap-1">
                    {@render rowActions(entry)}
                  </div>
                </div>
                </div>
                {#if entry.note && isNoteOpen(entry.id)}
                  <div
                    transition:slide={{ duration: 150 }}
                    class="flex items-start gap-2 border-t border-border/40 px-3 py-2 text-sm text-muted-foreground"
                  >
                    {@render iconNote('mt-0.5 size-3.5 shrink-0')}
                    <span class="whitespace-pre-wrap">{entry.note}</span>
                  </div>
                {/if}
              </div>
            {/if}
          {/each}
          {#if ledgerLimit < displayRows.length}
            <div use:growWhenVisible class="p-2 text-center text-xs text-muted-foreground">…</div>
          {/if}
        </div>
        {/if}
      {/if}
      <!-- period total stays put even when the period is empty (shows 0.00h).
           pt-4 matches the card's own bottom padding so the total sits with
           equal space above and below. -->
      <div
        class="mt-3 flex flex-wrap items-center justify-end gap-x-4 gap-y-1 border-t border-border/40 px-2 pt-4 font-mono text-sm tabular-nums"
      >
        <span class="mr-auto text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {entriesBucket.label} total
        </span>
        <span>
          <span class="text-xs uppercase tracking-wider text-muted-foreground">Break</span>
          {hrs(ledgerSummary.breakHrs)}
        </span>
        <span class="font-medium">
          <span class="text-xs uppercase tracking-wider text-muted-foreground">Worked</span>
          {hrs(ledgerSummary.worked)}
        </span>
      </div>
    </Card.Content>
  </Card.Root>
</div>

<!-- edit dialog -->
<Dialog.Root bind:open={editOpen}>
  <Dialog.Content class="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
    <Dialog.Header>
      <Dialog.Title>{editing ? 'Edit entry' : 'Add entry'}</Dialog.Title>
      <Dialog.Description>
        {editing ? 'Change the date, hours, break, or note for this entry.' : 'Log work or leave for this day.'}
      </Dialog.Description>
    </Dialog.Header>
    {#if editing || creatingDate}
      <form
        method="POST"
        action={editing ? '?/update' : '?/add'}
        use:enhance={({ formElement, formData, cancel }) => {
          if (needsFutureConfirm(formElement, formData)) {
            cancel();
            return;
          }
          if (isDemo) {
            cancel();
            void (async () => {
              const out = await runDemo(formElement, formData);
              demoForm = out.data as ActionData;
              if (out.ok) editOpen = false;
              await invalidate('demo:data');
            })();
            return;
          }
          return async ({ update, result }) => {
            await update();
            if (result.type === 'success') editOpen = false;
          };
        }}
        class="flex flex-col gap-4"
      >
        {#if editing}
          <input type="hidden" name="id" value={editing.id} />
        {/if}
        <input type="hidden" name="mode" value={editKind === 'work' ? editMode : 'leave'} />
        {#if editKind !== 'work'}
          <input type="hidden" name="kind" value={editKind} />
        {/if}
        <div class="flex flex-col gap-1.5">
          <Label for="edit-date">Date</Label>
          <DateField
            id="edit-date"
            name="date"
            value={editing?.date ?? creatingDate ?? ''}
            min={data.epoch}
            ariaInvalid={dialogErrors.date ? 'true' : undefined}
          />
          {#if dialogErrors.date}<p class="text-xs text-destructive">{dialogErrors.date}</p>{/if}
        </div>

        <!-- entry kind chooser -->
        <div class="flex flex-col gap-1.5">
          <span class="text-xs font-medium uppercase tracking-wider text-muted-foreground">Type</span>
          <div class="flex flex-col gap-2 sm:flex-row sm:items-stretch">
            <Button
              type="button"
              variant={editKind === 'work' ? 'default' : 'outline'}
              size="sm"
              class="h-auto"
              onclick={() => {
                editKind = 'work';
                editMode = 'clock';
              }}
            >
              <Briefcase class="size-3.5" /> Work
            </Button>
            <div class="grid grid-cols-2 gap-2 sm:grid-flow-col sm:grid-cols-none sm:grid-rows-2">
              {#each LEAVE_KINDS as k (k)}
                {@const KindIcon = LEAVE_ICON[k]}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  class="{KIND_CLASSES[k].button} justify-start {editKind === k ? KIND_CLASSES[k].activeButton : ''}"
                  onclick={() => (editKind = k)}
                >
                  <KindIcon class="size-3.5" /> {LEAVE_META[k].label}
                </Button>
              {/each}
            </div>
          </div>
        </div>

        {#if editKind !== 'work' && isOtherKind(editKind)}
          <div class="flex flex-col gap-1.5">
            <Label for="edit-kind-label">Label</Label>
            <Input
              id="edit-kind-label"
              name="kindLabel"
              maxlength={KIND_LABEL_MAX}
              bind:value={editKindLabel}
              placeholder="What was it? (e.g. Jury duty)"
              aria-invalid={dialogErrors.kindLabel ? 'true' : undefined}
            />
            {#if dialogErrors.kindLabel}
              <p class="text-xs text-destructive">{dialogErrors.kindLabel}</p>
            {:else}
              <p class="text-xs text-muted-foreground">Shown on the badge. Left blank it reads “Other”.</p>
            {/if}
          </div>
        {/if}

        {#if editKind === 'work'}
          <div class="inline-flex w-fit rounded-md border border-input p-0.5 text-sm">
            {#each MODE_OPTIONS as opt (opt.m)}
              <Tooltip.Root>
                <Tooltip.Trigger>
                  {#snippet child({ props })}
                    <button
                      {...props}
                      type="button"
                      onclick={() => (editMode = opt.m)}
                      class="rounded-[0.3rem] px-3 py-1 transition-colors {editMode === opt.m
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'}"
                    >
                      {opt.label}
                    </button>
                  {/snippet}
                </Tooltip.Trigger>
                <Tooltip.Content>{opt.tip}</Tooltip.Content>
              </Tooltip.Root>
            {/each}
          </div>
          {#if editMode !== 'note'}
          <div class="grid grid-cols-2 gap-4">
            {#if editMode === 'clock'}
            <div class="flex flex-col gap-1.5">
              <Label for="edit-start">Clock in</Label>
              <Input
                id="edit-start"
                type="text"
                name="startTime"
                inputmode="numeric"
                autocomplete="off"
                placeholder={startPlaceholder}
                value={timeLabel(editing?.startTime ?? null)}
                onblur={normalizeTime}
                required
                aria-invalid={dialogErrors.startTime ? 'true' : undefined}
              />
              {#if dialogErrors.startTime}<p class="text-xs text-destructive">{dialogErrors.startTime}</p>{/if}
            </div>
            <div class="flex flex-col gap-1.5">
              <Label for="edit-end">Clock out</Label>
              <Input
                id="edit-end"
                type="text"
                name="endTime"
                inputmode="numeric"
                autocomplete="off"
                placeholder={endPlaceholder}
                value={timeLabel(editing?.endTime ?? null)}
                onblur={normalizeTime}
                required
                aria-invalid={dialogErrors.endTime ? 'true' : undefined}
              />
              {#if dialogErrors.endTime}<p class="text-xs text-destructive">{dialogErrors.endTime}</p>{/if}
            </div>
          {:else}
            <div class="flex flex-col gap-1.5">
              <Label for="edit-hours">Hours</Label>
              <Input
                id="edit-hours"
                type="number"
                name="hours"
                step="0.25"
                min="0.25"
                max="24"
                value={editing?.hours ?? ''}
                required
                aria-invalid={dialogErrors.hours ? 'true' : undefined}
              />
              {#if dialogErrors.hours}<p class="text-xs text-destructive">{dialogErrors.hours}</p>{/if}
            </div>
          {/if}
          <div class="flex flex-col gap-1.5">
            <Label for="edit-break">Break (h)</Label>
            <Input
              id="edit-break"
              type="number"
              name="breakHours"
              placeholder="0.0h"
              step="0.25"
              min="0"
              max="24"
              value={editing?.breakHours ?? ''}
              aria-invalid={dialogErrors.breakHours ? 'true' : undefined}
            />
            {#if dialogErrors.breakHours}<p class="text-xs text-destructive">{dialogErrors.breakHours}</p>{/if}
          </div>
        </div>
          {/if}
        {/if}
        <div class="flex flex-col gap-1.5">
          <Label for="edit-note">Note</Label>
          <!-- In note-only mode the note IS the entry, so it's required here;
               everywhere else it stays optional. -->
          <Input
            id="edit-note"
            type="text"
            name="note"
            value={editing?.note ?? ''}
            required={editKind === 'work' && editMode === 'note'}
            aria-invalid={dialogErrors.note ? 'true' : undefined}
          />
          {#if dialogErrors.note}<p class="text-xs text-destructive">{dialogErrors.note}</p>{/if}
        </div>
        {#if editing}
          <p class="text-xs text-muted-foreground">
            Added {formatTimestamp(editing.createdAt, data.timeFormat)}{editing.updatedAt
              ? ` · Edited ${formatTimestamp(editing.updatedAt, data.timeFormat)}`
              : ''}
          </p>
        {/if}
        <Dialog.Footer>
          <Button type="submit">{editing ? 'Save changes' : 'Add entry'}</Button>
        </Dialog.Footer>
      </form>
    {/if}
  </Dialog.Content>
</Dialog.Root>

<!-- delete confirmation -->
<Dialog.Root
  open={deleting !== null}
  onOpenChange={(o) => {
    if (!o) deleting = null;
  }}
>
  <Dialog.Content
    class="sm:max-w-md"
    onOpenAutoFocus={(e) => {
      e.preventDefault();
      deleteConfirmBtn?.focus();
    }}
  >
    <Dialog.Header>
      <Dialog.Title>Delete this entry?</Dialog.Title>
      <Dialog.Description>This can't be undone.</Dialog.Description>
    </Dialog.Header>
    {#if deleting}
      <div class="rounded-md border border-input bg-muted/40 p-3 font-mono text-sm tabular-nums">
        <div class="uppercase">
          <span class="text-muted-foreground">{weekdayShort(deleting.date)}</span>
          <span class="ml-1">{formatDay(deleting.date).replace(/^\w+,\s/, '')}</span>
        </div>
        <div class="mt-1 text-muted-foreground">
          {#if deleting.startTime && deleting.endTime}
            {formatTime(deleting.startTime, data.timeFormat)} → {formatTime(deleting.endTime, data.timeFormat)} ·
          {/if}
          {hrs(netHours(deleting))} worked{#if deleting.note}
            <span class="ml-1">· {deleting.note}</span>
          {/if}
        </div>
      </div>
      <form
        method="POST"
        action="?/delete"
        bind:this={deleteForm}
        use:enhance={({ formElement, formData, cancel }) => {
          if (isDemo) {
            cancel();
            void (async () => {
              const out = await runDemo(formElement, formData);
              demoForm = out.data as ActionData;
              deleting = null;
              await invalidate('demo:data');
            })();
            return;
          }
          return async ({ update }) => {
            await update();
            deleting = null;
          };
        }}
      >
        <input type="hidden" name="id" value={deleting.id} />
      </form>
    {/if}
    <Dialog.Footer class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button
        variant="outline"
        onclick={() => (deleting = null)}
        class="hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Cancel
      </Button>
      <Button
        variant="destructive"
        bind:ref={deleteConfirmBtn}
        onclick={executeDelete}
        class="hover:bg-destructive/30 focus-visible:ring-2 focus-visible:ring-destructive focus-visible:ring-offset-2"
      >
        Delete
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>

<!-- future-date confirmation: saving one or more entries dated after today -->
<Dialog.Root
  open={futureConfirm !== null}
  onOpenChange={(o) => {
    if (!o) futureConfirm = null;
  }}
>
  <Dialog.Content
    class="sm:max-w-md"
    onOpenAutoFocus={(e) => {
      e.preventDefault();
      futureConfirmBtn?.focus();
    }}
  >
    <Dialog.Header>
      <Dialog.Title>Save a future-dated entry?</Dialog.Title>
      <Dialog.Description>
        {#if futureConfirm}
          {#if futureConfirm.dates.length === 1}
            {formatDay(futureConfirm.dates[0])} is in the future.
          {:else}
            {futureConfirm.dates.length} of these days are in the future ({formatDay(futureConfirm.dates[0])} – {formatDay(
              futureConfirm.dates[futureConfirm.dates.length - 1],
            )}).
          {/if}
        {/if}
        It'll be saved and listed in the ledger; hours you haven't worked yet just won't count toward your totals until that day arrives.
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button variant="outline" onclick={() => (futureConfirm = null)}>Cancel</Button>
      <Button bind:ref={futureConfirmBtn} onclick={confirmFuture}>Save anyway</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>

<!-- clear-week confirmation: the weekly grid's own destructive Clear -->
<Dialog.Root bind:open={clearWeekOpen}>
  <Dialog.Content
    class="sm:max-w-md"
    onOpenAutoFocus={(e) => {
      e.preventDefault();
      clearWeekBtn?.focus();
    }}
  >
    <Dialog.Header>
      <Dialog.Title>Clear this week?</Dialog.Title>
      <Dialog.Description>
        Delete every entry in {formatWeekRange(weekStart, true)} ({weekEntryCount}) and empty the grid.
        Each deletion lands in the audit log, but this can't be undone.
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button variant="outline" onclick={() => (clearWeekOpen = false)}>Cancel</Button>
      <form
        method="POST"
        action="?/clearPeriod"
        class="contents"
        use:enhance={({ formElement, formData, cancel }) => {
          if (isDemo) {
            cancel();
            void (async () => {
              const out = await runDemo(formElement, formData);
              demoForm = out.data as ActionData;
              clearWeekOpen = false;
              clearWeek();
              await invalidate('demo:data');
            })();
            return;
          }
          return async ({ update }) => {
            await update();
            clearWeekOpen = false;
            // The grid deliberately doesn't re-seed on data.entries, so wipe the
            // cells here — after the delete, never before.
            clearWeek();
          };
        }}
      >
        <input type="hidden" name="start" value={weekStart} />
        <input type="hidden" name="end" value={weekEnd} />
        <Button
          type="submit"
          variant="destructive"
          bind:ref={clearWeekBtn}
          class="hover:bg-destructive/30 focus-visible:ring-2 focus-visible:ring-destructive focus-visible:ring-offset-2"
        >
          Clear week
        </Button>
      </form>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>

<!-- clear-ledger confirmation: current period or everything -->
<Dialog.Root bind:open={clearOpen}>
  <Dialog.Content
    class="sm:max-w-md"
    onOpenAutoFocus={(e) => {
      e.preventDefault();
      (pagedEntries.length > 0 ? clearPeriodBtn : clearAllBtn)?.focus();
    }}
  >
    <Dialog.Header>
      <Dialog.Title>Clear the ledger?</Dialog.Title>
      <Dialog.Description>
        Delete every entry in {entriesBucket.label} ({pagedEntries.length}) or the entire ledger
        ({data.entries.length}). Each deletion lands in the audit log, but this can't be undone.
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button variant="outline" onclick={() => (clearOpen = false)}>Cancel</Button>
      <form
        method="POST"
        action="?/clearPeriod"
        class="contents"
        use:enhance={({ formElement, formData, cancel }) => {
          if (isDemo) {
            cancel();
            void (async () => {
              const out = await runDemo(formElement, formData);
              demoForm = out.data as ActionData;
              clearOpen = false;
              await invalidate('demo:data');
              await reseedGrid();
            })();
            return;
          }
          return async ({ update }) => {
            await update();
            clearOpen = false;
            await reseedGrid();
          };
        }}
      >
        <input type="hidden" name="start" value={entriesBucket.start} />
        <input type="hidden" name="end" value={entriesBucket.end} />
        <Button
          type="submit"
          variant="destructive"
          bind:ref={clearPeriodBtn}
          disabled={pagedEntries.length === 0}
          class="hover:bg-destructive/30 focus-visible:ring-2 focus-visible:ring-destructive focus-visible:ring-offset-2"
        >
          Clear this {entriesPeriod === 'biweek' ? 'bi-week' : entriesPeriod}
        </Button>
      </form>
      <form
        method="POST"
        action="?/clearAll"
        class="contents"
        use:enhance={({ formElement, formData, cancel }) => {
          if (isDemo) {
            cancel();
            void (async () => {
              const out = await runDemo(formElement, formData);
              demoForm = out.data as ActionData;
              clearOpen = false;
              await invalidate('demo:data');
              await reseedGrid();
            })();
            return;
          }
          return async ({ update }) => {
            await update();
            clearOpen = false;
            await reseedGrid();
          };
        }}
      >
        <Button
          type="submit"
          variant="destructive"
          bind:ref={clearAllBtn}
          class="hover:bg-destructive/30 focus-visible:ring-2 focus-visible:ring-destructive focus-visible:ring-offset-2"
        >
          Clear all
        </Button>
      </form>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>

<!-- fill confirmation: preview of every cell the fill would change -->
<Dialog.Root
  open={fillPlan !== null}
  onOpenChange={(o) => {
    if (!o) fillPlan = null;
  }}
>
  <Dialog.Content class="sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>Fill week?</Dialog.Title>
      <Dialog.Description>
        {#if fillPlan && fillPlan.length > 0}
          Copying {fillSourceLabel} — {fillPlan.length}
          {fillPlan.length === 1 ? 'change' : 'changes'}.
        {:else}
          Nothing to change — every target already matches.
        {/if}
      </Dialog.Description>
    </Dialog.Header>
    {#if fillPlan && fillPlan.length > 0}
      <div class="max-h-[50vh] divide-y divide-border/50 overflow-y-auto rounded-md border border-input font-mono text-sm">
        {#each fillPlan as ch, k (k)}
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 tabular-nums">
            <span class="uppercase text-muted-foreground">
              {weekdayShort(ch.date)}
              {formatDay(ch.date).replace(/^\w+,\s/, '')}
            </span>
            <span class="rounded bg-muted px-1 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {FIELD_LABELS[ch.field]}{ch.shift ? ` · shift ${ch.shift + 1}` : ''}
            </span>
            {#if ch.addsShift}
              <span class="rounded bg-sky-500/15 px-1 py-0.5 text-[10px] font-medium uppercase tracking-wider text-sky-700 dark:text-sky-300">
                new
              </span>
            {/if}
            <span class="ml-auto text-muted-foreground">{ch.from || '—'}</span>
            <span class="text-muted-foreground">→</span>
            <span>{ch.to || '—'}</span>
          </div>
        {/each}
      </div>
    {/if}
    <Dialog.Footer class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button variant="outline" onclick={() => (fillPlan = null)}>Cancel</Button>
      {#if fillPlan && fillPlan.length > 0}
        <Button class="hover:bg-primary/75" onclick={applyFill}>Apply</Button>
      {/if}
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>

<!-- duplicate-date conflict resolution -->
<Dialog.Root open={conflicts.length > 0} onOpenChange={(o) => !o && resolveConflict('cancel')}>
  <Dialog.Content class="sm:max-w-2xl">
    <Dialog.Header>
      <Dialog.Title>{conflictsLookLikeSecondShift ? 'Add a second shift?' : 'Entries already exist'}</Dialog.Title>
      <Dialog.Description>
        {conflicts.length === 1
          ? 'An entry already exists for this date.'
          : `Entries already exist for ${conflicts.length} of these dates.`}
        {conflictsLookLikeSecondShift
          ? 'The times don\u2019t overlap, so this looks like an additional shift — keep both to record it alongside.'
          : 'Keep both records the new times as an additional shift on the same day.'}
        Other rows in the batch are unaffected by your choice.
      </Dialog.Description>
    </Dialog.Header>
    <div class="flex max-h-[60vh] flex-col gap-3 overflow-y-auto pr-1">
      {#each conflicts as c (c.date)}
        <div class="rounded-md border border-input">
          <div class="border-b border-input bg-muted/40 px-3 py-1.5 font-mono text-sm uppercase tabular-nums">
            <span class="text-muted-foreground">{weekdayShort(c.date)}</span>
            <span class="ml-1">{formatDay(c.date).replace(/^\w+,\s/, '')}</span>
          </div>
          <div class="grid grid-cols-1 divide-y divide-input sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            <div class="space-y-1 bg-amber-500/5 p-3">
              <p class="text-xs font-medium uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Existing{c.existing.length > 1 ? ` · ${c.existing.length} entries` : ''}
              </p>
              {#each c.existing as e, i (i)}
                {@render entrySummary(e)}
              {/each}
            </div>
            <div class="space-y-1 bg-emerald-500/5 p-3">
              <p class="text-xs font-medium uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Proposed
              </p>
              {@render entrySummary(c.proposed)}
            </div>
          </div>
        </div>
      {/each}
    </div>
    <Dialog.Footer class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button
        variant="outline"
        onclick={() => resolveConflict('cancel')}
        class="hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Cancel everything
      </Button>
      <Button
        variant="outline"
        onclick={() => resolveConflict('skip')}
        class="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
      >
        Keep existing
      </Button>
      <Button
        variant="destructive"
        onclick={() => resolveConflict('overwrite')}
        class="hover:bg-destructive/30 focus-visible:ring-2 focus-visible:ring-destructive focus-visible:ring-offset-2"
      >
        Overwrite
      </Button>
      <Button
        onclick={() => resolveConflict('append')}
        class="hover:bg-primary/75 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Keep both
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>

<!-- Inline lucide SVGs (pencil / trash-2 / sticky-note, ISC): snippets render
     plain elements, so the hundreds of entry rows skip component overhead. -->
{#snippet iconPencil()}
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    class="size-4"
    aria-hidden="true"
  >
    <path
      d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"
    />
    <path d="m15 5 4 4" />
  </svg>
{/snippet}

{#snippet iconTrash()}
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    class="size-4 text-destructive"
    aria-hidden="true"
  >
    <path d="M10 11v6" />
    <path d="M14 11v6" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
    <path d="M3 6h18" />
    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
  </svg>
{/snippet}

{#snippet iconNote(cls = 'size-4')}
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    class={cls}
    aria-hidden="true"
  >
    <path
      d="M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z"
    />
    <path d="M15 3v5a1 1 0 0 0 1 1h5" />
  </svg>
{/snippet}

{#snippet rowActions(entry: TimeEntry)}
  <!-- Always present so the affordance is visible even when no row in the
       current period has a note; disabled + dimmed when there's none. -->
  <button
    type="button"
    class="{ROW_BTN} {entry.note && isNoteOpen(entry.id) ? 'bg-accent' : ''}"
    disabled={!entry.note}
    title={entry.note ? undefined : 'No note'}
    aria-label={entry.note ? (isNoteOpen(entry.id) ? 'Hide note' : 'Show note') : 'No note'}
    aria-expanded={entry.note ? isNoteOpen(entry.id) : undefined}
    onclick={() => toggleNote(entry.id)}
  >
    {@render iconNote()}
  </button>
  <button type="button" class={ROW_BTN} title="Edit entry" aria-label="Edit entry" onclick={() => openEdit(entry)}>
    {@render iconPencil()}
  </button>
  <button type="button" class={ROW_BTN} title="Delete entry" aria-label="Delete entry" onclick={() => confirmDelete(entry)}>
    {@render iconTrash()}
  </button>
{/snippet}

{#snippet blankActions(date: string)}
  <button type="button" class={ROW_BTN} disabled title="No note" aria-label="No note">
    {@render iconNote()}
  </button>
  <button
    type="button"
    class="{ROW_BTN} text-foreground"
    title="Log this day"
    aria-label="Log this day"
    onclick={() => openCreate(date)}
  >
    {@render iconPencil()}
  </button>
  <button type="button" class={ROW_BTN} disabled title="Nothing to delete" aria-label="Nothing to delete">
    {@render iconTrash()}
  </button>
{/snippet}

{#snippet clockTime(t: string)}
  {@const p = splitMeridiem(formatTime(t, data.timeFormat))}
  {p.time}{#if p.meridiem}<span
      class="ml-1 {p.meridiem === 'AM'
        ? 'text-rose-500 dark:text-rose-400'
        : 'text-sky-500 dark:text-sky-400'}">{p.meridiem}</span
    >{/if}
{/snippet}

{#snippet entrySummary(e: ConflictEntry)}
  {#if e.startTime && e.endTime}
    {@const sp = splitMeridiem(formatTime(e.startTime, data.timeFormat))}
    {@const ep = splitMeridiem(formatTime(e.endTime, data.timeFormat))}
    <div class="font-mono text-sm tabular-nums">
      <span>{sp.time}</span>{#if sp.meridiem}<span
          class="ml-0.5 {sp.meridiem === 'AM' ? 'text-rose-500 dark:text-rose-400' : 'text-sky-500 dark:text-sky-400'}"
          >{sp.meridiem}</span
        >{/if}
      <span class="mx-1 text-muted-foreground">→</span>
      <span>{ep.time}</span>{#if ep.meridiem}<span
          class="ml-0.5 {ep.meridiem === 'AM' ? 'text-rose-500 dark:text-rose-400' : 'text-sky-500 dark:text-sky-400'}"
          >{ep.meridiem}</span
        >{/if}
      {#if e.endTime < e.startTime}<span title="Ends the next day" class="ml-1 text-xs text-muted-foreground">+1d</span>{/if}
    </div>
  {/if}
  <div class="font-mono text-sm tabular-nums text-muted-foreground">
    {hrs(netHours(e))} worked{#if e.breakHours > 0}
      <span class="text-xs"> · {hrs(e.breakHours)} break</span>
    {/if}
  </div>
  {#if e.note}<p class="text-xs text-muted-foreground">{e.note}</p>{/if}
{/snippet}
