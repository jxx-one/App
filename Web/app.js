(function () {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const money = Budget.format;
  const editableMoney = (cents) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
  const icons = { 餐饮: '🍜', 交通: '🚇', 购物: '🛍️', 娱乐: '🎧', 居住: '⌂', 其他: '✦' };
  const CATEGORIES = ['餐饮', '交通', '购物', '娱乐', '居住', '其他'];
  const DEFAULT_QUICKS = [
    { id: 'q-breakfast', name: '早餐', amount: 800, category: '餐饮' },
    { id: 'q-lunch', name: '午餐', amount: 2500, category: '餐饮' },
    { id: 'q-metro', name: '地铁', amount: 500, category: '交通' },
    { id: 'q-coffee', name: '咖啡', amount: 1500, category: '餐饮' }
  ];
  const MAX_QUICKS = 8;
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const safeText = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  // 所有金额输入都支持「8+25+12」这种算式，单个金额与以前完全一致。
  const amountValue = (text) => Budget.parseExpression(text);

  let book = Book.empty();
  let currentCategory = '餐饮';
  let toastTimer;
  let editingId = null;
  let calendarTarget = null;
  let calendarCursor = null;
  let monthCursor = null;
  let monthSelected = '';
  let pendingExpense = null;
  let pendingConfirmAction = null;
  let expenseFilter = { keyword: '', category: 'all', start: '', end: '' };

  const currentPlan = () => book.plan;
  const today = () => Budget.today();
  const isoOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const cnDate = (iso) => {
    if (!Budget.validDate(iso)) return '选择日期';
    const [year, month, day] = iso.split('-');
    return `${Number(year)}年${Number(month)}月${Number(day)}日`;
  };
  const cnShort = (iso) => {
    if (!Budget.validDate(iso)) return '选择日期';
    const [, month, day] = iso.split('-');
    return `${Number(month)}月${Number(day)}日`;
  };
  const dayLabel = (iso) => {
    if (iso === today()) return '今天';
    const date = new Date(`${iso}T12:00:00`);
    return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()];
  };

  function toast(message, undo) {
    const node = $('#toast');
    node.textContent = undo ? `${message} · 点此撤销` : message;
    node.classList.toggle('clickable', Boolean(undo));
    node.classList.add('visible');
    node.onclick = undo ? () => {
      node.onclick = null;
      clearTimeout(toastTimer);
      node.classList.remove('visible');
      undo();
    } : null;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      node.classList.remove('visible');
      node.onclick = null;
    }, undo ? 5200 : 2300);
  }

  async function persist() {
    try { await Book.save(book); return true; }
    catch (error) { toast(error.message || '保存失败，请稍后重试'); return false; }
  }

  /* ---------------- 日期字段与中文日历 ---------------- */

  function setDateField(id, iso) {
    $('#' + id).value = iso;
    const text = $('#' + id + '-text');
    if (text) text.textContent = id === 'expense-date' && iso === today() ? '今天' : cnDate(iso);
    if (id === 'expense-date') updateDayShortcuts();
  }

  function updateDayShortcuts() {
    const value = $('#expense-date').value;
    $$('#day-shortcuts [data-day]').forEach((button) => {
      button.classList.toggle('on', Budget.addDays(today(), Number(button.dataset.day)) === value);
    });
  }

  /* ---------------- 快速记账 ---------------- */

  function quicks() {
    if (!Array.isArray(book.quicks)) book.quicks = DEFAULT_QUICKS.map((item) => ({ ...item }));
    return book.quicks;
  }

  const shortMoney = (cents) => {
    const text = editableMoney(cents);
    return text.endsWith('.00') ? text.slice(0, -3) : text;
  };

  function renderQuick() {
    const items = quicks();
    $('#quick-expenses').innerHTML = items.map((item, index) => (
      `<button type="button" class="quick-chip" data-quick="${index}"><span>${safeText(item.name)}</span><strong>¥${shortMoney(item.amount)}</strong></button>`
    )).join('') + '<button type="button" class="quick-chip add" data-quick="edit"><span>✎</span><span>编辑</span></button>';
  }

  async function quickAdd(index) {
    const item = quicks()[index];
    if (!item || !Number.isFinite(item.amount) || item.amount <= 0) { openQuickEditor(); return; }
    const plan = currentPlan();
    if (!plan) { openSheet('plan-sheet'); toast('请先设定一个预算计划'); return; }
    const date = today();
    if (date < plan.start || date > plan.end) { toast('今天不在计划期内，请手动选择日期'); openSheet('expense-sheet'); return; }
    const snap = Budget.snapshot(plan, date);
    if (snap.todaySpent + item.amount > snap.limit) {
      editingId = null;
      $('#expense-title').textContent = '记一笔';
      $('#expense-submit').innerHTML = '确认记账 <span>→</span>';
      $('#expense-delete').classList.add('hidden');
      $('#expense-amount').value = editableMoney(item.amount);
      $('#expense-note').value = item.name;
      currentCategory = item.category;
      $$('.category-chip').forEach((chip) => chip.classList.toggle('selected', chip.dataset.category === item.category));
      setDateField('expense-date', date);
      setSpread(0);
      openSheet('expense-sheet');
      toast('这笔会超出今天额度，确认后再记');
      return;
    }
    const entry = { id: uid(), date, amount: item.amount, category: item.category, note: item.name, spread: 1, createdAt: Date.now() };
    plan.entries.push(entry);
    if (!await persist()) { plan.entries.pop(); return; }
    render();
    toast(`已记下${item.name} ¥${editableMoney(item.amount)}`, async () => {
      const at = plan.entries.findIndex((item2) => item2.id === entry.id);
      if (at < 0) return;
      const [removed] = plan.entries.splice(at, 1);
      if (!await persist()) plan.entries.splice(at, 0, removed);
      else { render(); toast('已撤销'); }
    });
  }

  /* ---------------- 快捷按钮编辑 ---------------- */

  function quickRow(item) {
    const categories = CATEGORIES.map((name) => (
      `<option value="${name}"${name === item.category ? ' selected' : ''}>${name}</option>`
    )).join('');
    return `<div class="quick-edit-row" data-row="${safeText(item.id)}">
      <input type="text" data-field="name" maxlength="8" value="${safeText(item.name)}" placeholder="名称">
      <input type="text" data-field="amount" class="money" inputmode="decimal" value="${editableMoney(item.amount)}" placeholder="0.00">
      <select data-field="category">${categories}</select>
      <button type="button" class="row-remove" data-remove="${safeText(item.id)}" aria-label="删除这项">×</button>
    </div>`;
  }

  function renderQuickEditor() {
    const items = quicks();
    $('#quick-edit-list').innerHTML = items.length
      ? items.map(quickRow).join('')
      : '<div class="quick-empty">还没有快捷按钮，点下面加一项</div>';
    $('#quick-error').classList.add('hidden');
    $('#quick-add-item').disabled = items.length >= MAX_QUICKS;
  }

  function openQuickEditor() {
    renderQuickEditor();
    openSheet('quick-sheet');
    $('#quick-add-item').disabled = quicks().length >= MAX_QUICKS;
  }

  function collectQuickRows() {
    const rows = $$('#quick-edit-list .quick-edit-row');
    const result = [];
    for (const row of rows) {
      const name = row.querySelector('[data-field="name"]').value.trim();
      const amount = amountValue(row.querySelector('[data-field="amount"]').value);
      const category = row.querySelector('[data-field="category"]').value;
      if (!name && !amount) continue;
      if (!name) return { error: '有一项没写名称' };
      if (!amount) return { error: `「${name}」的金额不对` };
      result.push({ id: row.dataset.row, name, amount, category });
    }
    return { items: result };
  }

  async function saveQuickItems() {
    const { items, error } = collectQuickRows();
    if (error) {
      $('#quick-error').textContent = error;
      $('#quick-error').classList.remove('hidden');
      return;
    }
    const previous = book.quicks;
    book.quicks = items;
    if (!await persist()) { book.quicks = previous; return; }
    closeSheets();
    render();
    toast('快捷按钮已更新');
  }

  function openCalendar(targetId) {
    calendarTarget = targetId;
    const current = $('#' + targetId).value;
    calendarCursor = (Budget.validDate(current) ? current : today()).slice(0, 7);
    $('#calendar-sub').textContent = targetId === 'expense-date' ? '记账日期'
      : targetId === 'plan-start' ? '开始日期'
      : targetId === 'plan-end' ? '结束日期'
      : targetId === 'filter-start' ? '筛选起始日期' : '筛选截止日期';
    renderCalendar();
    $('#calendar-modal').classList.remove('hidden');
  }

  function closeCalendar() {
    $('#calendar-modal').classList.add('hidden');
    calendarTarget = null;
  }

  function renderCalendar() {
    const [year, month] = calendarCursor.split('-').map(Number);
    $('#calendar-month').textContent = `${year}年${month}月`;
    const selected = calendarTarget ? $('#' + calendarTarget).value : '';
    const nowIso = today();
    const cells = [];
    const leading = new Date(year, month - 1, 1).getDay();
    for (let i = leading; i > 0; i--) {
      const date = new Date(year, month - 1, 1 - i);
      cells.push({ iso: isoOf(date), day: date.getDate(), out: true });
    }
    const total = new Date(year, month, 0).getDate();
    for (let day = 1; day <= total; day++) {
      const date = new Date(year, month - 1, day);
      cells.push({ iso: isoOf(date), day, out: false });
    }
    let nextMonthDay = 1;
    while (cells.length % 7 !== 0) {
      const date = new Date(year, month, nextMonthDay++);
      cells.push({ iso: isoOf(date), day: date.getDate(), out: true });
    }
    renderCalendarGrid(cells, selected, nowIso);
  }

  // 日历热力图：按当天实际花掉的钱，相对「那天的真实额度」分四档。
  // 基准必须用 Budget.snapshot(plan, iso).limit，而不是总预算÷天数：
  // 真实额度会随前几天的花费滚动重算，也会被补回压低，两者经常不等。
  function heatOfSpent(spent, base) {
    if (!spent) return '';
    // 额度为 0（预算极小或已扣完）时，只要这天花了钱就算超额。
    if (!base) return 'heat-over';
    const ratio = spent / base;
    // 当天额度完全用完也标记为红色（原有热力图口径，表示今天已经没有余量）。
    if (ratio >= 1) return 'heat-over';
    if (ratio >= 0.66) return 'heat-3';
    if (ratio >= 0.33) return 'heat-2';
    return 'heat-1';
  }

  // 某天的真实额度；计划外或还没开始的日期返回 0，不参与上色。
  function dayLimit(plan, iso) {
    if (!plan || !iso || iso < plan.start || iso > plan.end) return 0;
    // 回看过去时只认那一天已经存在的账目/调整，别让后来的账改写历史额度。
    const snap = iso < today() ? Budget.snapshotAsOf(plan, iso) : Budget.snapshot(plan, iso);
    return snap.limit;
  }

  function renderCalendarGrid(cells, selected, nowIso) {
    const plan = currentPlan();
    // 有没有基准只取决于「计划里有没有可用额度」，与某一天是否为 0 无关。
    const hasPlan = Boolean(plan);
    const spentOn = (iso) => (plan ? plan.entries.reduce((sum, entry) => sum + Budget.share(entry, iso, plan.end), 0) : 0);
    const html = cells.map((cell) => {
      const classes = ['calendar-day'];
      if (cell.out) classes.push('out');
      if (cell.iso === nowIso) classes.push('today');
      if (cell.iso === selected) classes.push('selected');
      const inPlan = hasPlan && !cell.out && cell.iso >= plan.start && cell.iso <= plan.end;
      const spent = inPlan ? spentOn(cell.iso) : 0;
      const actual = inPlan ? Budget.actualSpentOn(plan, cell.iso) : 0;
      const heat = inPlan ? heatOfSpent(spent, dayLimit(plan, cell.iso)) : '';
      if (heat) classes.push(heat);
      const label = heat
        ? cnDate(cell.iso) + '，实付 ¥' + money(actual) + '，预算占用 ¥' + money(spent)
        : cnDate(cell.iso);
      return '<button type="button" class="' + classes.join(' ') + '" data-iso="' + cell.iso + '" aria-label="' + label + '">' + cell.day + '</button>';
    }).join('');
    $('#calendar-grid').innerHTML = html;
    $('#calendar-legend').classList.toggle('hidden', !hasPlan);
    $('#calendar-note').textContent = hasPlan
      ? '颜色按当天预算占用的多少分档，红色表示占用超过了当天额度；想看每天实付请打开「日历」。'
      : '选择日期后，日余会把账单记到这一天。';
  }

  function shiftMonth(delta) {
    const [year, month] = calendarCursor.split('-').map(Number);
    const date = new Date(year, month - 1 + delta, 1);
    calendarCursor = isoOf(date).slice(0, 7);
    renderCalendar();
  }

  function pickDate(iso) {
    if (!calendarTarget || !Budget.validDate(iso)) return;
    const target = calendarTarget;
    closeCalendar();
    if (target === 'filter-start' || target === 'filter-end') { setFilterDate(target, iso); return; }
    setDateField(target, iso);
    if (target === 'expense-date') { updateSpreadLimit(); updateOverWarning(); }
  }

  /* ---------------- 月度消费日历 ---------------- */

  function monthCells(cursor) {
    const [year, month] = cursor.split('-').map(Number);
    const cells = [];
    const leading = new Date(year, month - 1, 1).getDay();
    for (let i = leading; i > 0; i--) {
      const date = new Date(year, month - 1, 1 - i);
      cells.push({ iso: isoOf(date), day: date.getDate(), out: true });
    }
    const total = new Date(year, month, 0).getDate();
    for (let day = 1; day <= total; day++) {
      cells.push({ iso: isoOf(new Date(year, month - 1, day)), day, out: false });
    }
    let next = 1;
    while (cells.length % 7 !== 0) {
      const date = new Date(year, month, next++);
      cells.push({ iso: isoOf(date), day: date.getDate(), out: true });
    }
    return { year, month, cells };
  }

  function monthInPlan(plan, iso) {
    return Boolean(plan && iso >= plan.start && iso <= plan.end);
  }

  function monthOccupiedOn(plan, iso) {
    return plan ? (plan.entries || []).reduce((sum, entry) => sum + Budget.share(entry, iso, plan.end), 0) : 0;
  }

  // 未来每天的预算必须按“从今天往后逐日排期”算，不能用每个未来日期的单日快照相加。
  function monthFutureLimits(plan, nowIso) {
    const limits = new Map();
    if (plan) {
      for (const row of Budget.schedule(plan, nowIso)) limits.set(row.date, row.limit);
    }
    return limits;
  }

  // 过去和今天看实付，未来看当天预算；大额分摊与补回会通过 schedule 更新未来每天的额度。
  function monthDayInfo(plan, iso, nowIso, futureLimits) {
    const inPlan = monthInPlan(plan, iso);
    if (iso <= nowIso) {
      const actual = plan ? Budget.actualSpentOn(plan, iso) : 0;
      return {
        kind: iso === nowIso ? 'today' : 'past',
        value: inPlan || actual > 0 ? actual : null,
        actual, inPlan,
        limit: inPlan ? dayLimit(plan, iso) : null
      };
    }
    const limit = inPlan && futureLimits.has(iso) ? futureLimits.get(iso) : null;
    return { kind: 'future', value: limit, actual: 0, inPlan, limit };
  }

  function shiftMonthView(delta) {
    const [year, month] = monthCursor.split('-').map(Number);
    const date = new Date(year, month - 1 + delta, 1);
    monthCursor = isoOf(date).slice(0, 7);
    monthSelected = '';
    renderMonth();
  }

  function renderMonthDetail(plan, iso, nowIso, futureLimits) {
    const node = $('#month-detail');
    if (!iso) {
      node.innerHTML = '<p class="month-detail-empty">点一天，查看当天花了多少、预算还剩多少。</p>';
      return;
    }
    const inPlan = monthInPlan(plan, iso);
    const future = iso > nowIso;
    const entries = plan ? (plan.entries || []).filter((entry) => entry.date === iso).sort(expenseCompare) : [];
    const actual = plan ? Budget.actualSpentOn(plan, iso) : 0;
    const occupied = monthOccupiedOn(plan, iso);
    const limit = !inPlan ? null
      : future ? (futureLimits && futureLimits.has(iso) ? futureLimits.get(iso) : null)
      : dayLimit(plan, iso);
    const limitText = limit == null ? '—' : `¥${money(limit)}`;
    const parts = [];
    if (future) {
      if (inPlan) {
        parts.push(`<div class="month-detail-stats"><div><span>当天预算</span><strong>${limitText}</strong></div></div>`);
      } else {
        parts.push('<p class="month-detail-empty">这一天不在预算计划里。</p>');
      }
    } else {
      if (!inPlan) {
        parts.push(`<div class="month-detail-stats"><div><span>实付</span><strong>¥${money(actual)}</strong></div></div>`);
        parts.push('<p class="month-detail-empty">这一天不在预算计划里。</p>');
      } else {
        parts.push(`<div class="month-detail-stats"><div><span>实付</span><strong>¥${money(actual)}</strong></div><div><span>预算占用</span><strong>¥${money(occupied)}</strong></div><div><span>当天额度</span><strong>¥${money(limit)}</strong></div></div>`);
        if (occupied > limit) parts.push(`<p class="month-detail-over">当天预算已超 ¥${money(occupied - limit)}</p>`);
      }
    }
    if (entries.length) {
      parts.push(entries.map((entry) => {
        const note = entry.note ? ` · ${safeText(entry.note)}` : '';
        const tag = entry.spread > 1 ? `　分摊 ${entry.spread} 天` : '';
        return `<button type="button" class="month-entry" data-edit="${safeText(entry.id)}">
          <span class="month-entry-name">${safeText(entry.category || '其他')}${note}${tag}</span>
          <strong>¥${money(entry.amount)}</strong>
        </button>`;
      }).join(''));
    } else {
      parts.push(`<p class="month-detail-empty">${future ? '这一天还没有账单。' : '这一天没有账单。'}</p>`);
    }
    node.innerHTML = `<div class="month-detail-head"><strong>${cnDate(iso)}</strong><span>${future ? '未来' : iso === nowIso ? '今天' : '过去'}</span></div>` + parts.join('');
  }

  function renderMonth() {
    if (!monthCursor) monthCursor = today().slice(0, 7);
    const { year, month, cells } = monthCells(monthCursor);
    const plan = currentPlan();
    const now = today();
    $('#month-label').textContent = `${year}年${month}月`;

    let monthSpent = 0;
    let futureBudget = 0;
    const futureLimits = monthFutureLimits(plan, now);
    for (const cell of cells) {
      if (cell.out) continue;
      const info = monthDayInfo(plan, cell.iso, now, futureLimits);
      if (cell.iso <= now) monthSpent += info.actual || 0;
      else if (info.inPlan) futureBudget += info.value || 0;
    }
    $('#month-spent').textContent = `¥${money(monthSpent)}`;
    $('#month-budget').textContent = plan ? `¥${money(futureBudget)}` : '—';
    $('#month-note').textContent = plan
      ? '过去的格子显示实付，未来的格子显示当天预算；大额分摊和补回都会更新未来预算。'
      : '先设定预算计划，才能显示未来每天的预算。';

    const html = cells.map((cell) => {
      if (cell.out) {
        return `<button type="button" class="month-day out" tabindex="-1" aria-hidden="true" disabled><span class="month-day-num">${cell.day}</span><span class="month-day-amount"></span></button>`;
      }
      const info = monthDayInfo(plan, cell.iso, now, futureLimits);
      const classes = ['month-day', info.kind];
      if (cell.iso === monthSelected) classes.push('selected');
      const valueText = info.value == null ? '' : `¥${shortMoney(info.value)}`;
      const label = info.value == null
        ? cnDate(cell.iso)
        : `${cnDate(cell.iso)}，${info.kind === 'future' ? '当天预算' : '实付'} ¥${money(info.value)}`;
      return `<button type="button" class="${classes.join(' ')}" data-iso="${cell.iso}" aria-label="${label}"><span class="month-day-num">${cell.day}</span><span class="month-day-amount">${valueText}</span></button>`;
    }).join('');
    $('#month-grid').innerHTML = html;
    renderMonthDetail(plan, monthSelected, now, futureLimits);
  }

  /* ---------------- 分摊 ---------------- */

  function maxSpreadDays() {
    const plan = currentPlan();
    const date = $('#expense-date').value;
    if (!plan || !Budget.validDate(date)) return 0;
    // 计划最后一天只剩 1 天，不能分摊；绝不允许分摊伸出计划结束日。
    return Math.min(366, Budget.days(date, plan.end));
  }

  function spreadOn() { return $('#spread-toggle').getAttribute('aria-expanded') === 'true'; }

  function applySpreadState(on) {
    $('#spread-toggle').setAttribute('aria-expanded', on ? 'true' : 'false');
    $('#spread-panel').classList.toggle('hidden', !on);
  }

  function setSpread(days) {
    const max = maxSpreadDays();
    const on = Number(days) >= 2 && max >= 2;
    applySpreadState(on);
    $('#expense-spread').value = on ? Math.min(Number(days), max) : 7;
    updateSpreadLimit();
    updateOverWarning();
  }

  function updateSpreadLimit() {
    const max = maxSpreadDays();
    const input = $('#expense-spread');
    input.max = String(Math.max(2, max));
    if (spreadOn()) {
      if (max < 2) {
        // 日期改到最后一天（或计划外）时自动撤销分摊，避免留下伸出计划外的份额。
        applySpreadState(false);
        input.value = '7';
        const plan = currentPlan();
        const date = $('#expense-date').value;
        toast(plan && Budget.validDate(date) && (date < plan.start || date > plan.end)
          ? '日期需在计划期内，已取消分摊'
          : '计划只剩这一天，已取消分摊');
      } else if (parseInt(input.value, 10) > max) {
        input.value = String(max);
      }
    }
    updateSpreadHint();
  }

  function updateSpreadHint() {
    const amount = amountValue($('#expense-amount').value);
    const plan = currentPlan();
    const date = $('#expense-date').value;
    const max = maxSpreadDays();
    if (!plan || !Budget.validDate(date)) {
      $('#spread-hint').textContent = '先设定预算计划';
      return;
    }
    if (date < plan.start || date > plan.end) {
      $('#spread-hint').textContent = '日期需在计划期内';
      return;
    }
    if (max < 2) { $('#spread-hint').textContent = '计划最后一天不能分摊'; return; }
    const raw = parseInt($('#expense-spread').value, 10) || 7;
    const days = Math.max(2, Math.min(raw, max, 366));
    // 余分加在靠前的日子，首日份额就是向上取整；提示按首日口径，别让今天已花对不上。
    const each = Math.ceil(amount / days);
    const cap = max < 366 ? `（最多 ${max} 天）` : '';
    $('#spread-hint').textContent = amount ? `每天约 ¥${money(each)}${cap}` : `每天约 ¥0.00${cap}`;
  }

  /* ---------------- 渲染 ---------------- */

  function expenseCompare(a, b) { return b.date.localeCompare(a.date) || b.createdAt - a.createdAt; }

  function renderExpense(entry, removable) {
    const date = entry.date === today() ? '今天' : cnShort(entry.date);
    const category = safeText(entry.category || '其他');
    const note = entry.note ? ` · ${safeText(entry.note)}` : '';
    const tag = entry.spread > 1 ? `<span class="expense-spread-tag">分摊 ${entry.spread} 天</span>` : '';
    const meta = entry.spread > 1 ? `${date} · ${category} · 每天约 ¥${money(Budget.share(entry, entry.date, currentPlan() && currentPlan().end))}` : `${date} · ${category}`;
    return `<article class="expense-row editable" data-edit="${safeText(entry.id)}" role="button" tabindex="0">
      <div class="expense-symbol">${icons[entry.category] || '✦'}</div>
      <div class="expense-main"><div class="expense-title">${category}${note}${tag}</div><div class="expense-meta">${meta}</div></div>
      <div class="expense-value">−¥${money(entry.amount)}</div>
      ${removable ? `<button class="delete-expense" data-delete="${safeText(entry.id)}" aria-label="删除这笔">×</button>` : '<span></span>'}
    </article>`;
  }

  function renderForecast(plan, snap) {
    const list = $('#forecast-list');
    if (!plan) { list.innerHTML = ''; $('#forecast-empty').classList.remove('hidden'); return; }
    $('#forecast-empty').classList.add('hidden');
    const rows = [];
    const now = today();
    if (now >= plan.start && now <= plan.end) rows.push({ date: now, limit: snap.limit, today: true });
    rows.push(...Budget.schedule(plan, now).slice(0, 3));
    if (!rows.length) {
      list.innerHTML = `<div class="forecast-row"><div class="forecast-day">✓</div><div><div class="forecast-date">计划已结束</div><div class="forecast-weekday">总结本期账单</div></div><div class="forecast-limit">¥${money(snap.remaining)}<span class="forecast-label">本期结余</span></div></div>`;
      return;
    }
    const maxLimit = Math.max(1, ...rows.map((row) => row.limit));
    list.innerHTML = rows.map((row) => {
      const isToday = Boolean(row.today);
      const bar = Math.min(100, Math.round((row.limit / maxLimit) * 100));
      const label = isToday ? '今日额度' : `${dayLabel(row.date)} · ${cnShort(row.date)}`;
      const note = isToday && snap.over > 0 ? `已超 ¥${money(snap.over)}` : isToday ? `还能花 ¥${money(snap.left)}` : '预计可用';
      return `<div class="forecast-row"><div class="forecast-day">${isToday ? '今' : cnShort(row.date).replace('月', '/').replace('日', '')}</div><div><div class="forecast-date">${label}</div><div class="forecast-track"><span style="width:${bar}%"></span></div></div><div class="forecast-limit">¥${money(row.limit)}<span class="forecast-label">${note}</span></div></div>`;
    }).join('');
  }

  function render() {
    const plan = currentPlan();
    const now = today();
    const snap = plan ? Budget.snapshot(plan, now) : null;
    $('#date-label').textContent = cnShort(now);
    $('#days-label').textContent = plan ? (snap.expired ? '计划已结束' : snap.daysLeft ? `还有 ${snap.daysLeft} 天` : '等待计划开始') : '还没有预算计划';

    const active = plan && now >= plan.start && now <= plan.end;
    const amountNode = $('#hero-amount');
    if (active) {
      amountNode.classList.remove('text-mode');
      $('#hero-title').textContent = snap.over > 0 ? '今天已超出' : '今天还能花';
      $('#hero-currency').textContent = '¥';
      $('#hero-limit').textContent = money(snap.over > 0 ? snap.over : snap.left);
    } else if (plan && snap.expired) {
      amountNode.classList.remove('text-mode');
      $('#hero-title').textContent = '本期结余';
      $('#hero-currency').textContent = snap.remaining < 0 ? '-¥' : '¥';
      $('#hero-limit').textContent = money(Math.abs(snap.remaining));
    } else {
      amountNode.classList.add('text-mode');
      $('#hero-title').textContent = '预算尚未开始';
      $('#hero-currency').textContent = '';
      $('#hero-limit').textContent = plan ? `${Number(plan.start.slice(5, 7))}月${Number(plan.start.slice(8))}日开始` : '先设一笔预算';
    }

    $('#hero-subtitle').textContent = !plan ? '设定一笔总预算，日余帮你安排每天的节奏。'
      : snap.expired ? `本期共花 ¥${money(Budget.actualSpent(plan, now))}，记下的账单都在这里。`
      : now < plan.start ? `从 ${cnDate(plan.start)} 开始 · 总预算 ¥${money(plan.total + Budget.adjustments(plan))}`
      : snap.over > 0 ? `今天超了 ¥${money(snap.over)}，明日额度已经为你重新安排。`
      : `预算还剩 ¥${money(Math.max(0, snap.remaining))} · ${cnShort(plan.start)} — ${cnShort(plan.end)}`;

    const spent = snap ? snap.spent : 0;
    const actualTotal = plan ? Budget.actualSpent(plan, now) : 0;
    const actualToday = plan ? Budget.actualSpentOn(plan, now) : 0;
    const total = plan ? plan.total + Budget.adjustments(plan) : 0;
    $('#progress-spent').textContent = `预算已用 ¥${money(spent)}`;
    $('#progress-total').textContent = `共 ¥${money(total)}`;
    $('#progress-fill').style.width = `${total > 0 ? Math.min(100, spent / total * 100) : 0}%`;
    // “已花”按实付：分摊只是预算占用方式，不应把 1000 元写成已花 100 元。
    $('#spent-amount').textContent = money(actualTotal);
    $('#today-spent').textContent = money(actualToday);
    $('#spent-note').textContent = snap ? (snap.remaining < 0 ? `预算已超 ¥${money(-snap.remaining)}` : `预算还剩 ¥${money(snap.remaining)}`) : '还没有记录';
    $('#today-note').textContent = snap && snap.over > 0 ? `今日预算超额 ¥${money(snap.over)}` : snap ? `今日预算还剩 ¥${money(snap.left)}` : '保持得很好';
    $('#days-left').textContent = snap ? snap.daysLeft : '—';
    $('#over-amount').textContent = money(snap ? snap.over : 0);
    $('#over-note').textContent = snap && snap.over > 0 ? '已重新安排后续额度' : '没有超额';

    renderForecast(plan, snap);
    renderQuick();

    const entries = plan ? [...plan.entries].sort(expenseCompare) : [];
    $('#recent-list').innerHTML = entries.slice(0, 4).map((entry) => renderExpense(entry, false)).join('');
    $('#recent-empty').classList.toggle('hidden', entries.length > 0);
    $('#recent-list').classList.toggle('hidden', entries.length === 0);
    $('#show-all-expenses').classList.toggle('hidden', entries.length < 5);
    $('#plan-open-secondary').classList.toggle('hidden', !plan);
    const subtitle = $('#hero-subtitle').textContent;
    if (snap && snap.todayMakeup > 0) $('#hero-subtitle').textContent = `${subtitle} · 今天补回 ¥${money(snap.todayMakeup)}`;
    if (window.WidgetBridge) window.WidgetBridge.publish(plan, snap, now);

    // 日历若正开着，账目或“今天”变了也要跟着重画，避免看到陈旧的热力图。
    if (!$('#calendar-modal').classList.contains('hidden')) renderCalendar();
    if (!$('#month-sheet').classList.contains('hidden')) renderMonth();
  }

  /* ---------------- 弹层 ---------------- */

  function openSheet(id) {
    $$('.sheet').forEach((sheet) => sheet.classList.add('hidden'));
    $('#scrim').classList.remove('hidden');
    $('#' + id).classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    if (id === 'expense-sheet') {
      if (!editingId) setDateField('expense-date', today());
      updateSpreadLimit();
      updateOverWarning();
      setTimeout(() => $('#expense-amount').focus({ preventScroll: true }), 200);
    }
    if (id === 'plan-sheet') fillPlanForm();
    if (id === 'month-sheet') {
      monthCursor = today().slice(0, 7);
      monthSelected = today();
      renderMonth();
    }
    if (id === 'expenses-sheet') {
      expenseFilter = { keyword: '', category: 'all', start: '', end: '' };
      renderAllExpenses();
    }
  }

  function closeSheets() {
    $$('.sheet').forEach((sheet) => sheet.classList.add('hidden'));
    $('#scrim').classList.add('hidden');
    document.body.style.overflow = '';
    // 弹层都关掉后露出的是首页，底部导航也回到“概览”，避免还亮着刚关掉的页签。
    setActiveNav('home');
  }

  function fillPlanForm() {
    const plan = currentPlan();
    const now = today();
    $('#plan-total').value = plan ? editableMoney(plan.total) : '';
    setDateField('plan-start', plan ? plan.start : now);
    setDateField('plan-end', plan ? plan.end : Budget.addDays(now, 29));
    $('#plan-error').classList.add('hidden');
    $('#reset-plan').classList.toggle('hidden', !plan);
    const block = $('#adjust-block');
    block.classList.toggle('hidden', !plan);
    if (plan) {
      const delta = Budget.adjustments(plan);
      $('#adjust-total').textContent = `¥${money(plan.total + delta)}`;
      $('#adjust-delta').textContent = `${delta >= 0 ? '+' : '-'}¥${money(Math.abs(delta))}`;
      const count = (plan.adjustments || []).length;
      $('#adjust-note').textContent = count ? `已调整 ${count} 次，剩余和每日额度会跟着变化。` : '中途发工资、临时调整，都可以加进来。';
    }
  }

  /* ---------------- 全部账单：搜索、分类与日期筛选 ---------------- */

  const filterEmpty = () => !expenseFilter.keyword && expenseFilter.category === 'all' && !expenseFilter.start && !expenseFilter.end;

  // 关键词同时匹配备注、分类和金额（「12」「12.5」都能搜到），忽略大小写与首尾空格。
  function matchKeyword(entry, keyword) {
    if (!keyword) return true;
    const text = keyword.toLowerCase();
    const amount = editableMoney(entry.amount);
    return [entry.category, entry.note, amount, '¥' + amount].some((field) =>
      String(field == null ? '' : field).toLowerCase().includes(text));
  }

  function filterEntries(entries) {
    return entries.filter((entry) => {
      if (expenseFilter.category !== 'all' && entry.category !== expenseFilter.category) return false;
      if (expenseFilter.start && entry.date < expenseFilter.start) return false;
      if (expenseFilter.end && entry.date > expenseFilter.end) return false;
      return matchKeyword(entry, expenseFilter.keyword);
    });
  }

  function syncFilterTools() {
    // 只在内容不一致时回填，避免打字时把光标顶到末尾。
    const search = $('#expense-search');
    if (search.value !== expenseFilter.keyword) search.value = expenseFilter.keyword;
    $('#expense-search-clear').classList.toggle('hidden', !expenseFilter.keyword);
    $$('#filter-chips .filter-chip').forEach((chip) => chip.classList.toggle('on', chip.dataset.filter === expenseFilter.category));
    $('#filter-start').value = expenseFilter.start;
    $('#filter-end').value = expenseFilter.end;
    $('#filter-start-text').textContent = expenseFilter.start ? cnShort(expenseFilter.start) : '不限日期';
    $('#filter-end-text').textContent = expenseFilter.end ? cnShort(expenseFilter.end) : '不限日期';
    $('#filter-clear').classList.toggle('hidden', filterEmpty());
  }

  function renderAllExpenses() {
    const all = currentPlan() ? [...currentPlan().entries].sort(expenseCompare) : [];
    const entries = filterEntries(all);
    syncFilterTools();
    if (!entries.length) {
      $('#all-expenses-list').innerHTML = all.length
        ? '<div class="no-records">没有符合条件的账单</div>'
        : '<div class="no-records">目前还没有账单</div>';
    } else {
      $('#all-expenses-list').innerHTML = entries.map((entry) => renderExpense(entry, true)).join('');
    }
    const sum = entries.reduce((total, entry) => total + entry.amount, 0);
    $('#filter-summary').textContent = all.length
      ? '筛出 ' + entries.length + ' / ' + all.length + ' 笔 · 合计 ¥' + money(sum)
      : '暂无账单';
  }

  function setFilterDate(field, iso) {
    if (field === 'filter-start') expenseFilter.start = iso;
    else expenseFilter.end = iso;
    if (expenseFilter.start && expenseFilter.end && expenseFilter.start > expenseFilter.end) {
      if (field === 'filter-start') expenseFilter.end = expenseFilter.start;
      else expenseFilter.start = expenseFilter.end;
      toast('起止日期已自动对齐');
    }
    renderAllExpenses();
  }

  function renderAllSchedule() {
    const plan = currentPlan();
    if (!plan) { $('#all-schedule-list').innerHTML = '<div class="no-records">请先设置预算计划</div>'; return; }
    const now = today();
    const snap = Budget.snapshot(plan, now);
    const rows = [];
    if (now >= plan.start && now <= plan.end) rows.push({ date: now, limit: snap.limit, today: true });
    rows.push(...Budget.schedule(plan, now));
    $('#schedule-caption').textContent = now < plan.start ? `计划从 ${cnDate(plan.start)} 开始 · 共 ${Budget.days(plan.start, plan.end)} 天`
      : snap.expired ? `计划已结束 · 本期实际花费 ¥${money(snap.spent)}`
      : `剩余 ${snap.daysLeft} 天 · 预计结余 ¥${money(Math.max(0, snap.remaining))}`;
    $('#all-schedule-list').innerHTML = rows.length ? rows.map((row) => `<div class="schedule-table-row ${row.today ? 'today-row' : ''}"><div class="schedule-table-date">${row.today ? '今 ·' : cnShort(row.date)}</div><div class="schedule-table-week">${row.today ? `今日已花 ¥${money(snap.todaySpent)}` : dayLabel(row.date)}</div><div class="schedule-table-value">¥${money(row.limit)}</div></div>`).join('') : '<div class="no-records">计划结束后没有后续额度</div>';
  }

  function setActiveNav(name) { $$('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.view === name)); }

  function changeNav(name) {
    setActiveNav(name);
    if (name === 'plan') openSheet('plan-sheet');
    else if (name === 'expenses') openSheet('expenses-sheet');
    else if (name === 'calendar') openSheet('month-sheet');
    else closeSheets();
  }

  /* ---------------- 记账 / 修改 ---------------- */

  function updateOverWarning() {
    const amount = amountValue($('#expense-amount').value);
    const date = $('#expense-date').value;
    const plan = currentPlan();
    const warning = $('#expense-warning');
    if (!amount || !date || !plan || date !== today() || date < plan.start || date > plan.end) {
      warning.classList.add('hidden');
      return;
    }
    const others = plan.entries.filter((entry) => entry.id !== editingId);
    const before = Budget.snapshot(plan, date);
    const preview = Budget.snapshot({ ...plan, entries: [...others, { id: 'preview', date, amount, spread: currentSpread(), category: currentCategory, note: '', createdAt: 0 }] }, date);
    const extra = Math.max(0, preview.over - before.over);
    warning.classList.toggle('hidden', extra <= 0);
    if (extra > 0) $('#expense-warning-copy').textContent = `本笔记入后今日共超出 ¥${money(extra)}，之后每天的额度会自动重算。`;
  }

  function currentSpread() {
    if (!spreadOn()) return 1;
    const days = parseInt($('#expense-spread').value, 10);
    return Number.isFinite(days) && days >= 2 ? Math.min(days, Math.max(1, maxSpreadDays())) : 1;
  }

  function resetExpenseForm() {
    editingId = null;
    $('#expense-form').reset();
    currentCategory = '餐饮';
    $$('.category-chip').forEach((chip) => chip.classList.toggle('selected', chip.dataset.category === '餐饮'));
    setDateField('expense-date', today());
    setSpread(0);
    $('#expense-title').textContent = '记一笔';
    $('#expense-submit').innerHTML = '确认记账 <span>→</span>';
    $('#expense-delete').classList.add('hidden');
    $('#expense-warning').classList.add('hidden');
  }

  function openExpenseEditor(id) {
    const plan = currentPlan();
    if (!plan) return;
    const entry = plan.entries.find((item) => item.id === id);
    if (!entry) return;
    editingId = id;
    currentCategory = entry.category || '其他';
    $('#expense-amount').value = editableMoney(entry.amount);
    setDateField('expense-date', entry.date);
    $('#expense-note').value = entry.note || '';
    setSpread(entry.spread > 1 ? entry.spread : 0);
    $$('.category-chip').forEach((chip) => chip.classList.toggle('selected', chip.dataset.category === currentCategory));
    $('#expense-title').textContent = '修改这笔';
    $('#expense-submit').innerHTML = '保存修改 <span>→</span>';
    $('#expense-delete').classList.remove('hidden');
    closeSheets();
    openSheet('expense-sheet');
  }

  async function commitExpense({ amount, date, note, category, spread, makeupSpan }) {
    const plan = currentPlan();
    if (!plan) return;
    plan.makeups = plan.makeups || [];
    if (editingId) {
      const entry = plan.entries.find((item) => item.id === editingId);
      if (!entry) return;
      const backup = { ...entry };
      const backupMakeups = plan.makeups.slice();
      // 金额变了，原来的补回基数失效，先清掉再按新值重建。
      plan.makeups = plan.makeups.filter((item) => item.sourceId !== entry.id);
      Object.assign(entry, { amount, date, note, category, spread, updatedAt: Date.now() });
      applyMakeup(plan, entry, makeupSpan);
      if (!await persist()) {
        Object.assign(entry, backup);
        plan.makeups = backupMakeups;
        return;
      }
      resetExpenseForm();
      closeSheets();
      render();
      toast('已保存修改，额度已重算');
      return;
    }
    const entry = { id: uid(), date, amount, category, note, spread, createdAt: Date.now() };
    plan.entries.push(entry);
    applyMakeup(plan, entry, makeupSpan);
    if (!await persist()) { plan.entries.pop(); return; }
    resetExpenseForm();
    closeSheets();
    render();
    toast(spread > 1 ? `已记下，按 ${spread} 天分摊` : '已记下这笔，后续额度已更新');
  }

  function applyMakeup(plan, entry, makeupSpan) {
    if (!makeupSpan || makeupSpan < 2) return;
    if (entry.date !== today()) return;
    const over = Budget.snapshot(plan, entry.date).over;
    if (over <= 0) return;
    const record = Budget.makeMakeup(plan, entry.date, over, makeupSpan);
    if (!record) return;
    record.id = uid();
    record.sourceId = entry.id;
    plan.makeups.push(record);
  }

  // 账单被删或改了金额，它引发的补回就失去了依据，一并清掉。
  function dropMakeupsFor(plan, entryId) {
    if (!plan || !plan.makeups) return;
    plan.makeups = plan.makeups.filter((item) => item.sourceId !== entryId);
  }

  function pruneOrphanMakeups(plan) {
    if (!plan || !plan.makeups || !plan.makeups.length) return;
    const ids = new Set((plan.entries || []).map((entry) => entry.id));
    plan.makeups = plan.makeups.filter((item) => !item.sourceId || ids.has(item.sourceId));
  }

  // 计划缩短后，补回天数也要跟着收进新结束日，不能把份额留在计划外。
  function clampMakeupsToPlan(plan) {
    if (!plan || !plan.makeups || !plan.makeups.length) return;
    plan.makeups = plan.makeups.map((item) => {
      if (!item || !Budget.validDate(item.start) || !Budget.validDate(item.end) || item.end <= plan.end) return item;
      const span = Budget.days(item.start, plan.end);
      if (span < 1) return null;
      return { ...item, end: plan.end, span };
    }).filter(Boolean);
  }

  async function handleExpenseSubmit(event) {
    event.preventDefault();
    const amount = amountValue($('#expense-amount').value);
    const date = $('#expense-date').value;
    if (!amount) { toast('请输入有效金额，最多保留两位小数'); $('#expense-amount').focus(); return; }
    if (!Budget.validDate(date)) { toast('请选择有效日期'); return; }
    const plan = currentPlan();
    if (!plan) { closeSheets(); openSheet('plan-sheet'); toast('请先设定一个预算计划'); return; }
    if (date < plan.start || date > plan.end) { toast(`日期需在计划期内：${cnDate(plan.start)} 至 ${cnDate(plan.end)}`); return; }

    const category = currentCategory;
    const note = $('#expense-note').value.trim();
    let spread = currentSpread();
    if (spreadOn()) {
      const raw = parseInt($('#expense-spread').value, 10);
      if (!Number.isFinite(raw) || raw < 2) { toast('分摊天数至少 2 天'); return; }
      const max = maxSpreadDays();
      if (max < 2) { toast('计划最后一天不能分摊'); return; }
      if (raw > max) {
        // 安全兜底：输入框的事件漏了也不让分摊伸出计划结束日。
        spread = max;
        $('#expense-spread').value = String(max);
      }
    }

    const now = today();
    if (date === now) {
      const others = plan.entries.filter((entry) => entry.id !== editingId);
      const before = Budget.snapshot(plan, now);
      const after = Budget.snapshot({ ...plan, entries: [...others, { id: 'pending', date, amount, spread, category, note, createdAt: 0 }] }, now);
      if (after.over > before.over) {
        pendingExpense = { amount, date, note, category, spread };
        setupMakeupRow(after.over);
        requestConfirm({
          title: editingId ? '修改后今天会超出额度' : '这笔会超出今天的额度',
          copy: '保存后，日余会自动重算之后的每天额度。',
          cancel: editingId ? '先不改' : '先不记',
          confirm: editingId ? '仍要保存' : '仍要记账',
          leftLabel: '今天还剩',
          leftValue: `¥${money(before.left)}`,
          rightLabel: '明天起建议',
          rightValue: `¥${money(after.tomorrow)} / 天`,
          onConfirm: async () => {
            const item = pendingExpense;
            const makeupSpan = currentMakeupSpan();
            clearConfirm();
            if (item) await commitExpense({ ...item, makeupSpan });
          }
        });
        return;
      }
    }
    await commitExpense({ amount, date, note, category, spread });
  }

  /* ---------------- 超额补回 ---------------- */

  function setupMakeupRow(over) {
    const row = $('#makeup-row');
    const plan = currentPlan();
    const now = today();
    const from = plan && now < plan.start ? plan.start : now;
    const daysLeft = plan ? Budget.days(from, plan.end) : 0;
    if (!plan || over <= 0 || daysLeft < 2) { row.classList.add('hidden'); return; }
    row.classList.remove('hidden');
    const suggested = Math.min(daysLeft, Math.max(2, Math.min(7, Math.ceil(over / 1000) + 1)));
    const input = $('#makeup-days');
    input.max = String(daysLeft);
    input.value = String(suggested);
    input.oninput = () => updateMakeupHint(over);
    updateMakeupHint(over);
  }

  function updateMakeupHint(over) {
    const span = Math.max(2, Math.min(366, parseInt($('#makeup-days').value, 10) || 2));
    $('#makeup-hint').textContent = `这 ${span} 天每天少分 ¥${money(Math.floor(over / span))}`;
  }

  function currentMakeupSpan() {
    const row = $('#makeup-row');
    if (row.classList.contains('hidden')) return 0;
    const plan = currentPlan();
    const span = parseInt($('#makeup-days').value, 10);
    if (!Number.isFinite(span) || span < 2) return 0;
    const now = today();
    const daysLeft = plan ? Budget.days(now < plan.start ? plan.start : now, plan.end) : 0;
    return Math.min(span, daysLeft);
  }

  /* ---------------- 余额调整 ---------------- */

  async function adjustBudget(sign) {
    const plan = currentPlan();
    if (!plan) return;
    const amount = amountValue($('#adjust-amount').value);
    if (!amount) { toast('请输入有效金额'); $('#adjust-amount').focus(); return; }
    plan.adjustments = plan.adjustments || [];
    const record = { id: uid(), amount: sign * amount, createdAt: Date.now() };
    plan.adjustments.push(record);
    if (!await persist()) { plan.adjustments.pop(); return; }
    $('#adjust-amount').value = '';
    updateAmountPreview('adjust-amount', 'adjust-preview');
    fillPlanForm();
    render();
    toast(sign > 0 ? '已加进预算，额度已重新分配' : '已从预算扣减');
  }

  /* ---------------- 确认弹层 ---------------- */

  function requestConfirm({ title, copy, cancel = '先不', confirm = '确认', icon = '↗', leftLabel, leftValue, rightLabel, rightValue, onConfirm }) {
    pendingConfirmAction = onConfirm || null;
    $('#confirm-title').textContent = title;
    $('#confirm-copy').textContent = copy;
    $('.confirm-icon').textContent = icon;
    $('#confirm-cancel').textContent = cancel;
    $('#confirm-continue').textContent = confirm;
    const impact = $('.confirm-impact');
    if (leftLabel && rightLabel) {
      impact.classList.remove('hidden');
      const cells = $$('div', impact);
      $('span', cells[0]).textContent = leftLabel;
      $('strong', cells[0]).textContent = leftValue;
      $('span', cells[1]).textContent = rightLabel;
      $('strong', cells[1]).textContent = rightValue;
    } else impact.classList.add('hidden');
    $('#confirm-modal').classList.remove('hidden');
  }

  function clearConfirm() {
    $('#confirm-modal').classList.add('hidden');
    pendingExpense = null;
    pendingConfirmAction = null;
    $('.confirm-impact').classList.remove('hidden');
    $('#makeup-row').classList.add('hidden');
  }

  /* ---------------- 计算器式输入 ---------------- */

  // 显示「= ¥45.00」：只有真的写了 + - 才提示，纯金额保持干净。
  function updateAmountPreview(inputId, previewId) {
    const field = $('#' + inputId);
    const preview = $('#' + previewId);
    if (!field || !preview) return;
    const raw = field.value.trim();
    // 与 budget.js 的归一化口径保持一致：全角/异体加减号同样算“写了算式”。
    if (!raw || !/[+\-＋﹢－﹣−]/.test(raw)) {
      preview.classList.add('hidden');
      preview.classList.remove('bad');
      return;
    }
    const cents = Budget.parseExpression(raw);
    preview.classList.remove('hidden');
    preview.classList.toggle('bad', !cents);
    preview.textContent = cents ? '= ¥' + money(cents) : '这个算式算不出正数金额';
  }

  const PREVIEWS = { 'expense-amount': 'amount-preview', 'plan-total': 'plan-preview', 'adjust-amount': 'adjust-preview' };

  function pressCalcKey(button) {
    const wrap = button.closest('.calc-keys');
    if (!wrap) return;
    const inputId = wrap.dataset.calcTarget;
    const field = $('#' + inputId);
    if (!field) return;
    const action = button.dataset.calc;
    if (action === 'clear') field.value = '';
    else if (action === 'back') field.value = field.value.slice(0, -1);
    else if (action === '+' || action === '-') field.value = Budget.appendOperator(field.value, action);
    else field.value = field.value + action;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus({ preventScroll: true });
    if (PREVIEWS[inputId]) updateAmountPreview(inputId, PREVIEWS[inputId]);
  }

  /* ---------------- 主题色跟随系统 ---------------- */

  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)');
  function syncThemeColor() {
    const meta = $('#theme-color');
    if (meta) meta.setAttribute('content', prefersDark.matches ? '#121814' : '#f5f6f1');
  }

  /* ---------------- 旧版数据导入 ---------------- */

  function confirmImportedBook(text) {
    let imported;
    try {
      imported = Book.restore(text);
    } catch (error) {
      toast(`导入失败：${error.message || '账本文件无法识别'}`);
      return;
    }
    const count = imported.plan.entries.length;
    requestConfirm({
      title: '导入旧版数据？',
      copy: `将导入 ${count} 笔账单和 ${cnDate(imported.plan.start)} 至 ${cnDate(imported.plan.end)} 的预算计划，并覆盖本机现有账本。覆盖后无法撤销。`,
      cancel: '先不导入',
      confirm: '覆盖导入',
      icon: '⇩',
      onConfirm: async () => {
        const previous = book;
        book = imported;
        // 补齐旧版没有的可选字段，避免后续渲染时缺失。
        if (!Array.isArray(book.plan.adjustments)) book.plan.adjustments = [];
        if (!Array.isArray(book.plan.makeups)) book.plan.makeups = [];
        if (!Array.isArray(book.quicks)) book.quicks = DEFAULT_QUICKS.map((item) => ({ ...item }));
        pruneOrphanMakeups(book.plan);
        clampMakeupsToPlan(book.plan);
        if (!await persist()) { book = previous; return; }
        clearConfirm();
        resetExpenseForm();
        closeSheets();
        render();
        toast('旧版数据已导入');
      }
    });
  }

  async function handleImportFile(event) {
    const input = event.target;
    const file = input.files && input.files[0];
    if (!file) return;
    let text;
    try { text = await file.text(); }
    catch (_) { input.value = ''; toast('导入失败：无法读取这个文件'); return; }
    input.value = '';
    confirmImportedBook(text);
  }

  // 原生 WKWebView 的 file input 在旧系统上支持不一致，原生 App 走 ledger 桥接弹出系统文档选择器；
  // 浏览器预览仍走隐藏的 file input。
  async function pickLegacyBook() {
    const bridge = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.ledger;
    if (!bridge) { $('#import-file').click(); return; }
    let text;
    try {
      text = await bridge.postMessage({ op: 'pickBackup' });
    } catch (error) {
      toast(`导入失败：${error && error.message ? error.message : '无法打开文件选择器'}`);
      return;
    }
    if (typeof text !== 'string' || !text) return;
    confirmImportedBook(text);
  }

  /* ---------------- 事件绑定 ---------------- */

  $('#expense-open').addEventListener('click', () => openSheet('expense-sheet'));
  $('#empty-expense-open').addEventListener('click', () => openSheet('expense-sheet'));
  $('#plan-open').addEventListener('click', () => openSheet('plan-sheet'));
  $('#plan-open-secondary').addEventListener('click', () => openSheet('plan-sheet'));
  $('#show-schedule').addEventListener('click', () => { if (!currentPlan()) { openSheet('plan-sheet'); return; } openSheet('schedule-sheet'); renderAllSchedule(); });
  $('#show-all-expenses').addEventListener('click', () => openSheet('expenses-sheet'));
  $$('.calc-keys').forEach((wrap) => wrap.addEventListener('click', (event) => {
    const key = event.target.closest('.calc-key');
    if (key) pressCalcKey(key);
  }));

  ['expense-amount', 'plan-total', 'adjust-amount'].forEach((id) => {
    const field = $('#' + id);
    if (!field) return;
    field.addEventListener('input', () => updateAmountPreview(id, PREVIEWS[id]));
  });

  $('#expense-search').addEventListener('input', (event) => {
    expenseFilter.keyword = event.target.value.trim();
    renderAllExpenses();
  });

  $('#expense-search-clear').addEventListener('click', () => {
    expenseFilter.keyword = '';
    renderAllExpenses();
    $('#expense-search').focus({ preventScroll: true });
  });

  $('#filter-chips').addEventListener('click', (event) => {
    const chip = event.target.closest('.filter-chip');
    if (!chip) return;
    expenseFilter.category = chip.dataset.filter;
    renderAllExpenses();
  });

  $('#filter-clear').addEventListener('click', () => {
    expenseFilter = { keyword: '', category: 'all', start: '', end: '' };
    renderAllExpenses();
  });

  if (prefersDark.addEventListener) prefersDark.addEventListener('change', syncThemeColor);
  else if (prefersDark.addListener) prefersDark.addListener(syncThemeColor);

  $('#scrim').addEventListener('click', closeSheets);
  $$('[data-close]').forEach((button) => button.addEventListener('click', closeSheets));

  $$('.date-field').forEach((field) => {
    field.addEventListener('click', () => openCalendar(field.dataset.target));
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openCalendar(field.dataset.target); }
    });
  });

  $('#calendar-modal').addEventListener('click', (event) => {
    if (event.target === $('#calendar-modal')) closeCalendar();
    const action = event.target.closest('[data-cal]');
    if (action) {
      const kind = action.dataset.cal;
      if (kind === 'prev') shiftMonth(-1);
      else if (kind === 'next') shiftMonth(1);
      else if (kind === 'close') closeCalendar();
      else if (kind === 'today') pickDate(today());
      return;
    }
    const day = event.target.closest('.calendar-day');
    if (day) pickDate(day.dataset.iso);
  });

  $('#month-prev').addEventListener('click', () => shiftMonthView(-1));
  $('#month-next').addEventListener('click', () => shiftMonthView(1));
  $('#month-grid').addEventListener('click', (event) => {
    const cell = event.target.closest('.month-day');
    if (!cell || cell.classList.contains('out')) return;
    monthSelected = cell.dataset.iso;
    renderMonth();
  });
  $('#month-detail').addEventListener('click', (event) => {
    const row = event.target.closest('[data-edit]');
    if (row) openExpenseEditor(row.dataset.edit);
  });

  $('#day-shortcuts').addEventListener('click', (event) => {
    const button = event.target.closest('[data-day]');
    if (!button) return;
    setDateField('expense-date', Budget.addDays(today(), Number(button.dataset.day)));
    updateSpreadLimit();
    updateOverWarning();
  });

  $('#quick-expenses').addEventListener('click', (event) => {
    const chip = event.target.closest('[data-quick]');
    if (!chip) return;
    if (chip.dataset.quick === 'edit') { openQuickEditor(); return; }
    quickAdd(Number(chip.dataset.quick));
  });

  $('#quick-add-item').addEventListener('click', () => {
    const items = quicks();
    if (items.length >= MAX_QUICKS) return;
    const { items: collected, error } = collectQuickRows();
    if (error) {
      $('#quick-error').textContent = error;
      $('#quick-error').classList.remove('hidden');
      return;
    }
    collected.push({ id: uid(), name: '新项目', amount: 1000, category: '餐饮' });
    $('#quick-edit-list').innerHTML = collected.map(quickRow).join('');
    $('#quick-error').classList.add('hidden');
    $('#quick-add-item').disabled = collected.length >= MAX_QUICKS;
  });

  $('#quick-edit-list').addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove]');
    if (!remove) return;
    const row = remove.closest('.quick-edit-row');
    if (row) row.remove();
    if (!$('#quick-edit-list').querySelector('.quick-edit-row')) {
      $('#quick-edit-list').innerHTML = '<div class="quick-empty">还没有快捷按钮，点下面加一项</div>';
    }
    $('#quick-add-item').disabled = false;
  });

  $('#quick-save').addEventListener('click', saveQuickItems);

  $('#spread-toggle').addEventListener('click', () => {
    if (spreadOn()) { setSpread(0); return; }
    const plan = currentPlan();
    if (!plan) { openSheet('plan-sheet'); toast('请先设定一个预算计划'); return; }
    const date = $('#expense-date').value;
    if (Budget.validDate(date) && (date < plan.start || date > plan.end)) {
      toast('日期需在计划期内，不能分摊');
      return;
    }
    if (maxSpreadDays() < 2) { toast('计划最后一天不能分摊'); return; }
    setSpread(Math.min(7, maxSpreadDays()));
  });
  $('#expense-spread').addEventListener('input', () => {
    const input = $('#expense-spread');
    const max = maxSpreadDays();
    if (spreadOn() && max >= 2) {
      const raw = parseInt(input.value, 10);
      if (Number.isFinite(raw) && raw > max) input.value = String(max);
    }
    updateSpreadHint();
    updateOverWarning();
  });
  $('#expense-amount').addEventListener('input', () => { updateSpreadHint(); updateOverWarning(); });
  $('#expense-date').addEventListener('change', () => { updateSpreadLimit(); updateOverWarning(); });
  $('#expense-form').addEventListener('submit', handleExpenseSubmit);

  $('#category-grid').addEventListener('click', (event) => {
    const chip = event.target.closest('.category-chip');
    if (!chip) return;
    currentCategory = chip.dataset.category;
    $$('.category-chip').forEach((item) => item.classList.toggle('selected', item === chip));
  });

  $('#expense-delete').addEventListener('click', async () => {
    if (!editingId) return;
    requestConfirm({
      title: '删除这笔账单？', copy: '删除后，今天的额度和后续每天都会重新计算。', cancel: '保留', confirm: '删除', icon: '!',
      onConfirm: async () => {
        const plan = currentPlan();
        const index = plan.entries.findIndex((item) => item.id === editingId);
        if (index < 0) { clearConfirm(); return; }
        const removedId = plan.entries[index].id;
        const [removed] = plan.entries.splice(index, 1);
        const backupMakeups = (plan.makeups || []).slice();
        dropMakeupsFor(plan, removedId);
        if (!await persist()) {
          plan.entries.splice(index, 0, removed);
          plan.makeups = backupMakeups;
          return;
        }
        clearConfirm();
        resetExpenseForm();
        closeSheets();
        render();
        toast('账单已删除，额度已重算');
      }
    });
  });

  $('#confirm-cancel').addEventListener('click', clearConfirm);
  $('#confirm-continue').addEventListener('click', async () => {
    const action = pendingConfirmAction;
    if (!action) { clearConfirm(); return; }
    pendingConfirmAction = null;
    $('#confirm-modal').classList.add('hidden');
    $('.confirm-impact').classList.remove('hidden');
    await action();
  });

  $('#adjust-add').addEventListener('click', () => adjustBudget(1));
  $('#adjust-minus').addEventListener('click', () => adjustBudget(-1));

  $('#plan-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const total = amountValue($('#plan-total').value);
    const start = $('#plan-start').value;
    const end = $('#plan-end').value;
    const err = $('#plan-error');
    let message = '';
    if (!total) message = '请输入有效的总预算金额。';
    else if (!Budget.validDate(start) || !Budget.validDate(end)) message = '请选择有效日期。';
    else if (start > end) message = '结束日期不能早于开始日期。';
    else if (Budget.days(start, end) > 366) message = '计划最长为 366 天，请缩短日期范围。';
    if (message) { err.textContent = message; err.classList.remove('hidden'); return; }

    const old = currentPlan();
    const hasOutOfRange = old && (old.entries || []).some((entry) => entry.date < start || entry.date > end);
    if (hasOutOfRange && (old.start !== start || old.end !== end)) {
      requestConfirm({
        title: '调整日期会移除计划外账单',
        copy: '有已记账的消费日期会落在新计划之外。移除这些账单后，日余会按新的计划日期重新分配额度。',
        cancel: '继续编辑', confirm: '更新计划', icon: '↗',
        onConfirm: async () => {
          const previous = book.plan;
          const updated = { ...old, start, end, total, entries: (old.entries || []).filter((entry) => entry.date >= start && entry.date <= end) };
          pruneOrphanMakeups(updated);
          clampMakeupsToPlan(updated);
          book.plan = updated;
          if (!await persist()) { book.plan = previous; return; }
          closeSheets(); render(); toast('计划已更新，保留范围内账单');
        }
      });
      return;
    }
    if (old) {
      const updated = { ...old, start, end, total };
      pruneOrphanMakeups(updated);
      clampMakeupsToPlan(updated);
      book.plan = updated;
    } else {
      book.plan = { start, end, total, entries: [], adjustments: [] };
    }
    if (!await persist()) { book.plan = old; return; }
    closeSheets(); render(); toast('预算计划已保存');
  });

  $('#import-open').addEventListener('click', pickLegacyBook);
  $('#import-file').addEventListener('change', handleImportFile);

  $('#reset-plan').addEventListener('click', () => {
    requestConfirm({
      title: '清除预算和全部账单？', copy: '清除后，本机上的所有计划和消费记录都会删除，且无法撤销。',
      cancel: '保留数据', confirm: '清除数据', icon: '!',
      onConfirm: async () => {
        const previous = book;
        book = Book.empty();
        if (!await persist()) { book = previous; return; }
        clearConfirm(); closeSheets(); render(); toast('数据已清除');
      }
    });
  });

  $('#all-expenses-list').addEventListener('click', async (event) => {
    const del = event.target.closest('[data-delete]');
    if (del && currentPlan()) {
      const id = del.dataset.delete;
      const index = currentPlan().entries.findIndex((item) => item.id === id);
      if (index < 0) return;
      const [removed] = currentPlan().entries.splice(index, 1);
      const backupMakeups = (currentPlan().makeups || []).slice();
      dropMakeupsFor(currentPlan(), id);
      if (!await persist()) {
        currentPlan().entries.splice(index, 0, removed);
        currentPlan().makeups = backupMakeups;
      } else { render(); renderAllExpenses(); toast('账单已删除，额度已重算'); }
      return;
    }
    const row = event.target.closest('[data-edit]');
    if (row) openExpenseEditor(row.dataset.edit);
  });

  $('#recent-list').addEventListener('click', (event) => {
    const row = event.target.closest('[data-edit]');
    if (row) openExpenseEditor(row.dataset.edit);
  });

  $$('.nav-item').forEach((button) => button.addEventListener('click', () => changeNav(button.dataset.view)));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!$('#calendar-modal').classList.contains('hidden')) closeCalendar();
    else { clearConfirm(); closeSheets(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') render(); });
  window.addEventListener('pocketactive', render);

  async function boot() {
    renderQuick();
    try {
      const saved = await Book.load();
      if (saved && saved.version === 1) book = saved;
      // 老数据里可能残留指向已删账单或超出新结束日的补回，进来自愈一次。
      pruneOrphanMakeups(book.plan);
      clampMakeupsToPlan(book.plan);
    } catch (_) { toast('无法读取本机账本，请稍后重试'); }
    render();
    syncThemeColor();
    if (!currentPlan()) setTimeout(() => openSheet('plan-sheet'), 230);
  }
  boot();
})();
