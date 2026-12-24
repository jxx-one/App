'use strict';

// 旧版账本导入的兼容与防护：只改可选字段的默认值，不丢用户数据。
const test = require('node:test');
const assert = require('node:assert/strict');
const Book = require('../Web/book.js');

test('旧版账本缺少版本号、分摊和快捷按钮时也能导入并补齐默认值', () => {
  const raw = {
    plan: {
      start: '2026-04-01', end: '2026-04-04', total: 10000,
      entries: [{ id: 'e1', date: '2026-04-01', amount: 1000 }]
    }
  };
  const book = Book.restore(JSON.stringify(raw));
  assert.equal(book.version, 1);
  assert.equal(book.plan.start, '2026-04-01');
  assert.equal(book.plan.total, 10000);
  assert.deepEqual(book.plan.entries, [{
    id: 'e1', date: '2026-04-01', amount: 1000,
    category: '其他', note: '', spread: 1, createdAt: 0
  }]);
  assert.deepEqual(book.plan.adjustments, []);
  assert.deepEqual(book.plan.makeups, []);
  assert.equal(book.quicks, undefined);
  assert.deepEqual(book.archives, []);
});

test('当前版本导出的快捷按钮、调整、补回和分摊数据可完整恢复', () => {
  const raw = {
    version: 1,
    plan: {
      start: '2026-04-01', end: '2026-04-30', total: 300000,
      entries: [
        { id: 'big', date: '2026-04-01', amount: 100000, category: '购物', note: '电脑', spread: 10, createdAt: 11, updatedAt: 19 },
        { id: 'small', date: '2026-04-02', amount: 800, category: '餐饮', note: '早餐', spread: 1, createdAt: 12 }
      ],
      adjustments: [{ id: 'a1', amount: 50000, createdAt: 21 }, { id: 'a2', amount: -10000, createdAt: 22 }],
      makeups: [{ id: 'm1', from: '2026-04-01', start: '2026-04-02', end: '2026-04-08', span: 7, amount: 4286, sourceId: 'big' }]
    },
    quicks: [{ id: 'q1', name: '早餐', amount: 800, category: '餐饮' }],
    archives: [{ id: 'old' }]
  };
  const book = Book.restore(raw);
  assert.deepEqual(book.plan.entries.map((entry) => [entry.id, entry.spread, entry.note]), [['big', 10, '电脑'], ['small', 1, '早餐']]);
  assert.equal(book.plan.entries[0].updatedAt, 19, '未知字段（如修改时间）应原样保留');
  assert.deepEqual(book.plan.adjustments, raw.plan.adjustments);
  assert.deepEqual(book.plan.makeups, raw.plan.makeups);
  assert.deepEqual(book.quicks, raw.quicks);
  assert.deepEqual(book.archives, raw.archives);
  assert.deepEqual(Book.restore('\uFEFF' + JSON.stringify(raw)), book, '带 BOM 的 JSON 文件也能导入');
});

test('导入拒绝损坏或不兼容的账本，不会用半截数据覆盖现有账本', () => {
  const base = () => ({
    version: 1,
    plan: { start: '2026-04-01', end: '2026-04-04', total: 10000, entries: [{ id: 'e1', date: '2026-04-01', amount: 1000 }] }
  });
  assert.throws(() => Book.restore('not json'), /文件不是有效的账本数据/);
  assert.throws(() => Book.restore([]), /文件不是有效的账本数据/);
  assert.throws(() => Book.restore({ ...base(), version: 2 }), /版本不受支持/);
  assert.throws(() => Book.restore({ version: 1, plan: null }), /没有预算计划/);

  const badTotal = base();
  badTotal.plan.total = 0;
  assert.throws(() => Book.restore(badTotal), /总金额不正确/);

  const badEntryDate = base();
  badEntryDate.plan.entries[0].date = '2026-04-05';
  assert.throws(() => Book.restore(badEntryDate), /日期不在预算计划内/);

  const badEntryAmount = base();
  badEntryAmount.plan.entries[0].amount = 1.5;
  assert.throws(() => Book.restore(badEntryAmount), /金额不正确/);

  const badSpread = base();
  badSpread.plan.entries[0].spread = 0;
  assert.throws(() => Book.restore(badSpread), /分摊天数不正确/);

  const duplicate = base();
  duplicate.plan.entries.push({ ...duplicate.plan.entries[0] });
  assert.throws(() => Book.restore(duplicate), /编号重复/);

  const tooLong = base();
  tooLong.plan.end = '2027-04-02';
  assert.throws(() => Book.restore(tooLong), /最长只能是 366 天/);

  const badQuick = base();
  badQuick.quicks = [{ id: 'q1', name: '', amount: 800 }];
  assert.throws(() => Book.restore(badQuick), /快捷按钮不正确/);

  const badMakeup = base();
  badMakeup.plan.makeups = [{ id: 'm1', from: '2026-04-01', start: '2026-04-02', end: '2026-04-03', span: 0, amount: 100 }];
  assert.throws(() => Book.restore(badMakeup), /补回记录的天数不正确/);

  const mismatchMakeup = base();
  mismatchMakeup.plan.makeups = [{ id: 'm1', from: '2026-04-01', start: '2026-04-02', end: '2026-04-03', span: 5, amount: 100 }];
  assert.throws(() => Book.restore(mismatchMakeup), /补回记录的天数与起止日期不一致/);

  const hugeAdjustment = base();
  hugeAdjustment.plan.adjustments = [{ id: 'a1', amount: 1e20, createdAt: 1 }];
  assert.throws(() => Book.restore(hugeAdjustment), /预算调整记录不正确/);
});
