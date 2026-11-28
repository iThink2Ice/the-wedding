import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://the-wedding.beatrizdaniel.workers.dev',
  srcDir: './wedding',
  publicDir: './wedding/public',
  output: 'static',
});
