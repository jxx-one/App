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
  root.Book = { empty, load, save };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Book;
})(typeof window !== 'undefined' ? window : globalThis);
