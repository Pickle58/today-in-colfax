// @ts-check
import { defineConfig } from 'astro/config';

export default defineConfig({
  // Static output. All live data is fetched in the browser,
  // so a rebuild is never needed to keep the page current.
  output: 'static',
});
