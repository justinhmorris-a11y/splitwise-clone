import { serve } from "https://deno.land/std@0.168.0/http/server.ts"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const { inviteUrl, inviterName, recipientEmail, groupName } = await req.json()

  const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')
  if (!RESEND_API_KEY) {
    return new Response(JSON.stringify({ error: 'RESEND_API_KEY not set' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const html = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; color: #111;">
      <h2 style="margin-bottom: 8px;">You've been invited to SplitEasy 🎉</h2>
      <p><strong>${inviterName}</strong> invited you to join the group <strong>${groupName}</strong>.</p>
      <p>Click the button below to accept the invite and start splitting expenses together.</p>
      <a href="${inviteUrl}"
        style="display:inline-block;margin-top:16px;padding:14px 28px;background:linear-gradient(135deg,#6ee7b7,#3b82f6);color:#0f0f13;font-weight:700;border-radius:12px;text-decoration:none;">
        Accept Invite
      </a>
      <p style="margin-top:24px;color:#888;font-size:13px;">
        Or copy this link: <a href="${inviteUrl}">${inviteUrl}</a>
      </p>
    </div>
  `

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'SplitEasy <onboarding@resend.dev>',
      to: [recipientEmail],
      subject: `${inviterName} invited you to "${groupName}" on SplitEasy`,
      html,
    }),
  })

  const data = await res.json()

  if (!res.ok) {
    return new Response(JSON.stringify({ error: data }), {
      status: res.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  return new Response(JSON.stringify({ ok: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
})
