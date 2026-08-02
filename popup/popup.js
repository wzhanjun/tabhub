/**
 * 网址速记 TabNav — Popup 逻辑（ES Module）
 * 使用 lib/store.js 作为数据层，lib/utils.js 共享工具函数
 */

import { Store } from '../lib/store.js';
import { ReadingList } from '../lib/readinglist.js';
import { faviconUrl, domain, escapeHtml, timeAgo, getFallbackColor, bindFaviconErrors } from '../lib/utils.js';

const NEWTAB_URL = chrome.runtime.getURL('newtab/index.html');

async function openTabHub() {
  const tabs = await chrome.tabs.query({ url: NEWTAB_URL });
  if (tabs.length > 0) {
    const tab = tabs[0];
    await chrome.windows.update(tab.windowId, { focused: true });
    await chrome.tabs.update(tab.id, { active: true });
    return;
  }
  chrome.tabs.create({});
}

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
const toastEl = $('toast');

/* ======================== Toast ======================== */
function showToast(message, type = '') {
  toastEl.textContent = message;
  toastEl.className = 'toast show' + (type ? ' ' + type : '');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toastEl.className = 'toast';
  }, 2000);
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
      return (b.lastUsed || 0) - (a.lastUsed || 0);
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
    const favUrl = site.favicon || faviconUrl(site.url);
    const siteDomain = domain(site.url);
    const initial = (siteDomain[0] || '?').toUpperCase();
    const fallbackColor = getFallbackColor(site.url);
    const faviconHtml = favUrl
      ? `<img class="site-favicon-img" src="${escapeHtml(favUrl)}" alt="" data-fb="1" />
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
        <div class="site-url">${escapeHtml(siteDomain)}</div>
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
  bindFaviconErrors(sitesList);
  // 仅首次渲染/数据变化时触发入场动画
  sitesList.classList.add('animate-in');
  clearTimeout(renderSites._animTimer);
  renderSites._animTimer = setTimeout(() => sitesList.classList.remove('animate-in'), 300);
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
async function saveToNavList() {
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
    const existing = await Store.getAll();
    if (existing.some((s) => s.url === tab.url)) {
      showToast('该网址已存在', 'warning');
      return;
    }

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

    await Store.add({
      title: tab.title || tab.url,
      url: tab.url,
      tags: [],
      description,
    });

    showToast('已保存到导航列表', 'success');
  } catch {
    showToast('保存失败', 'error');
  }
}

async function saveToReadingList() {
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
    if (!ReadingList.isSupported()) {
      showToast('当前 Chrome 版本不支持待读列表', 'warning');
      return;
    }

    await ReadingList.add({ url: tab.url, title: tab.title || tab.url });
    showToast('已保存到待读清单', 'success');
  } catch (e) {
    if (e.message && e.message.includes('already exists')) {
      showToast('该网址已在待读清单中', 'warning');
    } else {
      showToast('保存失败', 'error');
    }
  }
}

/* ======================== 事件绑定 ======================== */
function bindEvents() {
  const addBtnGroup = document.querySelector('.add-btn-group');
  const addDropdown = $('add-dropdown-menu');

  // 主按钮：直接保存到导航列表
  $('btn-add-current').addEventListener('click', saveToNavList);

  // 下拉箭头：切换下拉菜单
  $('btn-add-dropdown').addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = addDropdown.style.display !== 'none';
    addDropdown.style.display = isOpen ? 'none' : 'block';
    addBtnGroup.classList.toggle('open', !isOpen);
  });

  // 下拉菜单项
  addDropdown.addEventListener('click', async (e) => {
    const item = e.target.closest('.dropdown-item');
    if (!item) return;
    const target = item.dataset.target;
    addDropdown.style.display = 'none';
    addBtnGroup.classList.remove('open');
    if (target === 'nav') {
      await saveToNavList();
    } else if (target === 'reading') {
      await saveToReadingList();
    }
  });

  // 点击外部关闭下拉
  document.addEventListener('click', () => {
    addDropdown.style.display = 'none';
    addBtnGroup.classList.remove('open');
  });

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
        Store.recordUse(s.id);
      }
    }
  });

  // 排序
  sortSelect.addEventListener('change', (e) => {
    sortMode = e.target.value;
    renderSites();
  });

  // 列表点击 / 操作按钮
  sitesList.addEventListener('click', async (e) => {
    const actionBtn = e.target.closest('.action-btn');
    if (actionBtn) {
      e.stopPropagation();
      const id = actionBtn.dataset.id;
      const action = actionBtn.dataset.action;

      if (action === 'pin') {
        await Store.togglePin(id);
        showToast('已收藏', 'success');
      } else if (action === 'delete') {
        const site = allSites.find((s) => s.id === id);
        if (confirm('确定要删除「' + site.title + '」吗？')) {
          await Store.remove(id);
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
        Store.recordUse(id);
      }
    }
  });

  // 主页
  $('btn-home').addEventListener('click', openTabHub);

  // 查看全部
  $('btn-view-all').addEventListener('click', openTabHub);

  // 全局键盘
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });

  // 监听 storage 变化（通过 Store 的 onChange 机制）
  Store.onChange(async () => {
    allSites = await Store.getAll();
    render();
  });
}

/* ======================== 初始化 ======================== */
async function init() {
  allSites = await Store.getAll();
  bindEvents();
  render();
  searchInput.focus();
}

document.addEventListener('DOMContentLoaded', init);
