/**
 * 网址速记 TabNav — Popup 逻辑
 * 按设计图重构：头部+搜索+统计+卡片列表+底部
 */

'use strict';

/* ======================== 状态 ======================== */
let allSites = [];
let searchQuery = '';
let sortMode = 'date';

/* ======================== DOM 快捷选择 ======================== */
const $ = (id) => document.getElementById(id);
const searchInput = $('search');
const searchClear = $('search-clear');
const sitesList = $('sites-list');
const resultCount = $('result-count');
const sortSelect = $('sort-select');
const emptyState = $('empty-state');
const statsText = $('stats');
const toast = $('toast');

/* ======================== 标签颜色 ======================== */
const TAG_COLORS = [
  '#6366F1', '#EC4899', '#14B8A6', '#F59E0B',
  '#8B5CF6', '#06B6D4', '#F97316', '#84CC16',
  '#3B82F6', '#EF4444', '#A855F7', '#10B981',
];

function getTagColor(tag) {
  let hash = 0;
  for (let i = 0; i < tag.length; i++) {
    hash = tag.charCodeAt(i) + ((hash << 5) - hash);
  }
  return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
}

/* ======================== 工具函数 ======================== */
function getFaviconUrl(url) {
  try {
    const domain = new URL(url).hostname;
    return `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
  } catch {
    return null;
  }
}

function getDomain(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); }
  catch { return url; }
}

function getInitial(url) {
  try {
    const domain = new URL(url).hostname.replace(/^www\./, '');
    return (domain[0] || '?').toUpperCase();
  } catch { return '?'; }
}

function getFallbackColor(url) {
  try {
    const domain = new URL(url).hostname;
    let hash = 0;
    for (let i = 0; i < domain.length; i++) {
      hash = domain.charCodeAt(i) + ((hash << 5) - hash);
    }
    return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
  } catch { return '#6366F1'; }
}

function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function showToast(message, type = '') {
  toast.textContent = message;
  toast.className = 'toast show' + (type ? ' ' + type : '');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.className = 'toast';
  }, 2000);
}

function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/* ======================== 数据读写（与 newtab 共享 tabhub_sites） ======================== */
const STORAGE_KEY = 'tabhub_sites';

async function loadSites() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  allSites = data[STORAGE_KEY] || [];
}

async function saveSites() {
  await chrome.storage.local.set({ [STORAGE_KEY]: allSites });
}

/* ======================== 过滤 + 排序 ======================== */
function getFilteredSites() {
  let list = [...allSites];

  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    list = list.filter(
      (s) =>
        (s.title || '').toLowerCase().includes(q) ||
        (s.url || '').toLowerCase().includes(q) ||
        (s.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  }

  if (sortMode === 'title') {
    list.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'zh'));
  } else if (sortMode === 'visits') {
    list.sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return (b.visitCount || 0) - (a.visitCount || 0);
    });
  } else {
    list.sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }

  return list;
}

function getAllTags() {
  const tagSet = new Set();
  allSites.forEach((s) => (s.tags || []).forEach((t) => tagSet.add(t)));
  return [...tagSet].sort((a, b) => a.localeCompare(b, 'zh'));
}

/* ======================== 渲染 ======================== */
function renderSites() {
  const sites = getFilteredSites();

  resultCount.textContent = sites.length === 0 ? '无结果' : `${sites.length} 个网站`;

  if (sites.length === 0) {
    sitesList.innerHTML = '';
    emptyState.style.display = 'flex';
    const et = emptyState.querySelector('.empty-title');
    const ed = emptyState.querySelector('.empty-desc');
    if (searchQuery) {
      et.textContent = '没有找到匹配的网站';
      ed.textContent = '试试调整搜索关键词或切换标签筛选';
    } else {
      et.textContent = '还没有保存任何网站';
      ed.textContent = '点击上方「+」按钮保存当前页面';
    }
    return;
  }

  emptyState.style.display = 'none';

  let html = '';
  sites.forEach((site) => {
    const favUrl = site.iconUrl || site.favicon || getFaviconUrl(site.url);
    const domain = getDomain(site.url);
    const initial = getInitial(site.url);
    const fallbackColor = getFallbackColor(site.url);
    const faviconHtml = favUrl
      ? `<img class="site-favicon-img" src="${favUrl}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" />
         <span class="favicon-fallback" style="display:none;background:${fallbackColor}">${escapeHtml(initial)}</span>`
      : `<span class="favicon-fallback" style="background:${fallbackColor}">${escapeHtml(initial)}</span>`;

    const pinSvg = site.pinned
      ? '<svg class="icon-sm" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>'
      : '<svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';

    html += `
    <div class="site-card ${site.pinned ? 'pinned' : ''}" data-id="${site.id}">
      <div class="site-favicon">${faviconHtml}</div>
      <div class="site-info">
        <div class="site-title">${escapeHtml(site.title)}</div>
        <div class="site-url">${escapeHtml(domain)}</div>
      </div>
      <div class="site-actions">
        <button class="action-btn pin-btn ${site.pinned ? 'active' : ''}" data-action="pin" data-id="${site.id}" title="${site.pinned ? '取消收藏' : '收藏'}">
          ${pinSvg}
        </button>
        <button class="action-btn delete-btn" data-action="delete" data-id="${site.id}" title="删除">
          <svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
        </button>
      </div>
    </div>`;
  });

  sitesList.innerHTML = html;
}

function renderStats() {
  const tagCount = getAllTags().length;
  statsText.textContent = `共 ${allSites.length} 个网站 · ${tagCount} 个标签`;
}

function render() {
  renderSites();
  renderStats();
}

/* ======================== 保存当前页 ======================== */
async function saveCurrentTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url) {
      showToast('无法获取当前页面', 'error');
      return;
    }
    if (tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://') || tab.url.startsWith('edge://')) {
      showToast('系统页面无法保存', 'warning');
      return;
    }
    if (allSites.some((s) => s.url === tab.url)) {
      showToast('该网址已存在', 'warning');
      return;
    }

    // 自动获取网页描述
    let description = '';
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          const meta =
            document.querySelector('meta[name="description"]') ||
            document.querySelector('meta[property="og:description"]');
          return meta ? meta.getAttribute('content') || '' : '';
        }
      });
      description = result?.result || '';
    } catch { /* 部分页面无法注入脚本，忽略 */ }

    const site = {
      id: genId(),
      title: tab.title || tab.url,
      url: tab.url,
      tags: [],
      pinned: false,
      visitCount: 0,
      createdAt: Date.now(),
      description: description,
      iconUrl: '',
    };

    allSites.unshift(site);
    await saveSites();
    render();
    showToast('已保存', 'success');
  } catch {
    showToast('保存失败', 'error');
  }
}

/* ======================== 事件绑定 ======================== */
function bindEvents() {
  // 保存当前页
  $('btn-add-current').addEventListener('click', saveCurrentTab);

  // 搜索
  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim();
    searchClear.style.display = searchQuery ? 'flex' : 'none';
    renderSites();
  });
  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    searchQuery = '';
    searchClear.style.display = 'none';
    renderSites();
    searchInput.focus();
  });

  // 搜索框键盘
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      searchInput.value = '';
      searchQuery = '';
      searchClear.style.display = 'none';
      renderSites();
    } else if (e.key === 'Enter') {
      const sites = getFilteredSites();
      if (sites.length > 0) {
        const s = sites[0];
        chrome.tabs.create({ url: s.url });
        s.visitCount = (s.visitCount || 0) + 1;
        saveSites();
      }
    }
  });

  // 排序
  sortSelect.addEventListener('change', (e) => {
    sortMode = e.target.value;
    renderSites();
  });

  // 列表点击 / 操作按钮
  sitesList.addEventListener('click', (e) => {
    const actionBtn = e.target.closest('.action-btn');
    if (actionBtn) {
      e.stopPropagation();
      const id = actionBtn.dataset.id;
      const action = actionBtn.dataset.action;
      const site = allSites.find((s) => s.id === id);
      if (!site) return;

      if (action === 'pin') {
        site.pinned = !site.pinned;
        saveSites();
        renderSites();
        showToast(site.pinned ? '已收藏' : '已取消收藏', 'success');
      } else if (action === 'delete') {
        if (confirm('确定要删除「' + site.title + '」吗？')) {
          allSites = allSites.filter((s) => s.id !== id);
          saveSites();
          render();
          showToast('已删除', 'success');
        }
      }
      return;
    }

    const card = e.target.closest('.site-card');
    if (card) {
      const id = card.dataset.id;
      const site = allSites.find((s) => s.id === id);
      if (site) {
        chrome.tabs.create({ url: site.url });
        site.visitCount = (site.visitCount || 0) + 1;
        saveSites();
      }
    }
  });

  // 主页
  $('btn-home').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('newtab/index.html') });
  });

  // 查看全部
  $('btn-view-all').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('newtab/index.html') });
  });

  // 全局键盘
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });

  // 监听 storage 变化
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STORAGE_KEY]) {
      allSites = changes[STORAGE_KEY].newValue || [];
      render();
    }
  });
}

/* ======================== 初始化 ======================== */
async function init() {
  await loadSites();
  bindEvents();
  render();
  searchInput.focus();
}

document.addEventListener('DOMContentLoaded', init);
