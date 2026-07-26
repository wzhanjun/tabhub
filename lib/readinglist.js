// lib/readinglist.js — Chrome 待读列表封装 (chrome.readingList API, Chrome 120+)

export const ReadingList = {
  isSupported() {
    return typeof chrome !== 'undefined' && !!chrome.readingList;
  },

  async query(filter = {}) {
    if (!this.isSupported()) return [];
    try {
      return await chrome.readingList.query(filter);
    } catch (e) {
      console.warn('readingList query failed:', e);
      return [];
    }
  },

  async getAll() {
    return this.query({});
  },

  async getUnread() {
    return this.query({ hasBeenRead: false });
  },

  async getRead() {
    return this.query({ hasBeenRead: true });
  },

  async add({ url, title }) {
    if (!this.isSupported()) throw new Error('当前 Chrome 版本不支持 readingList API（需 Chrome 120+）');
    // hasBeenRead: false 必须显式传，否则部分 Chrome 版本会报错（参照 tabzen 原仓库实现）
    return chrome.readingList.addEntry({ url, title, hasBeenRead: false });
  },

  async remove(url) {
    if (!this.isSupported()) return;
    return chrome.readingList.removeEntry({ url });
  },

  async updateTitle(url, title) {
    if (!this.isSupported()) return;
    return chrome.readingList.updateEntry({ url, title });
  },
};
