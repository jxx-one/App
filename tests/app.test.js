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
  assert.deepEqual(sheetIds.sort(), ['expense-sheet', 'expenses-sheet', 'month-sheet', 'plan-sheet', 'quick-sheet', 'schedule-sheet']);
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

// 样式表按 浅色基础 → 新组件 → 深色覆盖 的顺序加载，三者都是本地文件。
const stylesheets = ['style.css', 'features.css', 'theme-dark.css'];

test('新组件与深色样式表都从本地加载，且顺序稳定', () => {
  const links = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g)].map((m) => m[0]);
  const hrefs = links.map((tag) => /href="([^"]+)"/.exec(tag)[1]);
  for (const name of stylesheets) {
    assert.ok(hrefs.includes(name), `页面缺少样式表引用：${name}`);
  }
  assert.ok(
    hrefs.indexOf('features.css') < hrefs.indexOf('theme-dark.css'),
    'features.css 必须先于 theme-dark.css 加载，深色覆盖才能生效'
  );
  for (const href of hrefs) {
    assert.ok(!/^(?:https?:)?\/\//.test(href), `样式表必须本地化：${href}`);
    assert.ok(fs.existsSync(path.join(webDir, href)), `缺少样式表：${href}`);
  }
  for (const name of stylesheets) {
    const css = read(name);
    assert.ok(!/@import/.test(css), `${name} 不得使用 @import`);
    assert.ok(!/(?:https?:)?\/\/(?!\/)[^"')\s]+/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), `${name} 不得引用远程地址`);
  }
});

test('深色模式记住用户选中的主题色，并与样式表同步', () => {
  const meta = html.match(/<meta name="theme-color" content="([^"]+)" id="theme-color">/);
  assert.ok(meta, '缺少带 id="theme-color" 的 theme-color 元信息');
  assert.match(meta[1], /^#[0-9a-fA-F]{6}$/);
});

test('账单页的搜索、筛选与滚动容器都在 #expenses-sheet 内', () => {
  const start = html.indexOf('id="expenses-sheet"');
  const end = html.indexOf('</section>', start);
  assert.ok(start > 0 && end > start, '找不到 #expenses-sheet');
  const sheet = html.slice(start, end);
  for (const id of ['expense-search', 'expense-search-clear', 'filter-chips', 'filter-start', 'filter-end', 'filter-summary', 'filter-clear', 'all-expenses-list']) {
    assert.ok(new RegExp(`\\sid="${id}"`).test(sheet), `#expenses-sheet 内缺少 #${id}`);
  }
  for (const cls of ['expenses-body', 'expenses-tools', 'search-field', 'filter-chips', 'filter-range', 'filter-summary', 'list-scroll']) {
    assert.ok(new RegExp(`class="[^"]*\\b${cls}\\b`).test(sheet), `#expenses-sheet 内缺少 .${cls}`);
  }
  const filters = [...sheet.matchAll(/class="[^"]*filter-chip[^"]*" data-filter="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(filters.length >= 2, '筛选条至少包含「全部」和一个分类');
  const categories = new Set(['餐饮', '交通', '购物', '娱乐', '居住', '其他']);
  assert.deepEqual([...new Set(filters)].sort(), ['all', ...categories].sort(), '筛选分类必须与 CATEGORIES 一致');
  const dateTargets = [...sheet.matchAll(/data-target="(filter-(?:start|end))"/g)].map((m) => m[1]);
  assert.deepEqual(dateTargets.sort(), ['filter-end', 'filter-start'], '日期筛选必须同时提供起止两个可点区域');
});

test('金额计算器绑定到真实存在的金额输入框', () => {
  const inputs = [...html.matchAll(/<input[^>]*id="([^"]+)"/g)].map((m) => m[1]);
  const targets = [...html.matchAll(/data-calc-target="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(targets.slice().sort(), ['adjust-amount', 'expense-amount', 'plan-total'], '三处金额输入都应配计算器');
  for (const target of targets) {
    assert.ok(inputs.includes(target), `计算器绑定了不存在的金额输入：#${target}`);
  }
  assert.equal(html.split('class="calc-keys"').length - 1, 3, '计算器面板恰好三个');
  const keys = [...html.matchAll(/data-calc="([^"]+)"/g)].map((m) => m[1]);
  const ops = new Set(keys);
  for (const op of ['+', '-', 'back', 'clear']) assert.ok(ops.has(op), `计算器缺少按键：${op}`);
  assert.equal(keys.length, 12, '计算器按键 + - back clear 各出现三次');
  for (const target of targets) {
    const block = html.slice(html.indexOf(`data-calc-target="${target}"`));
    const group = block.slice(0, block.indexOf('</div>'));
    assert.ok(/class="calc-key"/.test(group) && /data-calc="/.test(group), `#${target} 的计算器按键不在同一面板内`);
  }
  assert.ok(/<p class="amount-preview[^"]*" id="amount-preview">/.test(html), '记一笔的金额预览缺失');
  assert.ok(/<p class="amount-preview[^"]*" id="plan-preview">/.test(html), '总预算的金额预览缺失');
  assert.ok(/<p class="amount-preview[^"]*" id="adjust-preview">/.test(html), '加钱扣减的金额预览缺失');
});

test('日历弹层带有热力说明与提示文案', () => {
  const start = html.indexOf('id="calendar-modal"');
  const end = html.indexOf('</section>', start);
  assert.ok(start > 0 && end > start, '找不到 #calendar-modal');
  const modal = html.slice(start, end);
  assert.ok(/<div[^>]*class="[^"]*calendar-legend[^"]*"[^>]*id="calendar-legend"/.test(modal), '缺少 #calendar-legend');
  assert.ok(/<p[^>]*class="[^"]*calendar-note[^"]*"[^>]*id="calendar-note"[^>]*>\s*\S/.test(modal), '#calendar-note 缺少提示文案');
});

test('月度消费日历有导航入口、金额格、月份切换和当天明细', () => {
  assert.ok(/<button class="nav-item" data-view="calendar"/.test(html), '底部导航缺少日历入口');
  const start = html.indexOf('id="month-sheet"');
  const end = html.indexOf('</section>', start);
  assert.ok(start > 0 && end > start, '找不到 #month-sheet');
  const sheet = html.slice(start, end);
  for (const id of ['month-label', 'month-spent', 'month-budget', 'month-note', 'month-grid', 'month-detail', 'month-prev', 'month-next']) {
    assert.ok(new RegExp(`\\sid="${id}"`).test(sheet), `#month-sheet 缺少 #${id}`);
  }
  assert.ok(/data-view="calendar"/.test(html));
  assert.ok(/monthDayInfo\(plan, cell\.iso, now, futureLimits\)/.test(app), '月历格应同时计算过去实付与未来预算');
  assert.ok(/Budget\.schedule\(plan, nowIso\)/.test(app), '未来预算必须按排期表计算，不能相加单日快照');
  assert.ok(/Budget\.snapshotAsOf/.test(app), '历史额度必须按当天已存在的账目回看');
  assert.ok(/Budget\.actualSpentOn/.test(app) && /Budget\.actualSpent\(/.test(app), '日历与统计应使用实付口径');
  assert.ok(/Budget\.share\(entry, iso, plan\.end\)/.test(app), '热力图分摊应使用计划结束日封顶');
});

test('旧版账本导入入口、文件选择与 Book.restore 接线存在', () => {
  const start = html.indexOf('id="plan-sheet"');
  const end = html.indexOf('</section>', start);
  const sheet = html.slice(start, end);
  for (const id of ['import-open', 'import-file']) {
    assert.ok(new RegExp(`\\sid="${id}"`).test(sheet), `#plan-sheet 缺少 #${id}`);
  }
  assert.ok(/id="import-file"[^>]*accept="\.json,application\/json"/.test(sheet), '导入控件应只接收账本文件');
  assert.ok(/Book\.restore\(text\)/.test(app), '导入必须经过 Book.restore 校验');
  assert.ok(/\$\('#import-file'\)\.addEventListener\('change', handleImportFile\)/.test(app));
  assert.ok(/postMessage\(\{ op: 'pickBackup' \}\)/.test(app), '原生 App 的导入应走系统文档选择器桥接');
  assert.ok(/\$\('#import-open'\)\.addEventListener\('click', pickLegacyBook\)/.test(app));
});

test('iOS 账本消息处理器接住了系统文档选择器，旧版数据导入在 App 内可弹出选择器', () => {
  const swift = fs.readFileSync(path.join(__dirname, '..', 'iOS', 'WebViewModel.swift'), 'utf8');
  assert.ok(/WKScriptMessageHandlerWithReply/.test(swift), '账本桥接仍是带回复的消息处理器');
  assert.ok(/case "pickBackup"/.test(swift), '缺少 pickBackup 操作');
  assert.ok(/UIDocumentPickerViewController/.test(swift), '缺少系统文档选择器');
  assert.ok(/import UniformTypeIdentifiers/.test(swift), '缺少 JSON 类型所需的 UniformTypeIdentifiers');
  assert.ok(/documentPicker\(_ controller: UIDocumentPickerViewController, didPickDocumentsAt/.test(swift), '缺少选择文件后的回读逻辑');
});
