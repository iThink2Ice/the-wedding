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

Run npm test with Node 24 or later. The tests use isolated Miniflare data and mock Turnstile. Run the Wrangler dry run before deployment. Apply migrations 0001 and 0002 in order on fresh databases. Keep invitations disabled until the form and code are deployed and tested. Enable only reviewed households with a lookup name. Changing membership requires a fresh lookup. For immediate revocation disable the household and delete its rsvp_sessions rows before re-enabling.

In the private D1 console, query pending_rsvp_reviews for conflicting answers. No public review route exists. Check each proposal with the guest before changing responses. An accepted change should update attendance, dietary_notes, updated_at_utc and increment revision. Mark the reviewed proposal resolved by setting resolved_at_utc. The sheet_responses view contains only current responses. There is no automatic Sheets export yet. Treat all notes as private, render as plain text and export with RAW values. Clear dietary details when no longer needed.

## Browser flow

The main page and /old/ share the Resposta component at #rsvp. Serve the built assets through the Worker over HTTPS. A file preview or standalone Astro server cannot talk to D1. The form asks for one choice per member, keeps drafts in memory while going back and clears details on completion, page exit or session expiry. The confirmation appears only after a successful submit.

For Turnstile, set PUBLIC_TURNSTILE_SITE_KEY in the Astro build environment before building. Configure TURNSTILE_SECRET separately as a Worker secret. Without credentials the server uses the cooldown after five lookups. Test an unknown name, a multi-person household, a declined invitation, a network interruption, a retry, an expired session and an alternate household in an isolated test database before enabling real guests.
