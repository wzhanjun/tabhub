export const genId = () =>
  crypto?.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function faviconUrl(url) {
  try {
    const h = new URL(url).hostname;
    return `https://www.google.com/s2/favicons?domain=${h}&sz=64`;
  } catch {
    return '';
  }
}

export function getInitial(url) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '');
    return (h[0] || '?').toUpperCase();
  } catch { return '?'; }
}

export function getFallbackColor(url) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '');
    let hash = 0;
    for (let i = 0; i < h.length; i++) hash = h.charCodeAt(i) + ((hash << 5) - hash);
    const palette = ['#6366F1','#EC4899','#14B8A6','#F59E0B','#8B5CF6','#06B6D4','#F97316','#84CC16','#3B82F6','#EF4444','#A855F7','#10B981'];
    return palette[Math.abs(hash) % palette.length];
  } catch { return '#6366F1'; }
}

export function faviconHtml(url) {
  if (!url) return '';
  const src = faviconUrl(url);
  if (!src) {
    return `<span class="favicon-fallback" style="background:${getFallbackColor(url)}">${escapeHtml(getInitial(url))}</span>`;
  }
  return `<img src="${escapeHtml(src)}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">` +
    `<span class="favicon-fallback" style="display:none;background:${getFallbackColor(url)}">${escapeHtml(getInitial(url))}</span>`;
}

export function bindFaviconErrors(root) {
  root.querySelectorAll('img').forEach((img) => {
    if (img.dataset.fbBound) return;
    if (!img.nextElementSibling?.classList?.contains('favicon-fallback')) return;
    img.dataset.fbBound = '1';
    const fb = img.nextElementSibling;
    img.addEventListener('error', () => { img.style.display = 'none'; fb.style.display = 'flex'; }, { once: true });
    if (img.complete && img.naturalWidth === 0) { img.style.display = 'none'; fb.style.display = 'flex'; }
  });
}

export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

export function domain(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); }
  catch { return url || ''; }
}

export function isValidUrl(url) {
  try { const u = new URL(url); return u.protocol === 'http:' || u.protocol === 'https:'; }
  catch { return false; }
}

let _toastTimer;
export function toast(msg, { type = 'info', duration = 2500, root = document } = {}) {
  let $t = root.getElementById('toast');
  if (!$t) {
    $t = root.createElement('div');
    $t.id = 'toast';
    root.body.appendChild($t);
  }
  $t.textContent = msg;
  $t.className = `toast show toast-${type}`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => $t.classList.remove('show'), duration);
}

export function timeAgo(ts) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day} 天前`;
  return new Date(ts).toLocaleDateString('zh-CN');
}

export function emptyState(icon, text, hint) {
  return `<div class="empty-state">
    <div class="empty-icon">${icon}</div>
    <div class="empty-text">${escapeHtml(text)}</div>
    ${hint ? `<div class="empty-hint">${escapeHtml(hint)}</div>` : ''}
  </div>`;
}
