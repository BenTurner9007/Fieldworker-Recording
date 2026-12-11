-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- keep-alive.sql: a do-nothing function the daily GitHub Action calls
-- (.github/workflows/keep-alive.yml) so the free-plan project never pauses.
-- It reads no tables and returns only true, so it is safe to let signed-out
-- callers (the public key) run it.
create or replace function public.fw_ping()
returns boolean
language sql
stable
set search_path = ''
as $$ select true $$;

revoke all on function public.fw_ping() from public;
grant execute on function public.fw_ping() to anon, authenticated;
