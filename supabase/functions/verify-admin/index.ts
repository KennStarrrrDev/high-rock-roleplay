// Supabase Edge Function: verify-admin
//
// Called by the client after Discord login. Given the user's own Supabase
// session (in the Authorization header) and their Discord OAuth token (in
// the body), this function:
//   1. Verifies the caller's Supabase session to get their user id.
//   2. Calls Discord's API *server-side* to fetch the user's guild member
//      info (roles) for our server. The admin role ID and the service
//      role key never reach the browser, so this can't be spoofed by
//      editing client code.
//   3. Syncs the `admins` table (add or remove the user) to match their
//      current Discord role — this table is what Row Level Security
//      actually checks before handing out staff_applications data.
//
// Required secrets (set with `supabase secrets set NAME=value`):
//   DISCORD_GUILD_ID       - your Discord server's ID
//   DISCORD_ADMIN_ROLE_ID  - the role ID that should grant admin access
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically by
// the Supabase platform to every Edge Function.

import { createClient } from 'npm:@supabase/supabase-js@2';

const DISCORD_GUILD_ID = Deno.env.get('DISCORD_GUILD_ID')!;
const DISCORD_ADMIN_ROLE_ID = Deno.env.get('DISCORD_ADMIN_ROLE_ID')!;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return json({ error: 'Missing authorization' }, 401);
  }

  let discordToken: string | undefined;
  try {
    const body = await req.json();
    discordToken = body?.discordToken;
  } catch {
    // fall through, handled below
  }

  if (!discordToken || typeof discordToken !== 'string') {
    return json({ error: 'Missing discordToken' }, 400);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  // Verify the caller's own Supabase session (their JWT) to get their
  // user id — never trust a user id passed in the request body.
  const jwt = authHeader.replace(/^Bearer /i, '');
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  if (userErr || !userData?.user) {
    return json({ error: 'Invalid session' }, 401);
  }
  const userId = userData.user.id;

  // Ask Discord — server-side — whether this user currently holds the
  // admin role in our guild. This requires the `guilds.members.read`
  // OAuth scope to have been granted at sign-in.
  const memberRes = await fetch(
    `https://discord.com/api/users/@me/guilds/${DISCORD_GUILD_ID}/member`,
    { headers: { Authorization: `Bearer ${discordToken}` } }
  );

  if (!memberRes.ok) {
    // Can't confirm roles (e.g. token missing the scope, or expired) —
    // fail closed, and make sure any stale admin row is removed.
    await admin.from('admins').delete().eq('user_id', userId);
    return json({ isAdmin: false });
  }

  const member = (await memberRes.json()) as {
    roles?: string[];
    user?: { id?: string; username?: string; global_name?: string };
  };
  const roles = member.roles ?? [];
  const isAdmin = roles.includes(DISCORD_ADMIN_ROLE_ID);
  const discordId = member.user?.id ?? null;
  // Discord's "global_name" (display name) is friendlier than the
  // account username when set; fall back to username otherwise.
  const discordUsername = member.user?.global_name ?? member.user?.username ?? null;

  if (isAdmin) {
    await admin
      .from('admins')
      .upsert(
        { user_id: userId, discord_id: discordId, discord_username: discordUsername },
        { onConflict: 'user_id' }
      );
  } else {
    await admin.from('admins').delete().eq('user_id', userId);
  }

  return json({ isAdmin });
});
