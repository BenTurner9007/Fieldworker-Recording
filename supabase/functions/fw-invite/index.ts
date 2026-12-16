// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// fw-invite: a one-off login link for a client of a project, so a supervisor can let a client in
// from the web map ("Clients…" → "Login link") without opening the Supabase dashboard.
//
// Who can ask: supervisors and admins (fw_team). For whom: only someone in fw_clients for that
// project who is not on the team (a team member's link would let the caller sign in as them).
// What it gives back: { link, kind }. "invite" for someone with no login yet (the link creates
// it and lets them choose a password); "recovery" for someone who already has one (the link
// lets them set a new password). Nothing is emailed from here: the supervisor sends the link,
// which avoids Supabase's limits on its built-in email.
//
// Deploy: supabase functions deploy fw-invite (it uses SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY, which Supabase provides to every function).
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: who, error: whoErr } = await admin.auth.getUser(jwt);
    const me = who?.user?.email?.toLowerCase();
    if (whoErr || !me) return json({ error: 'Sign in first.' }, 401);

    const { data: team, error: teamErr } = await admin.from('fw_team').select('email, role');
    if (teamErr) return json({ error: teamErr.message }, 500);
    const roleOf = (e: string) => team?.find((t) => String(t.email).toLowerCase() === e)?.role;
    if (!['supervisor', 'admin'].includes(roleOf(me) || '')) return json({ error: 'Only supervisors and admins can make login links.' }, 403);

    const body = await req.json().catch(() => ({}));
    const email = String(body.email || '').trim().toLowerCase();
    const project = String(body.project || '');
    if (!/^\S+@\S+\.\S+$/.test(email) || !project) return json({ error: 'Which client, and which project?' }, 400);
    if (roleOf(email)) return json({ error: 'That address is on the team: team members reset their own password from the sign-in page.' }, 400);
    const { data: client } = await admin.from('fw_clients').select('email').eq('email', email).eq('project_id', project).maybeSingle();
    if (!client) return json({ error: 'Add them as a client of this project first.' }, 400);

    const redirectTo = typeof body.redirectTo === 'string' && /^(https:\/\/|http:\/\/localhost[:/])/.test(body.redirectTo) ? body.redirectTo : undefined;
    let kind = 'invite';
    let { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email, options: { redirectTo } });
    if (error && /already|registered|exists/i.test(error.message)) {
      kind = 'recovery';
      ({ data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo } }));
    }
    if (error || !data?.properties?.action_link) return json({ error: error?.message || 'No link came back.' }, 400);
    return json({ link: data.properties.action_link, kind });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
