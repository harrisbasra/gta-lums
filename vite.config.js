import { defineConfig } from 'vite';

// GitHub Pages serves the game from /<repo>/; locally it is served from /.
export default defineConfig({
  base: process.env.GITHUB_PAGES ? '/gta-lums/' : '/',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
