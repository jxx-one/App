(function () {
  'use strict';

  function parseMoney(text) {
    if (typeof text !== 'string') return null;
    const input = text.trim();
    if (!/^(?:[0-9]+(?:\.[0-9]{1,2})?|\.[0-9]{1,2})$/.test(input)) return null;
    const [yuan, fraction = ''] = input.split('.');
    const cents = Number(yuan) * 100 + Number(fraction.padEnd(2, '0'));
    return cents > 0 && cents <= 9999999999 ? cents : null;
  }

  function format(cents) {
    const value = Math.abs(cents);
    const yuan = String(Math.floor(value / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (cents < 0 ? '-' : '') + yuan + '.' + String(value % 100).padStart(2, '0');
  }

  function today() {
    const now = new Date();
    return [String(now.getFullYear()).padStart(4, '0'),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0')].join('-');
  }

  // 本地日历取今天，日期之间则按 UTC 午夜运算，避开夏令时的 23/25 小时日。
  const DAY = 86400000;
  function validDate(iso) {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.startsWith('0000')) return false;
    const date = new Date(iso);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso;
  }

  function addDays(iso, n) {
    return new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);
  }

  function days(start, end) {
    return Math.max(0, 1 + (Date.parse(end) - Date.parse(start)) / DAY);
  }

  function quota(balance, count) {
    return count > 0 && balance > 0 ? Math.floor(balance / count) : 0;
  }

  // 计划期内追加或扣减的金额合计（可为负）。
  function adjustments(plan) {
    let sum = 0;
    for (const item of plan.adjustments || []) sum += item.amount || 0;
    return sum;
  }

  // 单笔账目在指定日期占用的预算：不分摊时全落在记账当天。
  // 分摊时按天平均，除不尽的零头加在前几天，总额一分不差。
  function share(entry, iso) {
    const span = entry.spread > 1 ? Math.floor(entry.spread) : 1;
    if (span === 1) return entry.date === iso ? entry.amount : 0;
    const offset = days(entry.date, iso) - 1;
    if (offset < 0 || offset >= span) return 0;
    return Math.floor(entry.amount / span) + (offset < entry.amount % span ? 1 : 0);
  }

  // 截至今天已经占用的预算：普通账目立刻占满，分摊账目只占到期的部分。
  // 计划结束后结清，剩余未到期分摊一次性计入，避免结余虚高。
  function occupied(plan, todayISO) {
    const settled = todayISO > plan.end;
    let sum = 0;
    for (const entry of plan.entries) {
      const span = entry.spread > 1 ? Math.floor(entry.spread) : 1;
      if (span === 1 || settled) { sum += entry.amount; continue; }
      const passed = days(entry.date, todayISO) - 1;
      if (passed < 0) continue;
      if (passed >= span) { sum += entry.amount; continue; }
      sum += Math.floor(entry.amount / span) * (passed + 1)
        + Math.min(entry.amount % span, passed + 1);
    }
    return sum;
  }

  function snapshot(plan, todayISO = today()) {
    let todaySpent = 0;
    // 拨回时钟后，已有的未来日期账目仍是实支，不在预测中再扣一次。
    for (const entry of plan.entries) todaySpent += share(entry, todayISO);
    const spent = occupied(plan, todayISO);
    const remaining = plan.total + adjustments(plan) - spent;
    const expired = todayISO > plan.end;
    // 计划结束后不再有“今日”的概念，分摊的余下份额已在 occupied 中结清。
    if (expired) todaySpent = 0;
    const started = todayISO >= plan.start;
    const daysLeft = days(started ? todayISO : plan.start, plan.end);
    const limit = started ? quota(remaining + todaySpent, daysLeft) : 0;
    const tomorrow = started ? quota(remaining, daysLeft - 1)
      : addDays(todayISO, 1) === plan.start ? quota(remaining, daysLeft) : 0;
    return {
      remaining, spent, todaySpent, limit,
      left: Math.max(0, limit - todaySpent),
      over: Math.max(0, todaySpent - limit),
      daysLeft, tomorrow, expired
    };
  }

  function schedule(plan, todayISO = today()) {
    if (todayISO >= plan.end) return [];
    let { remaining } = snapshot(plan, todayISO);
    const first = todayISO < plan.start ? plan.start : addDays(todayISO, 1);
    const count = days(first, plan.end);
    const result = [];
    for (let i = 0; i < count; i++) {
      const limit = quota(remaining, count - i);
      result.push({ date: addDays(first, i), limit });
      remaining -= limit;
    }
    return result;
  }

  const Budget = {
    parseMoney, format, today, addDays, days, validDate,
    adjustments, share, occupied, snapshot, schedule
  };
  if (typeof window !== 'undefined') window.Budget = Budget;
  if (typeof module !== 'undefined' && module.exports) module.exports = Budget;
})();
