// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Record locks: the first person to open a record's form has it, and it is greyed out for anyone else
// until they save or close it. Nobody can take it from them. Used by the app and the web map. Needs signal, and supabase/record-locks.sql;
// without either, forms work as they always have (the latest edit wins).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const BEAT_MS = 30_000;  // look again, and show it is still in use
const WAIT_MS = 10_000;  // locked out: look again
const SLOW_MS = 8_000;   // a poor signal counts as none

/** One request. null when it can't be asked (no signal, not signed in, the database hasn't got it). */
async function ask(sb, id, key, mode) {
  if (!sb || !navigator.onLine) return null;
  let timer;
  try {
    const slow = new Promise((r) => { timer = setTimeout(() => r({ error: true }), SLOW_MS); });
    const { data, error } = await Promise.race([sb.rpc('fw_lock', { p_record: id, p_key: key, p_mode: mode }), slow]);
    return error ? null : data;
  } catch { return null; } finally { clearTimeout(timer); }
}

// Locks this browser has asked for and not yet let go of: { key: { id, app } }. Kept on the device, so one left
// behind by a crash, or by closing a form with no signal, is let go of later (sweepLocks).
const STORE = 'fw-locks';
const mineNow = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
function note(key, value) {
  const all = mineNow();
  if (value) all[key] = value; else delete all[key];
  try { localStorage.setItem(STORE, JSON.stringify(all)); } catch { /* private browsing: it clears overnight */ }
}
const openHere = new Set();

/** Tell the database this opening of the form is finished with. */
async function letGo(sb, id, key) {
  try {
    const { error } = await sb.rpc('fw_unlock', { p_record: id, p_key: key });
    if (!error) note(key, null);
  } catch { /* no signal: sweepLocks tries again */ }
}

/**
 * Let go of locks whose form is no longer open in any tab. app: the phone app's, or the web map's.
 * ready(id): has everything about this record been uploaded? If not, it stays locked for now.
 */
export async function sweepLocks(sb, { app = false, ready = () => true } = {}) {
  const left = Object.entries(mineNow()).filter(([key, v]) => !!v.app === app && !openHere.has(key));
  if (!sb || !left.length || !navigator.onLine) return;
  const tabs = new Set(((await navigator.locks?.query().catch(() => null))?.held || []).map((l) => l.name));
  for (const [key, { id }] of left) if (!tabs.has(`fw:${key}`) && await ready(id)) await letGo(sb, id, key);
}

/**
 * Watch one record's lock while its form (or page) is open.
 *   peek      only look: never take the lock
 *   app       the phone app (records upload after saving), not the web map
 *   after     a promise to wait for first (an earlier lock being let go)
 *   onLocked  (state) someone else has it: { name, since, self }. Called again if that changes.
 *   onFree    it was locked, and now it isn't (peek), or it is this form's
 *   onMine    (state) the first time it is this form's without having been locked
 * Returns { ready, takeMine(), stop(uploaded), handOver(), leaving(url, apikey), blocked }.
 * takeMine: from your own other device. stop: the form is closed; let go once uploaded() is true.
 * handOver: stop here, but keep it for the same person's next opening of the record.
 * leaving: the browser tab is closing.
 */
export function watchLock(sb, id, { peek = false, app = false, after: before, onLocked, onFree, onMine }) {
  const key = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let live = true, timer = null, seen = '', asked = false, told = false, turn = 0, last = null, token = '', closeTab = () => {};
  const me = {
    blocked: false,
    takeMine: () => look('open'),
    handOver() {
      live = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', back);
      openHere.delete(key);
      closeTab();
    },
    async stop(uploaded) {
      if (!live) return;
      me.handOver();
      if (!sb || peek) return;
      await me.ready;
      await last; // a renewal still on its way mustn't land after the unlock
      if (!asked) return;
      if (await Promise.resolve(uploaded ? uploaded() : true).catch(() => false)) await letGo(sb, id, key);
    },
    leaving(url, apikey) {
      if (!asked || !token) return;
      fetch(`${url}/rest/v1/rpc/fw_unlock`, { method: 'POST', keepalive: true, body: JSON.stringify({ p_record: id, p_key: key }),
        headers: { apikey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }).catch(() => {});
    },
  };
  const look = (mode) => (last = lookNow(mode));
  async function lookNow(mode) {
    clearTimeout(timer);
    const n = ++turn;
    if (!peek && sb && navigator.onLine) {
      if (!asked) {
        asked = true;
        openHere.add(key);
        navigator.locks?.request(`fw:${key}`, () => new Promise((r) => { closeTab = r; if (!live) r(); })).catch(() => {});
      }
      note(key, { id, app });
      sb.auth.getSession().then(({ data }) => { token = data?.session?.access_token || ''; }).catch(() => {});
    }
    const s = await ask(sb, id, key, peek ? 'peek' : mode);
    if (!live || n !== turn) return s;
    if (s && !s.ok) {
      me.blocked = true;
      const now = `${s.name}|${s.since}|${s.self}`;
      if (now !== seen) { seen = now; onLocked(s); }
    } else if (s && me.blocked) {
      me.blocked = false; seen = '';
      onFree(s);
    } else if (s?.mine && !told) { told = true; onMine?.(s); }
    if (live) timer = setTimeout(() => look('keep'), me.blocked || peek ? WAIT_MS : BEAT_MS);
    return s;
  }
  const back = () => { if (live && document.visibilityState === 'visible') look('keep'); };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('online', back);
  me.ready = before ? Promise.resolve(before).then(() => live && look('open')) : look('open');
  return me;
}

/** "10:42", with the day if it wasn't today. */
function when(iso) {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  const t = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? t : `${t} on ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}

/** The notice for whoever is locked out. */
export function lockText(s, { unsaved = false, page = false } = {}) {
  const who = s.self ? 'You have this record open on another device or tab' : `${esc(s.name || 'Someone else')} is editing this record`;
  return `<p><strong>🔒 Locked. ${who}.</strong> ${s.self ? 'Open' : 'Locked'} since ${esc(when(s.since))}.</p>
    <p>${page ? 'You can read it, and Edit comes back when they save and close it.' : 'You can read it but not change it. It unlocks here when they save and close it.'}${unsaved ? ' <strong>What you typed is kept.</strong>' : ''}</p>
    ${s.self ? '<button type="button" class="btn small" data-lock-mine>Edit here instead</button>' : ''}`;
}

/** Grey a form out: nothing in it can be changed, but its steps, sections, links and help still work. */
export function freeze(form, keep = '') {
  const open = `.jump *, .focusbar *, .focus-tools *, .focus-enter, .focus-back, .focus-next, .tip-btn, .field-tip *${keep ? `, ${keep}` : ''}`;
  const off = () => { for (const el of form.querySelectorAll('input, select, textarea, button')) if (!el.disabled && !el.matches(open)) el.disabled = true; };
  form.classList.add('locked');
  off();
  new MutationObserver(off).observe(form, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  form.addEventListener('submit', (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, true);
}
