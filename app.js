/* RYS CRM: a small Monday-style board on Supabase. */
(function () {
  // version stamped by scripts/release.sh; when a newer one is published the app reloads itself
  const APP_V = (() => { try { return new URL(document.currentScript.src).searchParams.get('v') || ''; } catch (e) { return ''; } })();
  'use strict';
  const C = window.RYS_CONFIG;
  const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: true, lock: (name, timeout, fn) => fn() } });
  const $app = document.getElementById('app');
  // feel like an app on iPhone: block pinch-zoom (Safari ignores user-scalable=no)
  ['gesturestart', 'gesturechange'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));

  const S = {
    user: null, me: null,
    groups: [], subGroups: [], columns: [], subColumns: [], people: {}, members: [],
    items: [], subitems: [], updCounts: {},
    sel: new Set(), view: 'urgent', search: '', groupFilter: null, collapsed: {},
    openItem: null, panelTab: 'updates',
    sort: null, filters: {}, updText: {}, lastAct: {}, mentions: [], mentionDone: new Set(), staleDays: 7
  };
  try { S.staleDays = Number(localStorage.getItem('rys_stale')) || 7; } catch (e) {}
  try { S.urgMine = localStorage.getItem('rys_urg_mine') === '1'; } catch (e) {}
  try { S.colView = localStorage.getItem('rys_colview') || 'all'; } catch (e) { S.colView = 'all'; }
  // finished groups start folded so the active customers are on top (until the user opens them)
  const SHUT_BY_DEFAULT = ['group_mm3qrzhe', 'group_mm1qdp4y', 'group_incomplete'];
  const isShut = (gid) => (gid in S.collapsed ? !!S.collapsed[gid] : SHUT_BY_DEFAULT.includes(gid));
  // desktop column views: fewer columns for a specific job
  const COL_VIEWS = {
    sales: ['phone_mkza5fxd', 'status', 'color_mkzan83x', 'person', 'date4', 'color_mkzacdbj', 'color_mkzbscf7', 'color_mkzbejpk', 'text_mkzataf7', 'long_textycnewz3l'],
    money: ['status', 'person', 'date4', 'numeric_mkzb5nh7', 'numeric_mkzbwczt', 'color_mkzdqyqy', 'color_mkzas8qy', 'color_mm839b3d']
  };
  const viewCols = () => { const ids = COL_VIEWS[S.colView]; if (!ids) return S.columns; return S.columns.filter((c) => ids.includes(c.id) || (S.colView === 'money' && c.type === 'checkbox')); };
  try { S.collapsed = JSON.parse(localStorage.getItem('rys_collapsed') || '{}'); } catch (e) { S.collapsed = {}; }

  /* ---------- helpers ---------- */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const toast = (msg, undo) => {
    const t = document.getElementById('toast'); t.innerHTML = '';
    t.appendChild(document.createTextNode(msg));
    if (undo) { const b = document.createElement('button'); b.textContent = 'בטל'; b.onclick = async () => { t.classList.remove('show'); await undo(); }; t.appendChild(b); }
    t.classList.toggle('undo', !!undo); t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), undo ? 6000 : 2600);
  };
  const icon = {
    history: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
    board: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 10v10"/></svg>',
    kanban: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="10" rx="1"/><rect x="17" y="4" width="4" height="13" rx="1"/></svg>',
    search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#62636f" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    chat: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
    close: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    chevL: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
    logout: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l-5-5 5-5M5 12h11"/></svg>',
    trash: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
    gear: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    spark: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>',
    send: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 12L4 4l3 8-3 8z"/><path d="M7 12h13"/></svg>',
    wa: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2s.2-1.1.2-1.2-.2-.2-.4-.3z"/></svg>',
    phone: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
    chart: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    more: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    bell: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
    sort: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/></svg>',
    filter: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></svg>',
    plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
  };
  const fmtDate = (d) => { if (!d) return ''; const [y, m, dd] = String(d).slice(0, 10).split('-'); return dd && m ? `${dd}/${m}/${y.slice(2)}` : String(d); };
  const fmtWhen = (ts) => { const d = new Date(ts); return d.toLocaleDateString('he-IL', { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' + d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }); };
  const fmtMoney = (n) => '₪' + Math.round(n).toLocaleString('he-IL');
  const fmtNum = (n) => (n === null || n === undefined || n === '') ? '' : (isNaN(Number(n)) ? String(n) : Number(n).toLocaleString('he-IL'));
  const initials = (n) => (n || '?').trim().charAt(0).toUpperCase();
  const ink = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return '#fff'; const n = parseInt(m[1], 16); const lum = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; const L = 0.2126 * lum(n >> 16) + 0.7152 * lum((n >> 8) & 255) + 0.0722 * lum(n & 255); return L > 0.28 ? '#1f2030' : '#fff'; };
  const darken = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return hex; if (ink(hex) === '#fff') return hex; const n = parseInt(m[1], 16); const f = (v) => Math.round(v * 0.55); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
  const colOf = (cols, id) => cols.find((c) => c.id === id);
  const plain = (html) => { const d = document.createElement('div'); d.innerHTML = window.DOMPurify.sanitize(String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n')); return (d.textContent || '').replace(/[\ufeff\u200b]/g, '').replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim(); };
  const phoneDigits = (v) => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('972')) d = '0' + d.slice(3); return d; };
  const fmtPhone = (v) => { const d = phoneDigits(v); if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`; if (d.length === 9) return `${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`; return String(v || ''); };
  const waUrl = (v) => 'https://wa.me/' + phoneDigits(v).replace(/^0/, '972');
  const telUrl = (v) => 'tel:' + phoneDigits(v);
  const memberOf = (personId) => S.members.find((m) => String(m.person_id) === String(personId));
  const personName = (id) => { const m = memberOf(id); return m ? m.name : ((S.people[id] || {}).name || id); };
  const authorName = (u) => { const m = memberOf(u.creator_id); return m ? m.name : (u.creator_name || (S.people[u.creator_id] || {}).name || 'משתמש'); };
  const PCOL = ['#0b63c7', '#e2445c', '#00a36c', '#a25ddc', '#fd8c3d', '#037f9c', '#bb3354', '#5559df'];
  const personColor = (id) => { const i = S.members.findIndex((m) => String(m.person_id) === String(id)); if (i >= 0) return PCOL[i % PCOL.length]; let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0; return PCOL[2 + (Math.abs(h) % (PCOL.length - 2))]; };
  const daysAgo = (ts) => Math.floor((Date.now() - new Date(ts).getTime()) / 86400000);

  function statusInfo(col, v) {
    const s = col.settings || {};
    const labels = s.labels || {};
    let idx = v && v.index != null ? String(v.index) : null;
    if (idx == null) {
      // Monday shows label 5 as the default for an empty cell when it has text
      if (labels['5']) idx = '5'; else return { text: '', color: null };
    }
    if (!labels[idx]) return { text: '', color: null, idx };
    const lc = (s.labels_colors || {})[idx];
    return { text: labels[idx], color: lc ? lc.color : '#797e93', idx };
  }
  function statusOptions(col) {
    const s = col.settings || {};
    const labels = s.labels || {};
    const pos = s.labels_positions_v2 || {};
    const deact = new Set((s.deactivated_labels || []).map(String));
    return Object.keys(labels).filter((k) => labels[k] !== '' && !deact.has(k))
      .sort((a, b) => (pos[a] ?? 999) - (pos[b] ?? 999) || Number(a) - Number(b))
      .map((k) => ({ idx: k, text: labels[k], color: ((s.labels_colors || {})[k] || {}).color || '#797e93' }));
  }
  function cellText(col, v) {
    if (v == null) return '';
    switch (col.type) {
      case 'status': return statusInfo(col, v).text;
      case 'people': return (v || []).map((id) => personName(id)).join(', ');
      case 'phone': return fmtPhone(v);
      case 'date': return fmtDate(v);
      case 'numbers': return fmtNum(v);
      case 'checkbox': return v ? '✓' : '';
      default: return String(v);
    }
  }

  /* ---------- data ---------- */
  async function loadAll() {
    const [g, c, p, it, up, mem, md] = await Promise.all([
      sb.from('rys_groups').select('*').order('position'),
      sb.from('rys_columns').select('*').order('position'),
      sb.from('rys_people').select('*'),
      fetchAll('rys_items', '*', (q) => q.eq('archived', false).order('position')),
      fetchAll('rys_updates', 'id,item_id,parent_id,body,creator_id,creator_name,created_at'),
      sb.from('rys_members').select('*'),
      sb.from('rys_mention_done').select('update_id')
    ]);
    for (const r of [g, c, p, mem]) if (r.error) throw r.error;
    S.groups = g.data.filter((x) => x.board_id === C.boardId);
    S.subGroups = g.data.filter((x) => x.board_id === C.subBoardId);
    S.columns = c.data.filter((x) => x.board_id === C.boardId && !['subtasks','file','name'].includes(x.type) && !x.hidden);
    S.subColumns = c.data.filter((x) => x.board_id === C.subBoardId && !['file','name'].includes(x.type) && !x.hidden);
    S.people = {}; p.data.forEach((x) => { S.people[x.id] = Object.assign({}, x, { photo: null }); });
    const nc = c.data.find((x) => x.board_id === C.boardId && x.type === 'name'); S.nameTitle = nc ? nc.title : 'לקוח';
    S.members = mem.data;
    S.items = it.filter((x) => x.board_id === C.boardId);
    S.subitems = it.filter((x) => x.board_id === C.subBoardId);
    S.updCounts = {}; S.updText = {}; S.lastAct = {}; S.lastUpd = {};
    up.forEach((u) => {
      if (!u.parent_id) S.updCounts[u.item_id] = (S.updCounts[u.item_id] || 0) + 1;
      const t = plain(u.body);
      S.updText[u.item_id] = (S.updText[u.item_id] || '') + ' ' + t.toLowerCase();
      if (!S.lastUpd[u.item_id] || u.created_at > S.lastUpd[u.item_id].created_at) S.lastUpd[u.item_id] = { created_at: u.created_at, text: t, who: authorName(u) };
    });
    S.items.forEach((i) => { const lu = S.lastUpd[i.id]; S.lastAct[i.id] = lu && lu.created_at > i.updated_at ? lu.created_at : i.updated_at; });
    S.mentionDone = new Set(((md && md.data) || []).map((r) => String(r.update_id)));
    S.allUpdates = up;
    S.me = S.members.find((m) => m.user_id === S.user.id);
    if (S.me) ensurePayRows();
  }
  async function fetchAll(table, cols, mod) {
    const out = []; let from = 0; const step = 1000;
    for (;;) {
      let q = sb.from(table).select(cols).range(from, from + step - 1);
      if (mod) q = mod(q);
      const { data, error } = await q;
      if (error) throw error;
      out.push(...data);
      if (data.length < step) return out;
      from += step;
    }
  }

  async function saveItem(item, patch, quiet) {
    const { data, error } = await sb.from('rys_items').update(patch).eq('id', item.id).select().single();
    if (error) { toast('השמירה נכשלה: ' + error.message); return null; }
    const moved = data.group_id !== item.group_id && !('group_id' in patch);
    Object.assign(item, data); S.lastAct[item.id] = data.updated_at || new Date().toISOString();
    if (moved && !quiet) { const g = S.groups.find((x) => x.id === data.group_id); if (g) toast(`עבר לקבוצה "${g.title}"`); }
    return data;
  }
  // before a customer is marked done: list what is still open (payments, delivery, invoices)
  function doneGaps(item) {
    const out = [];
    const rows = S.subitems.filter((x) => x.parent_item_id === item.id && nisNum(x.vals.text_mm2tdf23) != null);
    const unpaid = rows.filter((x) => String((x.vals.status || {}).index) !== '1');
    if (unpaid.length) out.push(unpaid.length === 1 ? `תשלום אחד לא סומן "שולם" (${esc(unpaid[0].name)})` : `${unpaid.length} תשלומים לא סומנו "שולם"`);
    const total = rows.reduce((a, x) => a + nisNum(x.vals.text_mm2tdf23), 0), deal = nisNum(item.vals.numeric_mkzb5nh7);
    if (rows.length && deal != null && Math.abs(total - deal) > 0.5 && !(item.vals._pay_ok && item.vals._pay_ok === paySig(item))) out.push(`סכום התשלומים ${fmtMoney(total)} לא שווה לעסקה ${fmtMoney(deal)}`);
    if (!rows.length) out.push('אין שורות תשלום עם סכום');
    const dl = item.vals.color_mkzan83x;
    if (!dl || String(dl.index) !== '1') out.push('האספקה לא סומנה "סופק"');
    const noInv = rows.filter((x) => String((x.vals.color_mkzca8y4 || {}).index) !== '1');
    if (noInv.length) out.push(noInv.length === 1 ? `חשבונית לא סומנה "יצאה" (${esc(noInv[0].name)})` : `${noInv.length} שורות שהחשבונית בהן לא סומנה "יצאה"`);
    return out;
  }
  function askDone(item, gaps) {
    return new Promise((resolve) => {
      const sc = h('<div class="scrim" style="z-index:80"></div>');
      const d = h(`<div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="dlgt"><h2 id="dlgt">לסמן את ${esc(item.name)} כהושלם?</h2><p>עוד לא הכל סגור אצל הלקוח הזה:</p><ul>${gaps.map((g) => `<li>${g}</li>`).join('')}</ul><div class="dact"><button class="btn ghost" data-no>ביטול</button><button class="btn" data-yes>לסמן בכל זאת</button></div></div>`);
      const close = (v) => { sc.remove(); d.remove(); resolve(v); };
      sc.addEventListener('click', () => close(false));
      d.querySelector('[data-no]').addEventListener('click', () => close(false));
      d.querySelector('[data-yes]').addEventListener('click', () => close(true));
      d.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(false); });
      document.body.append(sc, d); d.querySelector('[data-no]').focus();
    });
  }
  async function setVal(item, colId, value) {
    if (colId === C.statusColumn && item.board_id === C.boardId && value && ['1', '8'].includes(String(value.index)) && !(item.vals.status && ['1', '8'].includes(String(item.vals.status.index)))) {
      const gaps = doneGaps(item);
      if (gaps.length && !(await askDone(item, gaps))) { toast('לא סומן'); return null; }
    }
    const before = { vals: Object.assign({}, item.vals), group_id: item.group_id };
    const vals = Object.assign({}, item.vals);
    if (value === null || value === '' || (Array.isArray(value) && !value.length)) delete vals[colId]; else vals[colId] = value;
    const r = await saveItem(item, { vals }, true);
    if (r) {
      const g = r.group_id !== before.group_id ? S.groups.find((x) => x.id === r.group_id) : null;
      toast(g ? `נשמר, ועבר לקבוצה "${g.title}"` : 'נשמר', async () => { await saveItem(item, before, true); toast('השינוי בוטל'); renderContent(); if (S.openItem) renderPanel(); });
    }
    return r;
  }

  /* ---------- auth ---------- */
  function renderLogin(msg) {
    $app.innerHTML = '';
    const f = h(`<div class="login"><form novalidate>
      <h1>RYS CRM</h1><p>התחברות למערכת</p>
      <label class="field">שם משתמש<input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required dir="ltr"></label>
      <label class="field">סיסמה<input type="password" name="password" autocomplete="current-password" required dir="ltr"></label>
      <div class="err" role="alert">${esc(msg || '')}</div>
      <button class="btn" type="submit">כניסה</button>
    </form></div>`);
    f.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'מתחבר...';
      const { error } = await sb.auth.signInWithPassword({ email: String(fd.get('username')).trim().toLowerCase() + '@users.rys', password: fd.get('password') });
      if (error) { btn.disabled = false; btn.textContent = 'כניסה'; e.target.querySelector('.err').textContent = 'שם המשתמש או הסיסמה לא נכונים'; }
    });
    $app.appendChild(f);
    f.querySelector('input').focus();
  }

  async function start(session) {
    if (!session) { S.user = null; renderLogin(); return; }
    if (S.user && S.user.id === session.user.id) return;
    S.user = session.user;
    $app.innerHTML = '<div class="empty-state">טוען...</div>';
    try {
      await loadAll();
      S.me = S.members.find((m) => m.user_id === S.user.id);
      if (!S.me) { await sb.auth.signOut(); renderLogin('למשתמש הזה אין גישה למערכת'); return; }
      renderShell();
      subscribe();
      openFromHash();
      setTimeout(askPush, 1200);
    } catch (e) {
      $app.innerHTML = `<div class="empty-state">שגיאה בטעינה: ${esc(e.message)}</div>`;
    }
  }

  /* ---------- shell ---------- */
  function renderShell() {
    $app.innerHTML = '';
    const shell = h(`<div class="shell">
      <nav class="nav" aria-label="תפריט ראשי">
        <button class="logo" data-home aria-label="מסך הבית">RYS</button>
        <button class="navbtn" data-view="urgent" aria-label="מה דחוף">${icon.bell}<span class="badge" data-badge hidden></span><span class="nl">מה דחוף</span></button>
        <button class="navbtn" data-view="table" aria-label="לקוחות">${icon.board}<span class="nl">לקוחות</span></button>
        <button class="navbtn rare" data-view="kanban" aria-label="קנבן">${icon.kanban}</button>
        <button class="navbtn" data-view="profit" aria-label="רווח">${icon.chart}<span class="nl">רווח</span></button>
        <button class="navbtn rare" data-view="log" aria-label="שינויים">${icon.history}</button>
        <button class="navbtn rare bottom" data-view="admin" aria-label="ניהול והגדרות">${icon.gear}</button>
        <button class="navbtn rare" data-act="logout" aria-label="התנתקות">${icon.logout}</button>
        <button class="navbtn mob ask" data-act="ask" aria-label="אלוהים">${icon.spark}<span class="nl">אלוהים</span></button>
        <button class="navbtn more" data-act="more" aria-label="עוד" aria-haspopup="true">${icon.more}<span class="nl">עוד</span></button>
      </nav>
      <div class="main">
        <div class="top">
          <h1><button class="home" data-home>Restart your soul</button> <small id="total"></small></h1>
          <div class="tabs" role="tablist">
            <button class="tab" role="tab" data-view="urgent">מה דחוף <span class="badge" data-badge hidden></span></button>
            <button class="tab" role="tab" data-view="table">טבלה ראשית</button>
            <button class="tab" role="tab" data-view="kanban">קנבן</button>
            <button class="tab" role="tab" data-view="profit">רווח</button>
            <button class="tab" role="tab" data-view="log">שינויים</button>
            <button class="tab" role="tab" data-view="admin">ניהול</button>
          </div>
        </div>
        <div class="stats" id="stats"></div>
        <div class="toolbar">
          <button class="btn" data-act="new">${icon.plus} לקוח חדש</button>
          <div class="useg colview" role="group" aria-label="אילו עמודות להציג"><button data-cv="all">הכל</button><button data-cv="sales">מכירות</button><button data-cv="money">כספים</button></div>
          <label class="search">${icon.search}<span class="sr">חיפוש</span><input id="q" type="search" placeholder="חיפוש לפי שם, טלפון, ת״ז, מייל"></label>
        </div>
        <div class="fbar" id="fbar"></div>
        <div class="content" id="content"></div>
        <button class="fab" data-act="ask" aria-label="אלוהים" title="אלוהים">${icon.spark}<span>אלוהים</span></button>
      </div>
    </div>`);
    $app.appendChild(shell);
    shell.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { S.view = b.dataset.view; renderContent(); window.scrollTo(0, 0); document.getElementById('content').scrollTop = 0; }));
    shell.querySelectorAll('[data-home]').forEach((b) => b.addEventListener('click', () => { S.view = 'urgent'; S.search = ''; const q0 = shell.querySelector('#q'); if (q0) q0.value = ''; closePanel(); renderContent(); window.scrollTo(0, 0); document.getElementById('content').scrollTop = 0; }));
    shell.querySelector('[data-act=logout]').addEventListener('click', async () => { await sb.auth.signOut(); location.reload(); });
    shell.querySelector('[data-act=more]').addEventListener('click', openMore);
    shell.querySelector('[data-act=new]').addEventListener('click', () => newItem(S.groups[0].id, 'לקוח חדש', true));
    shell.querySelectorAll('[data-act=ask]').forEach((b) => b.addEventListener('click', openAsk));
    shell.querySelectorAll('[data-cv]').forEach((b) => b.addEventListener('click', () => { S.colView = b.dataset.cv; try { localStorage.setItem('rys_colview', S.colView); } catch (e) {} renderContent(); }));
    const q = shell.querySelector('#q');
    q.value = S.search;
    if (window.matchMedia('(max-width:760px)').matches) q.placeholder = 'חיפוש לקוח';
    q.addEventListener('input', () => { S.search = q.value.trim().toLowerCase(); if (S.search && !['table', 'kanban'].includes(S.view)) S.view = 'table'; renderContent(); });
    renderContent();
  }

  // mobile "עוד" sheet: the rarer screens
  function openMore() {
    const sc = h('<div class="scrim more-scrim"></div>');
    const sh = h(`<div class="sheet" role="dialog" aria-label="עוד"><div class="grab"></div>
      <button data-go="kanban">${icon.kanban}<span>קנבן</span></button>
      <button data-go="log">${icon.history}<span>שינויים</span></button>
      <button data-go="admin">${icon.gear}<span>ניהול והגדרות</span></button>
      <button data-go="logout" class="danger">${icon.logout}<span>התנתקות</span></button></div>`);
    const close = () => { sc.remove(); sh.remove(); };
    sc.addEventListener('click', close);
    sh.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', async () => {
      close();
      if (b.dataset.go === 'logout') { await sb.auth.signOut(); return location.reload(); }
      S.view = b.dataset.go; renderContent(); window.scrollTo(0, 0);
    }));
    document.body.append(sc, sh);
    sh.querySelector('button').focus();
  }

  function filtered() {
    let list = S.items;
    if (S.groupFilter) list = list.filter((i) => i.group_id === S.groupFilter);
    if (S.search) {
      const q = S.search;
      list = list.filter((i) => {
        if ((i.name || '').toLowerCase().includes(q)) return true;
        for (const c of S.columns) { const t = cellText(c, i.vals[c.id]); if (t && t.toLowerCase().includes(q)) return true; }
        const digits = q.replace(/\D/g, '');
        if (digits.length >= 4) { const ph = String(i.vals.phone_mkza5fxd || '').replace(/\D/g, ''); if (ph.includes(digits) || ph.replace(/^972/, '0').includes(digits)) return true; }
        if (q.length >= 2 && (S.updText[i.id] || '').includes(q)) return true;
        return false;
      });
    }
    for (const [cid, f] of Object.entries(S.filters)) {
      const c = colOf(S.columns, cid); if (!c) continue;
      if (f.labels) list = list.filter((i) => { const v = i.vals[cid]; const idx = v && v.index != null && statusInfo(c, v).text ? String(v.index) : ''; return f.labels.includes(idx); });
      else if (f.text) { const t = f.text.toLowerCase(); list = list.filter((i) => cellText(c, i.vals[cid]).toLowerCase().includes(t)); }
      else if (f.empty) list = list.filter((i) => !cellText(c, i.vals[cid]));
    }
    return sortRows(list);
  }
  function sortKey(c, it) {
    if (!c) return (it.name || '');
    const v = it.vals[c.id];
    if (c.type === 'status') { const s = c.settings || {}; const i = v && v.index != null && statusInfo(c, v).text ? String(v.index) : null; return i == null ? null : ((s.labels_positions_v2 || {})[i] ?? Number(i)); }
    if (c.type === 'numbers') return v == null || v === '' ? null : Number(v);
    if (c.type === 'checkbox') return v ? 1 : null;
    const t = cellText(c, v); return t ? (c.type === 'date' ? String(v) : t) : null;
  }
  function sortRows(list) {
    if (!S.sort) return list;
    const c = S.sort.col === 'name' ? null : colOf(S.columns, S.sort.col); const dir = S.sort.dir;
    return list.slice().sort((a, b) => {
      const x = sortKey(c, a), y = sortKey(c, b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'he')) * dir;
    });
  }
  function renderFbar() {
    const el = document.getElementById('fbar'); if (!el) return;
    el.innerHTML = '';
    if (['admin', 'urgent', 'profit'].includes(S.view)) return;
    const chips = [];
    if (S.sort) { const c = S.sort.col === 'name' ? { title: S.nameTitle } : colOf(S.columns, S.sort.col); chips.push({ t: `מיון: ${c ? c.title : ''} ${S.sort.dir > 0 ? '↑' : '↓'}`, x: () => { S.sort = null; } }); }
    for (const [cid, f] of Object.entries(S.filters)) {
      const c = colOf(S.columns, cid); if (!c) continue;
      const what = f.labels ? f.labels.map((k) => k === '' ? 'ריק' : ((c.settings.labels || {})[k] || k)).join(', ') : f.empty ? 'ריק' : `"${f.text}"`;
      chips.push({ t: `${c.title}: ${what}`, x: () => { delete S.filters[cid]; } });
    }
    if (!chips.length) return;
    chips.forEach((ch) => { const b = h(`<button class="fchip">${esc(ch.t)} <span aria-hidden="true">✕</span><span class="sr">הסרה</span></button>`); b.addEventListener('click', () => { ch.x(); renderContent(); }); el.appendChild(b); });
    if (chips.length > 1) { const b = h('<button class="btn text">ניקוי הכל</button>'); b.addEventListener('click', () => { S.sort = null; S.filters = {}; renderContent(); }); el.appendChild(b); }
  }
  function colMenu(anchor, c) {
    const id = c ? c.id : 'name';
    const el = h(`<div class="pop colmenu" role="dialog" aria-label="מיון וסינון ${esc(c ? c.title : S.nameTitle)}">
      <div class="mrow"><button class="opt" data-d="1">${icon.sort} סדר עולה</button><button class="opt" data-d="-1">${icon.sort} סדר יורד</button></div></div>`);
    el.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => { S.sort = { col: id, dir: Number(b.dataset.d) }; closePop(); renderContent(); }));
    if (c && c.type === 'status') {
      const cur = (S.filters[id] && S.filters[id].labels) || [];
      el.appendChild(h(`<div class="mh">${icon.filter} הצג רק:</div>`));
      statusOptions(c).concat([{ idx: '', text: 'ריק', color: '#e6e8ef' }]).forEach((o) => {
        const lb = h(`<label class="fopt"><input type="checkbox" ${cur.includes(o.idx) ? 'checked' : ''}><span class="sw" style="background:${esc(o.color)}"></span>${esc(o.text)}</label>`);
        lb.querySelector('input').addEventListener('change', (e) => {
          const set = new Set((S.filters[id] && S.filters[id].labels) || []);
          e.target.checked ? set.add(o.idx) : set.delete(o.idx);
          if (set.size) S.filters[id] = { labels: [...set] }; else delete S.filters[id];
          renderContent();
        });
        el.appendChild(lb);
      });
    } else if (c) {
      const f = h(`<form class="mrow"><label class="sr" for="ff">סינון לפי ${esc(c.title)}</label><input id="ff" placeholder="סינון: מכיל..." value="${esc((S.filters[id] || {}).text || '')}"><button class="btn">סינון</button></form>`);
      f.addEventListener('submit', (e) => { e.preventDefault(); const v = f.querySelector('input').value.trim(); if (v) S.filters[id] = { text: v }; else delete S.filters[id]; closePop(); renderContent(); });
      el.appendChild(f);
      const em = h('<button class="opt">רק שורות שהשדה הזה ריק בהן</button>'); em.addEventListener('click', () => { S.filters[id] = { empty: true }; closePop(); renderContent(); }); el.appendChild(em);
    }
    if (S.filters[id] || (S.sort && S.sort.col === id)) { const x = h('<button class="opt" style="color:var(--danger)">ניקוי מיון וסינון בעמודה</button>'); x.addEventListener('click', () => { delete S.filters[id]; if (S.sort && S.sort.col === id) S.sort = null; closePop(); renderContent(); }); el.appendChild(x); }
    openPop(anchor, el);
  }

  function renderStats() {
    const el = document.getElementById('stats');
    document.getElementById('total').textContent = `${S.items.length} לקוחות`;
    el.innerHTML = '';
    S.groups.forEach((g) => {
      const gi = S.items.filter((i) => i.group_id === g.id), n = gi.length;
      const sum = gi.reduce((a, i) => a + (Number(i.vals.numeric_mkzb5nh7) || 0), 0);
      const b = h(`<button class="stat" title="${esc(g.title)}" aria-pressed="${S.groupFilter === g.id}"><span class="t"><span class="dot" style="background:${esc(g.color)}"></span><span class="tl">${esc(g.title)}</span></span><span class="n">${n}</span>${sum ? `<span class="m">${fmtMoney(sum)}</span>` : ''}</button>`);
      b.addEventListener('click', () => { S.groupFilter = S.groupFilter === g.id ? null : g.id; renderContent(); });
      el.appendChild(b);
    });
  }

  function renderContent() {
    document.querySelectorAll('[data-view]').forEach((b) => {
      const on = b.dataset.view === S.view;
      b.setAttribute(b.classList.contains('tab') ? 'aria-selected' : 'aria-current', on);
    });
    const mb = document.querySelector('[data-act=more]'); if (mb) mb.setAttribute('aria-current', ['kanban', 'log', 'admin'].includes(S.view));
    renderStats(); renderFbar(); renderBadge();
    document.querySelectorAll('[data-cv]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.cv === S.colView));
    const cvw = document.querySelector('.colview'); if (cvw) cvw.style.display = S.view === 'table' ? '' : 'none';
    const el = document.getElementById('content');
    el.innerHTML = '';
    document.getElementById('stats').style.display = ['admin', 'urgent', 'profit', 'log'].includes(S.view) ? 'none' : '';
    document.querySelector('.toolbar').style.display = ['admin', 'urgent', 'profit', 'log'].includes(S.view) ? 'none' : '';
    if (S.view === 'admin') window.RYS_ADMIN.render(el, api);
    else if (S.view === 'urgent') el.appendChild(renderUrgent());
    else if (S.view === 'profit') el.appendChild(renderProfit());
    else if (S.view === 'log') el.appendChild(renderChanges());
    else if (S.view === 'kanban') el.appendChild(renderKanban()); else { el.appendChild(renderTable()); el.appendChild(renderCards()); }
  }

  /* ---------- table ---------- */
  const colWidth = (c) => c.width || ({ status: 150, people: 110, date: 110, numbers: 120, checkbox: 90, long_text: 220, email: 200, phone: 175 }[c.type] || 150);
  const gridCols = (cols, nameW) => `${nameW}px ` + cols.map((c) => colWidth(c) + 'px').join(' ');

  function renderTable() {
    const wrap = h('<div class="board-table"></div>');
    const list = filtered();
    const cols = viewCols();
    const tpl = gridCols(cols, 280);
    S.groups.forEach((g) => {
      const rows = list.filter((i) => i.group_id === g.id);
      if ((S.search || S.groupFilter || Object.keys(S.filters).length) && !rows.length) return;
      const collapsed = isShut(g.id) && !S.search;
      const sec = h(`<section class="group">
        <div class="ghead"><button class="toggle" aria-expanded="${!collapsed}" style="color:${darken(g.color)}">${collapsed ? icon.chevL : icon.chev}${esc(g.title)} <span class="count">${rows.length} לקוחות</span></button></div>
      </section>`);
      sec.querySelector('.toggle').addEventListener('click', () => { S.collapsed[g.id] = !collapsed; try { localStorage.setItem('rys_collapsed', JSON.stringify(S.collapsed)); } catch (e) {} renderContent(); });
      if (!collapsed) {
        const box = h(`<div class="gwrap" style="border-right-color:${esc(g.color)}"></div>`);
        const hcell = (c) => { const id = c ? c.id : 'name'; const on = S.filters[id] || (S.sort && S.sort.col === id); const b = h(`<button class="hbtn ${on ? 'on' : ''}" title="מיון וסינון">${esc(c ? c.title : S.nameTitle)}${S.sort && S.sort.col === id ? (S.sort.dir > 0 ? ' ↑' : ' ↓') : ''}${S.filters[id] ? ' ' + icon.filter : ''}</button>`); b.addEventListener('click', (e) => colMenu(e.currentTarget, c)); const d = h(`<div class="cell ${c ? '' : 'name'}"></div>`); d.appendChild(b); return d; };
        const head = h(`<div class="row head" style="grid-template-columns:${tpl}"></div>`);
        head.appendChild(hcell(null));
        cols.forEach((c) => head.appendChild(hcell(c)));
        box.appendChild(head);
        rows.forEach((it) => box.appendChild(renderRow(it, cols, tpl)));
        const add = h(`<div class="addrow"><label class="sr" for="add-${g.id}">הוספת לקוח לקבוצה ${esc(g.title)}</label><input id="add-${g.id}" placeholder="+ הוספת לקוח"></div>`);
        add.querySelector('input').addEventListener('keydown', async (e) => { if (e.key === 'Enter' && e.target.value.trim()) { const v = e.target.value.trim(); e.target.value = ''; await newItem(g.id, v, false); } });
        box.appendChild(add);
        box.appendChild(renderSumRow(rows, tpl, cols));
        sec.appendChild(box);
      }
      wrap.appendChild(sec);
    });
    if (!wrap.children.length) wrap.appendChild(h('<div class="empty-state">לא נמצאו לקוחות</div>'));
    return wrap;
  }

  function renderSumRow(rows, tpl, cols) {
    const r = h(`<div class="row sumrow" style="grid-template-columns:${tpl}"><div class="cell name"></div></div>`);
    (cols || S.columns).forEach((c) => {
      let t = '';
      if (c.type === 'numbers') { const s = rows.reduce((a, i) => a + (Number(i.vals[c.id]) || 0), 0); t = s ? fmtNum(s) : ''; }
      // checkboxes: how many are ticked in this group
      if (c.type === 'checkbox') { const n = rows.filter((i) => i.vals[c.id] === true || i.vals[c.id] === 'true' || (i.vals[c.id] && i.vals[c.id].checked)).length; t = n ? `${n}/${rows.length} ✓` : ''; }
      r.appendChild(h(`<div class="cell num">${esc(t)}</div>`));
    });
    return r;
  }

  function renderRow(it, cols, tpl, opts) {
    opts = opts || {};
    const row = h(`<div class="row" style="grid-template-columns:${tpl}"></div>`);
    const n = S.updCounts[it.id] || 0;
    const pi = opts.noOpen ? null : payIssue(it);
    const name = h(`<div class="cell name">${opts.noOpen ? '' : `<input type="checkbox" class="sel" aria-label="בחירת ${esc(it.name)}" ${S.sel.has(it.id) ? 'checked' : ''}>`}${pi ? `<span class="paywarn" title="${esc(pi)}" aria-label="בעיה בתשלומים: ${esc(pi)}">₪!</span>` : ''}<button class="nm" title="${esc(it.name)}">${esc(it.name) || '<span style="color:#999">ללא שם</span>'}</button>${opts.noOpen ? '' : `<button class="open" aria-label="פתיחת ${esc(it.name)}, ${n} עדכונים">${icon.chat}${n || ''}</button>`}</div>`);
    name.querySelector('.nm').addEventListener('click', () => opts.noOpen ? editText(name, it.name, (v) => saveItem(it, { name: v }).then(opts.onChange)) : openPanel(it));
    name.querySelector('.nm').addEventListener('dblclick', (e) => { e.preventDefault(); editText(name, it.name, (v) => saveItem(it, { name: v }).then(() => (opts.onChange || renderContent)())); });
    if (!opts.noOpen) {
      name.querySelector('.open').addEventListener('click', () => openPanel(it));
      name.querySelector('.sel').addEventListener('change', (e) => { if (e.target.checked) S.sel.add(it.id); else S.sel.delete(it.id); row.classList.toggle('picked', e.target.checked); bulkBar(); });
      if (S.sel.has(it.id)) row.classList.add('picked');
    }
    row.appendChild(name);
    cols.forEach((c) => row.appendChild(renderCell(it, c, opts.onChange || renderContent)));
    return row;
  }

  // actions for several selected customers at once, with one undo
  function bulkBar() {
    let bar = document.getElementById('bulk');
    const items = S.items.filter((i) => S.sel.has(i.id));
    if (!items.length) { S.sel.clear(); if (bar) bar.remove(); return; }
    if (!bar) { bar = h('<div id="bulk" class="bulk" role="toolbar" aria-label="פעולות על הנבחרים"></div>'); document.body.appendChild(bar); }
    bar.innerHTML = '';
    bar.appendChild(h(`<b>${items.length} נבחרו</b>`));
    const run = async (label, patchOf) => {
      const befores = [];
      for (const it of items) { const before = { vals: Object.assign({}, it.vals), group_id: it.group_id }; if (await saveItem(it, patchOf(it), true)) befores.push([it, before]); }
      S.sel.clear(); bulkBar(); renderContent();
      toast(`${label}: ${befores.length} לקוחות`, async () => { for (const [it, b] of befores) await saveItem(it, b, true); renderContent(); toast('השינוי בוטל'); });
    };
    const st = h('<button class="btn">שינוי שדה</button>');
    st.addEventListener('click', (e) => {
      const el = h('<div class="pop" role="dialog" aria-label="איזה שדה"></div>');
      S.columns.filter((c) => c.type === 'status').forEach((c) => { const b = h(`<button class="opt">${esc(c.title)}</button>`); b.addEventListener('click', () => { closePop(); statusPicker(st, c, (idx) => run(c.title, (it) => { const vals = Object.assign({}, it.vals); if (idx == null) delete vals[c.id]; else vals[c.id] = { index: idx }; return { vals }; })); }); el.appendChild(b); });
      openPop(e.currentTarget, el);
    });
    const mv = h('<button class="btn">העברה לקבוצה</button>');
    mv.addEventListener('click', (e) => {
      const el = h('<div class="pop" role="dialog" aria-label="העברה לקבוצה"></div>');
      S.groups.forEach((g) => { const b = h(`<button class="opt"><span class="dot" style="width:12px;height:12px;border-radius:3px;background:${esc(g.color)}"></span>${esc(g.title)}</button>`); b.addEventListener('click', () => { closePop(); run(`הועברו ל"${g.title}"`, () => ({ group_id: g.id })); }); el.appendChild(b); });
      openPop(e.currentTarget, el);
    });
    const clr = h('<button class="btn ghost">ביטול בחירה</button>');
    clr.addEventListener('click', () => { S.sel.clear(); bulkBar(); renderContent(); });
    [st, mv, clr].forEach((b) => bar.appendChild(b));
  }

  function renderCell(it, c, rerender) {
    const v = it.vals[c.id];
    if (c.type === 'status') {
      const s = statusInfo(c, v);
      const cell = h(`<div class="cell st"><button class="${s.color ? '' : 'empty'}" style="${s.color ? 'background:' + esc(s.color) + ';color:' + ink(s.color) : ''}" aria-label="${esc(c.title)}: ${esc(s.text || 'ריק')}"><bdi>${esc(s.text)}</bdi></button></div>`);
      cell.querySelector('button').addEventListener('click', (e) => statusPicker(e.currentTarget, c, async (idx) => { await setVal(it, c.id, idx == null ? null : { index: idx }); rerender(); }));
      return cell;
    }
    if (c.type === 'checkbox') {
      const cell = h(`<div class="cell chk"><input type="checkbox" aria-label="${esc(c.title)}" ${v ? 'checked' : ''}></div>`);
      cell.querySelector('input').addEventListener('change', async (e) => { await setVal(it, c.id, e.target.checked ? true : null); });
      return cell;
    }
    if (c.type === 'people') {
      const ids = v || [];
      const cell = h(`<div class="cell"><button class="edit people" aria-label="${esc(c.title)}: ${esc(cellText(c, v) || 'ריק')}"></button></div>`);
      const b = cell.querySelector('button');
      ids.forEach((id) => { const n = personName(id); b.appendChild(h(`<span class="pchip" style="--pc:${personColor(id)}"><span class="avatar" style="background:${personColor(id)}">${esc(initials(n))}</span>${ids.length === 1 ? esc(n) : ''}</span>`)); });
      b.addEventListener('click', (e) => peoplePicker(e.currentTarget, ids, async (nids) => { await setVal(it, c.id, nids); rerender(); }));
      return cell;
    }
    if (c.type === 'phone' && v) {
      const cell = h(`<div class="cell phonecell"><button class="edit" dir="ltr" title="עריכה">${esc(fmtPhone(v))}</button><a class="wa" href="${esc(waUrl(v))}" target="_blank" rel="noopener" aria-label="וואטסאפ ל-${esc(it.name)}">${icon.wa}</a></div>`);
      cell.querySelector('button').addEventListener('click', () => editText(cell, v, async (nv) => { await setVal(it, c.id, nv); rerender(); }, 'tel'));
      return cell;
    }
    const cls = c.type === 'numbers' ? 'num' : c.type === 'date' ? 'date' : '';
    const txt = cellText(c, v);
    const cell = h(`<div class="cell ${cls}"><button class="edit" title="${esc(txt)}" ${c.type === 'phone' ? 'dir="ltr"' : ''}>${esc(txt)}</button></div>`);
    cell.querySelector('button').addEventListener('click', () => {
      if (c.type === 'long_text') return openPanel(it, 'details');
      const type = c.type === 'numbers' ? 'number' : c.type === 'date' ? 'date' : c.type === 'email' ? 'email' : c.type === 'phone' ? 'tel' : 'text';
      editText(cell, c.type === 'date' ? String(v || '').slice(0, 10) : (v ?? ''), async (nv) => {
        let val = nv;
        if (c.type === 'numbers') val = nv === '' ? null : Number(nv);
        await setVal(it, c.id, val); rerender();
      }, type);
    });
    return cell;
  }

  function editText(cell, value, onSave, type) {
    const prev = cell.innerHTML;
    const inp = h(`<input class="inline" type="${type || 'text'}" ${type === 'number' ? 'step="any"' : ''} ${type === 'tel' || type === 'email' ? 'dir="ltr"' : ''}>`);
    inp.value = value == null ? '' : value;
    cell.innerHTML = ''; cell.appendChild(inp); inp.focus(); if (inp.select && type !== 'date' && type !== 'email' && type !== 'number') inp.select();
    let done = false;
    const finish = async (save) => {
      if (done) return; done = true;
      if (save && String(inp.value) !== String(value == null ? '' : value)) await onSave(inp.value.trim());
      else cell.innerHTML = prev, renderContentSoft(cell);
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
    inp.addEventListener('blur', () => finish(true));
  }
  function renderContentSoft() { if (S.openItem) renderPanel(); renderContent(); }

  /* ---------- popovers ---------- */
  let popEl = null;
  function closePop() { if (popEl) { popEl.remove(); popEl = null; document.removeEventListener('mousedown', outside, true); } }
  function outside(e) { if (popEl && !popEl.contains(e.target)) closePop(); }
  function openPop(anchor, el) {
    closePop(); popEl = el; document.body.appendChild(el);
    const r = anchor.getBoundingClientRect(); const w = el.offsetWidth; const hgt = el.offsetHeight;
    let left = r.left + r.width / 2 - w / 2; left = Math.max(8, Math.min(left, innerWidth - w - 8));
    let top = r.bottom + 4; if (top + hgt > innerHeight - 8) top = Math.max(8, r.top - hgt - 4);
    el.style.left = left + 'px'; el.style.top = top + 'px';
    setTimeout(() => document.addEventListener('mousedown', outside, true));
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePop(); anchor.focus(); } });
    const f = el.querySelector('button'); if (f) f.focus();
  }
  function statusPicker(anchor, col, onPick) {
    const el = h(`<div class="pop" role="dialog" aria-label="${esc(col.title)}"></div>`);
    statusOptions(col).forEach((o) => { const b = h(`<button class="lbl" style="background:${esc(o.color)};color:${ink(o.color)}">${esc(o.text)}</button>`); b.addEventListener('click', () => { closePop(); onPick(o.idx); }); el.appendChild(b); });
    const clr = h('<button class="lbl clear">ריק</button>'); clr.addEventListener('click', () => { closePop(); onPick(null); }); el.appendChild(clr);
    openPop(anchor, el);
  }
  function peoplePicker(anchor, ids, onPick) {
    const el = h('<div class="pop" role="dialog" aria-label="בחירת אנשים"></div>');
    Object.values(S.people).filter((p) => memberOf(p.id) || ids.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name, 'he')).forEach((p) => {
      const on = ids.includes(p.id);
      const b = h(`<button class="opt" aria-pressed="${on}"><span class="avatar">${p.photo ? `<img alt="" src="${esc(p.photo)}">` : esc(initials(p.name))}</span>${esc(p.name)}${on ? ' ✓' : ''}</button>`);
      b.addEventListener('click', () => { closePop(); onPick(on ? ids.filter((x) => x !== p.id) : ids.concat(p.id)); });
      el.appendChild(b);
    });
    openPop(anchor, el);
  }
  function groupPicker(anchor, it) {
    const el = h('<div class="pop" role="dialog" aria-label="העברה לקבוצה"></div>');
    S.groups.forEach((g) => { const b = h(`<button class="opt"><span class="dot" style="width:12px;height:12px;border-radius:3px;background:${esc(g.color)}"></span>${esc(g.title)}${g.id === it.group_id ? ' ✓' : ''}</button>`); b.addEventListener('click', async () => { closePop(); const from = it.group_id; await saveItem(it, { group_id: g.id }); renderPanel(); renderContent(); toast(`הועבר ל"${g.title}"`, async () => { await saveItem(it, { group_id: from }, true); renderPanel(); renderContent(); }); }); el.appendChild(b); });
    openPop(anchor, el);
  }

  /* ---------- mobile cards ---------- */
  function renderCards() {
    const wrap = h('<div class="cards"></div>');
    const list = filtered();
    const stCol = colOf(S.columns, C.statusColumn);
    const pkgCol = colOf(S.columns, 'color_mkzacdbj');
    S.groups.forEach((g) => {
      const rows = list.filter((i) => i.group_id === g.id);
      if (!rows.length) return;
      const collapsed = isShut(g.id) && !S.search;
      const gh = h(`<button class="cghead${collapsed ? ' shut' : ''}" aria-expanded="${!collapsed}" style="color:${darken(g.color)}">${icon.chev}<span>${esc(g.title)}</span><span class="count">${rows.length}</span></button>`);
      gh.addEventListener('click', () => { S.collapsed[g.id] = !collapsed; try { localStorage.setItem('rys_collapsed', JSON.stringify(S.collapsed)); } catch (e) {} renderContent(); });
      wrap.appendChild(gh);
      if (collapsed) return;
      rows.forEach((it) => {
        const st = stCol ? statusInfo(stCol, it.vals[stCol.id]) : {};
        const pk = pkgCol ? statusInfo(pkgCol, it.vals[pkgCol.id]) : {};
        const ph = it.vals.phone_mkza5fxd || '';
        const clCol = colOf(S.columns, 'color_mkzbscf7'); const cl = clCol ? statusInfo(clCol, it.vals.color_mkzbscf7) : {};
        const deal = Number(it.vals.numeric_mkzb5nh7) || 0, nu = S.updCounts[it.id] || 0, pi = payIssue(it);
        const c = h(`<div class="card" style="border-right-color:${esc(g.color)}">
          <button class="r1 open"><b>${esc(it.name)}</b>${deal ? `<span class="deal">${fmtMoney(deal)}</span>` : ''}</button>
          <span class="chips">${stCol ? `<button class="chip ${st.text ? '' : 'emptychip'}" data-st style="${st.text ? `background:${esc(st.color)};color:${ink(st.color)}` : ''}" aria-label="סטטוס: ${esc(st.text || 'ריק')}, לשינוי">${esc(st.text || '+ סטטוס')}</button>` : ''}${pk.text ? `<span class="chip" style="background:${esc(pk.color)};color:${ink(pk.color)}">${esc(pk.text)}</span>` : ''}${cl.text ? `<span class="chip" style="background:${esc(cl.color)};color:${ink(cl.color)}">${esc(cl.text)}</span>` : ''}</span>
          <span class="cfoot"><span class="meta">${it.vals.date4 ? `<span>נרכש ${esc(fmtDate(it.vals.date4))}</span>` : ''}${nu ? `<span>${icon.chat} ${nu}</span>` : ''}${pi ? `<span class="warn">₪! ${esc(pi)}</span>` : ''}</span>
          ${ph ? `<span class="phrow"><span class="ph" dir="ltr">${esc(fmtPhone(ph))}</span><a class="iconlink" href="${esc(telUrl(ph))}" aria-label="חיוג ${esc(fmtPhone(ph))}">${icon.phone}</a><a class="iconlink wa" href="${esc(waUrl(ph))}" target="_blank" rel="noopener" aria-label="וואטסאפ">${icon.wa}</a></span>` : ''}</span>
        </div>`);
        c.querySelector('.open').addEventListener('click', () => openPanel(it));
        const sb2 = c.querySelector('[data-st]');
        if (sb2) sb2.addEventListener('click', (e) => statusPicker(e.currentTarget, stCol, async (idx) => { await setVal(it, stCol.id, idx == null ? null : { index: idx }); renderContent(); }));
        wrap.appendChild(c);
      });
    });
    if (!wrap.querySelector('.card')) wrap.appendChild(h('<div class="empty-state">לא נמצאו לקוחות</div>'));
    return wrap;
  }

  /* ---------- kanban ---------- */
  function renderKanban() {
    const col = colOf(S.columns, C.statusColumn);
    const wrap = h('<div class="kanban"></div>');
    const list = filtered();
    const opts = statusOptions(col).concat([{ idx: null, text: 'ללא סטטוס', color: '#9a9ca8' }]);
    opts.forEach((o) => {
      const items = list.filter((i) => { const v = i.vals[col.id]; return o.idx == null ? !(v && v.index != null) : v && String(v.index) === o.idx; });
      const k = h(`<div class="kcol"><h3 style="background:${esc(o.color)};color:${ink(o.color)}">${esc(o.text)}<span>${items.length}</span></h3></div>`);
      k.addEventListener('dragover', (e) => { e.preventDefault(); k.classList.add('over'); });
      k.addEventListener('dragleave', () => k.classList.remove('over'));
      k.addEventListener('drop', async (e) => {
        e.preventDefault(); k.classList.remove('over');
        const it = S.items.find((x) => String(x.id) === e.dataTransfer.getData('text/plain'));
        if (it) { await setVal(it, col.id, o.idx == null ? null : { index: o.idx }); renderContent(); }
      });
      items.forEach((it) => {
        const pk = statusInfo(colOf(S.columns, 'color_mkzacdbj') || col, it.vals.color_mkzacdbj);
        const c = h(`<button class="kcard" draggable="true"><b>${esc(it.name)}</b><span class="sub">${esc(pk.text || '')}</span>${S.updCounts[it.id] ? `<span class="sub">${icon.chat} ${S.updCounts[it.id]}</span>` : ''}</button>`);
        c.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', String(it.id)));
        c.addEventListener('click', () => openPanel(it));
        k.appendChild(c);
      });
      wrap.appendChild(k);
    });
    return wrap;
  }

  /* ---------- create / delete ---------- */
  async function newItem(groupId, name, open) {
    const pos = Math.min(0, ...S.items.filter((i) => i.group_id === groupId).map((i) => i.position)) - 1;
    const { data, error } = await sb.from('rys_items').insert({ board_id: C.boardId, group_id: groupId, name, position: pos, creator_id: S.me.person_id }).select().single();
    if (error) return toast('ההוספה נכשלה: ' + error.message);
    S.items.unshift(data); await addPayRows([data]); renderContent();
    if (open) openPanel(data, 'details');
  }
  // every new customer gets the two payment rows, like in Monday
  const PAY_ROWS = ['תשלום בש״ח לנדב בלושטיין', 'תשלום בש״ח לטרקטור הירוק'], PAY_SINCE = '2026-11-26';
  async function addPayRows(items) {
    for (const it of items) {
      const { count } = await sb.from('rys_items').select('id', { count: 'exact', head: true }).eq('parent_item_id', it.id);
      if (count) continue;
      const { data } = await sb.from('rys_items').insert(PAY_ROWS.map((name, i) => ({ board_id: C.subBoardId, group_id: (S.subGroups[0] || {}).id || 'topics', parent_item_id: it.id, name, position: i, vals: {}, creator_id: S.me.person_id }))).select();
      if (data) S.subitems.push(...data);
    }
  }
  function ensurePayRows() {
    const has = new Set(S.subitems.map((x) => x.parent_item_id));
    const need = S.items.filter((i) => i.created_at >= PAY_SINCE && !has.has(i.id));
    if (need.length) addPayRows(need).catch(() => {});
  }
  async function deleteItem(it) {
    if (!confirm(`למחוק את "${it.name}"? הלקוח יעבור לארכיון ואפשר יהיה לשחזר אותו.`)) return;
    const r = await saveItem(it, { archived: true });
    if (r) { S.items = S.items.filter((x) => x.id !== it.id); closePanel(); renderContent(); toast('הלקוח נמחק', async () => { const b = await saveItem(it, { archived: false }, true); if (b) { S.items.push(it); S.items.sort((a, c) => a.position - c.position); renderContent(); toast('הלקוח הוחזר'); } }); }
  }

  /* ---------- side panel ---------- */
  function openPanel(it, tab) { const was = !!S.openItem; S.openItem = it; S.panelTab = tab || 'updates'; renderPanel(); if (!was) try { history.pushState({ panel: 1 }, ''); } catch (e) {} }
  window.addEventListener('popstate', () => { if (S.openItem) { S.openItem = null; const p = document.getElementById('panel'); if (p) p.remove(); const sc = document.getElementById('scrim'); if (sc) sc.remove(); } });
  function closePanel() { if (S.openItem && history.state && history.state.panel) { history.back(); return; } S.openItem = null; const p = document.getElementById('panel'); if (p) p.remove(); const s = document.getElementById('scrim'); if (s) s.remove(); }

  function renderPanel() {
    const it = S.openItem; if (!it) return;
    let p = document.getElementById('panel');
    if (!p) {
      const scrim = h('<div class="scrim" id="scrim"></div>'); scrim.addEventListener('click', closePanel); document.body.appendChild(scrim);
      p = h('<div class="panel" id="panel" role="dialog" aria-modal="true"></div>'); document.body.appendChild(p);
      p.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !popEl) closePanel(); });
    }
    const g = S.groups.find((x) => x.id === it.group_id) || {};
    const subs = S.subitems.filter((s) => s.parent_item_id === it.id);
    p.setAttribute('aria-label', it.name);
    // keep the scroll position when the card is redrawn after a save, so the screen doesn't jump
    const keepItem = p.dataset.item === String(it.id) && p.dataset.tab === S.panelTab;
    const scrollers = keepItem ? [p, p.querySelector('.pbody'), p.querySelector('.subtbl')].map((el) => (el ? [el.className, el.scrollTop, el.scrollLeft] : null)) : [];
    p.dataset.item = it.id; p.dataset.tab = S.panelTab;
    p.innerHTML = '';
    if (keepItem) requestAnimationFrame(() => scrollers.forEach((x) => { if (!x) return; const el = x[0] === p.className ? p : p.querySelector('.' + x[0].split(' ')[0]); if (el) { el.scrollTop = x[1]; el.scrollLeft = x[2]; } }));
    const head = h(`<header>
      <div class="ptitle"><button class="iconbtn" data-act="close" aria-label="סגירה">${icon.close}</button><label class="sr" for="pname">שם הלקוח</label><input id="pname"><button class="iconbtn" data-act="del" aria-label="מחיקת לקוח">${icon.trash}</button></div>
      <div class="psum"><button class="btn text" data-act="group" style="color:${darken(g.color)}">● ${esc(g.title || '')}</button></div>
      <div class="tabs" role="tablist">
        <button class="tab" role="tab" data-tab="updates">עדכונים (${S.updCounts[it.id] || 0})</button>
        <button class="tab" role="tab" data-tab="details">פרטים</button>
        <button class="tab" role="tab" data-tab="subs">תשלומים (${subs.length})</button>
        <button class="tab" role="tab" data-tab="log">היסטוריה</button>
      </div></header>`);
    const nameInp = head.querySelector('#pname'); nameInp.value = it.name;
    nameInp.addEventListener('change', async () => { await saveItem(it, { name: nameInp.value.trim() }); renderContent(); });
    head.querySelector('[data-act=close]').addEventListener('click', closePanel);
    head.querySelector('[data-act=del]').addEventListener('click', () => deleteItem(it));
    head.querySelector('[data-act=group]').addEventListener('click', (e) => groupPicker(e.currentTarget, it));
    const psum = head.querySelector('.psum');
    ['status', 'color_mkzacdbj', 'color_mkzan83x'].forEach((cid) => {
      const c = colOf(S.columns, cid); if (!c) return;
      const si = statusInfo(c, it.vals[cid]);
      const b = h(`<button class="chip ${si.text ? '' : 'emptychip'}" style="${si.text ? `background:${esc(si.color)};color:${ink(si.color)}` : ''}" title="${esc(c.title)}" aria-label="${esc(c.title)}: ${esc(si.text || 'ריק')}">${esc(si.text || '+ ' + c.title)}</button>`);
      b.addEventListener('click', (e) => statusPicker(e.currentTarget, c, async (idx) => { await setVal(it, cid, idx == null ? null : { index: idx }); renderPanel(); renderContent(); }));
      psum.appendChild(b);
    });
    const ph = it.vals.phone_mkza5fxd;
    const qa = h(`<div class="quick">${ph ? `<a class="qbtn wa" href="${esc(waUrl(ph))}" target="_blank" rel="noopener">${icon.wa}<span>וואטסאפ</span></a><a class="qbtn" href="${esc(telUrl(ph))}">${icon.phone}<span>חיוג</span></a>` : ''}</div>`);
    if (ph) head.insertBefore(qa, head.querySelector('.tabs'));
    // the key facts at a glance, without opening "פרטים"
    const fact = (label, val) => val ? `<div class="fact"><span>${esc(label)}</span><b>${val}</b></div>` : '';
    const sinfo = (cid) => { const c = colOf(S.columns, cid); const si = c ? statusInfo(c, it.vals[cid]) : {}; return si.text ? `<i class="sw" style="background:${esc(si.color)}"></i>${esc(si.text)}` : ''; };
    const dealV = it.vals.numeric_mkzb5nh7, profV = it.vals.numeric_mkzbwczt;
    const pIss = payIssue(it), payRows = subs.filter((x) => nisNum(x.vals.text_mm2tdf23) != null);
    const payTxt = pIss ? `<span style="color:var(--danger)">${esc(pIss)}</span>` : payRows.length ? '<span style="color:#00854d">הכל שולם ✓</span>' : '';
    const facts = fact('עסקה', dealV != null && dealV !== '' ? fmtMoney(Number(dealV)) : '') + fact('רווח', profV != null && profV !== '' ? fmtMoney(Number(profV)) : '') + fact('תשלומים', payTxt)
      + fact('צבע', sinfo('color_mkzbscf7')) + fact('אספקה', sinfo('color_mkzbejpk')) + fact('תאריך רכישה', it.vals.date4 ? esc(fmtDate(it.vals.date4)) : '') + fact('מנהל לקוח', esc(cellText(colOf(S.columns, 'person') || { type: 'people' }, it.vals.person)));
    if (facts) { const fx = h(`<button class="facts" title="לפרטים המלאים">${facts}</button>`); fx.addEventListener('click', () => { S.panelTab = 'details'; renderPanel(); }); head.insertBefore(fx, head.querySelector('.tabs')); }
    if (ph) psum.appendChild(h(`<span class="phrow"><span class="ph" dir="ltr">${esc(fmtPhone(ph))}</span><a class="iconlink" href="${esc(telUrl(ph))}" aria-label="חיוג">${icon.phone}</a><a class="iconlink wa" href="${esc(waUrl(ph))}" target="_blank" rel="noopener" aria-label="וואטסאפ">${icon.wa}</a></span>`));
    head.querySelectorAll('[data-tab]').forEach((b) => { b.setAttribute('aria-selected', b.dataset.tab === S.panelTab); b.addEventListener('click', () => { S.panelTab = b.dataset.tab; renderPanel(); }); });
    p.appendChild(head);
    const body = h('<div class="pbody"></div>');
    p.appendChild(body);
    if (S.panelTab === 'updates') renderUpdates(body, it);
    else if (S.panelTab === 'details') renderDetails(body, it);
    else if (S.panelTab === 'subs') renderSubs(body, it);
    else renderLog(body, it);
    // phone: call / WhatsApp / write-update stay pinned at the bottom of the card while scrolling
    const pbar = h(`<div class="pbar">${ph ? `<a class="pba" href="${esc(telUrl(ph))}">${icon.phone}<span>חיוג</span></a><a class="pba wa" href="${esc(waUrl(ph))}" target="_blank" rel="noopener">${icon.wa}<span>וואטסאפ</span></a>` : ''}<button class="pba upd" type="button">${icon.chat}<span>עדכון</span></button></div>`);
    pbar.querySelector('.upd').addEventListener('click', () => {
      if (S.panelTab !== 'updates') { S.panelTab = 'updates'; renderPanel(); }
      const ta = document.getElementById('newupd'); if (ta) { ta.scrollIntoView({ block: 'center' }); ta.focus(); }
    });
    p.appendChild(pbar);
    if (!p.contains(document.activeElement)) head.querySelector('[data-act=close]').focus({ preventScroll: true });
  }

  function renderDetails(body, it) {
    const grid = h('<div class="details"></div>');
    S.columns.forEach((c) => {
      const v = it.vals[c.id];
      if (c.type === 'status') {
        const s = statusInfo(c, v);
        const f = h(`<div class="field"><span>${esc(c.title)}</span><button class="stbtn ${s.color ? '' : 'empty'}" style="${s.color ? 'background:' + esc(s.color) + ';color:' + ink(s.color) : ''}">${esc(s.text || 'בחירה')}</button></div>`);
        f.querySelector('button').addEventListener('click', (e) => statusPicker(e.currentTarget, c, async (idx) => { await setVal(it, c.id, idx == null ? null : { index: idx }); renderPanel(); renderContent(); }));
        grid.appendChild(f); return;
      }
      if (c.type === 'people') {
        const f = h(`<div class="field"><span>${esc(c.title)}</span><button class="btn ghost" style="justify-content:flex-start">${esc(cellText(c, v) || 'בחירה')}</button></div>`);
        f.querySelector('button').addEventListener('click', (e) => peoplePicker(e.currentTarget, v || [], async (n) => { await setVal(it, c.id, n); renderPanel(); renderContent(); }));
        grid.appendChild(f); return;
      }
      if (c.type === 'checkbox') {
        const f = h(`<label class="field" style="flex-direction:row;align-items:center;gap:10px;min-height:44px"><input type="checkbox" style="width:22px;height:22px" ${v ? 'checked' : ''}>${esc(c.title)}</label>`);
        f.querySelector('input').addEventListener('change', async (e) => { await setVal(it, c.id, e.target.checked ? true : null); renderContent(); });
        grid.appendChild(f); return;
      }
      const long = c.type === 'long_text';
      const type = c.type === 'numbers' ? 'number' : c.type === 'date' ? 'date' : c.type === 'email' ? 'email' : c.type === 'phone' ? 'tel' : 'text';
      const f = h(`<label class="field ${long ? 'wide' : ''}">${esc(c.title)}${long ? '<textarea rows="4"></textarea>' : `<input type="${type}" ${type === 'number' ? 'step="any"' : ''} ${type === 'tel' || type === 'email' ? 'dir="ltr"' : ''}>`}</label>`);
      const inp = f.querySelector('input,textarea');
      inp.value = v == null ? '' : (c.type === 'date' ? String(v).slice(0, 10) : v);
      inp.addEventListener('change', async () => {
        let nv = inp.value.trim(); if (c.type === 'numbers') nv = nv === '' ? null : Number(nv);
        await setVal(it, c.id, nv); renderContent();
      });
      if (c.type === 'phone' && v) {
        const num = String(v).replace(/[^\d+]/g, '');
        const intl = num.replace(/^\+/, '').replace(/^0/, '972');
        f.appendChild(h(`<span style="display:flex;gap:8px"><a class="btn ghost" href="tel:${esc(num)}">חיוג</a><a class="btn ghost" target="_blank" rel="noopener" href="https://wa.me/${esc(intl)}">וואטסאפ</a></span>`));
      }
      if (c.type === 'email' && v) f.appendChild(h(`<a class="btn ghost" href="mailto:${esc(v)}">שליחת מייל</a>`));
      grid.appendChild(f);
    });
    body.appendChild(grid);
    body.appendChild(h(`<p style="color:#62636f;font-size:13px;margin-top:18px">נוצר ב-${esc(fmtWhen(it.created_at))} · עודכן לאחרונה ${esc(fmtWhen(it.updated_at))}</p>`));
  }

  function renderSubs(body, it) {
    const subs = S.subitems.filter((s) => s.parent_item_id === it.id).sort((a, b) => a.position - b.position);
    const tpl = gridCols(S.subColumns, 290);
    const cols = S.subColumns;
    const box = h('<div class="subtbl"></div>');
    const head = h(`<div class="row head" style="grid-template-columns:${tpl}"><div class="cell name">פריט</div></div>`);
    cols.forEach((c) => head.appendChild(h(`<div class="cell">${esc(c.title)}</div>`)));
    box.appendChild(head);
    const re = () => renderPanel();
    subs.forEach((s) => {
      const row = renderRow(s, cols, tpl, { noOpen: true, onChange: re });
      const del = h(`<button class="iconbtn" aria-label="מחיקת ${esc(s.name)}" style="width:36px;height:36px">${icon.trash}</button>`);
      del.addEventListener('click', async () => { if (!confirm(`למחוק את "${s.name}"?`)) return; const r = await saveItem(s, { archived: true }); if (r) { S.subitems = S.subitems.filter((x) => x.id !== s.id); renderPanel(); } });
      row.querySelector('.cell.name').appendChild(del);
      box.appendChild(row);
    });
    const add = h('<div class="addrow"><label class="sr" for="addsub">הוספת תשלום</label><input id="addsub" placeholder="+ הוספת שורה (לדוגמה: תשלום)"></div>');
    add.querySelector('input').addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter' || !e.target.value.trim()) return;
      const { data, error } = await sb.from('rys_items').insert({ board_id: C.subBoardId, group_id: S.subGroups[0].id, parent_item_id: it.id, name: e.target.value.trim(), position: subs.length, creator_id: S.me.person_id }).select().single();
      if (error) return toast('ההוספה נכשלה');
      S.subitems.push(data); renderPanel(); const ni = document.getElementById('addsub'); if (ni) ni.focus();
    });
    box.appendChild(add);
    body.appendChild(box);
    const prows = subs.filter((x) => nisNum(x.vals.text_mm2tdf23) != null);
    const deal = nisNum(it.vals.numeric_mkzb5nh7);
    if (prows.length || deal != null) {
      const total = prows.reduce((a, x) => a + nisNum(x.vals.text_mm2tdf23), 0);
      const paid = prows.filter((x) => String((x.vals.status || {}).index) === '1').reduce((a, x) => a + nisNum(x.vals.text_mm2tdf23), 0);
      const target = deal != null ? deal : total, left = target - paid;
      const pct = target > 0 ? Math.max(0, Math.min(100, (paid / target) * 100)) : 0;
      const ok = target > 0 && Math.abs(left) <= 0.5 && (deal == null || Math.abs(total - deal) <= 0.5);
      const sumBox = h(`<div class="paysum${ok ? ' ok' : ''}">
        <div class="pst"><span>שולם <b>${fmtMoney(paid)}</b>${target ? ` מתוך ${fmtMoney(target)}` : ''}</span><span class="psl">${ok ? 'הכל שולם ✓' : left > 0.5 ? `נשארו ${fmtMoney(left)}` : left < -0.5 ? `שולם ${fmtMoney(-left)} יותר מהעסקה` : ''}</span></div>
        <div class="psb"><span style="width:${pct}%"></span></div>
        ${deal != null && prows.length && Math.abs(total - deal) > 0.5 ? `<p class="psw">סכום השורות ${fmtMoney(total)} לא שווה לעסקה ${fmtMoney(deal)}</p>` : ''}
        ${deal == null ? '<p class="psw">לא מולא סכום עסקה, אז ההשוואה היא לסכום השורות</p>' : ''}
      </div>`);
      body.appendChild(sumBox);
    }
    body.appendChild(h('<p style="color:#62636f;font-size:13px">טיפ: לוחצים על תא כדי לערוך אותו, ולחיצה כפולה על השם משנה אותו.</p>'));
  }

  async function renderUpdates(body, it) {
    const comp = h(`<div class="composer"><label class="sr" for="newupd">עדכון חדש</label><textarea id="newupd" placeholder="כתוב עדכון על הלקוח..."></textarea><div class="acts"><button class="btn" data-post>פרסום עדכון</button></div></div>`);
    mentionButtons(comp);
    comp.querySelector('[data-post]').addEventListener('click', async () => {
      const t = withTags(comp.querySelector('textarea')); if (!t) return;
      await addUpdate(it, t, null); renderPanel();
    });
    body.appendChild(comp);
    const listEl = h('<div><div class="empty-state">טוען עדכונים...</div></div>');
    body.appendChild(listEl);
    const { data, error } = await sb.from('rys_updates').select('*').eq('item_id', it.id).order('created_at', { ascending: false });
    if (error) { listEl.innerHTML = '<div class="empty-state">שגיאה בטעינת העדכונים</div>'; return; }
    listEl.innerHTML = '';
    const top = data.filter((u) => !u.parent_id);
    if (!top.length) listEl.appendChild(h('<div class="empty-state">אין עדכונים עדיין</div>'));
    top.forEach((u) => {
      const reps = data.filter((r) => r.parent_id === u.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
      const card = h('<article class="upd"></article>');
      card.appendChild(updMeta(u));
      card.appendChild(updBody(u));
      card.appendChild(updTools(u, it));
      reps.forEach((r) => { const rc = h('<div class="reply"></div>'); rc.appendChild(updMeta(r)); rc.appendChild(updBody(r)); rc.appendChild(updTools(r, it, true)); card.appendChild(rc); });
      const rb = h('<button class="btn text">השב</button>');
      rb.addEventListener('click', () => {
        rb.remove();
        const f = h(`<div class="composer" style="margin:10px 0 0"><label class="sr" for="rep-${u.id}">תגובה</label><textarea id="rep-${u.id}" placeholder="כתוב תגובה..." style="min-height:60px"></textarea><div class="acts"><button class="btn" data-post>שליחה</button></div></div>`);
        mentionButtons(f);
        f.querySelector('[data-post]').addEventListener('click', async () => { const t = withTags(f.querySelector('textarea')); if (t) { await addUpdate(it, t, u.id); renderPanel(); } });
        card.appendChild(f); f.querySelector('textarea').focus();
      });
      card.appendChild(rb);
      listEl.appendChild(card);
    });
  }
  function updMeta(u) {
    const p = S.people[u.creator_id] || {};
    const name = authorName(u);
    return h(`<div class="meta"><span class="avatar" style="background:${personColor(u.creator_id)};color:#fff">${esc(initials(name))}</span><span class="who">${esc(name)}</span><span class="when">${esc(fmtWhen(u.created_at))}${u.updated_at && u.updated_at.slice(0, 16) !== u.created_at.slice(0, 16) && u.author_user ? ' (נערך)' : ''}</span></div>`);
  }
  function updBody(u) {
    const d = h('<div class="body"></div>');
    d.innerHTML = window.DOMPurify.sanitize(u.body || '', { ADD_ATTR: ['target'] });
    d.querySelectorAll('a').forEach((a) => { if (a.classList.contains('user_mention_editor')) { a.removeAttribute('href'); a.className = 'mention'; return; } a.target = '_blank'; a.rel = 'noopener'; });
    return d;
  }
  function updTools(u, it, isReply) {
    const t = h('<div class="tools"></div>');
    if (u.author_user && u.author_user === S.user.id) {
      const e = h('<button class="btn text">עריכה</button>');
      e.addEventListener('click', () => {
        const box = e.closest(isReply ? '.reply' : '.upd').querySelector('.body');
        const ta = h('<textarea style="width:100%;min-height:70px;border:1px solid #c6c9d6;border-radius:8px;padding:8px"></textarea>'); ta.value = box.innerText;
        box.replaceWith(ta); ta.focus();
        e.textContent = 'שמירה';
        e.onclick = async () => { const { error } = await sb.from('rys_updates').update({ body: textToHtml(ta.value), updated_at: new Date().toISOString() }).eq('id', u.id); if (error) toast('השמירה נכשלה'); renderPanel(); };
      }, { once: true });
      const d = h('<button class="btn text" style="color:#c4314b">מחיקה</button>');
      d.addEventListener('click', async () => { if (!confirm('למחוק את העדכון?')) return; const { error } = await sb.from('rys_updates').delete().eq('id', u.id); if (error) return toast('המחיקה נכשלה'); if (!isReply) S.updCounts[it.id] = Math.max(0, (S.updCounts[it.id] || 1) - 1); renderPanel(); renderContent(); });
      t.appendChild(e); t.appendChild(d);
    }
    return t;
  }
  const textToHtml = (t) => {
    let html = '<div dir="rtl">' + t.split(/\n/).map((l) => `<p>${esc(l) || '&nbsp;'}</p>`).join('') + '</div>';
    S.members.filter((m) => m.person_id).forEach((m) => { html = html.split(esc('@' + m.name)).join(`<a class="user_mention_editor" data-mention-type="User" data-mention-id="${esc(m.person_id)}">@${esc(m.name)}</a>`); });
    return html;
  };
  // one tap tags the partner: he sees it in "מה דחוף" and gets a phone notification
  function mentionButtons(comp) {
    const acts = comp.querySelector('.acts'); const ta = comp.querySelector('textarea');
    ta._tags = new Set();
    S.members.filter((m) => m.user_id !== S.user.id && m.person_id).forEach((m) => {
      const b = h(`<button class="tagbtn" type="button" aria-pressed="false">${icon.bell}<span>לתייג את ${esc(m.name)}</span></button>`);
      b.addEventListener('click', () => { const on = !ta._tags.has(m.name); if (on) ta._tags.add(m.name); else ta._tags.delete(m.name); b.setAttribute('aria-pressed', on); b.querySelector('span').textContent = on ? `${m.name} יקבל התראה` : `לתייג את ${m.name}`; });
      acts.appendChild(b);
    });
  }
  function withTags(ta) {
    let t = ta.value.trim(); if (!t) return '';
    (ta._tags || new Set()).forEach((n) => { if (!t.includes('@' + n)) t = '@' + n + ' ' + t; });
    return t;
  }
  async function addUpdate(it, text, parentId) {
    const { data: row, error } = await sb.from('rys_updates').insert({ item_id: it.id, parent_id: parentId, body: textToHtml(text), creator_id: S.me.person_id, creator_name: S.me.name }).select('id,body').single();
    if (error) return toast('הפרסום נכשל: ' + error.message);
    if (row && row.body.includes('data-mention-id=')) sb.functions.invoke('rys-push', { body: { update_id: row.id } }).catch(() => {});
    if (!parentId) S.updCounts[it.id] = (S.updCounts[it.id] || 0) + 1;
    saveItem(it, { updated_at: new Date().toISOString() });
    renderContent();
  }

  async function renderLog(body, it) {
    body.appendChild(h('<div class="empty-state">טוען...</div>'));
    const { data, error } = await sb.from('rys_activity').select('*').eq('item_id', it.id).order('created_at', { ascending: false }).limit(200);
    body.innerHTML = '';
    if (error) return body.appendChild(h('<div class="empty-state">שגיאה</div>'));
    if (!data.length) return body.appendChild(h('<div class="empty-state">כאן יופיעו כל השינויים שייעשו מעכשיו במערכת החדשה</div>'));
    const ul = h('<ul class="log"></ul>');
    data.filter((a) => a.field !== '_pushed').forEach((a) => ul.appendChild(h(`<li><b>${esc(a.user_name || 'מערכת')}</b><span>${esc(actText(a))}</span><span class="when">${esc(fmtWhen(a.created_at))}</span></li>`)));
    body.appendChild(ul);
  }



  // one activity row in plain Hebrew
  const ALL_COLS = () => S.allColumns || S.columns.concat(S.subColumns);
  function actText(a) {
    if (a.field === 'נוצר') return `נוצר: ${a.new_val || ''}`;
    if (a.field === 'archived') return a.new_val === 'true' ? 'נמחק (בארכיון)' : 'שוחזר מהארכיון';
    if (!a.item_id) {
      if (/^אפשרויות בעמודה/.test(a.field)) { let o = {}, n = {}; try { o = JSON.parse(a.old_val || '{}'); n = JSON.parse(a.new_val || '{}'); } catch (e) {} const add = Object.keys(n).filter((k) => n[k] && !o[k]).map((k) => n[k]), ren = Object.keys(n).filter((k) => o[k] && n[k] && o[k] !== n[k]).map((k) => `${o[k]} ← ${n[k]}`), del = Object.keys(o).filter((k) => o[k] && !n[k]).map((k) => o[k]); return `${a.field}: ${[add.length ? 'נוספו ' + add.join(', ') : '', ren.length ? 'שונו ' + ren.join(', ') : '', del.length ? 'הוסרו ' + del.join(', ') : ''].filter(Boolean).join(' · ') || 'עודכנו'}`; }
      return a.old_val && a.new_val ? `${a.field}: ${a.old_val} ← ${a.new_val}` : `${a.field}: ${a.new_val || a.old_val || ''}`;
    }
    if (a.field === '_pay_ok') return a.new_val ? 'התשלומים סומנו כתקינים' : 'בוטל הסימון "תשלומים תקינים"';
    const col = ALL_COLS().find((c) => c.id === a.field);
    const label = a.field === 'name' ? 'שם' : a.field === 'group' ? 'קבוצה' : col ? col.title : a.field;
    const show = (raw) => {
      if (raw == null || raw === '') return '—';
      if (a.field === 'group') return (S.groups.find((g) => g.id === raw) || {}).title || raw;
      if (!col) return raw;
      let v = raw; try { v = JSON.parse(raw); } catch (e) {}
      return cellText(col, v) || '—';
    };
    return `${label}: ${show(a.old_val)} ← ${show(a.new_val)}`;
  }
  // put one logged change back; only when the value is still what that change set
  async function undoAct(a) {
    const { data: row } = await sb.from('rys_items').select('*').eq('id', a.item_id).single();
    if (!row) return toast('לא נמצא');
    const col = ALL_COLS().find((c) => c.id === a.field);
    const parse = (raw) => { if (raw == null) return null; if (col && col.type === 'checkbox') return raw === 'true' ? true : null; if (col && ['status', 'people', 'date'].includes(col.type)) { try { return JSON.parse(raw); } catch (e) { return raw; } } return raw; };
    let patch;
    if (a.field === 'archived') patch = { archived: a.old_val === 'true' };
    else if (a.field === 'name') patch = { name: a.old_val };
    else if (a.field === 'group') patch = { group_id: a.old_val };
    else { const vals = Object.assign({}, row.vals); const v = parse(a.old_val); if (v == null) delete vals[a.field]; else vals[a.field] = v; patch = { vals }; }
    const { error } = await sb.from('rys_items').update(patch).eq('id', a.item_id);
    if (error) return toast('הביטול נכשל: ' + error.message);
    toast('השינוי בוטל'); await reload(); renderContent();
  }
  function curRaw(row, a) {
    if (!row) return undefined;
    if (a.field === 'archived') return String(!!row.archived);
    if (a.field === 'name') return row.name; if (a.field === 'group') return row.group_id;
    const v = row.vals ? row.vals[a.field] : undefined; return v == null ? null : typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
  const sameRaw = (x, y) => { if (x == null || y == null) return x == y; try { return JSON.stringify(JSON.parse(x)) === JSON.stringify(JSON.parse(y)); } catch (e) { return x === y; } };

  /* ---------- change log ---------- */
  function renderChanges() {
    const wrap = h('<div class="urgent changes"><div class="phero"><h1>שינויים</h1><p>כל השינויים במערכת, מהחדש לישן. אפשר לבטל שינוי בשדה, בשם, בקבוצה או במחיקה.</p></div><div class="fchips" role="group" aria-label="סינון לפי משתמש"></div><div class="lbody"><div class="empty-state">טוען...</div></div></div>');
    const who = S.logWho || '';
    const chips = wrap.querySelector('.fchips');
    [['', 'כולם']].concat(S.members.map((m) => [m.name, m.name])).forEach(([v, t]) => { const b = h(`<button class="fchip${v === who ? ' on' : ''}" aria-pressed="${v === who}">${esc(t)}</button>`); b.addEventListener('click', () => { S.logWho = v; renderContent(); }); chips.appendChild(b); });
    const fail = () => { const body = wrap.querySelector('.lbody'); if (!body || body.dataset.done) return; body.innerHTML = ''; const e = h('<div class="empty-state">לא הצליח לטעון. <button class="btn text">לנסות שוב</button></div>'); e.querySelector('button').addEventListener('click', () => location.reload()); body.appendChild(e); };
    setTimeout(fail, 12000);
    (async () => {
      let q = sb.from('rys_activity').select('*').order('created_at', { ascending: false }).limit(300);
      if (who) q = q.eq('user_name', who);
      const [{ data, error }, { data: cols }] = await Promise.all([q, sb.from('rys_columns').select('board_id,id,title,type,settings')]);
      const body = wrap.querySelector('.lbody'); body.innerHTML = ''; body.dataset.done = '1';
      if (error) { delete body.dataset.done; return fail(); }
      S.allColumns = cols || null;
      const ups = (S.allUpdates || []).filter((u) => !who || authorName(u) === who).slice().sort((x, y) => (y.created_at > x.created_at ? 1 : -1)).slice(0, 100)
        .map((u) => ({ upd: true, item_id: u.item_id, user_name: authorName(u), created_at: u.created_at, text: (u.parent_id ? 'תגובה: ' : 'עדכון: ') + plain(u.body).slice(0, 160) }));
      const rows = data.filter((r) => r.field !== '_pushed').concat(ups).sort((x, y) => (y.created_at > x.created_at ? 1 : -1)).slice(0, 300);
      const ids = [...new Set(rows.map((r) => r.item_id).filter(Boolean))];
      const known = {}; S.items.concat(S.subitems).forEach((i) => { known[i.id] = i; });
      const miss = ids.filter((id) => !known[id]);
      for (let i = 0; i < miss.length; i += 100) { const { data: more } = await sb.from('rys_items').select('*').in('id', miss.slice(i, i + 100)); (more || []).forEach((r) => { known[r.id] = r; }); }
      if (!rows.length) return body.appendChild(h('<div class="empty-state">אין שינויים</div>'));
      const ul = h('<ul class="log"></ul>');
      const seen = new Set();
      rows.forEach((a) => {
        const it = a.item_id ? known[a.item_id] : null, parent = it && it.parent_item_id ? known[it.parent_item_id] : null;
        const cust = parent || it;
        const where = it ? (parent ? `${parent.name} · ${it.name}` : it.name) : '';
        const li = h(`<li><b>${esc(a.user_name || 'מערכת')}</b><span>${where ? `<a href="#" data-open>${esc(where)}</a> · ` : ''}${esc(a.upd ? a.text : actText(a))}</span><span class="when">${esc(fmtWhen(a.created_at))}</span></li>`);
        const o = li.querySelector('[data-open]');
        if (o) o.addEventListener('click', (e) => { e.preventDefault(); const c = S.items.find((x) => cust && x.id === cust.id); if (c) openPanel(c, 'log'); else toast('הלקוח בארכיון'); });
        // undo only the newest change of each field, and only while it is still in place
        const key = a.item_id + '|' + a.field;
        if (!a.upd && a.item_id && a.field !== 'נוצר' && !seen.has(key) && it && sameRaw(curRaw(it, a), a.new_val == null ? null : a.new_val)) {
          const b = h('<button class="btn text undo">ביטול</button>');
          b.addEventListener('click', async () => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'לבטל?'; return; } b.disabled = true; await undoAct(a); });
          li.appendChild(b);
        }
        seen.add(key);
        ul.appendChild(li);
      });
      body.appendChild(ul);
    })().catch((e) => { console.error(e); const b = wrap.querySelector('.lbody'); if (b) delete b.dataset.done; fail(); });
    return wrap;
  }

  /* ---------- gross profit ---------- */
  function renderProfit() {
    const PROFIT = 'numeric_mkzbwczt', DEAL = 'numeric_mkzb5nh7', DATE = 'date4', CANCELED = 'group_mm1qdp4y';
    const num = (v) => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? null : Number(v));
    const rows = S.items.filter((i) => i.group_id !== CANCELED && num(i.vals[PROFIT]) != null)
      .map((i) => ({ it: i, p: num(i.vals[PROFIT]), d: num(i.vals[DEAL]) || 0, m: String(i.vals[DATE] || '').slice(0, 7) }));
    const nis = (n) => '₪' + Math.round(n).toLocaleString('he-IL');
    const short = (n) => Math.abs(n) >= 1000 ? '₪' + (Math.round(n / 100) / 10).toLocaleString('he-IL') + 'K' : nis(n);
    const sum = (a, k) => a.reduce((t, r) => t + r[k || 'p'], 0);
    const now = new Date(); const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const thisM = ym(now), lastM = ym(new Date(now.getFullYear(), now.getMonth() - 1, 15)), year = String(now.getFullYear());
    const mname = (m, long) => new Date(m + '-15').toLocaleDateString('he-IL', { month: long ? 'long' : 'short' });
    const inM = (m) => rows.filter((r) => r.m === m), yr = rows.filter((r) => r.m.startsWith(year));
    const cur = inM(thisM), prev = inM(lastM);
    const prevTD = prev.filter((r) => Number(String(r.it.vals[DATE]).slice(8, 10)) <= now.getDate()); // same days last month
    const delta = (a, b) => { if (!b) return ''; const pc = Math.round(((a - b) / Math.abs(b)) * 100); return `<span class="pdelta ${pc >= 0 ? 'up' : 'down'}">${pc >= 0 ? '▲' : '▼'} ${Math.abs(pc)}%</span>`; };
    const wrap = h('<div class="profit page"></div>');
    wrap.appendChild(h(`<div class="phero"><div><h1>רווח</h1><p>רווח גולמי כולל מע״מ, לפי תאריך רכישה. בלי לקוחות שבוטלו.</p></div></div>`));
    const tile = (label, val, sub, extra, accent) => `<div class="ptile${accent ? ' accent' : ''}"><span class="pl">${label}</span><b>${val}</b><small>${sub}</small>${extra || ''}</div>`;
    wrap.appendChild(h(`<div class="ptiles">
      ${tile(`${mname(thisM, true)} (החודש)`, nis(sum(cur)), `${cur.length} עסקאות${prevTD.length || cur.length ? ` · באותם ימים בחודש שעבר: ${nis(sum(prevTD))}` : ''}`, cur.length ? delta(sum(cur), sum(prevTD)) : '', true)}
      ${tile(mname(lastM, true), nis(sum(prev)), `${prev.length} עסקאות`)}
      ${tile(`שנת ${year}`, nis(sum(yr)), `${yr.length} עסקאות · מחזור ${short(sum(yr, 'd'))}`)}
      ${tile('ממוצע לעסקה', yr.length ? nis(sum(yr) / yr.length) : '—', `ב-${year}${sum(yr, 'd') ? ` · ${Math.round((sum(yr) / sum(yr, 'd')) * 100)}% מהמחזור` : ''}`)}
    </div>`));
    // chart: last 12 months, profit or turnover
    const months = []; for (let k = 11; k >= 0; k--) months.push(ym(new Date(now.getFullYear(), now.getMonth() - k, 15)));
    const metric = S.pMetric || 'p';
    const byM = months.map((m) => { const a = inM(m); return { m, a, v: metric === 'n' ? a.length : sum(a, metric) }; });
    const maxV = Math.max(1, ...byM.map((x) => x.v));
    const step = (() => { const raw = maxV / 4; const pow = Math.pow(10, Math.floor(Math.log10(raw))); return [1, 2, 2.5, 5, 10].map((f) => f * pow).find((x) => x >= raw); })();
    const top = step * 4;
    const fmtV = (v) => metric === 'n' ? String(v) : short(v);
    const best = byM.reduce((a, x) => (x.v > a.v ? x : a), byM[0]);
    const chart = h(`<section class="pcard">
      <div class="pch"><div><h2>לפי חודש</h2><p>12 החודשים האחרונים · השיא: ${esc(mname(best.m, true))} ${best.m.slice(0, 4)} (${fmtV(best.v)})</p></div>
        <div class="useg" role="group" aria-label="מה להציג"><button data-pm="p">רווח</button><button data-pm="d">מחזור</button><button data-pm="n">עסקאות</button></div></div>
      <div class="pchart"><div class="pgrid">${[4, 3, 2, 1, 0].map((k) => `<div class="gl"><span>${fmtV(step * k)}</span></div>`).join('')}</div>
        <div class="bars" role="img" aria-label="גרף לפי חודש">${byM.map((x) => `<div class="bcol${x.m === thisM ? ' now' : ''}" tabindex="0"><span class="tip">${esc(mname(x.m, true))} ${x.m.slice(0, 4)}<br><b>${metric === 'n' ? x.v + ' עסקאות' : nis(x.v)}</b>${metric !== 'n' ? `<br>${x.a.length} עסקאות` : ''}</span><span class="bar" style="height:${(x.v / top) * 100}%"></span><span class="bl">${esc(mname(x.m))}</span></div>`).join('')}</div></div>
    </section>`);
    chart.querySelectorAll('[data-pm]').forEach((b) => { b.setAttribute('aria-pressed', b.dataset.pm === metric); b.addEventListener('click', () => { S.pMetric = b.dataset.pm; renderContent(); }); });
    wrap.appendChild(chart);
    // breakdown by package, this year
    const pk = colOf(S.columns, 'color_mkzacdbj');
    const grid2 = h('<div class="pgrid2"></div>');
    if (pk) {
      const g = {}; yr.forEach((r) => { const si = statusInfo(pk, r.it.vals.color_mkzacdbj); const k = si.text || 'לא צוין'; (g[k] = g[k] || { n: 0, p: 0, c: si.color || '#c4c4c4' }); g[k].n++; g[k].p += r.p; });
      const list = Object.entries(g).sort((a, b) => b[1].p - a[1].p); const mx = Math.max(1, ...list.map((x) => x[1].p));
      grid2.appendChild(h(`<section class="pcard"><div class="pch"><div><h2>לפי דגם</h2><p>שנת ${year}</p></div></div><div class="hlist">${list.map(([k, v]) => `<div class="hrow"><span class="hk"><i style="background:${esc(v.c)}"></i>${esc(k)}</span><span class="hb"><span style="width:${(v.p / mx) * 100}%;background:${esc(v.c)}"></span></span><span class="hv">${nis(v.p)}<small>${v.n} עסקאות</small></span></div>`).join('') || '<p class="usub">אין נתונים</p>'}</div></section>`));
    }
    // month table
    grid2.appendChild(h(`<section class="pcard"><div class="pch"><div><h2>טבלה חודשית</h2><p>12 החודשים האחרונים</p></div></div><div class="tblwrap"><table class="ptable"><thead><tr><th>חודש</th><th>עסקאות</th><th>מחזור</th><th>רווח</th></tr></thead><tbody>${byM.slice().reverse().map((x) => `<tr${x.m === thisM ? ' class="now"' : ''}><td>${esc(mname(x.m, true))} ${x.m.slice(0, 4)}</td><td>${x.a.length}</td><td>${nis(sum(x.a, 'd'))}</td><td><b>${nis(sum(x.a))}</b></td></tr>`).join('')}</tbody></table></div></section>`));
    wrap.appendChild(grid2);
    return wrap;
  }

  /* ---------- what's urgent ---------- */
  function myMentions() {
    if (!S.me || !S.me.person_id || !S.allUpdates) return [];
    const tag = `data-mention-id="${S.me.person_id}"`;
    const live = new Set(S.items.map((i) => i.id));
    const since = new Date(Date.now() - 14 * 864e5).toISOString();
    return S.allUpdates.filter((u) => live.has(u.item_id) && u.created_at >= since && (u.body || '').includes(tag) && !S.mentionDone.has(String(u.id)) && String(u.creator_id) !== String(S.me.person_id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  function renderBadge() {
    const n = myMentions().length + S.items.filter((i) => i.group_id === 'group_pending').length;
    document.querySelectorAll('[data-badge]').forEach((b) => { b.hidden = !n; b.textContent = n; });
  }
  // one row in "מה דחוף": avatar, name + details, last update, how long it waits, optional action button
  function urgentRow(it, extra, o) {
    o = o || {};
    const g = S.groups.find((x) => x.id === it.group_id) || {};
    const lu = S.lastUpd[it.id];
    const col = o.color || g.color || '#9a9ca8';
    const age = o.age == null ? '' : `<span class="upill ${o.age >= 7 ? 'hot' : o.age >= 2 ? 'warm' : ''}">${o.age <= 0 ? 'היום' : o.age === 1 ? 'יום' : o.age + ' ימים'}</span>`;
    const r = h(`<div class="urow2">
      <button class="umain"><span class="uav" style="background:${esc(col)}22;color:${esc(darken(col))}">${esc(initials(it.name))}</span>
        <span class="utx"><span class="un">${esc(it.name)}</span>${extra ? `<span class="ume">${extra}</span>` : ''}${lu ? `<span class="ulu">${icon.chat}<span><b>${esc(lu.who || '')}</b> ${esc(lu.text.slice(0, 140))}${lu.text.length > 140 ? '…' : ''}</span></span>` : ''}</span>
        ${age}</button></div>`);
    r.querySelector('.umain').addEventListener('click', () => openPanel(it));
    if (o.action) r.appendChild(o.action);
    return r;
  }
  // payment rows must add up to the deal, and every row with an amount must be "שולם"
  const nisNum = (v) => { const n = Number(String(v == null ? '' : v).replace(/[^0-9.]/g, '')); return String(v == null ? '' : v).trim() && !isNaN(n) ? n : null; };
  function paySig(it) {
    const rows = S.subitems.filter((x) => x.parent_item_id === it.id && nisNum(x.vals.text_mm2tdf23) != null);
    return rows.map((x) => x.id + ':' + nisNum(x.vals.text_mm2tdf23) + ':' + ((x.vals.status || {}).index ?? '')).sort().join(',') + '|' + nisNum(it.vals.numeric_mkzb5nh7);
  }
  function payIssue(it) {
    if (['group_mm1qdp4y', 'group_incomplete', 'group_pending'].includes(it.group_id)) return null;
    const rows = S.subitems.filter((x) => x.parent_item_id === it.id && nisNum(x.vals.text_mm2tdf23) != null);
    if (!rows.length) return null;
    const total = rows.reduce((a, x) => a + nisNum(x.vals.text_mm2tdf23), 0), deal = nisNum(it.vals.numeric_mkzb5nh7);
    // a manager confirmed these exact numbers are fine; any later change flags it again
    if (it.vals._pay_ok && it.vals._pay_ok === paySig(it)) return null;
    const out = [];
    if (deal != null && Math.abs(total - deal) > 0.5) out.push(`התשלומים ${total.toLocaleString('he-IL')} ₪, העסקה ${deal.toLocaleString('he-IL')} ₪`);
    const unpaid = rows.filter((x) => String((x.vals.status || {}).index) !== '1').length;
    if (unpaid) out.push(unpaid === 1 ? 'תשלום אחד לא סומן "שולם"' : `${unpaid} תשלומים לא סומנו "שולם"`);
    return out.length ? out.join(' · ') : null;
  }
  const UICON = {
    pending: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6"/></svg>',
    mentions: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>',
    stuck: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    wait: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9"/></svg>',
    deliv: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></svg>',
    pay: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="6" width="20" height="13" rx="2"/><path d="M2 10h20M6 15h4"/></svg>',
    done: '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7 12.5l3.2 3L17 9"/></svg>'
  };
  function renderUrgent() {
    const wrap = h('<div class="urgent"></div>');
    const me = S.me && S.me.person_id ? String(S.me.person_id) : null;
    // "mine": customers I manage, plus customers with no manager
    const mine = (it) => { if (!S.urgMine || !me) return true; const p = it.vals.person; return !p || !p.length || p.map(String).includes(me); };
    const ageOf = (it) => daysAgo(S.lastAct[it.id] || it.updated_at);
    const secs = [];
    // a section is a white card: coloured icon, title, explanation, count, then its rows
    const sec = (key, title, sub, count, ic, color, extraHead) => {
      const x = h(`<section class="usec2" id="u-${key}"><header><span class="uic" style="background:${color}1f;color:${color}">${ic}</span><div class="uht"><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div><span class="ucnt" style="background:${color}">${count}</span></header><div class="ulist"></div></section>`);
      if (extraHead) x.querySelector('.uht').appendChild(extraHead);
      secs.push({ key, title, count, ic, color, el: x }); return x.querySelector('.ulist');
    };
    // 0. new from the customer form
    const pend = S.items.filter((i) => i.group_id === 'group_pending' && mine(i)).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
    if (pend.length) {
      const ps = sec('pending', 'חדשים מהטופס', 'נרשמו בטופס וממתינים לאישור שלך', pend.length, UICON.pending, '#e8871e');
      const key = (i) => [phoneDigits(i.vals.phone_mkza5fxd || '').slice(-9), String(i.vals.text_mkzbq48j || '')];
      pend.forEach((it) => {
        const [ph, tz] = key(it);
        const dup = S.items.find((o) => o.id !== it.id && o.group_id !== 'group_pending' && ((ph && key(o)[0] === ph) || (tz && key(o)[1] === tz)));
        const ok = h('<button class="btn uact" title="הסטטוס יהיה בתהליך והלקוח יעבור לקבוצת בתהליך">אישור</button>');
        ok.addEventListener('click', async () => { ok.disabled = true; await setVal(it, 'status', { index: '3' }); renderContent(); });
        ps.appendChild(urgentRow(it, `<span dir="ltr">${esc(fmtPhone(it.vals.phone_mkza5fxd))}</span>${dup ? `<span class="udup">כבר קיים: ${esc(dup.name)}</span>` : ''}`, { age: daysAgo(it.created_at), color: '#e8871e', action: ok }));
      });
    }
    // 1. mentions (always mine)
    const ms = myMentions();
    if (ms.length) {
      const m = sec('mentions', 'תייגו אותך', 'מ-14 הימים האחרונים. "טופל" מוריד מהרשימה', ms.length, UICON.mentions, '#8a4fd6');
      ms.forEach((u) => {
        const it = S.items.find((i) => i.id === u.item_id); if (!it) return;
        const done = h('<button class="btn ghost uact">טופל ✓</button>');
        done.addEventListener('click', async () => {
          const { error } = await sb.from('rys_mention_done').insert({ update_id: u.id });
          if (error) return toast('לא נשמר: ' + error.message);
          S.mentionDone.add(String(u.id)); renderContent();
          toast('סומן כטופל', async () => { await sb.from('rys_mention_done').delete().eq('update_id', u.id); S.mentionDone.delete(String(u.id)); renderContent(); });
        });
        m.appendChild(urgentRow(it, `<span>${esc(authorName(u))}: ${esc(plain(u.body).slice(0, 160))}</span>`, { age: daysAgo(u.created_at), color: '#8a4fd6', action: done }));
      });
    }
    // 2. stuck: customers in open groups (not done, cancelled, incomplete leads or pending)
    const closed = ['group_title', 'group_mm3qrzhe', 'group_mm1qdp4y', 'group_incomplete', 'group_pending'];
    const active = S.groups.map((g) => g.id).filter((id) => !closed.includes(id));
    const waitIdx = ['7', '6', '2']; // these have their own sections below
    const stuck = S.items.filter((i) => active.includes(i.group_id) && mine(i) && !(i.vals.status && waitIdx.includes(String(i.vals.status.index))) && ageOf(i) >= S.staleDays)
      .sort((a, b) => (S.lastAct[a.id] || '').localeCompare(S.lastAct[b.id] || ''));
    if (stuck.length) {
      const sel = h(`<label class="ustale">מעל <select aria-label="כמה ימים בלי תזוזה">${[3, 7, 14, 30].map((d) => `<option value="${d}" ${d === S.staleDays ? 'selected' : ''}>${d} ימים</option>`).join('')}</select> בלי שינוי או עדכון</label>`);
      sel.querySelector('select').addEventListener('change', (e) => { S.staleDays = Number(e.target.value); try { localStorage.setItem('rys_stale', S.staleDays); } catch (x) {} renderContent(); });
      const st = sec('stuck', 'לקוחות שלא זזו', '', stuck.length, UICON.stuck, '#d83a52', sel);
      stuck.forEach((it) => st.appendChild(urgentRow(it, esc((S.groups.find((g) => g.id === it.group_id) || {}).title || ''), { age: ageOf(it) })));
    }
    // 3. waiting statuses
    const stCol = colOf(S.columns, 'status');
    if (stCol) waitIdx.forEach((idx) => {
      const si = statusInfo(stCol, { index: idx }); if (!si.text) return;
      const rows = S.items.filter((i) => mine(i) && i.vals.status && String(i.vals.status.index) === idx).sort((a, b) => (S.lastAct[a.id] || '').localeCompare(S.lastAct[b.id] || ''));
      if (!rows.length) return;
      const color = ({ '7': '#2f7bd8', '6': '#d6336c', '2': '#e8871e' })[idx];
      const x = sec('st' + idx, esc(si.text), 'לפי הזמן מאז השינוי האחרון', rows.length, UICON.wait, color);
      rows.forEach((it) => x.appendChild(urgentRow(it, '', { age: ageOf(it), color })));
    });
    // 4. not delivered
    const dl = colOf(S.columns, 'color_mkzan83x');
    if (dl) {
      const rows = S.items.filter((i) => i.group_id !== 'group_mm1qdp4y' && mine(i) && i.vals.color_mkzan83x && String(i.vals.color_mkzan83x.index) === '2');
      if (rows.length) { const x = sec('deliv', 'טרם סופק', 'לקוחות שלא בוטלו ועוד לא קיבלו את המכשיר', rows.length, UICON.deliv, '#d83a52'); rows.forEach((it) => x.appendChild(urgentRow(it, esc((S.groups.find((g) => g.id === it.group_id) || {}).title || ''), { age: ageOf(it) }))); }
    }
    // 5. payments that don't add up
    const bad = S.items.filter(mine).map((i) => [i, payIssue(i)]).filter((x) => x[1]);
    if (bad.length) { const ps = sec('pay', 'בדיקת תשלומים', 'הסכומים לא מסתדרים עם העסקה, או שתשלום לא סומן "שולם"', bad.length, UICON.pay, '#d83a52'); bad.forEach(([it, why]) => {
      const ok = h('<button class="btn ghost uact">תקין</button>');
      ok.addEventListener('click', async () => { ok.disabled = true; const before = JSON.parse(JSON.stringify(it.vals)); it.vals = Object.assign({}, it.vals, { _pay_ok: paySig(it) }); const { error } = await sb.from('rys_items').update({ vals: it.vals }).eq('id', it.id); if (error) { it.vals = before; ok.disabled = false; return toast('השמירה נכשלה'); } toast('סומן כתקין'); renderContent(); });
      ps.appendChild(urgentRow(it, `<span class="udup">${esc(why)}</span>`, { action: ok }));
    }); }

    // top: greeting, date, mine/all, then a tile per section that jumps to it
    const total = secs.reduce((a, x) => a + x.count, 0);
    const hr = new Date().getHours();
    const hello = hr < 5 ? 'לילה טוב' : hr < 12 ? 'בוקר טוב' : hr < 17 ? 'צהריים טובים' : hr < 21 ? 'ערב טוב' : 'לילה טוב';
    const today = new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
    const head = h(`<div class="uhero">
      <div class="uhl"><p class="udate">${esc(today)}</p><h1>${hello}${S.me && S.me.name ? ', ' + esc(S.me.name) : ''}</h1>
        <p class="usum">${total ? (total === 1 ? 'יש <b>דבר אחד</b> שמחכה לטיפול' : `יש <b>${total} דברים</b> שמחכים לטיפול`) : 'אין כרגע שום דבר שמחכה לך'}</p></div>
      <div class="useg" role="group" aria-label="מה להציג"><button data-m="0" aria-pressed="${!S.urgMine}">הכל</button><button data-m="1" aria-pressed="${!!S.urgMine}">רק שלי</button></div>
    </div>`);
    head.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => { S.urgMine = b.dataset.m === '1'; try { localStorage.setItem('rys_urg_mine', S.urgMine ? '1' : ''); } catch (e) {} renderContent(); }));
    wrap.appendChild(head);
    if (secs.length > 1) {
      const tiles = h('<div class="utiles"></div>');
      secs.forEach((x) => { const t = h(`<button class="utile"><span class="uic" style="background:${x.color}1f;color:${x.color}">${x.ic}</span><span class="tn">${x.count}</span><span class="tt">${x.title}</span></button>`); t.addEventListener('click', () => x.el.scrollIntoView({ behavior: 'smooth', block: 'start' })); tiles.appendChild(t); });
      wrap.appendChild(tiles);
    }
    if (!total) wrap.appendChild(h(`<div class="uempty">${UICON.done}<h2>הכל מטופל</h2><p>${S.urgMine ? 'אין כרגע משהו פתוח אצלך. ב"הכל" אפשר לראות גם את מה שאצל השותף.' : 'אין לידים שמחכים, תיוגים פתוחים, לקוחות תקועים או תשלומים שלא מסתדרים.'}</p></div>`));
    secs.forEach((x) => wrap.appendChild(x.el));
    return wrap;
  }

  /* ---------- ask the system (Claude) ---------- */
  const ASK = { turns: [], busy: false };
  function mdToHtml(md) {
    const inline = (t) => esc(t)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\[([^\]]+)\]\(#item-(\d+)\)/g, '<a href="#" data-item="$2">$1</a>');
    const lines = String(md || '').split('\n');
    let out = '', i = 0;
    while (i < lines.length) {
      const l = lines[i].trim();
      if (l.startsWith('|')) {
        const rows = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(lines[i].trim()); i++; }
        const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        const body = rows.filter((r) => !/^\|[\s:|-]+\|?$/.test(r));
        out += '<div class="tblwrap"><table>' + body.map((r, k) => '<tr>' + cells(r).map((c) => k === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</table></div>';
        continue;
      }
      if (/^([•\-*]|\d+\.)\s+/.test(l)) {
        const items = [];
        while (i < lines.length && /^([•\-*]|\d+\.)\s+/.test(lines[i].trim())) { items.push(lines[i].trim().replace(/^([•\-*]|\d+\.)\s+/, '')); i++; }
        out += '<ul>' + items.map((x) => `<li>${inline(x)}</li>`).join('') + '</ul>';
        continue;
      }
      if (l) out += `<p>${inline(l.replace(/^#+\s*/, ''))}</p>`;
      i++;
    }
    return out;
  }
  function openAsk() {
    let d = document.getElementById('ask');
    if (d) { d.querySelector('textarea').focus(); return; }
    const scrim = h('<div class="scrim" id="askscrim"></div>'); scrim.addEventListener('click', closeAsk); document.body.appendChild(scrim);
    d = h(`<div class="panel ask" id="ask" role="dialog" aria-modal="true" aria-label="אלוהים">
      <header><div class="ptitle"><button class="iconbtn" data-act="close" aria-label="סגירה">${icon.close}</button><h2 style="flex:1;margin:0;font-size:20px;display:flex;align-items:center;gap:8px">${icon.spark} אלוהים</h2><button class="btn text" data-act="clear">שיחה חדשה</button></div></header>
      <div class="pbody" id="asklog"></div>
      <form class="askform"><label class="sr" for="askq">השאלה שלך</label><textarea id="askq" rows="2" placeholder="לדוגמה: אילו לקוחות מחכים לזיכוי?"></textarea><button class="btn" aria-label="שליחה">${icon.send}</button></form>
    </div>`);
    document.body.appendChild(d);
    d.querySelector('[data-act=close]').addEventListener('click', closeAsk);
    d.querySelector('[data-act=clear]').addEventListener('click', () => { ASK.turns = []; renderAsk(); d.querySelector('textarea').focus(); });
    d.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAsk(); });
    const f = d.querySelector('form'), ta = f.querySelector('textarea');
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } });
    f.addEventListener('submit', (e) => { e.preventDefault(); const q = ta.value.trim(); if (q && !ASK.busy) { ta.value = ''; ask(q); } });
    d.querySelector('#asklog').addEventListener('click', (e) => {
      const a = e.target.closest('[data-item]'); if (a) { e.preventDefault(); const it = S.items.find((x) => String(x.id) === a.dataset.item); if (it) { closeAsk(); openPanel(it); } else toast('הלקוח לא נמצא'); return; }
      const sug = e.target.closest('[data-q]'); if (sug && !ASK.busy) ask(sug.dataset.q);
    });
    renderAsk(); ta.focus();
  }
  function closeAsk() { ['ask', 'askscrim'].forEach((id) => { const x = document.getElementById(id); if (x) x.remove(); }); }
  function renderAsk() {
    const log = document.getElementById('asklog'); if (!log) return;
    log.innerHTML = '';
    if (!ASK.turns.length) {
      const sugs = ['אילו לקוחות מחכים לזיכוי?', 'כמה לקוחות יש בכל קבוצה?', 'מה קורה עם הלקוח האחרון שנוסף?', 'למי עוד לא יצאה חשבונית 3?'];
      log.appendChild(h(`<div class="askhello"><p>אפשר לשאול כל שאלה על הלקוחות, התשלומים והעדכונים, וגם לבקש שינויים: להוסיף או למחוק לקוח, לערוך שורות תשלום, לכתוב עדכון, לשנות שמות של קבוצות, עמודות ואפשרויות ולהוסיף חדשות. כל שינוי מתבצע רק אחרי שתאשר, ואפשר לבטל אותו.</p><div class="sugs">${sugs.map((q) => `<button class="btn ghost" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`));
    }
    ASK.turns.forEach((t) => {
      if (t.role === 'user') log.appendChild(h(`<div class="msg me">${esc(t.content)}</div>`));
      else {
        const m = h('<div class="msg bot"></div>'); m.innerHTML = t.error ? `<p style="color:var(--danger)">${esc(t.content)}</p>` : mdToHtml(t.content);
        if (t.actions && t.actions.length) m.appendChild(actionsCard(t));
        log.appendChild(m);
      }
    });
    if (ASK.busy) log.appendChild(h('<div class="msg bot thinking" aria-live="polite">בודק במערכת<span>.</span><span>.</span><span>.</span></div>'));
    log.scrollTop = log.scrollHeight;
  }
  async function ask(q) {
    const history = ASK.turns.filter((t) => !t.error).map((t) => ({ role: t.role, content: t.content }));
    ASK.turns.push({ role: 'user', content: q }); ASK.busy = true; renderAsk();
    let res;
    try { res = await sb.functions.invoke('rys-ask', { body: { question: q, history } }); } catch (e) { res = { error: e }; }
    ASK.busy = false;
    let data = res.data, err = null;
    if (res.error) {
      try { const ctx = res.error.context; data = ctx && ctx.json ? await ctx.json() : null; } catch (e) { data = null; }
      err = (data && data.error) || 'לא הצלחתי להתחבר לעוזר. נסה שוב.';
    }
    if (err) ASK.turns.push({ role: 'assistant', content: err, error: true });
    else ASK.turns.push({ role: 'assistant', content: data.answer, actions: data.actions || [], state: 'pending' });
    renderAsk();
  }
  // runs the row changes "אלוהים" prepared, as the signed-in user; returns an undo function, or null if nothing ran
  const ADMIN_TABLES = ['rys_items', 'rys_groups', 'rys_columns', 'rys_updates'];
  async function runAdmin(ops) {
    const undo = [];
    const back = async () => { for (const f of undo.reverse()) await f(); };
    for (const op of ops) {
      if (!ADMIN_TABLES.includes(op.table)) { await back(); return null; }
      const match = (q, m) => { Object.entries(m).forEach(([k, v]) => { q = q.eq(k, v); }); return q; };
      if (op.t === 'update') {
        const { data, error } = await match(sb.from(op.table).update(op.set), op.match).select();
        if (error || !data || !data.length) { toast('השינוי נכשל' + (error ? ': ' + error.message : '')); await back(); return null; }
        undo.push(() => match(sb.from(op.table).update(op.before), op.match));
      } else {
        const row = Object.assign({}, op.row), pay = row._pay; delete row._pay;
        const { data, error } = await sb.from(op.table).insert(row).select().single();
        if (error) { toast('ההוספה נכשלה: ' + error.message); await back(); return null; }
        if (op.table === 'rys_items') undo.push(() => sb.from('rys_items').update({ archived: true }).eq('id', data.id));
        else if (op.table === 'rys_updates') undo.push(() => sb.from('rys_updates').delete().eq('id', data.id));
        else undo.push(() => sb.from(op.table).delete().eq('board_id', data.board_id).eq('id', data.id));
        if (pay) await sb.from('rys_items').insert(pay.map((name, i) => ({ board_id: C.subBoardId, group_id: (S.subGroups[0] || {}).id || 'topics', parent_item_id: data.id, name, position: i, vals: {}, creator_id: S.me.person_id })));
      }
    }
    return back;
  }
  async function reload() { const open = S.openItem && S.openItem.id; await loadAll(); if (open) S.openItem = S.items.find((i) => i.id === open) || null; }
  function actionsCard(t) {
    const c = h(`<div class="acard"><ul>${t.actions.map((a) => a.kind === 'admin' ? `<li>${esc(a.desc)}</li>` : `<li><b>${esc(a.name)}</b> · ${esc(a.field)}: ${a.from ? `<s>${esc(a.from)}</s> ← ` : ''}${esc(a.to)}</li>`).join('')}</ul></div>`);
    if (t.state === 'done') { c.appendChild(h('<p class="astate">✓ בוצע</p>')); return c; }
    if (t.state === 'cancel') { c.appendChild(h('<p class="astate">בוטל</p>')); return c; }
    const row = h(`<div class="arow"><button class="btn" data-ok>${t.actions.length > 1 ? `אישור ${t.actions.length} שינויים` : 'אישור'}</button><button class="btn ghost" data-no>ביטול</button></div>`);
    row.querySelector('[data-no]').addEventListener('click', () => { t.state = 'cancel'; renderAsk(); });
    row.querySelector('[data-ok]').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      const befores = [], undos = []; let fail = 0;
      for (const a of t.actions) {
        if (a.kind === 'admin') { const u = await runAdmin(a.ops); if (u) undos.push(u); else fail++; continue; }
        const item = (a.sub ? S.subitems : S.items).find((i) => i.id === a.item_id); if (!item) { fail++; continue; }
        const before = { vals: Object.assign({}, item.vals), group_id: item.group_id, name: item.name };
        const patch = {};
        if (a.patch.group_id) patch.group_id = a.patch.group_id;
        if (a.patch.name) patch.name = a.patch.name;
        if (a.patch.col) { const vals = Object.assign({}, item.vals); if (a.patch.val == null) delete vals[a.patch.col]; else vals[a.patch.col] = a.patch.val; patch.vals = vals; }
        const r = await saveItem(item, patch, true);
        if (r) befores.push([item, before]); else fail++;
      }
      t.state = 'done'; if (undos.length) await reload(); renderAsk(); renderContent(); if (S.openItem) renderPanel();
      toast(fail ? `בוצעו ${befores.length + undos.length}, נכשלו ${fail}` : 'בוצע', async () => { for (const [item, b] of befores) await saveItem(item, b, true); for (const u of undos.reverse()) await u(); await reload(); t.state = 'pending'; toast('השינוי בוטל'); renderAsk(); renderContent(); if (S.openItem) renderPanel(); });
    });
    c.appendChild(row);
    return c;
  }

  /* ---------- new version ---------- */
  async function checkVersion() {
    if (!APP_V) return;
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); const { v } = await r.json();
      if (!v || v === APP_V) return;
      if (document.querySelector('.panel, .pop, .pushask, textarea:focus, input:focus')) return; // don't interrupt; next check will do it
      let done = ''; try { done = sessionStorage.getItem('rys_reloaded') || ''; } catch (e) {}
      if (done === v) return;
      try { sessionStorage.setItem('rys_reloaded', v); } catch (e) {}
      location.replace(location.pathname + '?v=' + v);
    } catch (e) {}
  }
  setInterval(checkVersion, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
  setTimeout(checkVersion, 3000);

  /* ---------- phone notifications ---------- */
  const VAPID = 'BPC7YakFwpfbfUOynOSm0IdvXfumHdFa1eUMsx11nzIwPAruux5bacUI_sRYbSRTe1MpqjFi5MPkXsNTQyp1-_Q';
  const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
  async function subscribePush() {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(VAPID) });
    const j = sub.toJSON();
    await sb.from('rys_push_subs').upsert({ endpoint: j.endpoint, user_id: S.user.id, sub: j });
  }
  // iPhone in Safari (not added to the home screen yet): one small how-to card
  function installHint() {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!ios || navigator.standalone || matchMedia('(display-mode: standalone)').matches) return;
    let later = 0; try { later = Number(localStorage.getItem('rys_install_later') || 0); } catch (e) {}
    if (Date.now() < later) return;
    const d = h(`<div class="installhint" role="dialog" aria-labelledby="ih-t"><img src="icon-192.png" alt="" width="44" height="44"><div><b id="ih-t">להוסיף את RYS למסך הבית</b><p>לוחצים על כפתור השיתוף <span class="shr" aria-label="שיתוף">⬆︎</span> בתחתית הדפדפן, ואז על "הוספה למסך הבית". מעכשיו נפתח במסך מלא, כמו אפליקציה, ותקבל התראות.</p></div><button class="x" aria-label="סגירה">${icon.close}</button></div>`);
    d.querySelector('.x').addEventListener('click', () => { try { localStorage.setItem('rys_install_later', String(Date.now() + 7 * 864e5)); } catch (e) {} d.remove(); });
    document.body.appendChild(d);
  }
  function askPush() {
    installHint();
    if (!pushOk()) return;
    if (Notification.permission === 'granted') { subscribePush().catch(() => {}); return; }
    if (Notification.permission !== 'default') return;
    let later = 0; try { later = Number(localStorage.getItem('rys_push_later') || 0); } catch (e) {}
    if (Date.now() < later) return;
    const other = (S.members.find((m) => m.user_id !== S.user.id) || {}).name || 'השותף';
    const d = h(`<div class="pushask" role="dialog" aria-modal="true" aria-labelledby="pa-t"><div class="pacard">${icon.bell}<h2 id="pa-t">התראות לטלפון</h2><p>כדי שתקבל התראה כשמגיע ליד חדש מהטופס, וכש${esc(other)} מתייג אותך בעדכון על לקוח, צריך לאשר התראות. נשתמש בהן רק בשביל זה.</p><div class="arow"><button class="btn" data-yes>אישור התראות</button><button class="btn ghost" data-no>לא עכשיו</button></div></div></div>`);
    d.querySelector('[data-no]').addEventListener('click', () => { try { localStorage.setItem('rys_push_later', String(Date.now() + 3 * 864e5)); } catch (e) {} d.remove(); });
    d.querySelector('[data-yes]').addEventListener('click', async () => {
      const r = await Notification.requestPermission(); d.remove();
      if (r === 'granted') { try { await subscribePush(); toast('ההתראות פעילות'); } catch (e) { toast('לא הצלחתי להפעיל התראות'); } }
    });
    document.body.appendChild(d); d.querySelector('[data-yes]').focus();
  }
  function openFromHash(id) {
    id = id || (location.hash.match(/^#item-(\d+)$/) || [])[1]; if (!id) return;
    const it = S.items.find((i) => String(i.id) === String(id)); if (it) openPanel(it, 'updates');
    try { history.replaceState(history.state, '', location.pathname); } catch (e) {}
  }

  /* ---------- realtime ---------- */
  let chan = null;
  function subscribe() {
    if (chan) return;
    let t = null;
    const refresh = () => { clearTimeout(t); t = setTimeout(async () => {
      if (document.querySelector('input.inline, .panel textarea:focus, .panel input:focus')) return; // don't disturb typing
      const open = S.openItem && S.openItem.id;
      await loadAll();
      if (open) S.openItem = S.items.find((i) => i.id === open) || null;
      renderContent(); if (S.openItem) renderPanel(); else closePanel();
    }, 800); };
    // also refresh every 30 seconds while the screen is visible, and right when the app comes back to the front
    const tick = async () => {
      if (document.hidden || !S.me || document.querySelector('.pop, input.inline, .panel, textarea:focus, input:focus')) return;
      const y = (document.getElementById('content') || {}).scrollTop, wy = window.scrollY;
      await loadAll(); renderContent();
      const c = document.getElementById('content'); if (c) c.scrollTop = y; window.scrollTo(0, wy);
    };
    setInterval(tick, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
    chan = sb.channel('rys').on('postgres_changes', { event: '*', schema: 'public', table: 'rys_items' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rys_updates' }, refresh).subscribe();
  }

  const api = { ink, sb, S, C, h, esc, toast, icon, loadAll, statusOptions, fmtWhen, cellText, plain, authorName, rerender: () => renderContent() };

  sb.auth.onAuthStateChange((_e, session) => { setTimeout(() => start(session), 0); });
  sb.auth.getSession().then(({ data }) => start(data.session));
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => { const id = e.data && e.data.openItem; if (id) openFromHash(String(id)); });
  }
})();
