(function () {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const money = Budget.format;
  const editableMoney = (cents) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
  const icons = { 餐饮: '🍜', 交通: '🚇', 购物: '🛍️', 娱乐: '🎧', 居住: '⌂', 其他: '✦' };
  let book = Book.empty();
  let currentCategory = '餐饮';
  let toastTimer;
  const isoDate = (date) => date.toISOString().slice(0, 10);
  const safeText = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const currentPlan = () => book.plan;
  const today = () => Budget.today();
  const dayLabel = (iso) => {
    if (iso === today()) return '今天';
    const now = new Date();
    const d = new Date(iso + 'T12:00:00');
    return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  };
  function toast(message) {
    const node = $('#toast'); node.textContent = message; node.classList.add('visible');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => node.classList.remove('visible'), 2300);
  }
  async function persist() { try { await Book.save(book); return true; } catch (error) { toast(error.message || '保存失败，请稍后重试'); return false; } }
  function expenseCompare(a, b) { return b.date.localeCompare(a.date) || b.createdAt - a.createdAt; }
  function renderExpense(entry, removable) {
    const date = entry.date === today() ? '今天' : entry.date.slice(5).replace('-', '/');
    const note = entry.note ? ` · ${safeText(entry.note)}` : '';
    return `<article class="expense-row"><div class="expense-symbol">${icons[entry.category] || '✦'}</div><div><div class="expense-title">${safeText(entry.category || '其他')}${note}</div><div class="expense-meta">${date} · ${safeText(entry.category || '其他')}</div></div><div class="expense-value">−¥${money(entry.amount)}</div>${removable ? `<button class="delete-expense" data-delete="${safeText(entry.id)}" aria-label="删除${safeText(entry.note || entry.category)}">×</button>` : '<span></span>'}</article>`;
  }
  function renderForecast(plan, snap) {
    const list = $('#forecast-list');
    if (!plan) { list.innerHTML = ''; $('#forecast-empty').classList.remove('hidden'); return; }
    $('#forecast-empty').classList.add('hidden');
    const future = Budget.schedule(plan, today());
    const rows = [];
    if (today() >= plan.start && today() <= plan.end) rows.push({ date: today(), limit: snap.limit, today: true, spent: snap.todaySpent });
    rows.push(...future.slice(0, 3));
    if (!rows.length) { list.innerHTML = `<div class="forecast-row"><div class="forecast-day">✓</div><div><div class="forecast-date">计划已结束</div><div class="forecast-weekday">总结本期账单</div></div><div class="forecast-limit">¥${money(snap.remaining)}<span class="forecast-label">本期结余</span></div></div>`; return; }
    const maxLimit = Math.max(1, ...rows.map(r => r.limit));
    list.innerHTML = rows.map((row) => {
      const iso = row.date;
      const isToday = row.today;
      const shortDay = isToday ? '今' : iso.slice(8);
      const label = isToday ? '今日额度' : `${dayLabel(iso)} · ${iso.slice(5).replace('-', '/')}`;
      const bar = Math.min(100, Math.round((row.limit / maxLimit) * 100));
      const note = isToday && snap.over > 0 ? `已超 ¥${money(snap.over)}` : isToday ? `还能花 ¥${money(snap.left)}` : '预计可用';
      return `<div class="forecast-row"><div class="forecast-day">${shortDay}</div><div><div class="forecast-date">${label}</div><div class="forecast-track"><span style="width:${bar}%"></span></div></div><div class="forecast-limit">¥${money(row.limit)}<span class="forecast-label">${note}</span></div></div>`;
    }).join('');
  }
  function render() {
    const plan = currentPlan();
    const now = today();
    const snap = plan ? Budget.snapshot(plan, now) : null;
    $('#date-label').textContent = now.replaceAll('-', '.');
    $('#days-label').textContent = plan ? (snap.expired ? '计划已结束' : snap.daysLeft ? `还有 ${snap.daysLeft} 天` : '等待计划开始') : '还没有预算计划';
    const active = plan && now >= plan.start && now <= plan.end;
    const amountNode = $('#hero-amount');
    if (active) {
      amountNode.classList.remove('text-mode');
      $('#hero-title').textContent = snap.over > 0 ? '今天已超出' : '今天还能花';
      $('#hero-currency').textContent = '¥';
      $('#hero-limit').textContent = money(snap.over > 0 ? snap.over : snap.limit);
    } else if (plan && snap.expired) {
      amountNode.classList.remove('text-mode');
      $('#hero-title').textContent = '本期结余';
      $('#hero-currency').textContent = snap.remaining < 0 ? '-¥' : '¥';
      $('#hero-limit').textContent = money(Math.abs(snap.remaining));
    } else {
      amountNode.classList.add('text-mode');
      $('#hero-title').textContent = '预算尚未开始';
      $('#hero-currency').textContent = '';
      $('#hero-limit').textContent = plan ? `${plan.start.slice(5).replace('-', '.')} 开始` : '先设一笔预算';
    }
    $('#hero-subtitle').textContent = !plan ? '设定一笔总预算，日余帮你安排每天的节奏。' : snap.expired ? `本期共花 ¥${money(snap.spent)}，记下的账单都在这里。` : now < plan.start ? `从 ${plan.start.replaceAll('-', '.')} 开始 · 总预算 ¥${money(plan.total)}` : snap.over > 0 ? `今天超了 ¥${money(snap.over)}，明日额度已经为你重新安排。` : `剩余 ¥${money(Math.max(0, snap.remaining))} · ${plan.start.slice(5).replace('-', '/')} — ${plan.end.slice(5).replace('-', '/')}`;
    const spent = snap ? snap.spent : 0, total = plan ? plan.total : 0;
    $('#progress-spent').textContent = `已花 ¥${money(spent)}`;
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
    const entries = plan ? [...plan.entries].sort(expenseCompare) : [];
    $('#recent-list').innerHTML = entries.slice(0, 4).map(e => renderExpense(e, false)).join('');
    $('#recent-empty').classList.toggle('hidden', entries.length > 0);
    $('#recent-list').classList.toggle('hidden', entries.length === 0);
    $('#show-all-expenses').classList.toggle('hidden', entries.length < 5);
    $('#plan-open-secondary').classList.toggle('hidden', !plan);
  }
  function openSheet(id) {
    $$('.sheet').forEach(sheet => sheet.classList.add('hidden'));
    $('#scrim').classList.remove('hidden'); $('#' + id).classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    if (id === 'expense-sheet') { $('#expense-date').value = today(); setTimeout(() => $('#expense-amount').focus({ preventScroll: true }), 200); updateOverWarning(); }
    if (id === 'plan-sheet') fillPlanForm();
    if (id === 'expenses-sheet') renderAllExpenses();
  }
  function closeSheets() {
    $$('.sheet').forEach(sheet => sheet.classList.add('hidden')); $('#scrim').classList.add('hidden'); document.body.style.overflow = '';
  }
  function fillPlanForm() {
    const p = currentPlan(), now = today();
    $('#plan-total').value = p ? editableMoney(p.total) : '';
    $('#plan-start').value = p ? p.start : now;
    $('#plan-end').value = p ? p.end : Budget.addDays(now, 29);
    $('#plan-error').classList.add('hidden');
    $('#reset-plan').classList.toggle('hidden', !p && !book.archives.length);
  }
  function renderAllExpenses() {
    const entries = currentPlan() ? [...currentPlan().entries].sort(expenseCompare) : [];
    $('#all-expenses-list').innerHTML = entries.length ? entries.map(e => renderExpense(e, true)).join('') : '<div class="no-records">目前还没有账单</div>';
  }
  function renderAllSchedule() {
    const plan = currentPlan();
    if (!plan) { $('#all-schedule-list').innerHTML = '<div class="no-records">请先设置预算计划</div>'; return; }
    const now = today(), snap = Budget.snapshot(plan, now), rows = [];
    if (now >= plan.start && now <= plan.end) rows.push({ date: now, limit: snap.limit, today: true, label: '今天' });
    rows.push(...Budget.schedule(plan, now));
    if (now < plan.start) rows.unshift(...[]);
    $('#schedule-caption').textContent = now < plan.start ? `计划从 ${plan.start} 开始 · 共 ${Budget.days(plan.start, plan.end)} 天` : snap.expired ? `计划已结束 · 本期实际花费 ¥${money(snap.spent)}` : `剩余 ${snap.daysLeft} 天 · 预计结余 ¥${money(Math.max(0, snap.remaining))}`;
    $('#all-schedule-list').innerHTML = rows.length ? rows.map(row => `<div class="schedule-table-row ${row.today ? 'today-row' : ''}"><div class="schedule-table-date">${row.today ? '今 ·' : row.date.slice(5).replace('-', '/')}</div><div class="schedule-table-week">${row.today ? `今日已花 ¥${money(snap.todaySpent)}` : dayLabel(row.date)}</div><div class="schedule-table-value">¥${money(row.limit)}</div></div>`).join('') : '<div class="no-records">计划结束后没有后续额度</div>';
  }
  function setActiveNav(name) { $$('.nav-item').forEach(button => button.classList.toggle('active', button.dataset.view === name)); }
  function changeNav(name) {
    setActiveNav(name);
    if (name === 'plan') openSheet('plan-sheet');
    else if (name === 'expenses') openSheet('expenses-sheet');
    else closeSheets();
  }
  function updateOverWarning() {
    const amount = Budget.parseMoney($('#expense-amount').value);
    const date = $('#expense-date').value;
    const plan = currentPlan();
    const warning = $('#expense-warning');
    if (!amount || !date || !plan || date !== today() || date < plan.start || date > plan.end) { warning.classList.add('hidden'); return; }
    const snap = Budget.snapshot(plan, date);
    const wouldOver = Math.max(0, snap.todaySpent + amount - snap.limit);
    warning.classList.toggle('hidden', wouldOver <= 0);
    if (wouldOver > 0) $('#expense-warning-copy').textContent = `本笔记入后今日共超出 ¥${money(wouldOver)}，之后每天的额度会自动重算。`;
  }
  async function saveExpense(amount, date, note, category) {
    const plan = currentPlan();
    if (!plan) { closeSheets(); openSheet('plan-sheet'); toast('请先设定一个预算计划'); return; }
    const entry = { id: (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`), date, amount, category, note, createdAt: Date.now() };
    plan.entries.push(entry);
    if (!await persist()) { plan.entries.pop(); return; }
    closeSheets(); render(); toast('已记下这笔，后续额度已更新');
  }
  let pendingExpense = null;
  let pendingConfirmAction = null;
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
  function clearConfirm() { $('#confirm-modal').classList.add('hidden'); pendingExpense = null; pendingConfirmAction = null; $('.confirm-impact').classList.remove('hidden'); }
  async function handleExpenseSubmit(event) {
    event.preventDefault();
    const amount = Budget.parseMoney($('#expense-amount').value);
    const date = $('#expense-date').value;
    if (!amount) { toast('请输入有效金额，最多保留两位小数'); $('#expense-amount').focus(); return; }
    if (!Budget.validDate(date)) { toast('请选择有效日期'); return; }
    const plan = currentPlan();
    if (!plan) { closeSheets(); openSheet('plan-sheet'); toast('请先设定一个预算计划'); return; }
    if (date < plan.start || date > plan.end) { toast(`日期需在计划期内：${plan.start} 至 ${plan.end}`); return; }
    const now = today();
    if (date === now) {
      const snap = Budget.snapshot(plan, now);
      if (snap.todaySpent + amount > snap.limit) {
        pendingExpense = { amount, date, note: $('#expense-note').value.trim(), category: currentCategory };
        const next = Budget.snapshot({ ...plan, entries: [...plan.entries, { id: 'pending', date, amount, category: currentCategory, note: '', createdAt: Date.now() }] }, now).tomorrow;
        requestConfirm({ title: '这笔会超出今天的额度', copy: '记下后，日余会自动重算之后的每天额度。', cancel: '先不记', confirm: '仍要记账', leftLabel: '今天还剩', leftValue: `¥${money(snap.left)}`, rightLabel: '明天起建议', rightValue: `¥${money(next)} / 天` });
        pendingExpense = { amount, date, note: $('#expense-note').value.trim(), category: currentCategory };
        pendingConfirmAction = async () => { const entry = pendingExpense; clearConfirm(); if (entry) await saveExpense(entry.amount, entry.date, entry.note, entry.category); $('#expense-form').reset(); currentCategory = '餐饮'; $$('.category-chip').forEach(c => c.classList.toggle('selected', c.dataset.category === currentCategory)); };
        return;
      }
    }
    await saveExpense(amount, date, $('#expense-note').value.trim(), currentCategory);
    $('#expense-form').reset(); currentCategory = '餐饮'; $$('.category-chip').forEach(c => c.classList.toggle('selected', c.dataset.category === currentCategory));
  }
  function rerenderAndSchedule() { render(); }
  $('#expense-open').addEventListener('click', () => openSheet('expense-sheet'));
  $('#empty-expense-open').addEventListener('click', () => openSheet('expense-sheet'));
  $('#plan-open').addEventListener('click', () => openSheet('plan-sheet'));
  $('#plan-open-secondary').addEventListener('click', () => openSheet('plan-sheet'));
  $('#show-schedule').addEventListener('click', () => { if (!currentPlan()) { openSheet('plan-sheet'); return; } openSheet('schedule-sheet'); renderAllSchedule(); });
  $('#show-all-expenses').addEventListener('click', () => openSheet('expenses-sheet'));
  $('#scrim').addEventListener('click', closeSheets);
  $$('[data-close]').forEach(button => button.addEventListener('click', closeSheets));
  $('#expense-amount').addEventListener('input', updateOverWarning);
  $('#expense-date').addEventListener('change', updateOverWarning);
  $('#expense-form').addEventListener('submit', handleExpenseSubmit);
  $('#category-grid').addEventListener('click', event => {
    const chip = event.target.closest('.category-chip'); if (!chip) return;
    currentCategory = chip.dataset.category; $$('.category-chip').forEach(item => item.classList.toggle('selected', item === chip));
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
  $('#plan-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const total = Budget.parseMoney($('#plan-total').value), start = $('#plan-start').value, end = $('#plan-end').value;
    const err = $('#plan-error'); let message = '';
    if (!total) message = '请输入有效的总预算金额。';
    else if (!Budget.validDate(start) || !Budget.validDate(end)) message = '请选择有效日期。';
    else if (start > end) message = '结束日期不能早于开始日期。';
    else if (Budget.days(start, end) > 366) message = '计划最长为 366 天，请缩短日期范围。';
    if (message) { err.textContent = message; err.classList.remove('hidden'); return; }
    const old = currentPlan();
    const hasOutOfRangeEntries = old && old.entries.some(entry => entry.date < start || entry.date > end);
    if (hasOutOfRangeEntries && (old.start !== start || old.end !== end)) {
      requestConfirm({ title: '调整日期会移除计划外账单', copy: '有已记账的消费日期会落在新计划之外。移除这些账单后，日余会按新的计划日期重新分配额度。', cancel: '继续编辑', confirm: '更新计划', icon: '↗', onConfirm: async () => {
        const previous = book.plan; book.plan = { start, end, total, entries: old.entries.filter(entry => entry.date >= start && entry.date <= end) };
        if (!await persist()) { book.plan = previous; return; }
        closeSheets(); render(); toast('计划已更新，保留范围内账单');
      } });
      $('#confirm-cancel').addEventListener('click', clearConfirm, { once: true });
      return;
    }
    book.plan = { start, end, total, entries: old ? old.entries : [] };
    if (!await persist()) { book.plan = old; return; }
    closeSheets(); render(); toast('预算计划已保存');
  });
  $('#reset-plan').addEventListener('click', async () => {
    requestConfirm({ title: '清除预算和全部账单？', copy: '清除后，本机上的所有计划和消费记录都会删除，且无法撤销。', cancel: '保留数据', confirm: '清除数据', icon: '!', onConfirm: async () => {
      const previous = book; book = Book.empty();
      if (!await persist()) { book = previous; return; }
      clearConfirm(); closeSheets(); render(); toast('数据已清除');
    } });
  });
  $('#all-expenses-list').addEventListener('click', async event => {
    const button = event.target.closest('[data-delete]'); if (!button || !currentPlan()) return;
    const id = button.dataset.delete, index = currentPlan().entries.findIndex(item => item.id === id); if (index < 0) return;
    const [removed] = currentPlan().entries.splice(index, 1);
    if (!await persist()) currentPlan().entries.splice(index, 0, removed);
    else { render(); renderAllExpenses(); toast('账单已删除，额度已重算'); }
  });
  $$('.nav-item').forEach(button => button.addEventListener('click', () => changeNav(button.dataset.view)));
  document.addEventListener('keydown', event => { if (event.key === 'Escape') { clearConfirm(); closeSheets(); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') render(); });
  window.addEventListener('pocketactive', render);

  async function boot() {
    try { const saved = await Book.load(); if (saved && saved.version === 1) book = saved; }
    catch (_) { toast('无法读取本机账本，请稍后重试'); }
    render();
    if (!currentPlan()) setTimeout(() => openSheet('plan-sheet'), 230);
  }
  boot();
})();
