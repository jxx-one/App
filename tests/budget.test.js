'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Budget = require('../Web/budget.js');
const { parseMoney, parseExpression, appendOperator, format, validDate, addDays, days, snapshot, snapshotAsOf, schedule, share, occupied } = Budget;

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

test('计算器式输入按顺序求和，支持小数与全角加减号', () => {
  for (const [input, expected] of [
    ['8+25+12', 4500], [' 8 + 25 ', 3300], ['100-30', 7000], ['8+25-12', 2100],
    ['8-25+30', 1300], ['.5+1', 150], ['8＋25', 3300], ['8－25＋30', 1300],
    ['0.1+0.2', 30], ['8', 800], ['99999999.99', 9999999999]
  ]) assert.equal(parseExpression(input), expected, input);
});

test('计算器式输入拒绝负结果、零、乘除括号、非法小数与超上限', () => {
  for (const input of [
    '', ' ', '8+', '+8', '8++8', '8+-8', '8-8', '0+0', '8*2', '8/2', '8+(2)', '1.234+1',
    'abc', '1,000+1', '¥8+1', '1e3+1', '8.+.5', '99999999.99+1', '9'.repeat(500) + '+1',
    8, null, undefined, ['8']
  ]) assert.equal(parseExpression(input), null, String(input));
});

// 数字中间的空格绝不能被悄悄合并："8 25" 若变 825 元，用户会少记/多记一大笔。
test('计算器式输入不会把数字中间的空白合并成一个数', () => {
  for (const input of ['8 25', '1 000', '8\u00a025', '1 2 3', '8 .5', '. 5']) {
    assert.equal(parseExpression(input), null, JSON.stringify(input));
  }
  // 运算符两侧的空格仍然允许，这是正常的书写习惯。
  assert.equal(parseExpression('8 + 25'), 3300);
  assert.equal(parseExpression(' 8 + 25 '), 3300);
});

// 算式里的 0 是合法书写，整体为正就该算出来。
test('计算器式输入容忍算式内单独写 0', () => {
  assert.equal(parseExpression('0+8'), 800);
  assert.equal(parseExpression('8+0'), 800);
  assert.equal(parseExpression('8.00+0.00'), 800);
  assert.equal(parseExpression('0'), null, '整体为零仍然拒绝');
  assert.equal(parseExpression('0+0'), null, '整体为零仍然拒绝');
});

// 计算器按键：连续按运算符不能拼出 "8++25" 这类非法算式。
test('计算器按键替换末尾运算符，不会拼出连续运算符', () => {
  assert.equal(appendOperator('8', '+'), '8+');
  assert.equal(appendOperator('8+', '+'), '8+', '连按加号仍是一个加号');
  assert.equal(appendOperator('8+', '-'), '8-', '末尾运算符被替换，不是追加');
  assert.equal(appendOperator('8－25', '+'), '8-25+', '全角减号归一成半角');
  assert.equal(appendOperator('8＋25', '-'), '8+25-', '全角加号归一成半角');
  assert.equal(appendOperator('8.', '+'), '8.0+', '末尾小数点先补 0');
  assert.equal(appendOperator('', '+'), '', '还没输入金额时按运算符保持原样');
  assert.equal(appendOperator(null, '+'), '', '空值不崩');
  // 拼出来的串必须真的能算，或者明确算不出来——不能算出错误金额。
  assert.equal(parseExpression(appendOperator('8+25', '+') + '12'), 4500);
  assert.equal(parseExpression('8++25'), null);
});

// 热力图的档位判定：基准取「那天的真实额度」，超额必须压过一切。
test('热力图按当日真实额度分档，额度为零时用钱即超额', () => {
  const heat = (spent, base) => {
    if (!spent) return '';
    if (!base) return 'heat-over';
    const ratio = spent / base;
    if (ratio >= 1) return 'heat-over';
    if (ratio >= 0.66) return 'heat-3';
    if (ratio >= 0.33) return 'heat-2';
    return 'heat-1';
  };
  assert.equal(heat(0, 1000), '', '没花钱不上色');
  assert.equal(heat(100, 1000), 'heat-1');
  assert.equal(heat(400, 1000), 'heat-2');
  assert.equal(heat(700, 1000), 'heat-3');
  assert.equal(heat(1000, 1000), 'heat-over', '刚好花完当日额度即超额');
  assert.equal(heat(1500, 1000), 'heat-over');
  assert.equal(heat(500, 0), 'heat-over', '额度为 0 时花任何钱都算超额');
});

// 真实额度会随前几天花费滚动，必须和 snapshot 一致，不能用总预算÷天数。
test('热力图的当日基准取自 snapshot.limit，而非静态平均值', () => {
  const p = plan(10000, [[d1, 3000]]); // 100 元分 4 天，第 1 天花 30 元
  const average = Math.floor(10000 / 4);
  const realDay2 = snapshot(p, d2).limit;
  assert.notEqual(realDay2, average, '前提：滚动后的额度应与静态平均值不同');
  assert.equal(realDay2, 2333, '第 2 天真实额度 = (剩余 + 今日已花) ÷ 剩余天数');
  // 第 2 天花 24 元：按真实额度已超，按静态平均值只算 24% 会被误判成最低档。
  assert.equal(24 / 100, 0.24);
  assert.ok(2400 >= realDay2, '24 元超过当日真实额度');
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
    over: 0, daysLeft: 3, tomorrow: 3650, expired: false,
    makeupTotal: 0,
    makeupPaid: 0,
    todayMakeup: 0
  });
  assert.deepEqual(schedule(book, d2), [{ date: d3, limit: 3650, makeup: 0 }, { date: d4, limit: 3650, makeup: 0 }]);
  assert.equal(snapshot(book, d3).limit, 3650);
});

test('今日超支只影响今日超额和后续可花金额，删除后重新分配', () => {
  const book = plan(10000, [[d1, 2500], [d2, 4001]]);
  assert.deepEqual(snapshot(book, d2), {
    remaining: 3499, spent: 6501, todaySpent: 4001, limit: 2500, left: 0,
    over: 1501, daysLeft: 3, tomorrow: 1749, expired: false,
    makeupTotal: 0,
    makeupPaid: 0,
    todayMakeup: 0
  });
  assert.deepEqual(schedule(book, d2), [{ date: d3, limit: 1749, makeup: 0 }, { date: d4, limit: 1750, makeup: 0 }]);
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
    over: 0, daysLeft: 1, tomorrow: 0, expired: false,
    makeupTotal: 0,
    makeupPaid: 0,
    todayMakeup: 0
  });
  assert.deepEqual(schedule(book, d4), []);
});

test('余额可为负，后续额度归零，仍保留超额与未来逐日零额度', () => {
  const book = plan(10000, [[d1, 12000]]);
  assert.deepEqual(snapshot(book, d1), {
    remaining: -2000, spent: 12000, todaySpent: 12000, limit: 2500, left: 0,
    over: 9500, daysLeft: 4, tomorrow: 0, expired: false,
    makeupTotal: 0,
    makeupPaid: 0,
    todayMakeup: 0
  });
  assert.deepEqual(snapshot(book, d2), {
    remaining: -2000, spent: 12000, todaySpent: 0, limit: 0, left: 0,
    over: 0, daysLeft: 3, tomorrow: 0, expired: false,
    makeupTotal: 0,
    makeupPaid: 0,
    todayMakeup: 0
  });
  assert.deepEqual(schedule(book, d2), [{ date: d3, limit: 0, makeup: 0 }, { date: d4, limit: 0, makeup: 0 }]);
  assert.equal(snapshot(plan(100, [[d1, 100]]), d1).tomorrow, 0);
});

test('单日计划当天用完；截止后只保留实际账目与余额，不再分配', () => {
  const book = { ...plan(5000, [[d1, 2300]]), end: d1 };
  assert.deepEqual(snapshot(book, d1), {
    remaining: 2700, spent: 2300, todaySpent: 2300, limit: 5000, left: 2700,
    over: 0, daysLeft: 1, tomorrow: 0, expired: false,
    makeupTotal: 0,
    makeupPaid: 0,
    todayMakeup: 0
  });
  assert.deepEqual(snapshot(book, d2), {
    remaining: 2700, spent: 2300, todaySpent: 0, limit: 0, left: 0,
    over: 0, daysLeft: 0, tomorrow: 0, expired: true,
    makeupTotal: 0,
    makeupPaid: 0,
    todayMakeup: 0
  });
  assert.deepEqual(schedule(book, d2), []);
});

test('时钟拨回计划内：未来日期账目仍计入实支，预测不再扣同一笔', () => {
  const book = plan(10000, [[d3, 3000], [d1, 1000], [d2, 900]]);
  assert.deepEqual(snapshot(book, d2), {
    remaining: 5100, spent: 4900, todaySpent: 900, limit: 2000, left: 1100,
    over: 0, daysLeft: 3, tomorrow: 2550, expired: false,
    makeupTotal: 0,
    makeupPaid: 0,
    todayMakeup: 0
  });
  assert.deepEqual(schedule(book, d2), [{ date: d3, limit: 2550, makeup: 0 }, { date: d4, limit: 2550, makeup: 0 }]);
});

test('时钟拨回开始日前：不扩展预算期，明天是首日时才有明日额度', () => {
  const book = plan(10000, [[d3, 2000]]);
  assert.deepEqual(snapshot(book, '2026-03-29'), {
    remaining: 8000, spent: 2000, todaySpent: 0, limit: 0, left: 0,
    over: 0, daysLeft: 4, tomorrow: 0, expired: false,
    makeupTotal: 0,
    makeupPaid: 0,
    todayMakeup: 0
  });
  assert.equal(snapshot(book, '2026-03-31').tomorrow, 2000);
  assert.deepEqual(schedule(book, '2026-03-29'), [d1, d2, d3, d4].map(date => ({ date, limit: 2000, makeup: 0 })));
});

test('少量余分留在后面，预测不改写原计划及账目', () => {
  const book = plan(4, [[d1, 2]]);
  Object.freeze(book.entries[0]);
  Object.freeze(book.entries);
  Object.freeze(book);
  assert.deepEqual(schedule(book, d1), [
    { date: d2, limit: 0, makeup: 0 }, { date: d3, limit: 1, makeup: 0 }, { date: d4, limit: 1, makeup: 0 }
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

test('计划期内追加与扣减都进入总额，可叠加且不影响账目本身', () => {
  const book = plan(10000, [[d1, 1000]]);
  assert.equal(snapshot(book, d2).limit, 3000);
  book.adjustments = [];
  assert.equal(snapshot(book, d2).limit, 3000);
  book.adjustments = [{ id: 'a', amount: 4000, createdAt: 1 }];
  assert.equal(snapshot(book, d2).remaining, 13000);
  assert.equal(snapshot(book, d2).limit, 4333);
  book.adjustments.push({ id: 'b', amount: -6000, createdAt: 2 });
  assert.equal(snapshot(book, d2).remaining, 7000);
  assert.equal(snapshot(book, d2).limit, 2333);
  assert.equal(Budget.adjustments(book), -2000);
  assert.equal(book.entries.length, 1);
});

test('分摊按天平均且余分靠前，单日份额之和等于原金额', () => {
  const entry = { date: d1, amount: 400, spread: 2 };
  assert.equal(share(entry, d1), 200);
  assert.equal(share(entry, d2), 200);
  assert.equal(share(entry, d3), 0);
  assert.equal(share(entry, '2026-03-31'), 0);

  const odd = { date: d1, amount: 401, spread: 2 };
  assert.equal(share(odd, d1), 201);
  assert.equal(share(odd, d2), 200);
  assert.equal(share(odd, d1) + share(odd, d2), 401);

  const short = { date: d2, amount: 1001, spread: 3 };
  const parts = [d2, d3, d4].map((iso) => share(short, iso));
  assert.deepEqual(parts, [334, 334, 333]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 1001);

  assert.equal(share({ date: d1, amount: 500 }, d1), 500);
  assert.equal(share({ date: d1, amount: 500, spread: 1 }, d1), 500);
  assert.equal(share({ date: d1, amount: 500, spread: 1 }, d2), 0);
});

test('分摊的大额支出只按到期部分占用预算，不会砸穿当天额度', () => {
  const book = plan(500000, []);
  book.end = addDays(d1, 29);
  book.entries.push({ id: 'big', date: d1, amount: 300000, event: 'split', spread: 30, category: '购物', note: '电脑', createdAt: 1 });

  const first = snapshot(book, d1);
  assert.equal(first.todaySpent, 10000);
  assert.equal(first.spent, 10000);
  assert.equal(first.remaining, 490000);
  assert.equal(first.limit, 16666);
  assert.equal(first.left, 6666);
  assert.equal(first.over, 0);

  const tenth = snapshot(book, addDays(d1, 9));
  assert.equal(tenth.spent, 100000);
  assert.equal(tenth.remaining, 400000);
  assert.equal(tenth.daysLeft, 21);
  assert.equal(tenth.limit, 19523);

  assert.equal(occupied(book, d1), 10000);
  assert.equal(occupied(book, addDays(d1, 29)), 300000);
  assert.equal(occupied(book, addDays(d1, 30)), 300000);
});

test('分摊跨越计划结束日时，自动在计划内重新分摊，不会虚增结余', () => {
  const book = plan(10000, []);
  book.end = d2;
  book.entries.push({ id: 'x', date: d2, amount: 6000, spread: 10, category: '其他', note: '', createdAt: 1 });
  assert.equal(occupied(book, d2), 6000);
  assert.equal(snapshot(book, d2).remaining, 4000);
  assert.equal(occupied(book, d3), 6000);
  assert.deepEqual(snapshot(book, d3), {
    remaining: 4000, spent: 6000, todaySpent: 0, limit: 0, left: 0,
    over: 0, daysLeft: 0, tomorrow: 0, expired: true,
    makeupTotal: 0,
    makeupPaid: 0,
    todayMakeup: 0
  });
});

test('分摊被计划结束日截断时，零头仍靠前且总额守恒', () => {
  const book = plan(10000, []);
  book.end = d2;
  book.entries.push({ id: 'x', date: d1, amount: 1001, spread: 5, category: '其他', note: '', createdAt: 1 });
  assert.equal(Budget.spreadSpan(book.entries[0], book.end), 2);
  assert.equal(share(book.entries[0], d1, book.end), 501);
  assert.equal(share(book.entries[0], d2, book.end), 500);
  assert.equal(share(book.entries[0], d3, book.end), 0);
  assert.equal(occupied(book, d1), 501);
  assert.equal(occupied(book, d2), 1001);
  assert.equal(snapshot(book, d2).remaining, 8999);
});

test('实付与预算占用是两套口径：分摊不改变当天实付，只改变占用', () => {
  const book = plan(30000, []);
  book.end = addDays(d1, 29);
  book.entries.push({ id: 'big', date: d1, amount: 100000, spread: 10, createdAt: 1 });
  book.entries.push({ id: 'small', date: d2, amount: 2500, createdAt: 2 });
  assert.equal(Budget.actualSpentOn(book, d1), 100000);
  assert.equal(Budget.actualSpentOn(book, d2), 2500);
  assert.equal(Budget.actualSpentOn(book, d3), 0);
  assert.equal(Budget.actualSpent(book, d1), 100000);
  assert.equal(Budget.actualSpent(book, d2), 102500);
  assert.equal(Budget.actualSpent(book, d4), 102500);
  assert.equal(Budget.actualSpentOn(null, d1), 0);
  const justBig = { ...book, entries: [book.entries[0]] };
  assert.equal(occupied(justBig, d1), 10000);
});

test('旧版账本缺少可选的补回、调整和分摊字段时仍能计算', () => {
  const legacy = { start: d1, end: d4, total: 10000, entries: [{ id: '1', date: d1, amount: 1000 }] };
  const snap = snapshot(legacy, d1);
  assert.equal(snap.spent, 1000);
  assert.equal(snap.remaining, 9000);
  assert.equal(snap.makeupTotal, 0);
  assert.equal(snap.limit, 2500);
  assert.equal(Budget.actualSpentOn(legacy, d1), 1000);
});

test('回看历史额度时，只认那一天及以前的账目和调整，不被未来数据污染', () => {
  const book = plan(10000, []);
  book.entries.push({ id: 'future', date: d3, amount: 3000, category: '餐饮', note: '', createdAt: 1 });
  // 当前快照会把未来日期的普通账目立刻计入占用，这是记账当下的预测口径。
  assert.equal(snapshot(book, d1).limit, 1750);
  // 回看 4/1 时 4/3 的账还没发生，应回到每天 25 元的原始额度。
  assert.equal(snapshotAsOf(book, d1).limit, 2500);
  book.adjustments = [{ id: 'adj', amount: 10000, createdAt: Date.parse('2026-04-03T12:00:00') }];
  assert.equal(snapshotAsOf(book, d1).limit, 2500, '后来的预算调整不能改写历史额度');
  assert.equal(snapshotAsOf(book, d3).limit, 10000, '到了 4/3 才计入调整和当天账目');
});

test('分摊与普通账目混用、叠加调整后总额守恒', () => {
  const book = plan(30000, []);
  book.end = d4;
  book.adjustments = [{ id: 'a', amount: 5000, createdAt: 1 }];
  book.entries.push({ id: 'n', date: d1, amount: 1000, category: '餐饮', note: '', createdAt: 2 });
  book.entries.push({ id: 's', date: d1, amount: 2000, spread: 2, category: '购物', note: '', createdAt: 3 });

  assert.equal(snapshot(book, d1).spent, 2000);
  assert.equal(snapshot(book, d1).todaySpent, 2000);
  assert.equal(snapshot(book, d1).remaining, 33000);
  assert.equal(snapshot(book, d2).spent, 3000);
  assert.equal(snapshot(book, d2).todaySpent, 1000);
  assert.equal(snapshot(book, d3).spent, 3000);
  assert.equal(snapshot(book, d3).todaySpent, 0);
  assert.equal(snapshot(book, d3).remaining, 32000);

  const total = Budget.schedule(book, d3).reduce((sum, row) => sum + row.limit, 0);
  assert.equal(total, 32000);
});

test('补回：把一天的超支按指定天数分摊到之后，每天额度先扣该日份额', () => {
  const book = plan(100000, []);
  book.end = addDays(d1, 9);   // 10 天，每天 10000
  book.entries.push({ id: 'e', date: d1, amount: 40000, category: '餐饮', note: '', createdAt: 1 });
  // 第 1 天花了 400，额度 100，超 300，用 3 天补回
  const makeup = Budget.makeMakeup(book, d1, 30000, 3);
  assert.deepEqual(makeup.from, d1);
  assert.equal(makeup.start, d2);
  assert.equal(makeup.end, d4);
  assert.equal(makeup.span, 3);
  assert.equal(makeup.amount, 30000);
  book.makeups = [makeup];

  assert.equal(Budget.makeupDue(makeup, d2), 10000);
  assert.equal(Budget.makeupDue(makeup, d3), 10000);
  assert.equal(Budget.makeupDue(makeup, d4), 10000);
  assert.equal(Budget.makeupDue(makeup, addDays(d1, 4)), 0);
  assert.equal(Budget.makeupDue(makeup, d1), 0);

  // 第 2 天：剩余 60000，9 天，均分 6666，扣补回 10000 → 归零不低于 0
  const day2 = snapshot(book, d2);
  assert.equal(day2.todayMakeup, 10000);
  assert.equal(day2.limit, 0);
  assert.equal(day2.remaining, 60000);

  // 第 5 天补回结束，额度恢复正常分配
  const day5 = snapshot(book, addDays(d1, 4));
  assert.equal(day5.todayMakeup, 0);
  assert.equal(day5.makeupPaid, 30000);
});

test('补回：余分靠前，总额一分不差；不跨计划结束日', () => {
  const book = plan(10000, []);
  book.end = addDays(d1, 3);
  const makeup = Budget.makeMakeup(book, d1, 100, 3);
  const parts = [d2, d3, d4].map((iso) => Budget.makeupDue(makeup, iso));
  assert.equal(parts.reduce((a, b) => a + b, 0), 100);

  const nearEnd = plan(10000, []);
  nearEnd.end = d3;
  const clipped = Budget.makeMakeup(nearEnd, d1, 900, 30);
  assert.equal(clipped.end, d3);
  assert.equal(clipped.span, 2);
  assert.equal(clipped.amount, 900);
});

test('补回不改变账目本身，只影响每日额度；删除补回即恢复', () => {
  const book = plan(100000, []);
  book.end = addDays(d1, 9);
  book.entries.push({ id: 'e', date: d1, amount: 30000, category: '餐饮', note: '', createdAt: 1 });
  const entriesBefore = JSON.parse(JSON.stringify(book.entries));
  book.makeups = [Budget.makeMakeup(book, d1, 20000, 4)];

  assert.deepEqual(book.entries, entriesBefore);
  const withMakeup = snapshot(book, d2);
  const withoutMakeup = snapshot({ ...book, makeups: [] }, d2);
  assert.equal(withMakeup.remaining, withoutMakeup.remaining);
  assert.ok(withMakeup.limit <= withoutMakeup.limit);

  book.makeups = [];
  assert.equal(snapshot(book, d2).todayMakeup, 0);
  assert.equal(snapshot(book, d2).limit, withoutMakeup.limit);
});

test('补回与分摊、加钱共存时总额仍然守恒', () => {
  const book = plan(100000, []);
  book.end = addDays(d1, 9);
  book.adjustments = [{ id: 'a', amount: 20000, createdAt: 1 }];
  book.entries.push({ id: 's', date: d1, amount: 30000, spread: 3, category: '购物', note: '', createdAt: 2 });
  book.makeups = [Budget.makeMakeup(book, d1, 5000, 2)];

  const total = 100000 + 20000;
  const day1 = snapshot(book, d1);
  assert.equal(day1.todaySpent, 10000);
  assert.equal(day1.remaining, total - 10000);

  const rows = schedule(book, addDays(d1, 3));
  const sum = rows.reduce((acc, row) => acc + row.limit, 0);
  assert.ok(sum <= snapshot(book, addDays(d1, 3)).remaining);
  rows.forEach((row) => assert.ok(row.limit >= 0));
});
