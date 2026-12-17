import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Static build. Output goes to landing-site/dist, ready for Cloudflare Pages.
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', assetsInlineLimit: 0 },
});
