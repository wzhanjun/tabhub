// background/service-worker.js — 后台服务
// 1. 右键菜单「保存到 TabHub 速记」
// 2. 安装时打开新标签页

import { Store } from '../lib/store.js';

// —— 安装 / 更新 ——
chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.create({
    id: 'save-to-tabhub',
    title: '保存到 TabHub 速记',
    contexts: ['page', 'link'],
  });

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

  // 去重检查
  const existing = await Store.getAll();
  if (existing.some((s) => s.url === url)) return;

  await Store.add({ title, url, tags: [] });
});

// —— 快捷键：Alt+T 打开 TabHub 新标签页 ——
chrome.commands.onCommand.addListener((command) => {
  if (command === 'open-tabhub') {
    chrome.tabs.create({});
  }
});

// —— 代理抓取网页描述（绕过 CORS） ——
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'fetch-description') {
    fetchPageDescription(msg.url).then(sendResponse).catch(() => sendResponse(''));
    return true;
  }
});

async function fetchPageDescription(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const html = await res.text();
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
