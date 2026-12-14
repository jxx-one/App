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

  function snapshot(plan, todayISO = today()) {
    let spent = 0;
    let todaySpent = 0;
    // 拨回时钟后，已有的未来日期账目仍是实支，不在预测中再扣一次。
    for (const entry of plan.entries) {
      spent += entry.amount;
      if (entry.date === todayISO) todaySpent += entry.amount;
    }
    const remaining = plan.total - spent;
    const expired = todayISO > plan.end;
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

  const Budget = { parseMoney, format, today, addDays, days, validDate, snapshot, schedule };
  if (typeof window !== 'undefined') window.Budget = Budget;
  if (typeof module !== 'undefined' && module.exports) module.exports = Budget;
})();
