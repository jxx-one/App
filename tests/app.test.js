'use strict';

// 静态检查界面与脚本的接线，防止离线资源缺失或选择器写错导致运行时崩溃。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const webDir = path.join(__dirname, '..', 'Web');
const read = (name) => fs.readFileSync(path.join(webDir, name), 'utf8');
const html = read('index.html');
const app = read('app.js');
const book = read('book.js');
const budget = read('budget.js');

test('页面引用的样式、脚本与本地图片全部存在', () => {
  const refs = [...html.matchAll(/(?:href|src)="([^"#]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 3);
  for (const ref of refs) {
    assert.ok(!/^(?:https?:)?\/\//.test(ref), `资源必须本地化：${ref}`);
    assert.ok(fs.existsSync(path.join(webDir, ref)), `缺少资源：${ref}`);
  }
});

test('样式表不引用任何远程地址，字体只依赖系统字体', () => {
  const css = read('style.css');
  assert.ok(!/@import|url\(\s*['"]?https?:/.test(css), '样式表不得引入远程资源');
  assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(css));
});

test('脚本按依赖顺序加载，且不使用模块语法', () => {
  const order = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ['budget.js', 'book.js', 'widget.js', 'app.js']);
  for (const [name, source] of [['app.js', app], ['book.js', book], ['budget.js', budget], ['widget.js', read('widget.js')]]) {
    assert.ok(!/^\s*(?:import|export)\s/m.test(source), `${name} 必须是普通脚本`);
    assert.doesNotThrow(() => new Function(source), `${name} 语法错误`);
  }
});
test('页面中的 id 唯一，脚本选择到的每个 id 都真实存在', () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, '存在重复 id');
  const used = new Set([...app.matchAll(/\$\('#([A-Za-z0-9_-]+)'/g)].map((m) => m[1]));
  assert.ok(used.size > 20);
  for (const id of used) assert.ok(ids.includes(id), `app.js 引用了不存在的 #${id}`);
});

test('弹层开关目标与关闭按钮一一对应', () => {
  const sheetIds = [...html.matchAll(/<section class="sheet[^"]*" id="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(sheetIds.sort(), ['expense-sheet', 'expenses-sheet', 'plan-sheet', 'quick-sheet', 'schedule-sheet']);
  for (const id of [...app.matchAll(/openSheet\('([^']+)'\)/g)].map((m) => m[1])) {
    assert.ok(sheetIds.includes(id), `openSheet 目标不存在：${id}`);
  }
  for (const id of [...html.matchAll(/data-close="([^"]+)"/g)].map((m) => m[1])) {
    assert.ok(sheetIds.includes(id), `关闭按钮目标不存在：${id}`);
  }
});

test('金额展示走统一格式化，账本只通过 Book 读写', () => {
  assert.ok(!/toFixed\(/.test(app), '金额不得使用 toFixed，避免浮点误差');
  assert.ok(!/localStorage/.test(app), 'app.js 不应直接访问 localStorage');
  assert.ok(/Book\.empty\(\)/.test(app) && /Book\.save\(/.test(app) && /Book\.load\(/.test(app));
});

test('所有面向用户的静态文案为简体中文或纯符号', () => {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/g, ' ');
  const latinSentences = text.match(/[A-Za-z]{4,}(?:\s+[A-Za-z]{2,})+/g) || [];
  assert.deepEqual(latinSentences, [], `发现未本地化的英文句子：${latinSentences.join(' | ')}`);
});
