// Same India-time periods as the server's getPeriodRange (today / week from Monday / month / one date)
import { CALL_RANGE_DAYS, PERIOD_LABEL } from '../data/constants';
import { istDateStr, istDaysAgoStr, istMidnight } from './format';

function weekStart(today) {
  const [y, m, d] = today.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return istMidnight(istDaysAgoStr((dow + 6) % 7));
}

function isIsoDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function nextDayStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

// Normalize a From-To YYYY-MM-DD pair; single-day selections collapse into singleDate
export function normalizeCustomRange(from, to) {
  let s = isIsoDate(from?.trim?.()) ? from.trim() : '';
  let e = isIsoDate(to?.trim?.()) ? to.trim() : '';
  if (!s && !e) return { from: '', to: '', isRange: false, singleDate: null };
  if (!s) s = e;
  if (!e) e = s;
  if (s > e) [s, e] = [e, s];
  return { from: s, to: e, isRange: s !== e, singleDate: s === e ? s : null };
}

function resolveCustomDays(date, customFrom, customTo) {
  const norm = normalizeCustomRange(customFrom, customTo);
  if (norm.from && norm.to) return { startDay: norm.from, endDay: norm.to };
  if (isIsoDate(date)) return { startDay: date, endDay: date };
  return null;
}

function fmtShortIstDate(dateStr) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(istMidnight(dateStr)).toUpperCase();
}

// [from, to) of a period, ending now (User details page)
export function periodRange(period, date, customFrom, customTo) {
  const custom = resolveCustomDays(date, customFrom, customTo);
  if (custom) {
    return { from: istMidnight(custom.startDay), to: istMidnight(nextDayStr(custom.endDay)) };
  }
  const today = istDateStr(new Date());
  let from = istMidnight(today);
  if (period === 'week') from = weekStart(today);
  else if (period === 'month') from = istMidnight(istDaysAgoStr(29));
  return { from, to: new Date() };
}

// [start, end) of the conversion funnel period (end null = open)
export function funnelRange(period, date, customFrom, customTo) {
  const custom = resolveCustomDays(date, customFrom, customTo);
  if (custom) {
    return { start: istMidnight(custom.startDay), end: istMidnight(nextDayStr(custom.endDay)) };
  }
  const today = istDateStr(new Date());
  let start = istMidnight(today);
  if (period === 'week') start = weekStart(today);
  else if (period === 'month') start = istMidnight(istDaysAgoStr(29));
  return { start, end: null };
}

// [start, end) of the whole period including the rest of it (today / this week / last 30 days /
// date or custom range), for things scheduled ahead such as demo bookings
export function periodWindow(period, date, customFrom, customTo) {
  const { start, end } = funnelRange(period, date, customFrom, customTo);
  if (end) return { start, end };
  const days = period === 'month' ? 30 : (period === 'week' ? 7 : 1);
  return { start, end: new Date(start.getTime() + days * 24 * 3600 * 1000) };
}

// Days in the selected period (India time), so WEEK / MONTH / custom ranges compare against daily target × days
export function periodTargetDays(period, customDate, customFrom, customTo) {
  const custom = resolveCustomDays(customDate, customFrom, customTo);
  if (custom) {
    const ms = istMidnight(custom.endDay).getTime() - istMidnight(custom.startDay).getTime();
    return Math.max(1, Math.round(ms / (24 * 3600 * 1000)) + 1);
  }
  if (!['week', 'month'].includes(period)) return 1;
  if (period === 'month') return 30;
  const today = istDateStr(new Date());
  const [y, mo, d] = today.split('-').map(Number);
  return ((new Date(Date.UTC(y, mo - 1, d)).getUTCDay() + 6) % 7) + 1;
}

// "TODAY" / "THIS WEEK" / "12 JAN 2026" / "10 JAN 2026 – 12 JAN 2026"
export function periodLabel(period, date, customFrom, customTo) {
  const custom = resolveCustomDays(date, customFrom, customTo);
  if (custom) {
    return custom.startDay === custom.endDay
      ? fmtShortIstDate(custom.startDay)
      : `${fmtShortIstDate(custom.startDay)} – ${fmtShortIstDate(custom.endDay)}`;
  }
  return PERIOD_LABEL[period] || 'TODAY';
}

// Call Log / Call Recordings date range: from midnight N days ago (India time) to now
export function rangeBounds(range, fallbackDays = 0) {
  const days = CALL_RANGE_DAYS[range] ?? fallbackDays;
  return { from: istMidnight(istDaysAgoStr(days)), to: new Date() };
}

// Effective [from, to) bounds taking any active custom From-To range into account
export function effectiveRangeBounds({ range, customFrom, customTo } = {}, fallbackDays = 0) {
  const norm = normalizeCustomRange(customFrom, customTo);
  if (norm.from && norm.to) {
    return {
      from: istMidnight(norm.from),
      to: istMidnight(nextDayStr(norm.to)),
      custom: true,
    };
  }
  return { ...rangeBounds(range, fallbackDays), custom: false };
}
