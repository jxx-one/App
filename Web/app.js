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

  let book = Book.empty();
  let currentCategory = '餐饮';
  let toastTimer;
  let editingId = null;
  let calendarTarget = null;
  let calendarCursor = null;
  let pendingExpense = null;
  let pendingConfirmAction = null;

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
      const amount = Budget.parseMoney(row.querySelector('[data-field="amount"]').value);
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
      : targetId === 'plan-start' ? '开始日期' : '结束日期';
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
    const html = cells.map((cell) => {
      const classes = ['calendar-day'];
      if (cell.out) classes.push('out');
      if (cell.iso === nowIso) classes.push('today');
      if (cell.iso === selected) classes.push('selected');
      return `<button type="button" class="${classes.join(' ')}" data-iso="${cell.iso}" aria-label="${cnDate(cell.iso)}">${cell.day}</button>`;
    }).join('');
    $('#calendar-grid').innerHTML = html;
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
    setDateField(target, iso);
    closeCalendar();
    if (target === 'expense-date') { updateSpreadLimit(); updateOverWarning(); }
  }

  /* ---------------- 分摊 ---------------- */

  function maxSpreadDays() {
    const plan = currentPlan();
    const date = $('#expense-date').value;
    if (!plan || !Budget.validDate(date)) return 366;
    return Math.max(2, Math.min(366, Budget.days(date, plan.end)));
  }

  function spreadOn() { return $('#spread-toggle').getAttribute('aria-expanded') === 'true'; }

  function setSpread(days) {
    const on = Number(days) >= 2;
    $('#spread-toggle').setAttribute('aria-expanded', on ? 'true' : 'false');
    $('#spread-panel').classList.toggle('hidden', !on);
    $('#expense-spread').value = on ? Math.min(Number(days), maxSpreadDays()) : 7;
    updateSpreadLimit();
    updateOverWarning();
  }

  function updateSpreadLimit() {
    const max = maxSpreadDays();
    $('#expense-spread').max = String(max);
    updateSpreadHint();
  }

  function updateSpreadHint() {
    const amount = Budget.parseMoney($('#expense-amount').value);
    const days = Math.max(2, Math.min(366, parseInt($('#expense-spread').value, 10) || 7));
    $('#spread-hint').textContent = amount ? `每天约 ¥${money(Math.floor(amount / days))}` : '每天约 ¥0.00';
  }

  /* ---------------- 渲染 ---------------- */

  function expenseCompare(a, b) { return b.date.localeCompare(a.date) || b.createdAt - a.createdAt; }

  function renderExpense(entry, removable) {
    const date = entry.date === today() ? '今天' : cnShort(entry.date);
    const category = safeText(entry.category || '其他');
    const note = entry.note ? ` · ${safeText(entry.note)}` : '';
    const tag = entry.spread > 1 ? `<span class="expense-spread-tag">分摊 ${entry.spread} 天</span>` : '';
    const meta = entry.spread > 1 ? `${date} · ${category} · 每天约 ¥${money(Budget.share(entry, entry.date))}` : `${date} · ${category}`;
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
      : snap.expired ? `本期共花 ¥${money(snap.spent)}，记下的账单都在这里。`
      : now < plan.start ? `从 ${cnDate(plan.start)} 开始 · 总预算 ¥${money(plan.total + Budget.adjustments(plan))}`
      : snap.over > 0 ? `今天超了 ¥${money(snap.over)}，明日额度已经为你重新安排。`
      : `剩余 ¥${money(Math.max(0, snap.remaining))} · ${cnShort(plan.start)} — ${cnShort(plan.end)}`;

    const spent = snap ? snap.spent : 0;
    const total = plan ? plan.total + Budget.adjustments(plan) : 0;
    $('#progress-spent').textContent = `已用 ¥${money(spent)}`;
    $('#progress-total').textContent = `共 ¥${money(total)}`;
    $('#progress-fill').style.width = `${total > 0 ? Math.min(100, spent / total * 100) : 0}%`;
    $('#spent-amount').textContent = money(spent);
    $('#today-spent').textContent = money(snap ? snap.todaySpent : 0);
    $('#spent-note').textContent = snap ? (snap.remaining < 0 ? `已超预算 ¥${money(-snap.remaining)}` : `还剩 ¥${money(snap.remaining)}`) : '还没有记录';
    $('#today-note').textContent = snap && snap.over > 0 ? `超过今日额度 ¥${money(snap.over)}` : snap ? `今天还可花 ¥${money(snap.left)}` : '保持得很好';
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
    if (id === 'expenses-sheet') renderAllExpenses();
  }

  function closeSheets() {
    $$('.sheet').forEach((sheet) => sheet.classList.add('hidden'));
    $('#scrim').classList.add('hidden');
    document.body.style.overflow = '';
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

  function renderAllExpenses() {
    const entries = currentPlan() ? [...currentPlan().entries].sort(expenseCompare) : [];
    $('#all-expenses-list').innerHTML = entries.length ? entries.map((entry) => renderExpense(entry, true)).join('') : '<div class="no-records">目前还没有账单</div>';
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
    else closeSheets();
  }

  /* ---------------- 记账 / 修改 ---------------- */

  function updateOverWarning() {
    const amount = Budget.parseMoney($('#expense-amount').value);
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
    return Number.isFinite(days) && days >= 2 ? Math.min(days, maxSpreadDays()) : 1;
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
    const ids = new Set(plan.entries.map((entry) => entry.id));
    plan.makeups = plan.makeups.filter((item) => !item.sourceId || ids.has(item.sourceId));
  }

  async function handleExpenseSubmit(event) {
    event.preventDefault();
    const amount = Budget.parseMoney($('#expense-amount').value);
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
      if (raw > max) { toast(`分摊最多 ${max} 天，已按上限处理`); spread = max; }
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
    const amount = Budget.parseMoney($('#adjust-amount').value);
    if (!amount) { toast('请输入有效金额'); $('#adjust-amount').focus(); return; }
    plan.adjustments = plan.adjustments || [];
    const record = { id: uid(), amount: sign * amount, createdAt: Date.now() };
    plan.adjustments.push(record);
    if (!await persist()) { plan.adjustments.pop(); return; }
    $('#adjust-amount').value = '';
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

  /* ---------------- 事件绑定 ---------------- */

  $('#expense-open').addEventListener('click', () => openSheet('expense-sheet'));
  $('#empty-expense-open').addEventListener('click', () => openSheet('expense-sheet'));
  $('#plan-open').addEventListener('click', () => openSheet('plan-sheet'));
  $('#plan-open-secondary').addEventListener('click', () => openSheet('plan-sheet'));
  $('#show-schedule').addEventListener('click', () => { if (!currentPlan()) { openSheet('plan-sheet'); return; } openSheet('schedule-sheet'); renderAllSchedule(); });
  $('#show-all-expenses').addEventListener('click', () => openSheet('expenses-sheet'));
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

  $('#spread-toggle').addEventListener('click', () => setSpread(spreadOn() ? 0 : 7));
  $('#expense-spread').addEventListener('input', () => { updateSpreadHint(); updateOverWarning(); });
  $('#expense-amount').addEventListener('input', () => { updateSpreadHint(); updateOverWarning(); });
  $('#expense-date').addEventListener('change', updateOverWarning);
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
    const total = Budget.parseMoney($('#plan-total').value);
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
    const hasOutOfRange = old && old.entries.some((entry) => entry.date < start || entry.date > end);
    if (hasOutOfRange && (old.start !== start || old.end !== end)) {
      requestConfirm({
        title: '调整日期会移除计划外账单',
        copy: '有已记账的消费日期会落在新计划之外。移除这些账单后，日余会按新的计划日期重新分配额度。',
        cancel: '继续编辑', confirm: '更新计划', icon: '↗',
        onConfirm: async () => {
          const previous = book.plan;
          book.plan = { ...old, start, end, total, entries: old.entries.filter((entry) => entry.date >= start && entry.date <= end) };
          if (!await persist()) { book.plan = previous; return; }
          closeSheets(); render(); toast('计划已更新，保留范围内账单');
        }
      });
      return;
    }
    book.plan = old ? { ...old, start, end, total } : { start, end, total, entries: [], adjustments: [] };
    if (!await persist()) { book.plan = old; return; }
    closeSheets(); render(); toast('预算计划已保存');
  });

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
      // 老数据里可能残留指向已删账单的补回，进来自愈一次。
      pruneOrphanMakeups(book.plan);
    } catch (_) { toast('无法读取本机账本，请稍后重试'); }
    render();
    if (!currentPlan()) setTimeout(() => openSheet('plan-sheet'), 230);
  }
  boot();
})();
