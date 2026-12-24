(function (root) {
  'use strict';
  const KEY = 'daily-pocket-book-v1';
  function empty() { return { version: 1, plan: null, archives: [] }; }
  function nativeLedger() { return root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.ledger; }
  async function load() {
    const handler = nativeLedger();
    let raw = '';
    if (handler) raw = await handler.postMessage({ op: 'load' });
    else { try { raw = root.localStorage.getItem(KEY) || ''; } catch (_) { raw = ''; } }
    if (!raw || typeof raw !== 'string') return empty();
    try { return JSON.parse(raw); } catch (_) { return empty(); }
  }
  async function save(book) {
    const data = JSON.stringify(book);
    const handler = nativeLedger();
    if (handler) {
      const result = await handler.postMessage({ op: 'save', data });
      if (result !== true) throw new Error('本机保存没有确认完成');
    } else {
      try { root.localStorage.setItem(KEY, data); }
      catch (_) { throw new Error('浏览器无法保存数据，请检查本机存储空间。'); }
    }
    return true;
  }

  /* ---------------- 旧版账本恢复 ---------------- */
  // 旧版（以及以后仍用 version 1 的版本）的账本字段会缺少后来新增的
  // quicks / adjustments / makeups / spread，这里补齐默认值，已存在的字段原样保留。
  function plain(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value); }
  function isoDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
  function dayCount(start, end) {
    return Math.max(0, 1 + (Date.parse(end) - Date.parse(start)) / 86400000);
  }
  function money(value) {
    return Number.isInteger(value) && value > 0 && value <= 9999999999;
  }
  function itemId(value, fallback, prefix) {
    const id = value == null ? '' : String(value);
    return id || `${prefix}-${fallback}`;
  }

  // 接受旧版保存的 JSON 文本或已经解析的对象；任何必要字段无法识别时抛出中文错误，
  // 由界面提示用户，不会用半截数据覆盖现有账本。
  function restore(input) {
    let raw = input;
    if (typeof raw === 'string') {
      try { raw = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch (_) { throw new Error('文件不是有效的账本数据'); }
    }
    if (!plain(raw)) throw new Error('文件不是有效的账本数据');
    if (raw.version != null && raw.version !== 1) throw new Error('账本版本不受支持');
    if (!plain(raw.plan)) throw new Error('账本里没有预算计划');

    const source = raw.plan;
    if (!isoDate(source.start) || !isoDate(source.end)) throw new Error('预算计划的日期不正确');
    if (source.start > source.end) throw new Error('预算计划的结束日期早于开始日期');
    if (dayCount(source.start, source.end) > 366) throw new Error('预算计划最长只能是 366 天');
    if (!money(source.total)) throw new Error('预算计划的总金额不正确');
    if (source.entries != null && !Array.isArray(source.entries)) throw new Error('账单列表格式不正确');
    if (source.adjustments != null && !Array.isArray(source.adjustments)) throw new Error('预算调整记录格式不正确');
    if (source.makeups != null && !Array.isArray(source.makeups)) throw new Error('补回记录格式不正确');

    const seenIds = new Set();
    const entries = [];
    for (const [index, entry] of (source.entries || []).entries()) {
      if (!plain(entry)) throw new Error(`第 ${index + 1} 条账单格式不正确`);
      if (!isoDate(entry.date) || entry.date < source.start || entry.date > source.end) {
        throw new Error(`第 ${index + 1} 条账单的日期不在预算计划内`);
      }
      if (!money(entry.amount)) throw new Error(`第 ${index + 1} 条账单的金额不正确`);
      const spread = entry.spread == null ? 1 : entry.spread;
      if (!Number.isInteger(spread) || spread < 1 || spread > 366) {
        throw new Error(`第 ${index + 1} 条账单的分摊天数不正确`);
      }
      const id = itemId(entry.id, index, 'imported-entry');
      if (seenIds.has(id)) throw new Error(`第 ${index + 1} 条账单的编号重复`);
      seenIds.add(id);
      entries.push({
        ...entry,
        id,
        date: entry.date,
        amount: entry.amount,
        category: typeof entry.category === 'string' && entry.category ? entry.category : '其他',
        note: typeof entry.note === 'string' ? entry.note : '',
        spread,
        createdAt: Number.isFinite(entry.createdAt) ? entry.createdAt : 0
      });
    }

    const adjustments = (source.adjustments || []).map((item, index) => {
      if (!plain(item) || !Number.isInteger(item.amount) || Math.abs(item.amount) > 9999999999) {
        throw new Error(`第 ${index + 1} 条预算调整记录不正确`);
      }
      return {
        ...item,
        id: itemId(item.id, index, 'imported-adjustment'),
        amount: item.amount,
        createdAt: Number.isFinite(item.createdAt) ? item.createdAt : 0
      };
    });

    const makeups = (source.makeups || []).map((item, index) => {
      if (!plain(item)) throw new Error(`第 ${index + 1} 条补回记录格式不正确`);
      if (!isoDate(item.from) || !isoDate(item.start) || !isoDate(item.end)) {
        throw new Error(`第 ${index + 1} 条补回记录的日期不正确`);
      }
      if (item.start > item.end || !Number.isInteger(item.span) || item.span < 1 || item.span > 366) {
        throw new Error(`第 ${index + 1} 条补回记录的天数不正确`);
      }
      if (item.span !== dayCount(item.start, item.end)) {
        throw new Error(`第 ${index + 1} 条补回记录的天数与起止日期不一致`);
      }
      if (!money(item.amount)) throw new Error(`第 ${index + 1} 条补回记录的金额不正确`);
      return {
        ...item,
        id: itemId(item.id, index, 'imported-makeup'),
        from: item.from,
        start: item.start,
        end: item.end,
        span: item.span,
        amount: item.amount,
        sourceId: item.sourceId == null ? undefined : String(item.sourceId)
      };
    });

    const book = {
      ...raw,
      version: 1,
      plan: {
        ...source,
        start: source.start,
        end: source.end,
        total: source.total,
        entries,
        adjustments,
        makeups
      },
      archives: Array.isArray(raw.archives) ? raw.archives : []
    };

    if (raw.quicks != null) {
      if (!Array.isArray(raw.quicks)) throw new Error('快捷按钮格式不正确');
      book.quicks = raw.quicks.map((item, index) => {
        if (!plain(item) || typeof item.name !== 'string' || !item.name.trim() || !money(item.amount)) {
          throw new Error(`第 ${index + 1} 个快捷按钮不正确`);
        }
        return {
          id: itemId(item.id, index, 'imported-quick'),
          name: item.name.trim(),
          amount: item.amount,
          category: typeof item.category === 'string' && item.category ? item.category : '其他'
        };
      });
    }
    return book;
  }

  root.Book = { empty, load, save, restore };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Book;
})(typeof window !== 'undefined' ? window : globalThis);
