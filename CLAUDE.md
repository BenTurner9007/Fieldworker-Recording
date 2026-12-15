# Notes for Claude

## Cost estimate doc

Every new feature or significant change to OpenTrowel goes in the Claude Doc
"OpenTrowel: cost estimate for a traditional build":
https://claude.ai/artifact/VUEJmiaphjArfzycNQjspe

- Add a row at the top of the table in the "Changes since this estimate" section, with:
  the date, what changed, whether it is a new feature or upkeep, the developer-days a
  development team would need, and the cost at agency rates (£700–£900 a day).
- Keep the price tracker up to date: update the two "Running total" rows at the bottom of
  that table (new features; upkeep so far), and the "With features added since this
  estimate" line in the "Total cost" section (agency build total plus new-feature costs).
- If the change makes another part of the doc out of date (the overview of what
  OpenTrowel is, the upkeep examples), update that part too.
- Read the doc before you edit it, and keep other people's edits.

## Putting changes live

The app is published by GitHub Pages from the default branch, `claude/focused-hypatia-gbbjaa`
(there is no `main`). Ben has asked for finished changes to go live without waiting to be asked:

- Commit and push to the session's working branch, then fast-forward the default branch to it
  (`git push origin HEAD:claude/focused-hypatia-gbbjaa`). Only fast-forward: if the default branch
  has commits the working branch lacks, merge them in first; never force-push it.
- Bump `VERSION` in `sw.js` with any app change, so phones pick up the new version.
- Run new or changed `supabase/*.sql` on the live Supabase project ("Fieldworker Recording") without asking.
