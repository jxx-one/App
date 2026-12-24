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

  // 计算器式输入：只认数字、小数点和 + -，按顺序算完（不处理乘除和括号）。
  // "8+25+12" => 4500 分；单个金额仍走 parseMoney 的严格规则。
  // 空格只允许出现在运算符两侧（"8 + 25"），数字中间有空格一律判非法：
  // "8 25" 若被并成 "825" 会静默算成 825 元，比直接报错危险得多。
  function parseExpression(text) {
    if (typeof text !== 'string') return null;
    const trimmed = text.trim();
    if (!trimmed) return null;
    const input = trimmed.replace(/[＋﹢]/g, '+').replace(/[－﹣−]/g, '-');
    if (!/^[0-9.]+\s*(?:[+\-]\s*[0-9.]+\s*)*$/.test(input)) return null;
    // 运算符周围的空格可以忽略，数字内部的不行（上面已保证结构）。
    const compact = input.replace(/\s*([+\-])\s*/g, '$1');
    const parts = compact.match(/[+\-]?[0-9.]+/g) || [];
    let total = 0;
    for (const part of parts) {
      const sign = part[0] === '-' ? -1 : 1;
      const digits = part.replace(/^[+\-]/, '');
      // 算式里的 0 是合法书写（"0+8"），但整体结果仍必须为正。
      const cents = parseMoney(digits);
      if (cents == null) {
        if (/^0+(?:\.0{1,2})?$/.test(digits)) continue;
        return null;
      }
      total += sign * cents;
    }
    return total > 0 && total <= 9999999999 ? total : null;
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

  // 分摊不能伸出计划结束日：超出的天不会再有预算可占，按计划内实际可用天数重新均摊。
  // 计划没被改短时（尤其含结束日当天）就是用户选择的天数；旧账本也按这个口径自愈。
  function spreadSpan(entry, planEnd) {
    const requested = entry && entry.spread > 1 ? Math.floor(entry.spread) : 1;
    if (requested <= 1 || !planEnd) return Math.max(1, requested);
    return Math.max(1, Math.min(requested, days(entry.date, planEnd)));
  }

  // 单笔账目在指定日期占用的预算：不分摊时全落在记账当天。
  // 分摊时按天平均，除不尽的零头加在前几天，总额一分不差。
  // 传 planEnd 时会把分摊天数限制在计划内，保证不会把支出留到计划结束之后。
  function share(entry, iso, planEnd) {
    const span = spreadSpan(entry, planEnd);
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
    for (const entry of plan.entries || []) {
      const span = spreadSpan(entry, plan.end);
      if (span === 1 || settled) { sum += entry.amount; continue; }
      const passed = days(entry.date, todayISO) - 1;
      if (passed < 0) continue;
      if (passed >= span) { sum += entry.amount; continue; }
      sum += Math.floor(entry.amount / span) * (passed + 1)
        + Math.min(entry.amount % span, passed + 1);
    }
    return sum;
  }

  // 实际付出去的钱：只看账单日期，不受分摊和预算占用影响。
  // 过去/今天用 actualSpentOn 看某天实付，本期已花用 actualSpent 看截至今天的实付。
  function actualSpentOn(plan, iso) {
    let sum = 0;
    for (const entry of (plan && plan.entries) || []) {
      if (entry.date === iso) sum += entry.amount;
    }
    return sum;
  }

  function actualSpent(plan, throughISO) {
    let sum = 0;
    for (const entry of (plan && plan.entries) || []) {
      if (entry.date <= throughISO) sum += entry.amount;
    }
    return sum;
  }

  // 超额补回：把某一天的超支按指定天数分摊到之后的日子。
  // 记成一条独立记录，可追溯、可删除，不影响账目本身。
  function makeMakeup(plan, dateISO, overCents, spanDays) {
    const start = addDays(dateISO, 1);
    const last = addDays(start, spanDays - 1);
    const capped = last > plan.end ? plan.end : last;
    const span = days(start, capped);
    if (span < 1 || overCents <= 0) return null;
    return {
      id: `${dateISO}-makeup`,
      from: dateISO,
      start,
      end: capped,
      span,
      amount: overCents
    };
  }

  // 某个补回计划在指定日期要扣掉多少（余分靠前，保证总额精确）。
  function makeupDue(makeup, iso) {
    if (!makeup) return 0;
    const offset = days(makeup.start, iso) - 1;
    if (offset < 0 || offset >= makeup.span) return 0;
    const base = Math.floor(makeup.amount / makeup.span);
    return base + (offset < makeup.amount % makeup.span ? 1 : 0);
  }

  // 截至某天，所有补回计划累计应扣多少（含该天）。
  function makeupsBefore(plan, iso) {
    let sum = 0;
    for (const item of plan.makeups || []) {
      const span = item.span || 0;
      if (span < 1) continue;
      const passed = days(item.start, iso);
      if (passed <= 0) continue;
      const n = Math.min(passed, span);
      sum += Math.floor(item.amount / span) * n + Math.min(item.amount % span, n);
    }
    return sum;
  }

  function snapshot(plan, todayISO = today()) {
    let todaySpent = 0;
    // 拨回时钟后，已有的未来日期账目仍是实支，不在预测中再扣一次。
    for (const entry of plan.entries || []) todaySpent += share(entry, todayISO, plan.end);
    const spent = occupied(plan, todayISO);
    const expired = todayISO > plan.end;
    // 计划结束后不再有“今日”的概念，分摊的余下份额已在 occupied 中结清。
    if (expired) todaySpent = 0;

    // 补回不扣“剩余”：超支早已计入 spent。它只是在指定天数里压低当日额度，
    // 让日子先紧后松；这几天少花的钱留在余额里，补回结束后水位自然回到原水平。
    let todayMakeup = 0;
    if (!expired) {
      for (const item of plan.makeups || []) todayMakeup += makeupDue(item, todayISO);
    }
    const makeupPaid = expired ? 0 : makeupsBefore(plan, addDays(todayISO, -1));

    const remaining = plan.total + adjustments(plan) - spent;
    const started = todayISO >= plan.start;
    const daysLeft = days(started ? todayISO : plan.start, plan.end);
    // 先按剩余均分，再减掉今天该补回的份额，不低于 0。
    const limit = started ? Math.max(0, quota(remaining + todaySpent, daysLeft) - todayMakeup) : 0;
    const nextMakeup = addDays(todayISO, 1) === plan.start ? 0
      : (plan.makeups || []).reduce((sum, item) => sum + makeupDue(item, addDays(todayISO, 1)), 0);
    const tomorrow = started
      ? Math.max(0, quota(remaining, daysLeft - 1) - nextMakeup)
      : addDays(todayISO, 1) === plan.start ? Math.max(0, quota(remaining, daysLeft)) : 0;
    return {
      remaining, spent, todaySpent, limit,
      left: Math.max(0, limit - todaySpent),
      over: Math.max(0, todaySpent - limit),
      daysLeft, tomorrow, expired,
      todayMakeup, makeupPaid,
      makeupTotal: (plan.makeups || []).reduce((sum, item) => sum + item.amount, 0)
    };
  }

  function localDateOf(milliseconds) {
    const date = new Date(milliseconds);
    if (!Number.isFinite(date.getTime())) return '';
    return [String(date.getFullYear()).padStart(4, '0'),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')].join('-');
  }

  // 回看某一天：只使用这一天及以前已经存在的账目、调整和补回，
  // 防止后来补记的未来账单或后来的调整改写历史额度。
  function snapshotAsOf(plan, iso) {
    const entries = (plan.entries || []).filter((entry) => entry.date <= iso);
    const adjustments = (plan.adjustments || []).filter((item) => {
      if (item.createdAt == null) return true;
      const created = localDateOf(item.createdAt);
      return !created || created <= iso;
    });
    const makeups = (plan.makeups || []).filter((item) => !item.from || item.from <= iso);
    return snapshot({ ...plan, entries, adjustments, makeups }, iso);
  }

  function schedule(plan, todayISO = today()) {
    if (todayISO >= plan.end) return [];
    let { remaining } = snapshot(plan, todayISO);
    const first = todayISO < plan.start ? plan.start : addDays(todayISO, 1);
    const count = days(first, plan.end);
    const result = [];
    for (let i = 0; i < count; i++) {
      const date = addDays(first, i);
      let due = 0;
      for (const item of plan.makeups || []) due += makeupDue(item, date);
      const limit = Math.max(0, quota(remaining, count - i) - due);
      result.push({ date, limit, makeup: due });
      remaining -= limit;
    }
    return result;
  }

  // 计算器按键拼接：把运算符接到已输入内容末尾。
  // 1) 末尾已有运算符时替换成新按的，不会拼出 "8++25"；
  // 2) 末尾是小数点时先补 0，避免 "8.+25"；
  // 3) 全角加减号统一成半角，和 parseExpression 的口径一致；
  // 4) 还没有金额时按运算符无意义，原样返回。
  function appendOperator(value, op) {
    const current = typeof value === 'string' ? value : '';
    const tail = current.replace(/[＋﹢－﹣−]/g, (ch) => (/[＋﹢]/.test(ch) ? '+' : '-'));
    if (!tail) return current;
    if (/[+\-]$/.test(tail)) return tail.slice(0, -1) + op;
    if (/\.$/.test(tail)) return tail + '0' + op;
    return tail + op;
  }

  const Budget = {
    parseMoney, parseExpression, appendOperator, format, today, addDays, days, validDate,
    adjustments, spreadSpan, share, occupied, actualSpentOn, actualSpent, snapshot, snapshotAsOf, schedule,
    makeMakeup, makeupDue, makeupsBefore
  };
  if (typeof window !== 'undefined') window.Budget = Budget;
  if (typeof module !== 'undefined' && module.exports) module.exports = Budget;
})();
