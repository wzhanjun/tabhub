# TabHub — Agent Guide

## What this is

Chrome Extension (Manifest V3). No build step, no bundler, no package.json, no tests. Load the repo root as an unpacked extension in `chrome://extensions` (Developer Mode on).

Minimum Chrome: 120 (for `chrome.readingList` API).

## Directory layout

```
manifest.json            # MV3 manifest — entry points defined here
lib/utils.js             # Shared pure utilities (genId, faviconUrl, escapeHtml, domain, toast, timeAgo)
lib/store.js             # Data layer (chrome.storage.local, in-memory cache, key-aware onChange)
lib/sync.js              # Chrome account sync (chrome.storage.sync with chunking)
lib/bookmarks.js         # Chrome bookmarks tree wrapper
lib/readinglist.js       # Chrome readingList wrapper (Chrome 120+)
lib/search.js            # Cross-source search (sites + bookmarks + reading list)
popup/popup.html|css|js  # Extension popup — ES module, imports lib/store.js + lib/utils.js
newtab/index.html|css|js # New-tab page (chrome_url_overrides.newtab) — ES module
background/service-worker.js  # Context menus, page-description proxy fetch, commands (ES module)
assets/gen_icons.py      # Icon generator script (Python)
```

## Key gotchas

- **All JS files are ES modules** — popup.js, newtab.js, and service-worker.js all import from `lib/`. Shared logic lives in `lib/utils.js`.
- **Three storage keys:**
  - `tabhub_sites` — the main site list (array of `{id, title, url, tags[], pinned, createdAt, description, favicon, lastUsed}`)
  - `tabhub_read_toggle` — manual read/unread overrides (object mapping `url → boolean`); native `hasBeenRead` is the fallback
  - `tabhub_groups` — ordered group name list for custom drag-sort ordering
- **Store has an in-memory cache** — first `getAll()` loads from `chrome.storage.local`, subsequent calls use cache. Cache is updated via `chrome.storage.onChanged` listener. `onChange()` callbacks receive the list of changed keys so consumers can skip unnecessary re-renders.
- **`Store.add()` deduplicates by URL** — returns `null` if the URL already exists. Also validates URLs with `isValidUrl()`.
- **Service worker fetches page descriptions** via `onMessage` listener (`fetch-description` type) to bypass CORS. It parses `<meta>` tags with regex (no DOM in SW). Rate-limited per hostname (5s).
- **`chrome.readingList` may not exist** in non-Chrome or older Chrome. Always guard with `ReadingList.isSupported()`.
- **Keyboard shortcuts:** `Ctrl+Shift+S` / `Cmd+Shift+S` opens popup; `Alt+T` opens new-tab page. Both defined in `manifest.json` `commands`.
- **Chinese (zh-CN) UI.** All user-facing strings, comments, and `timeAgo()` logic are in Chinese.
- **Quick tools** on the new-tab page are customizable — stored in `tabhub_quick_tools` in `chrome.storage.local`. Falls back to hardcoded defaults.

## Loading changes

After editing any file, go to `chrome://extensions` and click the refresh (🔄) button on the TabHub extension card. Service worker changes require this. No compilation needed.

## Data flow

- **All writes go through `Store`** — popup, newtab, and service worker all use `Store.add()`/`Store.update()`/`Store.remove()`. The service worker imports Store directly.
- **Chrome sync** — `lib/sync.js` handles `chrome.storage.sync` with chunking (max 8KB/item, 100KB total). Sites are split across `tabhub_sites_0`, `tabhub_sites_1`, etc. Conflict resolution: newer `createdAt` wins, then merge uniques. Toggle via ☁️ button in sidebar/footer. Delayed write (2s debounce).
- **Import/Export:** JSON array format. Import supports `'merge'` (dedup by URL) and `'replace'` modes. Exported files are named `tabhub-sites-YYYY-MM-DD.json`.
