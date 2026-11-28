# Beatriz and Daniel

An Astro wedding website for guests. The guest-facing site is written in
European Portuguese. The homepage lives in `wedding/pages/index.astro`.
Event times are pending confirmation, and the RSVP form is a demo.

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
as the build command and `npx wrangler deploy` as the deploy command.
Select the branch you want to deploy to production.

### Cloudflare Pages

For a GitHub-connected Pages project, use `npm run build` as the build
command and `dist` as the output directory. The Pages project receives a
`pages.dev` address.
