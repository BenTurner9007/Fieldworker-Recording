// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Record locks: the first person to open a record's form has it, and it is greyed out for anyone else
// until they finish. Used by the app and the web map. Needs signal, and supabase/record-locks.sql;
// without either, forms work as they always have (the latest edit wins).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const BEAT_MS = 20_000;  // renew the lock (it lapses after 2 minutes)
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

/**
 * Watch one record's lock while its form (or page) is open.
 *   peek      only look: never take the lock
 *   first     'force' to start by taking it from whoever has it
 *   after     a promise to wait for first (an earlier lock being let go)
 *   onLocked  (state) someone else has it: { name, since, self }. Called again if that changes.
 *   onFree    it was locked, and now it isn't (peek), or it is this form's
 *   onMine    (state) the first time it is this form's without having been locked
 * Returns { ready, take(self), stop(after), handOver(), blocked }. take: from whoever has it.
 * stop(after): let go of it once `after` has finished. handOver: stop here, but keep it for the same
 * person's next opening of the record.
 */
export function watchLock(sb, id, { peek = false, first = 'open', after: before, onLocked, onFree, onMine }) {
  const key = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let live = true, timer = null, seen = '', held = false, told = false, turn = 0;
  const me = {
    blocked: false,
    take: (self) => look(self ? 'open' : 'force'),
    handOver() {
      live = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', back);
    },
    async stop(after) {
      if (!live) return;
      me.handOver();
      if (!sb || peek) return;
      await me.ready;
      if (!held) return;
      await Promise.resolve(after?.()).catch(() => {});
      await Promise.resolve(sb.rpc('fw_unlock', { p_record: id, p_key: key })).catch(() => {});
    },
  };
  async function look(mode) {
    clearTimeout(timer);
    const n = ++turn;
    const s = await ask(sb, id, key, peek ? 'peek' : mode);
    if (s?.mine) held = true;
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
  me.ready = before ? Promise.resolve(before).then(() => live && look(first)) : look(first);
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
export function lockText(s, { unsaved = false, force = false, page = false } = {}) {
  const who = s.self ? 'You have this record open on another device or tab' : `${esc(s.name || 'Someone else')} is editing this record`;
  return `<p><strong>🔒 Locked. ${who}.</strong> ${s.self ? 'Open' : 'Locked'} since ${esc(when(s.since))}.</p>
    <p>${page ? 'You can read it, and Edit comes back when they finish.' : 'You can read it but not change it. It unlocks here when they finish.'}${unsaved ? ' <strong>What you typed is kept.</strong>' : ''}</p>
    ${s.self || force ? `<button type="button" class="btn small" data-lock-force>${s.self ? 'Edit here instead' : 'Take over'}</button>` : ''}`;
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
