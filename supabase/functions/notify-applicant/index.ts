// Supabase Edge Function: notify-applicant
//
// Called by the management panel right after an admin approves or denies
// an application. DMs the applicant on Discord using a bot account, so
// they find out the outcome without having to come back and check the
// site (which they have no way to do today — there's no "my application"
// view).
//
// This requires an actual Discord bot (separate from the OAuth flow the
// rest of this app uses to verify server/admin membership) that has been
// invited to the server. Set its token with:
//   supabase secrets set DISCORD_BOT_TOKEN=your-bot-token
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically by
// the Supabase platform to every Edge Function.
//
// Security note: the client tells us WHICH application to notify about
// (an id), but never what to say — the message content is built entirely
// from the application row fetched fresh from the database with the
// service role key. This also means an admin can't spoof the DM's
// approved/denied wording independently of the row's actual status, and
// staff-only fields (`notes`) never enter this function's output at all.
//
// A DM failure (closed DMs, no mutual server, blocked bot, etc.) is not
// treated as an error — the status change itself already succeeded
// before this function was ever called. We report back whether the DM
// went out so the admin panel can show "notified" vs "reach out
// manually", nothing more.

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const DISCORD_BOT_TOKEN = Deno.env.get('DISCORD_BOT_TOKEN')!;

const DISCORD_API = 'https://discord.com/api/v10';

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

// Discord Components V2. See https://docs.discord.com/developers/components/reference
const IS_COMPONENTS_V2 = 1 << 15;
const ComponentType = {
  TEXT_DISPLAY: 10,
  SEPARATOR: 14,
  MEDIA_GALLERY: 12,   // add this
  CONTAINER: 17,
};

// Tailwind emerald-400 / rose-400, matching the status colors used
// throughout the management panel, so the DM feels like part of the
// same product rather than a generic bot message. This stays fixed
// across all forms (it's product branding, not message wording), even
// though the title/body text below is now per-form.
const ACCENT_COLOR = {
  approved: 0x34d399,
  denied: 0xfb7185,
} as const;

interface DmTemplate {
  accept_title: string;
  accept_message: string;
  reject_title: string;
  reject_message: string;
}

// Fallback used only if a form somehow has no template row at all (e.g.
// the seed migration hasn't run, or a form was created some other way
// than through the normal INSERT path). Keeps the function from ever
// failing to notify just because a template is missing.
const FALLBACK_TEMPLATE: DmTemplate = {
  accept_title: 'Application Approved',
  accept_message: 'Hey **{{discord_username}}** — Great news! Your application has been **APPROVED**.',
  reject_title: 'Application Update',
  reject_message:
    "Hey **{{discord_username}}** — Thanks for applying. After review, we've decided not to move forward with your application at this time.",
};

// Deliberately simple placeholder substitution — no expression
// language, just known {{name}} tokens replaced with plain text. Admins
// are editing these in a text box, not writing code.
function applyTemplateVars(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, key: string) => vars[key] ?? '');
}

function buildDecisionMessage(
  status: 'approved' | 'denied',
  template: DmTemplate,
  vars: Record<string, string>
) {
  const title = status === 'approved' ? template.accept_title : template.reject_title;
  const rawBody = status === 'approved' ? template.accept_message : template.reject_message;
  const body = applyTemplateVars(rawBody, vars);

  return {
    flags: IS_COMPONENTS_V2,
    components: [
      {
        type: ComponentType.CONTAINER,
        accent_color: ACCENT_COLOR[status],
        components: [
          { type: ComponentType.TEXT_DISPLAY, content: `# ${title}` },
          { type: ComponentType.SEPARATOR, divider: true, spacing: 1 },
          { type: ComponentType.TEXT_DISPLAY, content: body },
          { type: ComponentType.SEPARATOR, divider: true, spacing: 1 },
          {
            type: ComponentType.MEDIA_GALLERY,
            items: [
              { media: { url: 'https://jazwrrqoxboyyguufqjb.supabase.co/storage/v1/object/public/highrockimagefooter/HIGHROCKLOGOFOOTER.png' } },
            ],
          },
        ],
      },
    ],
  };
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

  let applicationId: string | undefined;
  try {
    const body = await req.json();
    applicationId = body?.applicationId;
  } catch {
    // fall through, handled below
  }
  if (!applicationId || typeof applicationId !== 'string') {
    return json({ error: 'Missing applicationId' }, 400);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  // Verify the caller's own Supabase session and that they're an admin —
  // same pattern as verify-admin. Never trust a user id from the body.
  const jwt = authHeader.replace(/^Bearer /i, '');
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  if (userErr || !userData?.user) {
    return json({ error: 'Invalid session' }, 401);
  }

  const { data: adminRow } = await admin
    .from('admins')
    .select('user_id')
    .eq('user_id', userData.user.id)
    .maybeSingle();
  if (!adminRow) {
    return json({ error: 'Not authorized' }, 403);
  }

  // Fetch the application fresh — the message content comes ONLY from
  // this row, never from the request body. `notes` is deliberately never
  // selected here: it's staff-only and must never reach the applicant.
  const { data: application, error: fetchError } = await admin
    .from('staff_applications')
    .select('id, discord_id, discord_username, status, deleted_at, form_id')
    .eq('id', applicationId)
    .maybeSingle();

  if (fetchError) {
    return json({ error: fetchError.message }, 500);
  }
  if (!application) {
    return json({ error: 'Application not found' }, 404);
  }
  if (application.deleted_at) {
    return json({ error: 'Application is in Trash' }, 400);
  }
  if (application.status !== 'approved' && application.status !== 'denied') {
    return json({ error: `Nothing to notify — status is "${application.status}"` }, 400);
  }

  const status = application.status as 'approved' | 'denied';

  // Applications submitted through the not-yet-dynamic apply form have
  // no form_id at all — treat those as the 'staff' form for template
  // lookup purposes so the one live application keeps working. Once
  // submit-application always sets form_id, this fallback is never hit.
  let effectiveFormId = application.form_id as string | null;
  let formName = 'Staff Application';
  if (!effectiveFormId) {
    const { data: staffForm } = await admin
      .from('application_forms')
      .select('id, name')
      .eq('slug', 'staff')
      .maybeSingle();
    effectiveFormId = staffForm?.id ?? null;
    formName = staffForm?.name ?? formName;
  } else {
    const { data: form } = await admin
      .from('application_forms')
      .select('name')
      .eq('id', effectiveFormId)
      .maybeSingle();
    formName = form?.name ?? formName;
  }

  let template: DmTemplate = FALLBACK_TEMPLATE;
  if (effectiveFormId) {
    const { data: templateRow } = await admin
      .from('application_dm_templates')
      .select('accept_title, accept_message, reject_title, reject_message')
      .eq('form_id', effectiveFormId)
      .maybeSingle();
    if (templateRow) {
      template = templateRow;
    }
  }

  // Open (or reuse) a DM channel with the applicant.
  const channelRes = await fetch(`${DISCORD_API}/users/@me/channels`, {
    method: 'POST',
    headers: {
      Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ recipient_id: application.discord_id }),
  });

  if (!channelRes.ok) {
    // Most commonly: the applicant has DMs from server members disabled,
    // has blocked the bot, or the bot isn't in a server with them. Not a
    // failure of this function — just nothing more we can do
    // automatically.
    return json({ sent: false, reason: 'could_not_open_dm' });
  }
  const channel = (await channelRes.json()) as { id: string };

  const messageRes = await fetch(`${DISCORD_API}/channels/${channel.id}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(
      buildDecisionMessage(status, template, {
        discord_username: application.discord_username,
        form_name: formName,
      })
    ),
  });

  if (!messageRes.ok) {
    return json({ sent: false, reason: 'send_failed' });
  }

  const notifiedAt = new Date().toISOString();
  await admin
    .from('staff_applications')
    .update({ notified_at: notifiedAt })
    .eq('id', applicationId);

  return json({ sent: true, notifiedAt });
});
