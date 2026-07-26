import { STORAGE_KEY } from './constants.js';

const SYNC_SITES_KEY = STORAGE_KEY;
const SYNC_META_KEY = 'tabhub_sync_meta';
const CHUNK_SIZE = 7500;
const SYNC_WRITE_DELAY = 2000;

let _syncWriteTimer = null;
let _syncEnabled = false;

function chunkSites(sites) {
  const json = JSON.stringify(sites);
  const chunks = [];
  for (let i = 0; i < json.length; i += CHUNK_SIZE) {
    chunks.push(json.slice(i, i + CHUNK_SIZE));
  }
  return chunks;
}

function dechunkSites(chunks) {
  if (!chunks.length) return [];
  try {
    return JSON.parse(chunks.join(''));
  } catch {
    return [];
  }
}

function mergeUnique(from, to) {
  const urlSet = new Set(to.map((s) => s.url));
  const merged = [...to];
  for (const s of from) {
    if (!urlSet.has(s.url)) merged.push(s);
  }
  return merged;
}

export const TabHubSync = {
  isSupported() {
    return typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync;
  },

  async isEnabled() {
    if (!this.isSupported()) return false;
    const result = await chrome.storage.local.get('tabhub_sync_enabled');
    return !!result.tabhub_sync_enabled;
  },

  async setEnabled(enabled) {
    _syncEnabled = enabled;
    await chrome.storage.local.set({ tabhub_sync_enabled: enabled });
  },

  async readFromChrome() {
    if (!this.isSupported()) return null;
    try {
      const meta = await chrome.storage.sync.get(SYNC_META_KEY);
      const count = meta[SYNC_META_KEY]?.count || 0;
      if (count === 0) return null;

      const keys = [];
      for (let i = 0; i < count; i++) {
        keys.push(`${SYNC_SITES_KEY}_${i}`);
      }
      const result = await chrome.storage.sync.get(keys);
      const chunks = [];
      for (let i = 0; i < count; i++) {
        chunks.push(result[`${SYNC_SITES_KEY}_${i}`] || '');
      }
      return dechunkSites(chunks);
    } catch {
      return null;
    }
  },

  async syncToChrome(sites) {
    if (!this.isSupported() || !_syncEnabled) return;
    if (!sites) return;

    try {
      const chunks = chunkSites(sites);
      const data = {};

      for (let i = 0; i < chunks.length; i++) {
        data[`${SYNC_SITES_KEY}_${i}`] = chunks[i];
      }

      const oldMeta = await chrome.storage.sync.get(SYNC_META_KEY);
      const oldCount = oldMeta[SYNC_META_KEY]?.count || 0;

      for (let i = chunks.length; i < oldCount; i++) {
        data[`${SYNC_SITES_KEY}_${i}`] = '';
      }

      data[SYNC_META_KEY] = {
        count: chunks.length,
        updatedAt: Date.now(),
      };

      await chrome.storage.sync.set(data);
    } catch (e) {
      console.warn('TabHub sync write failed:', e);
    }
  },

  scheduleSync(sites) {
    clearTimeout(_syncWriteTimer);
    _syncWriteTimer = setTimeout(() => this.syncToChrome(sites), SYNC_WRITE_DELAY);
  },

  async resolveConflicts(localSites) {
    if (!this.isSupported()) return localSites;

    const syncSites = await this.readFromChrome();
    if (!syncSites || !syncSites.length) return localSites;
    if (!localSites || !localSites.length) return syncSites;

    const localTime = localSites.reduce((max, s) => Math.max(max, s.createdAt || 0), 0);
    const syncTime = syncSites.reduce((max, s) => Math.max(max, s.createdAt || 0), 0);

    if (syncTime > localTime) {
      return mergeUnique(localSites, syncSites);
    }
    return mergeUnique(syncSites, localSites);
  },
};
