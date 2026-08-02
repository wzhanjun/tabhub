// newtab.js — 新标签页主逻辑
import { Store } from '../lib/store.js';
import { Bookmarks, invalidateFlatCache } from '../lib/bookmarks.js';
import { ReadingList } from '../lib/readinglist.js';
import { GlobalSearch } from '../lib/search.js';
import { TabHubSync } from '../lib/sync.js';
import { faviconUrl, domain, timeAgo, emptyState, escapeHtml as esc, bindFaviconErrors } from '../lib/utils.js';

// ====== 常量 ======
const FAVICON_FALLBACK =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28'%3E%3Crect fill='%23e8e8f0' width='28' height='28' rx='6'/%3E%3C/svg%3E";

// ====== 状态 ======
const state = {
  view: 'tabs',
  tag: null,
  search: '',
  editingId: null,
};

// 分页加载配置
const PAGE_SIZE = 50;
const _pages = { bookmarks: 1, reading: 1, read: 1 };
let _scrollObserver = null;

function resetPages() {
  _pages.bookmarks = 1;
  _pages.reading = 1;
  _pages.read = 1;
  if (_scrollObserver) { _scrollObserver.disconnect(); _scrollObserver = null; }
}

// 无限滚动：观察 sentinel，进入视口时加载下一页
function setupInfiniteScroll(view, renderFn) {
  if (_scrollObserver) _scrollObserver.disconnect();
  const $sentinel = document.getElementById('scrollSentinel');
  if (!$sentinel) return;
  _scrollObserver = new IntersectionObserver(async (entries) => {
    if (entries[0].isIntersecting) {
      _pages[view]++;
      _scrollObserver.disconnect();
      _scrollObserver = null;
      await renderFn();
    }
  }, { rootMargin: '300px' });
  _scrollObserver.observe($sentinel);
}

// ====== DOM ======
const $content = document.getElementById('content');
const $search = document.getElementById('globalSearch');
const $modalOverlay = document.getElementById('modalOverlay');
const $modalTitle = document.getElementById('modalTitle');
const $inputTitle = document.getElementById('inputTitle');
const $inputUrl = document.getElementById('inputUrl');
const $inputTags = document.getElementById('inputTags');
const $inputDesc = document.getElementById('inputDesc');
const $btnCancel = document.getElementById('btnCancel');
const $btnSave = document.getElementById('btnSave');
const $btnImport = document.getElementById('btnImport');
const $btnExport = document.getElementById('btnExport');
const $fileImport = document.getElementById('fileImport');

// ====== 轻量 toast 通知 ======
let _toastTimer;
function toast(msg, type = 'info') {
  let $t = document.getElementById('toast');
  if (!$t) {
    $t = document.createElement('div');
    $t.id = 'toast';
    document.body.appendChild($t);
  }
  $t.textContent = msg;
  $t.className = `toast show toast-${type}`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => $t.classList.remove('show'), 2500);
}

// 自动抓取网页描述：发消息给 service worker 代理 fetch（绕过 CORS）
async function fetchDescription(rawUrl) {
  let url = rawUrl.trim();
  if (!/^https?:\/\//.test(url)) url = `https://${url}`;
  try {
    const desc = await chrome.runtime.sendMessage({ type: 'fetch-description', url });
    return typeof desc === 'string' ? desc : '';
  } catch {
    return '';
  }
}

// 判断阅读条目是否已读：本地 override 优先，否则用原生 hasBeenRead
function isRead(entry, toggles) {
  if (entry.url in toggles) return toggles[entry.url];
  return !!entry.hasBeenRead;
}

// ====== 视图：网址导航（按标签分栏） ======
async function renderSites() {
  const sites = await Store.getAll();
  const filtered = state.tag ? sites.filter((s) => (s.tags || []).includes(state.tag)) : sites;
  const sorted = [...filtered].sort((a, b) => {
    return (b.lastUsed || 0) - (a.lastUsed || 0) || (b.createdAt || 0) - (a.createdAt || 0);
  });

  let html = '';

  // 最近使用记录（取最近8个有 lastUsed 的网址）
  const recentSites = sorted.filter((s) => s.lastUsed).slice(0, 8);
  html += '<div class="recent-bar">';
  html += '<div class="recent-bar-header">';
  html += '<div class="recent-bar-title">最近使用</div>';
  html += '<button class="btn-primary btn-add-site" data-action="add-site">＋ 添加网址</button>';
  html += '</div>';
  html += '<div class="recent-bar-list">';
  for (const s of recentSites) {
    html += `<a class="recent-item" href="${esc(s.url)}" target="_blank" rel="noopener" data-id="${esc(s.id)}" title="${esc(s.title)}">
      <img class="recent-item-img" src="${esc(s.favicon || faviconUrl(s.url))}" alt="" data-fallback="${FAVICON_FALLBACK}">
      <span class="recent-item-name">${esc(s.title)}</span>
      <span class="recent-item-time">${timeAgo(s.lastUsed)}</span>
    </a>`;
  }
  if (!recentSites.length) {
    html += '<div class="recent-bar-empty">使用过的网址会出现在这里</div>';
  }
  html += '</div>';
  html += '</div>';

  if (!sorted.length) {
    html += emptyState('📭', '还没有导航网址', '点击上方「添加网址」开始收藏');
    $content.innerHTML = html;
    return;
  }

  // 按标签分组展示
  const groups = {};
  for (const s of sorted) {
    const key = state.tag ? (s.tags || []).find((t) => t === state.tag) || '其他' : ((s.tags && s.tags[0]) || '未分组');
    if (!groups[key]) groups[key] = [];
    groups[key].push(s);
  }

  // 分组排序：用户自定义顺序优先，未分组放最后
  const customOrder = await Store.getGroups();
  const groupNames = Object.keys(groups).sort((a, b) => {
    if (a === '未分组') return 1;
    if (b === '未分组') return -1;
    const ia = customOrder.indexOf(a);
    const ib = customOrder.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, 'zh');
  });

  for (const name of groupNames) {
    const list = groups[name];
    html += `<div class="tag-section">`;
    html += `<div class="tag-section-title">${esc(name)}<span class="tag-section-count">${list.length}</span></div>`;
    html += '<div class="site-grid">';
    for (const s of list) html += renderSiteCard(s);
    html += '</div></div>';
  }

  $content.innerHTML = html;
}

function renderSiteCard(s) {
  const tags = (s.tags || [])
    .map((t) => `<span class="site-tag">${esc(t)}</span>`)
    .join('');
  const recent = s.lastUsed ? `<div class="site-recent">最近使用 · ${timeAgo(s.lastUsed)}</div>` : '';
  const desc = s.description ? `<div class="site-desc">${esc(s.description)}</div>` : '';
  return `<div class="site-card" data-id="${esc(s.id)}" data-url="${esc(s.url)}">
    <div class="site-card-head">
      <img class="site-favicon" src="${esc(s.favicon || faviconUrl(s.url))}" alt="" data-fallback="${FAVICON_FALLBACK}">
      <div class="site-info">
        <div class="site-title">${esc(s.title)}</div>
        <div class="site-url">${esc(domain(s.url))}</div>
        ${desc}
      </div>
    </div>
    ${(tags || recent) ? `<div class="site-meta">${tags ? `<div class="site-tags">${tags}</div>` : ''}${recent}</div>` : ''}
    <div class="site-actions">
      <button class="btn-icon" data-action="edit" data-id="${esc(s.id)}" title="编辑">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
      </button>
      <button class="btn-icon delete" data-action="delete" data-id="${esc(s.id)}" title="删除">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
      </button>
    </div>
  </div>`;
}

// ====== 视图：书签浏览（扁平列表 + 删除） ======
async function renderBookmarks() {
  const bookmarks = await Bookmarks.getFlat();
  const visible = bookmarks.slice(0, _pages.bookmarks * PAGE_SIZE);
  const hasMore = bookmarks.length > visible.length;

  let html = `<div class="section-title">共 ${bookmarks.length} 个书签</div>`;
  if (!bookmarks.length) {
    html += emptyState('📁', '没有书签', '');
  } else {
    html += '<div class="bm-list">';
    for (const b of visible) {
      html += `<div class="bm-item">
        <a class="bm-item-link" href="${esc(b.url)}" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;color:inherit;text-decoration:none;">
          <img src="${faviconUrl(b.url)}" alt="" data-fallback="${FAVICON_FALLBACK}">
          <div class="bm-item-info">
            <div class="bm-item-title">${esc(b.title)}</div>
            <div class="bm-item-path">${esc(domain(b.url))}</div>
          </div>
        </a>
        <div class="bm-item-folder">${esc(b.folderPath || '书签栏')}</div>
        <button class="bm-item-delete" data-action="bm-delete" data-id="${esc(b.id)}" title="删除书签">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
        </button>
      </div>`;
    }
    html += '</div>';
    if (hasMore) html += '<div id="scrollSentinel" class="scroll-sentinel">正在加载更多…</div>';
  }
  $content.innerHTML = html;
  if (hasMore) setupInfiniteScroll('bookmarks', renderBookmarks);
}

// ====== 视图：待读列表 ======
async function renderReading() {
  if (!ReadingList.isSupported()) {
    $content.innerHTML = emptyState('⚠️', '当前 Chrome 版本不支持待读列表', '请升级到 Chrome 120+');
    return;
  }
  const [entries, toggles] = await Promise.all([ReadingList.getAll(), Store.getReadToggle()]);
  const unread = entries
    .filter((e) => !isRead(e, toggles))
    .sort((a, b) => (b.creationTime || 0) - (a.creationTime || 0));

  const visible = unread.slice(0, _pages.reading * PAGE_SIZE);
  const hasMore = unread.length > visible.length;

  let html = `<div class="section-title">待读 · ${unread.length} 篇</div>`;
  if (!unread.length) {
    html += emptyState('✅', '待读列表已清空', '在浏览器中右键页面 →「添加到阅读清单」即可收藏');
  } else {
    html += '<div class="reading-list">';
    for (const e of visible) html += renderReadingItem(e, false);
    html += '</div>';
    if (hasMore) html += '<div id="scrollSentinel" class="scroll-sentinel">正在加载更多…</div>';
  }
  $content.innerHTML = html;
  if (hasMore) setupInfiniteScroll('reading', renderReading);
}

// ====== 视图：已读列表 ======
async function renderRead() {
  if (!ReadingList.isSupported()) {
    $content.innerHTML = emptyState('⚠️', '当前 Chrome 版本不支持待读列表', '请升级到 Chrome 120+');
    return;
  }
  const [entries, toggles] = await Promise.all([ReadingList.getAll(), Store.getReadToggle()]);
  const read = entries
    .filter((e) => isRead(e, toggles))
    .sort((a, b) => (b.lastUpdateTime || 0) - (a.lastUpdateTime || 0));

  const visible = read.slice(0, _pages.read * PAGE_SIZE);
  const hasMore = read.length > visible.length;

  let html = `<div class="section-title">已读 · ${read.length} 篇</div>`;
  if (!read.length) {
    html += emptyState('📖', '还没有已读条目', '在待读列表中勾选即可标记为已读');
  } else {
    html += '<div class="reading-list">';
    for (const e of visible) html += renderReadingItem(e, true);
    html += '</div>';
    if (hasMore) html += '<div id="scrollSentinel" class="scroll-sentinel">正在加载更多…</div>';
  }
  $content.innerHTML = html;
  if (hasMore) setupInfiniteScroll('read', renderRead);
}

function renderReadingItem(entry, read) {
  const ts = entry.creationTime || entry.lastUpdateTime || Date.now();
  const fav = faviconUrl(entry.url);
  return `<div class="reading-item ${read ? 'read' : ''}" data-action="reading-open" data-url="${esc(entry.url)}">
    <div class="reading-check" data-action="reading-toggle" data-url="${esc(entry.url)}" data-native-read="${entry.hasBeenRead ? '1' : '0'}">${read ? '✓' : ''}</div>
    ${fav ? `<img class="reading-favicon" src="${esc(fav)}" alt="" data-fallback="${FAVICON_FALLBACK}">` : ''}
    <div class="reading-body">
      <div class="reading-title">${esc(entry.title)}</div>
      <div class="reading-meta">
        <span>${esc(domain(entry.url))}</span>
        <span class="dot">·</span>
        <span>${timeAgo(ts)}</span>
      </div>
    </div>
    <div class="reading-actions">
      <button class="btn-icon delete" data-action="reading-remove" data-url="${esc(entry.url)}" title="移除">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
      </button>
    </div>
  </div>`;
}

// ====== 视图：标签管理（管理当前打开的 Chrome 标签页） ======
let _allTabs = [];
let _readingUrlSet = new Set();

async function loadTabs() {
  try {
    const extUrl = chrome.runtime.getURL(''); // chrome-extension://<extension-id>/
    const tabs = await chrome.tabs.query({});
    _allTabs = tabs
      .filter((t) => {
        if (!t.url && !t.title) return false;
        // 过滤掉 TabHub 自己的新标签页主页
        if (t.url && t.url.startsWith(extUrl)) return false;
        // 过滤掉 chrome 默认新标签页
        if (t.url === 'chrome://newtab/') return false;
        return true;
      })
      .map((t) => ({
        id: t.id,
        title: t.title || t.url || '(新标签页)',
        url: t.url || '',
        windowId: t.windowId,
        favIconUrl: t.favIconUrl || '',
        lastAccessed: t.lastAccessed || 0,
      }))
      .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  } catch {
    _allTabs = [];
  }
}

async function refreshReadingUrlSet() {
  if (!ReadingList.isSupported()) { _readingUrlSet = new Set(); return; }
  const entries = await ReadingList.getAll();
  _readingUrlSet = new Set(entries.map((e) => e.url));
}

async function renderTabs() {
  await Promise.all([loadTabs(), refreshReadingUrlSet()]);
  let list = _allTabs;
  // 标签页视图下，搜索框做本地过滤
  if (state.search) {
    const q = state.search.toLowerCase();
    list = list.filter((t) => t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q));
  }

  let html = `<div class="section-title">共 ${_allTabs.length} 个标签页<span class="section-sub">点击切换 · 悬停操作</span></div>`;
  if (!list.length) {
    html += emptyState('🌐', '没有匹配的标签页', '');
    $content.innerHTML = html;
    return;
  }

  html += '<div class="tab-list">';
  for (const t of list) {
    const inReading = _readingUrlSet.has(t.url);
    html += `<div class="tab-item" data-action="tab-switch" data-tab-id="${t.id}" data-window-id="${t.windowId}">
      <img class="tab-favicon" src="${esc(t.favIconUrl || faviconUrl(t.url))}" alt="" data-fallback="${FAVICON_FALLBACK}">
      <div class="tab-info">
        <div class="tab-title">${esc(t.title)}</div>
        <div class="tab-url">${esc(domain(t.url))}</div>
      </div>
      <button class="tab-action-btn" data-action="tab-tonav" data-tab-id="${t.id}" title="添加到网址导航">＋导航</button>
      <button class="tab-action-btn" data-action="tab-bookmark" data-tab-id="${t.id}" title="加入书签">＋书签</button>
      <button class="tab-action-btn ${inReading ? 'added' : ''}" data-action="tab-readlater" data-tab-id="${t.id}" title="${inReading ? '移出待读' : '加入待读'}">${inReading ? '✓待读' : '＋待读'}</button>
      <button class="tab-close-btn" data-action="tab-close" data-tab-id="${t.id}" title="关闭标签页">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="16" height="16"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>`;
  }
  html += '</div>';
  $content.innerHTML = html;
}

// ====== 书签目录选择器 ======
let _bookmarkTabRef = null;
let _bookmarkBtnRef = null;

async function showFolderPicker() {
  if (!_bookmarkTabRef) return;
  try {
    const tree = await chrome.bookmarks.getTree();
    const folders = [];
    function walk(nodes, depth) {
      for (const node of nodes) {
        if (node.id === '0') { if (node.children) walk(node.children, 0); continue; }
        if (node.children) {
          folders.push({ id: node.id, title: node.title || '书签栏', depth });
          walk(node.children, depth + 1);
        }
      }
    }
    walk(tree, 0);

    const $list = document.getElementById('folderList');
    $list.innerHTML = folders.map((f) => `
      <div class="folder-item" data-folder-id="${esc(f.id)}" style="padding-left:${12 + f.depth * 20}px">
        <span class="folder-icon">📁</span>${esc(f.title)}
      </div>`).join('');
    document.getElementById('folderPickerOverlay').classList.add('show');
  } catch (err) {
    console.error('读取书签目录失败:', err);
  }
}

function bindFolderPicker() {
  const $overlay = document.getElementById('folderPickerOverlay');
  const $list = document.getElementById('folderList');
  const $cancel = document.getElementById('folderCancel');
  const $save = document.getElementById('folderSave');

  $list.addEventListener('click', (e) => {
    const item = e.target.closest('.folder-item');
    if (!item) return;
    $list.querySelectorAll('.folder-item').forEach((el) => el.classList.remove('selected'));
    item.classList.add('selected');
  });

  $cancel.addEventListener('click', () => $overlay.classList.remove('show'));
  $overlay.addEventListener('click', (e) => { if (e.target === $overlay) $overlay.classList.remove('show'); });

  $save.addEventListener('click', async () => {
    const selected = $list.querySelector('.folder-item.selected');
    if (!selected || !_bookmarkTabRef || !_bookmarkBtnRef) return;
    try {
      await chrome.bookmarks.create({
        parentId: selected.dataset.folderId,
        title: _bookmarkTabRef.title,
        url: _bookmarkTabRef.url,
      });
      _bookmarkBtnRef.textContent = '✓书签';
      _bookmarkBtnRef.disabled = true;
      _bookmarkBtnRef.classList.add('added');
    } catch (err) {
      console.error('添加书签失败:', err);
      alert('添加书签失败: ' + err.message);
    }
    $overlay.classList.remove('show');
    _bookmarkTabRef = null;
    _bookmarkBtnRef = null;
  });
}

// ====== 视图：分组管理 ======
async function renderTags() {
  const [sites, groups] = await Promise.all([Store.getAll(), Store.getGroups()]);
  // 统计每个标签的网址数
  const tagMap = {};
  for (const s of sites) for (const t of s.tags || []) tagMap[t] = (tagMap[t] || 0) + 1;
  // 独立分组（无网址的计数为 0）
  for (const g of groups) if (!(g in tagMap)) tagMap[g] = 0;

  // 排序：groups 数组顺序优先（用户自定义顺序），未在 groups 中的标签按计数降序追加
  const ordered = [];
  const seen = new Set();
  for (const g of groups) { ordered.push(g); seen.add(g); }
  Object.keys(tagMap).filter((t) => !seen.has(t)).sort((a, b) => tagMap[b] - tagMap[a]).forEach((t) => ordered.push(t));

  let html = `<div class="section-title">共 ${ordered.length} 个分组<span class="section-sub">拖拽卡片可调整顺序</span></div>`;

  // 新建分组
  html += '<div class="tag-create-wrap">';
  html += '<input class="tag-create-input" id="newGroupInput" placeholder="输入分组名称…" maxlength="20">';
  html += '<button class="btn-primary" data-action="tag-create">＋ 新建分组</button>';
  html += '</div>';

  if (!ordered.length) {
    html += emptyState('🏷️', '还没有分组', '新建分组或添加网址时设置标签来分组管理');
  } else {
    html += '<div class="tag-grid" id="tagGrid">';
    for (const name of ordered) {
      const count = tagMap[name] || 0;
      html += `<div class="tag-card" draggable="true" data-action="tag-click" data-tag="${esc(name)}">
        <span class="tag-drag-handle" title="拖拽排序">⠿</span>
        <div class="tag-card-name">${esc(name)}</div>
        <div class="tag-card-count">${count} 个网址</div>
        <button class="tag-card-delete" data-action="tag-delete" data-tag="${esc(name)}" title="删除分组">✕</button>
      </div>`;
    }
    html += '</div>';
  }
  $content.innerHTML = html;
  document.getElementById('newGroupInput')?.focus();
  bindTagDrag();
}

// ====== 分组拖拽排序 ======
let _dragSrcTag = null;
function bindTagDrag() {
  const grid = document.getElementById('tagGrid');
  if (!grid) return;

  grid.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.tag-card');
    if (!card) return;
    if (e.target.closest('.tag-card-delete')) { e.preventDefault(); return; }
    _dragSrcTag = card.dataset.tag;
    card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', _dragSrcTag);
  });

  grid.addEventListener('dragend', (e) => {
    const card = e.target.closest('.tag-card');
    if (card) card.classList.remove('dragging');
    grid.querySelectorAll('.tag-card.drag-over').forEach((el) => el.classList.remove('drag-over'));
    _dragSrcTag = null;
  });

  grid.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const card = e.target.closest('.tag-card');
    if (!card || card.dataset.tag === _dragSrcTag) return;
    grid.querySelectorAll('.tag-card.drag-over').forEach((el) => el.classList.remove('drag-over'));
    card.classList.add('drag-over');
  });

  grid.addEventListener('dragleave', (e) => {
    const card = e.target.closest('.tag-card');
    if (card) card.classList.remove('drag-over');
  });

  grid.addEventListener('drop', async (e) => {
    e.preventDefault();
    const card = e.target.closest('.tag-card');
    if (!card || !_dragSrcTag) return;
    card.classList.remove('drag-over');
    const targetTag = card.dataset.tag;
    if (targetTag === _dragSrcTag) return;

    const oldOrder = [...grid.querySelectorAll('.tag-card')].map((el) => el.dataset.tag);
    const srcIdx = oldOrder.indexOf(_dragSrcTag);
    if (srcIdx === -1) return;
    const [moved] = oldOrder.splice(srcIdx, 1);
    const newTgtIdx = oldOrder.indexOf(targetTag);
    oldOrder.splice(newTgtIdx, 0, moved);

    const sites = await Store.getAll();
    const tagSet = new Set();
    sites.forEach((s) => (s.tags || []).forEach((t) => tagSet.add(t)));
    const newGroups = oldOrder.filter((t) => tagSet.has(t));
    await Store.reorderGroups(newGroups);
    await renderTags();
  });
}

let _searchTimer;
async function handleSearch() {
  clearTimeout(_searchTimer);
  _searchTimer = setTimeout(async () => {
    state.search = $search.value.trim();
    if (state.search && state.view !== 'tabs') {
      await renderSearch(state.search);
      updateBadges();
    } else {
      if (!state.search) resetPages();
      await render();
    }
  }, 200);
}

async function renderSearch(query) {
  const results = await GlobalSearch.search(query);
  let html = `<div class="section-title">搜索 "${esc(query)}" · ${results.total} 条结果</div>`;
  if (!results.total) {
    html += emptyState('🔍', '没有找到相关结果', '试试其他关键词');
    $content.innerHTML = html;
    return;
  }

  if (results.sites.length) {
    html += `<div class="search-group"><div class="search-group-title">📌 速记网址 · ${results.sites.length}</div>`;
    for (const s of results.sites) html += searchResult(s.title, s.url, '速记');
    html += '</div>';
  }
  if (results.bookmarks.length) {
    html += `<div class="search-group"><div class="search-group-title">🔖 书签 · ${results.bookmarks.length}</div>`;
    for (const b of results.bookmarks) html += searchResult(b.title, b.url, '书签');
    html += '</div>';
  }
  if (results.readingList.length) {
    html += `<div class="search-group"><div class="search-group-title">📖 待读 · ${results.readingList.length}</div>`;
    for (const e of results.readingList) html += searchResult(e.title, e.url, '待读');
    html += '</div>';
  }
  $content.innerHTML = html;
}

function searchResult(title, url, badge) {
  return `<a class="search-result" href="${esc(url)}" target="_blank" rel="noopener">
    <img src="${faviconUrl(url)}" alt="" data-fallback="${FAVICON_FALLBACK}">
    <div class="search-result-info">
      <div class="search-result-title">${esc(title)}</div>
      <div class="search-result-url">${esc(domain(url))}</div>
    </div>
    <span class="search-badge">${badge}</span>
  </a>`;
}

// ====== 弹窗 ======
function openModal(site) {
  state.editingId = site?.id || null;
  $modalTitle.textContent = site ? '编辑网址' : '添加网址';
  $inputTitle.value = site?.title || '';
  $inputUrl.value = site?.url || '';
  $inputTags.value = (site?.tags || []).join(', ');
  $inputDesc.value = site?.description || '';
  $modalOverlay.classList.add('show');
  $inputTitle.focus();
}

function closeModal() {
  $modalOverlay.classList.remove('show');
  state.editingId = null;
}

async function saveSite() {
  const title = $inputTitle.value.trim();
  let url = $inputUrl.value.trim();
  if (!url) { $inputUrl.focus(); return; }
  if (!/^https?:\/\//.test(url)) url = `https://${url}`;
  const tags = $inputTags.value.split(',').map((t) => t.trim()).filter(Boolean);
  const description = $inputDesc.value.trim();

  if (state.editingId) {
    await Store.update(state.editingId, { title: title || url, url, tags, description });
  } else {
    await Store.add({ title: title || url, url, tags, description });
  }
  if (tags.length) await Store.ensureGroups(tags);
  closeModal();
}

// ====== 导入/导出 ======
async function exportJSON() {
  const json = await Store.exportJSON();
  const blob = new Blob([json], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `tabhub-sites-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 100);
}

async function importJSON(file) {
  try {
    const text = await file.text();
    const count = await Store.importJSON(text, 'merge');
    await render();
  } catch (e) {
    alert('导入失败: ' + e.message);
  }
}

// ====== 角标：合并 API 调用 ======
async function updateBadges() {
  // tabs 角标
  try {
    const tabs = await chrome.tabs.query({});
    const $badgeTabs = document.getElementById('badgeTabs');
    if ($badgeTabs) $badgeTabs.textContent = tabs.length > 0 ? String(tabs.length) : '';
  } catch { /* ignore */ }

  // reading + read 角标：共享 API 调用
  if (!ReadingList.isSupported()) return;
  const [entries, toggles] = await Promise.all([ReadingList.getAll(), Store.getReadToggle()]);
  const unread = entries.filter((e) => !isRead(e, toggles)).length;
  const read = entries.filter((e) => isRead(e, toggles)).length;
  const $badgeReading = document.getElementById('badgeReading');
  const $badgeRead = document.getElementById('badgeRead');
  if ($badgeReading) $badgeReading.textContent = unread > 0 ? String(unread) : '';
  if ($badgeRead) $badgeRead.textContent = read > 0 ? String(read) : '';
}

// ====== 路由 ======
async function render() {
  if (state.search && state.view !== 'tabs') {
    await renderSearch(state.search);
    updateBadges();
    return;
  }
  switch (state.view) {
    case 'tabs':      await renderTabs(); break;
    case 'sites':     await renderSites(); break;
    case 'bookmarks': await renderBookmarks(); break;
    case 'reading':   await renderReading(); break;
    case 'read':      await renderRead(); break;
    case 'tags':      await renderTags(); break;
  }
  updateBadges();
}

function switchView(view) {
  state.view = view;
  state.search = '';
  state.tag = null;
  $search.value = '';
  resetPages();
  document.querySelectorAll('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.view === view));
  render();
}

// ====== 事件绑定 ======
function bindNav() {
  document.querySelectorAll('.nav-item').forEach((item) => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      switchView(item.dataset.view);
    });
  });
}

function bindSearch() {
  $search.addEventListener('input', handleSearch);
}

function bindContent() {
  $content.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName !== 'IMG') return;
    const fb = img.nextElementSibling;
    if (fb?.classList?.contains('favicon-fallback')) {
      img.style.display = 'none';
      fb.style.display = 'flex';
    } else if (img.dataset.fallback) {
      img.src = img.dataset.fallback;
    }
  }, true);

  $content.addEventListener('click', async (e) => {
    // 最近使用项：记录使用
    const recentItem = e.target.closest('.recent-item');
    if (recentItem && recentItem.dataset.id) {
      Store.recordUse(recentItem.dataset.id);
      return; // <a> 标签自然跳转
    }

    const card = e.target.closest('.site-card');
    if (card && !e.target.closest('[data-action]')) {
      if (card.dataset.id) await Store.recordUse(card.dataset.id);
      window.open(card.dataset.url, '_blank', 'noopener');
      return;
    }

    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    const id = el.dataset.id;
    const tag = el.dataset.tag;

    switch (action) {
      case 'add-site': {
        e.preventDefault();
        openModal();
        break;
      }
      case 'edit': {
        e.preventDefault();
        const sites = await Store.getAll();
        openModal(sites.find((s) => s.id === id));
        break;
      }
      case 'delete': {
        e.preventDefault();
        if (confirm('确认删除这条速记？')) await Store.remove(id);
        break;
      }
      case 'tag-click': {
        e.preventDefault();
        switchView('sites');
        state.tag = tag;
        render();
        break;
      }
      case 'tag-create': {
        e.preventDefault();
        const input = document.getElementById('newGroupInput');
        const name = input?.value.trim();
        if (!name) { input?.focus(); break; }
        await Store.addGroup(name);
        render();
        break;
      }
      case 'tag-delete': {
        e.preventDefault();
        e.stopPropagation();
        if (confirm(`确认删除分组 "${tag}"？将从所有网址中移除。`)) {
          await Store.removeGroup(tag);
        }
        break;
      }
      case 'reading-toggle': {
        e.preventDefault();
        const nativeRead = el.dataset.nativeRead === '1';
        await Store.toggleRead(el.dataset.url, nativeRead);
        render();
        break;
      }
      case 'reading-remove': {
        e.preventDefault();
        await ReadingList.remove(el.dataset.url);
        render();
        break;
      }
      case 'reading-open': {
        if (e.target.closest('[data-action="reading-toggle"]') || e.target.closest('[data-action="reading-remove"]')) return;
        window.open(el.dataset.url, '_blank');
        break;
      }
      case 'bm-delete': {
        e.preventDefault();
        e.stopPropagation();
        if (confirm('确认从书签中删除？')) {
          try { await chrome.bookmarks.remove(el.dataset.id); } catch {}
          invalidateFlatCache();
          render();
        }
        break;
      }
      case 'tab-switch': {
        e.preventDefault();
        const tabId = Number(el.dataset.tabId);
        const winId = Number(el.dataset.windowId);
        const tab = _allTabs.find((t) => t.id === tabId);
        if (!tab) return;
        try {
          await chrome.windows.update(winId, { focused: true });
          await chrome.tabs.update(tabId, { active: true });
        } catch { /* 窗口可能已关闭 */ }
        break;
      }
      case 'tab-close': {
        e.preventDefault();
        e.stopPropagation();
        const tabId = Number(el.dataset.tabId);
        try {
          await chrome.tabs.remove(tabId);
          _allTabs = _allTabs.filter((t) => t.id !== tabId);
          render();
        } catch { /* ignore */ }
        break;
      }
      case 'tab-tonav': {
        e.preventDefault();
        e.stopPropagation();
        const tabId = Number(el.dataset.tabId);
        const tab = _allTabs.find((t) => t.id === tabId);
        if (!tab || !tab.url) return;
        if (!/^https?:\/\//.test(tab.url)) { toast('仅支持 http/https 网页', 'info'); return; }
        const sites = await Store.getAll();
        if (sites.some((s) => s.url === tab.url)) {
          toast('该网址已在导航中', 'info');
          break;
        }
        await Store.add({ title: tab.title || tab.url, url: tab.url });
        toast('已添加到网址导航', 'success');
        break;
      }
      case 'tab-bookmark': {
        e.preventDefault();
        e.stopPropagation();
        const tabId = Number(el.dataset.tabId);
        const tab = _allTabs.find((t) => t.id === tabId);
        if (!tab || !tab.url) return;
        _bookmarkTabRef = tab;
        _bookmarkBtnRef = el;
        await showFolderPicker();
        break;
      }
      case 'tab-readlater': {
        e.preventDefault();
        e.stopPropagation();
        const tabId = Number(el.dataset.tabId);
        const tab = _allTabs.find((t) => t.id === tabId);
        if (!tab || !tab.url) return;
        if (typeof chrome.readingList === 'undefined') { toast('当前 Chrome 版本不支持待读功能（需 Chrome 120+）', 'error'); return; }

        const wasInReading = _readingUrlSet.has(tab.url);
        try {
          if (wasInReading) {
            if (chrome.readingList.removeEntry) {
              await chrome.readingList.removeEntry({ url: tab.url });
            }
            _readingUrlSet.delete(tab.url);
            toast('已移出待读', 'success');
          } else {
            if (chrome.readingList.addEntry) {
              await chrome.readingList.addEntry({ url: tab.url, title: tab.title || tab.url, hasBeenRead: false });
            }
            _readingUrlSet.add(tab.url);
            el.classList.add('added');
            el.textContent = '✓待读';
            el.title = '移出待读';
            toast('已加入待读', 'success');
          }
          render();
        } catch (err) {
          console.error('操作待读失败:', err);
          if (!wasInReading) _readingUrlSet.delete(tab.url);
          render();
        }
        break;
      }
    }
  });

  $content.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter' && e.target.id === 'newGroupInput') {
      e.preventDefault();
      const name = e.target.value.trim();
      if (!name) return;
      await Store.addGroup(name);
      render();
    }
  });
}

function bindModal() {
  $btnCancel.addEventListener('click', closeModal);
  $btnSave.addEventListener('click', saveSite);
  $modalOverlay.addEventListener('click', (e) => {
    if (e.target === $modalOverlay) closeModal();
  });
  $inputUrl.addEventListener('blur', async () => {
    const url = $inputUrl.value.trim();
    if (!url || $inputDesc.value.trim()) return;

    const $hint = document.getElementById('descFetchHint');
    $hint.className = 'fetching';
    $inputDesc.placeholder = '正在自动获取网站描述…';

    const desc = await fetchDescription(url);

    $inputDesc.placeholder = '网站描述（自动抓取或手动输入）';
    if (desc) {
      $inputDesc.value = desc;
      $hint.className = 'success';
      setTimeout(() => { $hint.className = ''; }, 2000);
    } else {
      $hint.className = 'fail';
      setTimeout(() => { $hint.className = ''; }, 3000);
    }
  });
}

function bindKeyboard() {
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      $search.focus();
      $search.select();
    }
    if (e.key === 'Escape') {
      if ($modalOverlay.classList.contains('show')) {
        closeModal();
      } else if (document.activeElement === $search) {
        $search.value = '';
        state.search = '';
        render();
      }
    }
    if (e.key === 'Enter' && $modalOverlay.classList.contains('show')) {
      saveSite();
    }
  });
}

function bindImportExport() {
  $btnExport.addEventListener('click', () => {
    document.getElementById('settingsPopover')?.classList.remove('show');
    exportJSON();
  });
  $btnImport.addEventListener('click', () => {
    document.getElementById('settingsPopover')?.classList.remove('show');
    $fileImport.click();
  });
  $fileImport.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) await importJSON(file);
    $fileImport.value = '';
  });
}

// ====== 设置弹出菜单 ======
function bindSettingsPopover() {
  const $wrap = document.querySelector('.settings-wrap');
  const $btn = document.getElementById('btnSettings');
  const $popover = document.getElementById('settingsPopover');

  $btn.addEventListener('click', (e) => {
    e.stopPropagation();
    $popover.classList.toggle('show');
  });

  // 点击外部关闭
  document.addEventListener('click', (e) => {
    if (!$wrap.contains(e.target)) $popover.classList.remove('show');
  });

  // Esc 关闭
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') $popover.classList.remove('show');
  });
}

// ====== 同步 ======
let _syncEnabled = false;

async function toggleSync() {
  const $badge = document.getElementById('syncBadge');

  if (_syncEnabled) {
    _syncEnabled = false;
    await TabHubSync.setEnabled(false);
    $badge.classList.remove('active');
    toast('同步已关闭', 'info');
    return;
  }

  if (!TabHubSync.isSupported()) {
    toast('当前浏览器不支持 Chrome 账号同步', 'error');
    return;
  }

  const localSites = await Store.getAll();
  const merged = await TabHubSync.resolveConflicts(localSites);
  if (merged && merged.length > localSites.length) {
    const diff = merged.length - localSites.length;
    await chrome.storage.local.set({ tabhub_sites: merged });
    toast(`已从云端合并 ${diff} 条新网址`, 'success');
  }

  _syncEnabled = true;
  await TabHubSync.setEnabled(true);
  $badge.classList.add('active');

  const sites = await Store.getAll();
  await TabHubSync.syncToChrome(sites);
  toast('同步已开启', 'success');
}

function bindSync() {
  const $btn = document.getElementById('btnSync');
  if (!$btn) return;

  $btn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleSync();
    // 关闭 popover
    document.getElementById('settingsPopover')?.classList.remove('show');
  });

  TabHubSync.isEnabled().then((enabled) => {
    _syncEnabled = enabled;
    const $badge = document.getElementById('syncBadge');
    if ($badge && enabled) $badge.classList.add('active');
  });
}

// ====== 初始化 ======
function init() {
  bindNav();
  bindSearch();
  bindContent();
  bindModal();
  bindKeyboard();
  bindImportExport();
  bindFolderPicker();
  bindSync();
  bindSettingsPopover();

  // 数据变化时自动刷新（防抖 150ms 避免频繁重绘）
  let _renderTimer;
  Store.onChange(() => {
    clearTimeout(_renderTimer);
    _renderTimer = setTimeout(() => render(), 150);
    // 自动同步到云端
    if (_syncEnabled) {
      Store.getAll().then((sites) => TabHubSync.scheduleSync(sites));
    }
  });

  // readingList 事件监听（Chrome 120+）
  if (ReadingList.isSupported()) {
    const rl = chrome.readingList;
    if (rl.onEntryAdded) rl.onEntryAdded.addListener(() => render());
    if (rl.onEntryDeleted) rl.onEntryDeleted.addListener(() => render());
    if (rl.onEntryUpdated) rl.onEntryUpdated.addListener(() => render());
  }

  // 标签页变化时刷新（过滤无关事件）
  if (chrome.tabs?.onCreated) chrome.tabs.onCreated.addListener(() => { updateBadges(); if (state.view === 'tabs' && !state.search) render(); });
  if (chrome.tabs?.onRemoved) chrome.tabs.onRemoved.addListener(() => { updateBadges(); if (state.view === 'tabs' && !state.search) render(); });
  if (chrome.tabs?.onUpdated) chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    // 只在 URL 或标题变化时重绘，忽略 favicon/loading/audible 等频繁事件
    if (!changeInfo.url && !changeInfo.title) return;
    if (state.view === 'tabs' && !state.search) render();
  });

  render();
}

init();
