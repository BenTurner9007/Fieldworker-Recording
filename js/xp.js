// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Experience, levels and daily quests: a bit of fun for recorders (the phone app only, not the web map).
//
// XP rewards good records, not just many: finishing a record (its To-finish list cleared) is worth more
// than starting one, and Munsell readings, key observations, relationships, photos and thesaurus terms
// all count. It's only awarded when you save a record on this phone, never for imports or syncing.
//
// Three quests a day, picked at random from QUESTS, the same on every phone you use that day (the
// randomness is seeded by the date and who you are). Each pays a bonus once it's done.
//
// Kept on this phone and, when signed in, on your account: each phone keeps its own total and your
// XP is the sum of them, so two phones never overwrite each other. Nobody else sees it.
// It's switched on per project, in the project's details (Experience points and daily quests),
// so it only runs where the project manager wants it.

import { checkList } from './schema.js';
import { conceptFor } from './fish-terms.js';
import { parseMunsell } from './research.js';

const KEY = 'fr:xp';

// ---- Levels ----

export const TITLES = ['Spoil Heap Apprentice', 'Barrow Pusher', 'Mattock Swinger', 'Trowel Hand', 'Section Scraper',
  'Context Keeper', 'Finds Wrangler', 'Soil Whisperer', 'Matrix Maker', 'Stratigrapher', 'Feature Hunter',
  'Site Sage', 'Keeper of the Archive', 'Master of the Munsell', 'Legend of the Trench'];
/** XP needed to reach level n: 100 for level 2, then 200 more, 300 more… */
export const xpFor = (n) => 50 * n * (n - 1);
export function levelOf(xp) {
  let n = 1;
  while (xpFor(n + 1) <= xp) n++;
  const title = n <= TITLES.length ? TITLES[n - 1] : `${TITLES[TITLES.length - 1]} ★${n - TITLES.length}`;
  return { level: n, title, from: xpFor(n), to: xpFor(n + 1), xp };
}

// ---- What earns XP ----

export const REWARDS = [
  ['New context', 10], ['New find, sample, bulk find or other record', 5],
  ['Finishing a record (nothing left on its To-finish list)', 20],
  ['Munsell reading', 5], ['Key observations ticked', 3], ['Each new relationship (up to 5)', 2],
  ['Each photo or sketch added (up to 5)', 3], ['A FISH thesaurus term', 3], ['Linking a find or sample to its context', 2],
];
const NEW_XP = { context: 10 };

/** What a save earned: [{key, xp}] (keys count towards quests). */
export function earned(type, before, after, { isNew = false, newPics = 0 } = {}) {
  const out = [];
  const add = (key, xp, n = 1) => { for (let i = 0; i < n; i++) out.push({ key, xp }); };
  const b = before || {};
  if (isNew) { add(`new:${type}`, NEW_XP[type] || 5); add('new:any', 0); }
  const todo = (r) => { try { return checkList(type, r).length; } catch { return 0; } };
  const checks = todo(after) === 0 && (isNew || todo(b) > 0) && hasChecks(type);
  if (checks) { add(`done:${type}`, 20); add('done:any', 0); }
  if (!b.munsell && after.munsell && parseMunsell(after.munsell)) add('munsell', 5);
  if (!(b.observations || []).length && (after.observations || []).length) add('obs', 3);
  const rels = Math.max(0, Math.min(5, (after.relationships || []).length - (b.relationships || []).length));
  add('rel', 2, rels);
  add('photo', 3, Math.max(0, Math.min(5, newPics)));
  for (const [k, list] of [['monumentType', 'monument-list'], ['objectType', 'object-list']]) {
    if (after[k] && after[k] !== b[k] && conceptFor(list, after[k])) add('fish', 3);
  }
  if (['find', 'sample', 'bulk'].includes(type) && after.context && !b.context) add('link', 2);
  return out;
}
const CHECKED = new Set(['context', 'fieldwalk', 'detect']);
const hasChecks = (type) => CHECKED.has(type);

// ---- Daily quests ----
// needs: the register a quest is about (only offered if you have a project that records it)

export const QUESTS = [
  { id: 'ctx3', text: 'Record 3 new contexts', key: 'new:context', n: 3, xp: 40, needs: 'context' },
  { id: 'ctxdone2', text: 'Finish 2 contexts: clear their To-finish lists', key: 'done:context', n: 2, xp: 50, needs: 'context' },
  { id: 'mun2', text: 'Take Munsell readings on 2 deposits', key: 'munsell', n: 2, xp: 30, needs: 'context' },
  { id: 'obs3', text: 'Tick key observations on 3 contexts', key: 'obs', n: 3, xp: 30, needs: 'context' },
  { id: 'rel4', text: 'Add 4 stratigraphic relationships', key: 'rel', n: 4, xp: 30, needs: 'context' },
  { id: 'pic3', text: 'Add 3 photos or sketches to records', key: 'photo', n: 3, xp: 25 },
  { id: 'fish2', text: 'Use a FISH thesaurus term on 2 records', key: 'fish', n: 2, xp: 25, needs: 'context' },
  { id: 'find3', text: 'Record 3 finds', key: 'new:find', n: 3, xp: 30, needs: 'find' },
  { id: 'samp2', text: 'Record 2 samples', key: 'new:sample', n: 2, xp: 30, needs: 'sample' },
  { id: 'bulk3', text: 'Record 3 bulk finds', key: 'new:bulk', n: 3, xp: 30, needs: 'bulk' },
  { id: 'link3', text: 'Link 3 finds or samples to their contexts', key: 'link', n: 3, xp: 25, needs: 'context' },
  { id: 'fw5', text: 'Record 5 fieldwalking finds', key: 'new:fieldwalk', n: 5, xp: 35, needs: 'fieldwalk' },
  { id: 'md3', text: 'Record 3 metal detecting finds', key: 'new:detect', n: 3, xp: 35, needs: 'detect' },
  { id: 'done5', text: 'Finish any 5 records', key: 'done:any', n: 5, xp: 60, needs: 'checked' },
  { id: 'new8', text: 'Save 8 new records of any kind', key: 'new:any', n: 8, xp: 40 },
  { id: 'xp150', text: 'Earn 150 XP today', key: 'xp', n: 150, xp: 30 },
];

// A small seeded random number generator, so the day's quests are the same on every phone
function seeded(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local time

/** The day's three quests for this person, from those that suit the registers they use. */
export function questsFor(day, who, registers) {
  const has = (t) => !t || (t === 'checked' ? [...CHECKED].some((x) => registers.has(x)) : registers.has(t));
  const pool = QUESTS.filter((q) => has(q.needs));
  const rnd = seeded(`${day}|${String(who || '').toLowerCase()}`);
  const picked = [];
  while (picked.length < 3 && pool.length) picked.push(...pool.splice(Math.floor(rnd() * pool.length), 1));
  return picked;
}

// ---- Saving ----

const blank = () => ({ dev: Math.random().toString(36).slice(2, 10), totals: {}, day: { date: today(), counts: {} }, claimed: {} });
export function load() {
  let s;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch { /* none yet */ }
  s = s && typeof s === 'object' && s.dev ? s : blank();
  s.totals ||= {}; s.claimed ||= {};
  if (s.day?.date !== today()) s.day = { date: today(), counts: {} };
  return s;
}
function store(s) {
  // Keep only the last week of quest claims
  const week = new Date(Date.now() - 7 * 864e5).toLocaleDateString('en-CA');
  for (const d of Object.keys(s.claimed)) if (d < week) delete s.claimed[d];
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private browsing */ }
}
export const totalXP = (s = load()) => Object.values(s.totals).reduce((a, b) => a + (Number(b) || 0), 0);

/** The part that goes on the account: every phone's total, and the quests done this week. */
const forAccount = (s) => ({ totals: s.totals, claimed: s.claimed });
let sendTimer;
function share(s) {
  clearTimeout(sendTimer);
  sendTimer = setTimeout(() => window.dispatchEvent(new CustomEvent('fw:xp', { detail: forAccount(s) })), 4000);
}

/** XP from the account (sync.js, after sign-in): keep the larger total for each phone, and every quest done. */
window.addEventListener('fw:xp-remote', (e) => {
  const r = e.detail;
  if (!r || typeof r !== 'object') return;
  const s = load();
  let changed = false;
  for (const [dev, n] of Object.entries(r.totals || {})) if ((Number(n) || 0) > (s.totals[dev] || 0)) { s.totals[dev] = Number(n); changed = true; }
  for (const [d, ids] of Object.entries(r.claimed || {})) {
    const mine = new Set(s.claimed[d] || []);
    for (const id of ids || []) if (!mine.has(id)) { mine.add(id); changed = true; }
    s.claimed[d] = [...mine];
  }
  if (changed) { store(s); window.dispatchEvent(new CustomEvent('fw:xp-changed')); }
});

/**
 * Record a save: adds its XP, counts it towards the day's quests and pays any quest it completes.
 * Returns { xp, quests: [quest…], before, after } (levels before and after), or null if nothing was earned.
 */
export function award(items, { who, registers }) {
  if (!items.length) return null;
  const s = load();
  const before = levelOf(totalXP(s));
  let xp = 0;
  for (const it of items) {
    s.day.counts[it.key] = (s.day.counts[it.key] || 0) + 1;
    xp += it.xp;
  }
  s.day.counts.xp = (s.day.counts.xp || 0) + xp;
  const done = [];
  const claimed = new Set(s.claimed[s.day.date] || []);
  for (const q of questsFor(s.day.date, who, registers)) {
    if (claimed.has(q.id) || (s.day.counts[q.key] || 0) < q.n) continue;
    claimed.add(q.id);
    done.push(q);
    xp += q.xp;
  }
  s.claimed[s.day.date] = [...claimed];
  s.totals[s.dev] = (s.totals[s.dev] || 0) + xp;
  store(s);
  share(s);
  window.dispatchEvent(new CustomEvent('fw:xp-changed'));
  return xp ? { xp, quests: done, before, after: levelOf(totalXP(s)) } : null;
}

/** Today's quests with progress: [{…quest, have, done}] */
export function todaysQuests({ who, registers }) {
  const s = load();
  const claimed = new Set(s.claimed[s.day.date] || []);
  return questsFor(s.day.date, who, registers).map((q) => ({ ...q, have: Math.min(q.n, s.day.counts[q.key] || 0), done: claimed.has(q.id) }));
}
