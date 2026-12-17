// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Experience, levels and daily quests: a bit of fun for recorders (the phone app only, not the web map).
//
// A record earns XP once, and only when it is finished (nothing left on its To-finish list) and
// on the survey (its shape is on the site plan, or it's placed through its context or intervention;
// fieldwalking and detecting finds through their own GPS position). New records on a project with XP
// switched on wait on the phone they were made on until both are true: checked when you save them and
// whenever the project's Records page opens (e.g. after the surveyor's work has synced). Waiting on
// one phone means no record is ever paid twice. The better the record, the more it's worth: Munsell
// readings, key observations, relationships, photos and thesaurus terms all add to it.
//
// Three quests a day, picked at random from QUESTS, the same on every phone you use that day (the
// randomness is seeded by the date and who you are). Each pays a bonus once it's done.
//
// Kept on this phone and, when signed in, on your account: each phone keeps its own total and your
// XP is the sum of them, so two phones never overwrite each other. Nobody else sees it.
//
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

/** Registers that can be on the survey, and what a finished, surveyed record of each is worth. */
export const RECORD_XP = { context: 30, intervention: 15, trench: 15, find: 12, sample: 10, detect: 10, fieldwalk: 8, bulk: 8, drawing: 8 };
export const SURVEYABLE = new Set(Object.keys(RECORD_XP));
export const REWARDS = [
  ['A context, finished and on the survey', 30], ['An intervention or trench', 15], ['A find', 12],
  ['A sample or detecting find', 10], ['A bulk find, drawing or fieldwalking find', 8],
  ['…with a Munsell reading', 5], ['…with key observations ticked', 3], ['…for each relationship (up to 5)', 2],
  ['…for each photo or sketch (up to 5)', 3], ['…with a FISH thesaurus term', 3], ['…linked to its context (finds and samples)', 2],
];

/** What a finished, surveyed record is worth: [{key, xp}] (keys count towards quests). */
export function recordXP(type, r, pics = 0) {
  const out = [];
  const add = (key, xp, n = 1) => { for (let i = 0; i < n; i++) out.push({ key, xp }); };
  add(`rec:${type}`, RECORD_XP[type] || 8);
  add('rec:any', 0);
  if (r.munsell && parseMunsell(r.munsell)) add('munsell', 5);
  if ((r.observations || []).length) add('obs', 3);
  add('rel', 2, Math.min(5, (r.relationships || []).length));
  add('photo', 3, Math.min(5, pics));
  if ((r.monumentType && conceptFor('monument-list', r.monumentType)) || (r.objectType && conceptFor('object-list', r.objectType))) add('fish', 3);
  if (['find', 'sample', 'bulk'].includes(type) && r.context) add('link', 2);
  return out;
}
/** Finished: nothing left on its To-finish list (registers without one are finished once saved). */
export const isFinished = (type, r) => { try { return !checkList(type, r).length; } catch { return false; } };

// ---- Daily quests ----
// needs: the register a quest is about (only offered if you have a project that records it)

export const QUESTS = [
  { id: 'ctx3', text: 'Finish 3 contexts and get them on the survey', key: 'rec:context', n: 3, xp: 50, needs: 'context' },
  { id: 'ctx5', text: 'Finish 5 contexts and get them on the survey', key: 'rec:context', n: 5, xp: 80, needs: 'context' },
  { id: 'ivn2', text: 'Finish 2 interventions', key: 'rec:intervention', n: 2, xp: 30, needs: 'intervention' },
  { id: 'mun2', text: 'Finish 2 deposits with Munsell readings', key: 'munsell', n: 2, xp: 30, needs: 'context' },
  { id: 'obs3', text: 'Finish 3 contexts with key observations ticked', key: 'obs', n: 3, xp: 30, needs: 'context' },
  { id: 'rel4', text: 'Finish contexts with 4 relationships between them', key: 'rel', n: 4, xp: 30, needs: 'context' },
  { id: 'pic3', text: 'Finish records with 3 photos or sketches between them', key: 'photo', n: 3, xp: 25 },
  { id: 'fish2', text: 'Finish 2 records with a FISH thesaurus term', key: 'fish', n: 2, xp: 25, needs: 'context' },
  { id: 'find3', text: 'Finish 3 finds and get them on the survey', key: 'rec:find', n: 3, xp: 35, needs: 'find' },
  { id: 'samp2', text: 'Finish 2 samples', key: 'rec:sample', n: 2, xp: 30, needs: 'sample' },
  { id: 'bulk3', text: 'Finish 3 bulk finds', key: 'rec:bulk', n: 3, xp: 30, needs: 'bulk' },
  { id: 'link3', text: 'Finish 3 finds or samples linked to their contexts', key: 'link', n: 3, xp: 25, needs: 'context' },
  { id: 'fw5', text: 'Finish 5 fieldwalking finds with GPS positions', key: 'rec:fieldwalk', n: 5, xp: 35, needs: 'fieldwalk' },
  { id: 'md3', text: 'Finish 3 metal detecting finds with GPS positions', key: 'rec:detect', n: 3, xp: 35, needs: 'detect' },
  { id: 'any5', text: 'Finish 5 records of any kind and get them on the survey', key: 'rec:any', n: 5, xp: 50 },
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
  const has = (t) => !t || registers.has(t);
  const pool = QUESTS.filter((q) => has(q.needs));
  const rnd = seeded(`${day}|${String(who || '').toLowerCase()}`);
  const picked = [];
  while (picked.length < 3 && pool.length) picked.push(...pool.splice(Math.floor(rnd() * pool.length), 1));
  return picked;
}

// ---- Saving ----

const blank = () => ({ dev: Math.random().toString(36).slice(2, 10), totals: {}, day: { date: today(), counts: {} }, claimed: {}, recs: {} });
export function load() {
  let s;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch { /* none yet */ }
  s = s && typeof s === 'object' && s.dev ? s : blank();
  s.totals ||= {}; s.claimed ||= {}; s.recs ||= {};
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

// Records made on this phone on an XP project: id → 0 (waiting to be finished and surveyed) or 1 (paid).
// This phone only, so a record is never paid on two phones.
export function addWaiting(id) { const s = load(); if (!(id in s.recs)) { s.recs[id] = 0; store(s); } }
export const waiting = () => { const s = load(); return new Set(Object.keys(s.recs).filter((id) => s.recs[id] === 0)); };
export function forget(id) { const s = load(); if (id in s.recs) { delete s.recs[id]; store(s); } }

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
 * Pay for finished, surveyed records: adds their XP, counts them towards the day's quests and pays any quest they complete.
 * paidIds: the records being paid for (marked paid, so never again).
 * Returns { xp, quests: [quest…], before, after, records } (levels before and after), or null if nothing was earned.
 */
export function award(items, { who, registers }, paidIds = []) {
  if (!items.length) return null;
  const s = load();
  for (const id of paidIds) s.recs[id] = 1;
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
  return xp ? { xp, quests: done, before, after: levelOf(totalXP(s)), records: paidIds.length } : null;
}

/** Today's quests with progress: [{…quest, have, done}] */
export function todaysQuests({ who, registers }) {
  const s = load();
  const claimed = new Set(s.claimed[s.day.date] || []);
  return questsFor(s.day.date, who, registers).map((q) => ({ ...q, have: Math.min(q.n, s.day.counts[q.key] || 0), done: claimed.has(q.id) }));
}
