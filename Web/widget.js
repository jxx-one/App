(function (root) {
  'use strict';

  // 把网页算好的“今日额度”写给桌面小组件。
  // 浏览器预览没有原生桥，静默跳过，不影响任何功能。
  function bridge() {
    return root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.ledger;
  }

  async function publish(plan, snap, todayISO) {
    const channel = bridge();
    if (!channel || !plan || !snap) return false;
    const payload = {
      today: todayISO,
      left: snap.over > 0 ? 0 : snap.left,
      limit: snap.limit,
      over: snap.over,
      daysLeft: snap.daysLeft,
      expired: snap.expired,
      planStart: plan.start,
      planEnd: plan.end,
      updatedAt: Date.now()
    };
    try {
      const ok = await channel.postMessage({ op: 'widget', data: JSON.stringify(payload) });
      return ok === true;
    } catch (_) {
      // 没有 App Group 权限（例如免费签名）时会失败，主界面照常工作。
      return false;
    }
  }

  root.WidgetBridge = { publish };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WidgetBridge;
})(typeof window !== 'undefined' ? window : globalThis);
