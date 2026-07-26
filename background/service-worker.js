// background/service-worker.js — 后台服务
// 1. 右键菜单「保存到 TabHub 速记」
// 2. 安装时打开新标签页

const STORE_KEY = 'tabhub_sites';

const genId = () =>
  crypto?.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function favicon(url) {
  try {
    return `https://www.google.com/s2/favicons?domain=${new URL(url).hostname}&sz=64`;
  } catch {
    return '';
  }
}

// —— 安装 / 更新 ——
chrome.runtime.onInstalled.addListener((details) => {
  // 创建右键菜单
  chrome.contextMenus.create({
    id: 'save-to-tabhub',
    title: '保存到 TabHub 速记',
    contexts: ['page', 'link'],
  });

  // 首次安装 → 打开新标签页
  if (details.reason === 'install') {
    chrome.tabs.create({});
  }
});

// —— 右键菜单点击 → 保存 ——
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'save-to-tabhub') return;

  let url, title;
  if (info.linkUrl) {
    url = info.linkUrl;
    title = info.linkText || info.linkUrl;
  } else {
    url = info.pageUrl;
    title = tab?.title || info.pageUrl;
  }

  if (!/^https?:\/\//.test(url)) return;

  const result = await chrome.storage.local.get(STORE_KEY);
  const sites = result[STORE_KEY] || [];
  if (sites.some((s) => s.url === url)) return; // 去重

  sites.unshift({
    id: genId(),
    title,
    url,
    tags: [],
    pinned: false,
    createdAt: Date.now(),
    favicon: favicon(url),
  });

  await chrome.storage.local.set({ [STORE_KEY]: sites });
});

// —— 快捷键：Alt+T 打开 TabHub 新标签页 ——
chrome.commands.onCommand.addListener((command) => {
  if (command === 'open-tabhub') {
    chrome.tabs.create({});
  }
});

// —— 代理抓取网页描述（绕过 CORS：service worker 有 host_permissions，fetch 不受跨域限制）——
// 复刻 tabnav 已验证方案：service worker 无 DOM API，用正则匹配 meta 标签
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'fetch-description') {
    fetchPageDescription(msg.url).then(sendResponse).catch(() => sendResponse(''));
    return true; // 异步响应
  }
});

async function fetchPageDescription(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const html = await res.text();
    // 兼容 name 在 content 前后两种写法 + og:description 兜底
    const match =
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i) ||
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:description["']/i);
    return match ? match[1].trim() : '';
  } catch {
    return '';
  }
}
