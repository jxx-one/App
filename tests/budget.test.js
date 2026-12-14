'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Budget = require('../Web/budget.js');
const { parseMoney, format, validDate, addDays, days, snapshot, schedule } = Budget;

function plan(total = 10000, expenses = []) {
  return {
    start: '2026-04-01', end: '2026-04-04', total,
    entries: expenses.map(([date, amount], index) => ({
      id: String(index), date, amount, category: '餐饮', note: '', createdAt: Date.parse(date) + index
    }))
  };
}

const d1 = '2026-04-01', d2 = '2026-04-02', d3 = '2026-04-03', d4 = '2026-04-04';

test('普通脚本和 CommonJS 提供同一套接口；默认日期取本地日历而非 UTC', () => {
  class LocalDate extends Date {
    constructor(...args) { super(...(args.length ? args : ['2026-03-31T16:30:00Z'])); }
    getFullYear() { return 2026; }
    getMonth() { return 3; }
    getDate() { return 1; }
  }
  const context = { window: {}, Date: LocalDate };
  vm.runInNewContext(fs.readFileSync(require.resolve('../Web/budget.js'), 'utf8'), context);
  const browser = context.window.Budget;
  assert.deepEqual(Object.keys(browser).sort(), Object.keys(Budget).sort());
  assert.equal(browser.today(), d1);
  assert.equal(browser.snapshot(plan()).daysLeft, 4);
  assert.equal(browser.schedule(plan())[0].date, d2);
});

test('按十进制字符串精确读到分，含上限和小数简写', () => {
  for (const [input, expected] of [
    ['1', 100], [' 00001.2 ', 120], ['.5', 50], ['.01', 1], ['0.29', 29],
    ['1.15', 115], ['0000000001.01', 101], ['99999999.99', 9999999999]
  ]) assert.equal(parseMoney(input), expected, input);
});

test('拒绝非正金额、超上限、非法字符、浮点表达式与额外小数位，不截断或四舍五入', () => {
  for (const input of [
    '', ' ', '0', '0.00', '.0', '-1', '+1', '1.', '.', '0.001', '1.230', '1.2.3',
    '1,000', '¥2', '1 2', '1e3', '0x10', '１２', 'Infinity', 'NaN', '100000000',
    '100000000.01', '9'.repeat(500), 1, null, undefined, ['1']
  ]) assert.equal(parseMoney(input), null, String(input));
});

test('金额不加币种，固定两位与千分位，负数和负零正确', () => {
  for (const [input, expected] of [
    [0, '0.00'], [-0, '0.00'], [1, '0.01'], [-9, '-0.09'], [1230, '12.30'],
    [99999, '999.99'], [100000, '1,000.00'], [9999999999, '99,999,999.99'],
    [-10000000001, '-100,000,000.01']
  ]) assert.equal(format(input), expected);
});

test('日期校验严格匹配日历，不能将越界日期自动进位', () => {
  for (const iso of ['0001-01-01', '2000-02-29', '2024-02-29', '9999-12-31']) {
    assert.equal(validDate(iso), true, iso);
  }
  for (const iso of [
    null, 0, '', '0000-01-01', '2026-4-01', '2026-04-1', '1900-02-29', '2026-02-29',
    '2026-04-31', '2026-00-01', '2026-13-01', '2026-01-00', '2026-01-32',
    '2026-04-01T00:00:00', ' 2026-04-01', '2026-04-01\n'
  ]) assert.equal(validDate(iso), false, String(iso));
});

test('加减天数和首尾都计入的天数跨年、闰日及夏令时切换仍一致', () => {
  assert.equal(addDays('2023-12-31', 1), '2024-01-01');
  assert.equal(addDays('2024-03-01', -1), '2024-02-29');
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(addDays('2026-03-07', 2), '2026-03-09');
  assert.equal(addDays('2026-10-31', 2), '2026-11-02');
  assert.equal(days('2024-01-01', '2024-12-31'), 366);
  assert.equal(days('2026-03-07', '2026-03-09'), 3);
  assert.equal(days('2026-10-31', '2026-11-02'), 3);
  assert.equal(days(d1, d1), 1);
  assert.equal(days(d4, d1), 0);
});

test('今天额度按开日余额计算，今日多笔不会使今天的额度缩水', () => {
  const book = plan(10000, [[d2, 290], [d1, 1200], [d2, 1210]]);
  assert.deepEqual(snapshot(book, d2), {
    remaining: 7300, spent: 2700, todaySpent: 1500, limit: 2933, left: 1433,
    over: 0, daysLeft: 3, tomorrow: 3650, expired: false
  });
  assert.deepEqual(schedule(book, d2), [{ date: d3, limit: 3650 }, { date: d4, limit: 3650 }]);
  assert.equal(snapshot(book, d3).limit, 3650);
});

test('今日超支只影响今日超额和后续可花金额，删除后重新分配', () => {
  const book = plan(10000, [[d1, 2500], [d2, 4001]]);
  assert.deepEqual(snapshot(book, d2), {
    remaining: 3499, spent: 6501, todaySpent: 4001, limit: 2500, left: 0,
    over: 1501, daysLeft: 3, tomorrow: 1749, expired: false
  });
  assert.deepEqual(schedule(book, d2), [{ date: d3, limit: 1749 }, { date: d4, limit: 1750 }]);
  book.entries.pop();
  assert.equal(snapshot(book, d2).left, 2500);
  assert.equal(snapshot(book, d2).tomorrow, 3750);
  assert.equal(snapshot(book, d3).limit, 3750);
});

test('多日未记账只滚动分配实际余额，不假设过去花完', () => {
  const book = plan(10001);
  assert.equal(snapshot(book, d1).limit, 2500);
  assert.equal(snapshot(book, d3).limit, 5000);
  assert.deepEqual(snapshot(book, d4), {
    remaining: 10001, spent: 0, todaySpent: 0, limit: 10001, left: 10001,
    over: 0, daysLeft: 1, tomorrow: 0, expired: false
  });
  assert.deepEqual(schedule(book, d4), []);
});

test('余额可为负，后续额度归零，仍保留超额与未来逐日零额度', () => {
  const book = plan(10000, [[d1, 12000]]);
  assert.deepEqual(snapshot(book, d1), {
    remaining: -2000, spent: 12000, todaySpent: 12000, limit: 2500, left: 0,
    over: 9500, daysLeft: 4, tomorrow: 0, expired: false
  });
  assert.deepEqual(snapshot(book, d2), {
    remaining: -2000, spent: 12000, todaySpent: 0, limit: 0, left: 0,
    over: 0, daysLeft: 3, tomorrow: 0, expired: false
  });
  assert.deepEqual(schedule(book, d2), [{ date: d3, limit: 0 }, { date: d4, limit: 0 }]);
  assert.equal(snapshot(plan(100, [[d1, 100]]), d1).tomorrow, 0);
});

test('单日计划当天用完；截止后只保留实际账目与余额，不再分配', () => {
  const book = { ...plan(5000, [[d1, 2300]]), end: d1 };
  assert.deepEqual(snapshot(book, d1), {
    remaining: 2700, spent: 2300, todaySpent: 2300, limit: 5000, left: 2700,
    over: 0, daysLeft: 1, tomorrow: 0, expired: false
  });
  assert.deepEqual(snapshot(book, d2), {
    remaining: 2700, spent: 2300, todaySpent: 0, limit: 0, left: 0,
    over: 0, daysLeft: 0, tomorrow: 0, expired: true
  });
  assert.deepEqual(schedule(book, d2), []);
});

test('时钟拨回计划内：未来日期账目仍计入实支，预测不再扣同一笔', () => {
  const book = plan(10000, [[d3, 3000], [d1, 1000], [d2, 900]]);
  assert.deepEqual(snapshot(book, d2), {
    remaining: 5100, spent: 4900, todaySpent: 900, limit: 2000, left: 1100,
    over: 0, daysLeft: 3, tomorrow: 2550, expired: false
  });
  assert.deepEqual(schedule(book, d2), [{ date: d3, limit: 2550 }, { date: d4, limit: 2550 }]);
});

test('时钟拨回开始日前：不扩展预算期，明天是首日时才有明日额度', () => {
  const book = plan(10000, [[d3, 2000]]);
  assert.deepEqual(snapshot(book, '2026-03-29'), {
    remaining: 8000, spent: 2000, todaySpent: 0, limit: 0, left: 0,
    over: 0, daysLeft: 4, tomorrow: 0, expired: false
  });
  assert.equal(snapshot(book, '2026-03-31').tomorrow, 2000);
  assert.deepEqual(schedule(book, '2026-03-29'), [d1, d2, d3, d4].map(date => ({ date, limit: 2000 })));
});

test('少量余分留在后面，预测不改写原计划及账目', () => {
  const book = plan(4, [[d1, 2]]);
  Object.freeze(book.entries[0]);
  Object.freeze(book.entries);
  Object.freeze(book);
  assert.deepEqual(schedule(book, d1), [
    { date: d2, limit: 0 }, { date: d3, limit: 1 }, { date: d4, limit: 1 }
  ]);
  assert.equal(snapshot(book, d1).remaining, 2);
});

test('覆盖 2 至 366 天、大小余额：预测逐日连续、余分靠后，总额完全守恒', () => {
  for (let length = 2; length <= 366; length++) {
    const total = length % 2 ? 9999999999 : length + 13;
    const book = { ...plan(total, [[d1, 13]]), end: addDays(d1, length - 1) };
    const rows = schedule(book, d1);
    const balance = total - 13;
    const base = Math.floor(balance / (length - 1));
    const extra = balance % (length - 1);
    assert.equal(rows.length, length - 1);
    assert.equal(rows[0].limit, snapshot(book, d1).tomorrow);
    assert.equal(rows.at(-1).date, book.end);
    assert.equal(rows.reduce((sum, row) => sum + row.limit, 0), balance);
    rows.forEach(({ date, limit }, i) => {
      assert.equal(date, addDays(d1, i + 1));
      assert.equal(limit, base + (i >= rows.length - extra ? 1 : 0));
    });
  }
});
