# Beatriz and Daniel

An Astro wedding website for guests. The guest-facing site is written in
European Portuguese. The homepage lives in `wedding/pages/index.astro`.
The ceremony starts at 14:00 local time on 26 June 2027. The reception time is pending confirmation, and the RSVP form is a demo.

## Development

```sh
npm ci
npm run build
```

To preview the built site locally, open `dist/index.html` in a browser.

## Cloudflare deployment

Astro generates the static site in `dist` when you run `npm run build`.

### Cloudflare Workers

The intended address, `the-wedding.beatrizdaniel.workers.dev`, uses Workers.
Connect this repository to the `the-wedding` Worker in the account with the
`beatrizdaniel.workers.dev` subdomain. In Workers Builds, set `npm run build`
as the build command and `npm run deploy` as the deploy command.
Select the branch you want to deploy to production.

### Cloudflare Pages

For a GitHub-connected Pages project, use `npm run build` as the build
command and `dist` as the output directory. The Pages project receives a
`pages.dev` address.

## Deferred wedding decisions

- Confirm the welcome phrase with Beatriz and Daniel.
- Revisit RSVP before collecting responses. Decide whether replies cover individuals or households, the deadline, guest details, dietary requirements and how the couple will receive responses. The current form is a demo.
- Consider a photo section in a later version.
