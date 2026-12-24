# Resposta backend

The common QR points to the homepage. Anyone who knows a matching name can see first names and submit for the household. Name lookup does not prove identity. The first reply can therefore be wrong. Check disputed replies with the household privately.

## Client contract

Send same-origin HTTPS POST requests with application/json. Keep the cookie in the browser and the member references in memory. Never include personal data in URLs or analytics. Responses use private, no-store caching. The maximum JSON body is 32 KiB.

1. POST /api/rsvp/lookup with `{"name":"João Silva"}`. Use a full name. Case, accents, curly apostrophes and extra whitespace are normalized. Missing, partial, ambiguous and disabled matches all get the same 404. Clear the previous form when beginning another lookup.
2. On success, render `{"members":[{"name":"João","ref":"…"}]}` as text. References are random UUIDs for that lookup. A Secure HttpOnly SameSite=Strict cookie expires in 15 minutes. A new search replaces the browser cookie. Do not preselect responses.
3. POST /api/rsvp/submit with `{"answers":[{"ref":"…","attendance":"yes","dietaryNotes":"Sem lactose"}]}`. Submit 1–32 different household members. Omitted members stay pending or keep their prior reply. Allowed attendance values are yes and no. Omit notes for declines. Ask only for necessary catering details, up to 500 characters.
4. Any successful submission consumes the session. Show the Portuguese message returned. Do not infer whether an answer is new. A repeated identical reply is harmless. A change creates a private proposal and preserves the original. For a 401 start a new search. For a 400 check the fields. For a 503 allow retry.

## Abuse controls

Wrangler binds two per-location rate limits keyed by the connecting IP. Each endpoint allows 15 requests per minute. Lookup requests above five per minute require a Turnstile check or return 429 when unconfigured. Honor Retry-After. Shared networks can reach the limit. These limits reduce automated lookups but cannot stop all guessing.

For the interactive challenge, configure the site hostname in Turnstile and set TURNSTILE_SECRET with Wrangler secrets. On 403 with challenge=true, render the widget with the public site key and action rsvp_lookup. Retry the lookup with a fresh turnstileToken. The Worker verifies the hostname and action. Never commit the secret. An ordinary 403 indicates an invalid origin or URL.

## Operation

Run npm test with Node 24 or later. The tests use isolated Miniflare data and mock Turnstile. Run the Wrangler dry run before deployment. Apply migrations 0001 through 0003 in order on fresh databases. Keep invitations disabled until the form and code are deployed and tested. Only an enabled household with a complete lookup name can be found. Changing membership requires a fresh lookup. For immediate revocation disable the household and delete its rsvp_sessions rows before re-enabling.

## Google Sheets

D1 is authoritative. The separately deployed Worker in sheets/ serves private RSVP snapshots and accepts explicit decisions. The site deployment does not deploy this Worker or update the bound Google Apps Script.

1. For a new installation, verify the D1 binding in sheets/wrangler.jsonc and deploy with `npx wrangler deploy --config sheets/wrangler.jsonc`. Configure SYNC_KEY and DECISION_KEY as separate Worker secrets using `npx wrangler secret put NAME --config sheets/wrangler.jsonc`, substituting each name. Each key must be 32 random bytes encoded as 64 lowercase hexadecimal characters. Never put key values in Git or spreadsheet cells.
2. In the private workbook's bound Apps Script editor, paste sheets/Sync.gs and replace the workbook ID placeholder there. Check tab names, numeric sheet IDs and column order against the script before installation. It replaces the output rows on refresh. Keep editor access restricted to trusted organizers.
3. Reload Sheets. Use RSVP → Ativar sincronização to authorize and enter the sync key. Use Ativar decisões for the decision key. The five-minute trigger and Atualizar agora both pull a snapshot. The last successful refresh time is in Teste RSVP!B5.
4. In Revisão, select a single proposal and check it with the guest. Use Aceitar alteração or Manter resposta original and check the confirmation dialog before committing. The decision is atomic and revision-checked. Histórico records the original, proposed and final answers. Do not edit synced rows manually.

The test household is excluded from attendance totals. Keep all dietary notes private, including historical copies.

## Browser flow

The main page and /old/ share the Resposta component at #rsvp. Serve the built assets through the Worker over HTTPS. A file preview or standalone Astro server cannot talk to D1. The form asks for one choice per member, keeps drafts in memory while going back and clears details on completion, page exit or session expiry. The confirmation appears only after a successful submit.

The Managed Turnstile widget uses the wedding hostname and a public key in Resposta.astro. For another deployment, override PUBLIC_TURNSTILE_SITE_KEY at build time. Configure TURNSTILE_SECRET separately as a Worker secret. Without credentials the server uses the cooldown after five lookups. Test an unknown name, a multi-person household, a declined invitation, a network interruption, a retry, an expired session and an alternate household in an isolated test database before enabling real guests.
