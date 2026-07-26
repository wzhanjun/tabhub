// lib/search.js — 跨源全局搜索
// 一次搜索三大数据源：速记网址 + Chrome 书签 + 待读列表

import { Store } from './store.js';
import { Bookmarks } from './bookmarks.js';
import { ReadingList } from './readinglist.js';

export const GlobalSearch = {
  async search(query) {
    if (!query || !query.trim()) {
      return { sites: [], bookmarks: [], readingList: [], total: 0 };
    }
    const q = query.toLowerCase().trim();

    const [allSites, bmResults, rlEntries] = await Promise.all([
      Store.getAll(),
      Bookmarks.search(q),
      ReadingList.getAll(),
    ]);

    const sites = allSites
      .filter(
        (s) =>
          s.title?.toLowerCase().includes(q) ||
          s.url?.toLowerCase().includes(q) ||
          (s.tags || []).some((t) => t.toLowerCase().includes(q))
      )
      .map((s) => ({ _source: 'site', ...s }));

    const bookmarks = bmResults
      .filter((b) => b.url) // 排除文件夹
      .map((b) => ({ _source: 'bookmark', ...b }));

    const readingList = rlEntries
      .filter((e) => e.title?.toLowerCase().includes(q) || e.url?.toLowerCase().includes(q))
      .map((e) => ({ _source: 'readingList', ...e }));

    return {
      sites,
      bookmarks,
      readingList,
      total: sites.length + bookmarks.length + readingList.length,
    };
  },
};
