// lib/store.js — 速记网址数据层
// 数据存储在 chrome.storage.local，key = 'tabhub_sites'
// 每条记录: { id, title, url, tags[], pinned, createdAt, favicon }

const STORAGE_KEY = 'tabhub_sites';
const TOGGLE_KEY = 'tabhub_read_toggle'; // 手动标记已读的 URL 集合
const GROUPS_KEY = 'tabhub_groups'; // 独立分组列表

const genId = () =>
  (crypto && crypto.randomUUID) ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const Store = {
  async getAll() {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    return result[STORAGE_KEY] || [];
  },

  async add({ title, url, tags = [], pinned = false, description = '' }) {
    const sites = await this.getAll();
    const site = {
      id: genId(),
      title: title || url,
      url,
      tags,
      pinned,
      description,
      createdAt: Date.now(),
      lastUsed: 0,
      favicon: this._favicon(url),
    };
    sites.unshift(site);
    await chrome.storage.local.set({ [STORAGE_KEY]: sites });
    return site;
  },

  // 记录最近使用时间（点击网址时调用）
  async recordUse(id) {
    const sites = await this.getAll();
    const site = sites.find((s) => s.id === id);
    if (!site) return;
    site.lastUsed = Date.now();
    await chrome.storage.local.set({ [STORAGE_KEY]: sites });
  },

  async update(id, patch) {
    const sites = await this.getAll();
    const idx = sites.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    sites[idx] = { ...sites[idx], ...patch };
    if (patch.url) sites[idx].favicon = this._favicon(patch.url);
    await chrome.storage.local.set({ [STORAGE_KEY]: sites });
    return sites[idx];
  },

  async remove(id) {
    const sites = await this.getAll();
    await chrome.storage.local.set({ [STORAGE_KEY]: sites.filter((s) => s.id !== id) });
  },

  async togglePin(id) {
    const sites = await this.getAll();
    const site = sites.find((s) => s.id === id);
    if (!site) return null;
    return this.update(id, { pinned: !site.pinned });
  },

  async getAllTags() {
    const sites = await this.getAll();
    const tagSet = new Set();
    sites.forEach((s) => (s.tags || []).forEach((t) => tagSet.add(t)));
    return [...tagSet].sort();
  },

  // —— 独立分组管理 ——
  async getGroups() {
    const result = await chrome.storage.local.get(GROUPS_KEY);
    return result[GROUPS_KEY] || [];
  },

  async addGroup(name) {
    const groups = await this.getGroups();
    if (!groups.includes(name)) {
      groups.push(name);
      await chrome.storage.local.set({ [GROUPS_KEY]: groups });
    }
    return groups;
  },

  async removeGroup(name) {
    const groups = await this.getGroups();
    await chrome.storage.local.set({ [GROUPS_KEY]: groups.filter((g) => g !== name) });
    // 同时从所有网址中移除该标签
    const sites = await this.getAll();
    let changed = false;
    for (const s of sites) {
      if ((s.tags || []).includes(name)) {
        s.tags = (s.tags || []).filter((t) => t !== name);
        changed = true;
      }
    }
    if (changed) await chrome.storage.local.set({ [STORAGE_KEY]: sites });
  },

  // 重排分组顺序（拖拽后调用）
  async reorderGroups(orderedNames) {
    await chrome.storage.local.set({ [GROUPS_KEY]: orderedNames });
    return orderedNames;
  },

  // 确保标签存在于分组列表中（添加网址时自动收录）
  async ensureGroups(names) {
    if (!names || !names.length) return;
    const groups = await this.getGroups();
    let changed = false;
    for (const n of names) {
      if (n && !groups.includes(n)) {
        groups.push(n);
        changed = true;
      }
    }
    if (changed) await chrome.storage.local.set({ [GROUPS_KEY]: groups });
  },

  async exportJSON() {
    return JSON.stringify(await this.getAll(), null, 2);
  },

  async importJSON(jsonStr, mode = 'merge') {
    let data;
    try {
      data = JSON.parse(jsonStr);
    } catch {
      throw new Error('JSON 格式无效');
    }
    if (!Array.isArray(data)) throw new Error('JSON 应为数组格式');

    // 补全缺失字段
    data = data.map((s) => ({
      id: s.id || genId(),
      title: s.title || s.url || '',
      url: s.url || '',
      tags: s.tags || [],
      pinned: !!s.pinned,
      createdAt: s.createdAt || Date.now(),
      favicon: this._favicon(s.url || ''),
      ...s,
    }));

    if (mode === 'replace') {
      await chrome.storage.local.set({ [STORAGE_KEY]: data });
    } else {
      const existing = await this.getAll();
      const existingUrls = new Set(existing.map((s) => s.url));
      const newSites = data.filter((s) => !existingUrls.has(s.url));
      await chrome.storage.local.set({ [STORAGE_KEY]: [...newSites, ...existing] });
    }
    return data.length;
  },

  _favicon(url) {
    try {
      const domain = new URL(url).hostname;
      return `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
    } catch {
      return '';
    }
  },

  // —— 手动标记已读/未读 ——
  // readingList API 不支持直接设置 hasBeenRead，用本地 override 替代
  // toggles[url] = true  → 强制已读
  // toggles[url] = false → 强制未读（覆盖原生已读）
  // 无 key               → 跟随原生 hasBeenRead
  async getReadToggle() {
    const result = await chrome.storage.local.get(TOGGLE_KEY);
    return result[TOGGLE_KEY] || {};
  },

  // nativeRead: 该条目的原生 hasBeenRead 状态，用于正确翻转
  async toggleRead(url, nativeRead = false) {
    const toggles = await this.getReadToggle();
    const currentRead = url in toggles ? toggles[url] : nativeRead;
    toggles[url] = !currentRead;
    await chrome.storage.local.set({ [TOGGLE_KEY]: toggles });
    return toggles[url];
  },

  // storage 变化监听（供页面订阅刷新）
  _listeners: [],
  onChange(fn) {
    this._listeners.push(fn);
  },
  _notify() {
    this._listeners.forEach((fn) => fn());
  },
};

// 监听 storage 变化，自动通知订阅者
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes[STORAGE_KEY] || changes[TOGGLE_KEY] || changes[GROUPS_KEY])) {
    Store._notify();
  }
});
