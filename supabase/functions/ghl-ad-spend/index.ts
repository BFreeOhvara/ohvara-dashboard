// ghl-ad-spend — retired (Prompt 1099, Nov 29: GoHighLevel is no longer part of Ohvara).
//
// It was part of the GoHighLevel bridge, which never went live (ghl_settings.enabled was
// always off). Ohvara builds its own texting instead (P1100). The ghl_* tables stay in
// the database; nothing writes to them any more. This answers 410 Gone to every call.
// Brayden: delete it from Supabase → Edge Functions when convenient.

Deno.serve(() => new Response(JSON.stringify({ error: 'Gone', code: 'ghl_ad_spend_retired' }), {
  status: 410, headers: { 'Content-Type': 'application/json' },
}))
