// lib/bookmarks.js — Chrome 书签树封装

let _flatCache = null;
let _flatCacheTimer = null;

export function invalidateFlatCache() {
  clearTimeout(_flatCacheTimer);
  _flatCache = null;
}

// 监听书签变化，自动失效缓存
if (typeof chrome !== 'undefined' && chrome.bookmarks) {
  chrome.bookmarks.onCreated.addListener(invalidateFlatCache);
  chrome.bookmarks.onRemoved.addListener(invalidateFlatCache);
  chrome.bookmarks.onChanged.addListener(invalidateFlatCache);
  chrome.bookmarks.onMoved.addListener(invalidateFlatCache);
}

export const Bookmarks = {
  async getTree() {
    return chrome.bookmarks.getTree();
  },

  async search(query) {
    if (!query || !query.trim()) return [];
    return chrome.bookmarks.search(query);
  },

  // 扁平化书签列表（只含叶子节点 = 有 URL 的书签），附带文件夹路径
  async getFlat() {
    if (_flatCache) return _flatCache;
    const tree = await this.getTree();
    const result = [];
    const walk = (nodes, path = '') => {
      for (const node of nodes) {
        if (node.url) {
          result.push({ ...node, folderPath: path || '根' });
        }
        if (node.children) {
          const nextPath = path ? `${path} / ${node.title}` : node.title;
          walk(node.children, nextPath);
        }
      }
    };
    walk(tree);
    result.sort((a, b) => (b.dateAdded || 0) - (a.dateAdded || 0));
    _flatCache = result;
    return result;
  },

  // 获取书签文件夹树（只含目录，用于书签浏览视图）
  async getFolders() {
    const tree = await this.getTree();
    const buildFolder = (node, depth = 0) => {
      if (node.url) return null; // 跳过书签本身
      const folder = {
        id: node.id,
        title: node.title || '书签栏',
        depth,
        children: [],
        count: 0,
      };
      if (node.children) {
        for (const child of node.children) {
          if (child.url) {
            folder.count++;
          } else {
            const sub = buildFolder(child, depth + 1);
            if (sub) folder.children.push(sub);
          }
        }
      }
      return folder;
    };
    return tree.map((node) => buildFolder(node, 0)).filter(Boolean);
  },

  // 获取某个文件夹下的书签
  async getByFolder(folderId) {
    return chrome.bookmarks.getChildren(folderId);
  },
};
