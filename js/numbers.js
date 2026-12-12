// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Number blocks: ranges of register numbers issued to each person (e.g. SB has
// contexts 1100–1199), like handing a supervisor a block of the paper register.
// Each phone gives out the next free number from its own person's block, so
// two people working offline can't pick the same number.
//
// Stored on the project (project.blocks), so every phone gets them at sync:
//   { id, type: 'context', from: 1100, to: 1199, who: 'SB', issued: '2026-12-09' }

const norm = (v) => String(v ?? '').trim().toUpperCase();
/** Same person? (initials, any case) */
export const sameWho = (a, b) => !!norm(a) && norm(a) === norm(b);
const bareNum = (v) => { const n = parseInt(String(v ?? '').trim().replace(/^[[(]\s*|\s*[\])]$/g, '').replace(/^[A-Za-z]+\s*/, ''), 10); return isNaN(n) ? null : n; };

/** Every block for a record type, lowest first. */
export const blocksFor = (project, type) => (project.blocks || []).filter((b) => b.type === type).sort((a, b) => a.from - b.from);

/** This person's blocks for a record type. */
export const myBlocks = (project, type, me) => (norm(me) ? blocksFor(project, type).filter((b) => norm(b.who) === norm(me)) : []);

/** The block a number falls in, if any. */
export const blockOf = (project, type, n) => {
  const v = bareNum(n);
  return v == null ? null : blocksFor(project, type).find((b) => v >= b.from && v <= b.to) || null;
};

/** How many numbers of a block are taken. */
export const usedIn = (b, records) => new Set(records.map((r) => bareNum(r.number)).filter((n) => n != null && n >= b.from && n <= b.to)).size;

/** The first number after everything used and every block (never inside someone's block). */
function afterAll(project, type, records, start) {
  const nums = records.map((r) => bareNum(r.number)).filter((n) => n != null);
  let n = nums.length ? Math.max(...nums) + 1 : start;
  for (let moved = true; moved;) {
    moved = false;
    for (const b of blocksFor(project, type)) if (n >= b.from && n <= b.to) { n = b.to + 1; moved = true; }
  }
  return n;
}

/**
 * The next number for a new record.
 * Returns { n, block } from the person's own block, { n, full: true } when
 * their blocks are used up, or { n } when they have no block for this type.
 */
export function nextNumber(project, type, records, me, start) {
  const used = new Set(records.map((r) => bareNum(r.number)).filter((n) => n != null));
  const mine = myBlocks(project, type, me);
  for (const b of mine) for (let n = b.from; n <= b.to; n++) if (!used.has(n)) return { n, block: b };
  return { n: afterAll(project, type, records, start), ...(mine.length ? { full: true } : {}) };
}

/** A tidy range to suggest for a new block, after everything used or issued. */
export function suggestRange(project, type, records, size, start) {
  const next = afterAll(project, type, records, start);
  // Straight after the last block (or the very first): carry on; after loose numbers: the next ten
  const followsBlock = blocksFor(project, type).some((b) => b.to === next - 1);
  const from = next <= start || followsBlock ? next : Math.ceil(next / 10) * 10;
  return { from, to: from + size - 1 };
}

/** Blocks of the same type that a new range would overlap. */
export const overlaps = (project, type, from, to) => blocksFor(project, type).filter((b) => from <= b.to && to >= b.from);
