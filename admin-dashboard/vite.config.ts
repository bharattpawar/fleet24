import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import fs from 'fs';

// Policy pages with unfilled ADD-… placeholders must never be published, so they
// are left out of the build until the real details are filled in.
function dropUnfinishedPolicyPages(): Plugin {
  let legalDir = '';
  return {
    name: 'drop-unfinished-policy-pages',
    apply: 'build',
    configResolved(config) {
      legalDir = path.resolve(config.root, config.build.outDir, 'legal');
    },
    closeBundle() {
      if (!fs.existsSync(legalDir)) return;
      const unfinished = fs
        .readdirSync(legalDir)
        .some((file) => fs.readFileSync(path.join(legalDir, file), 'utf8').includes('ADD-'));
      if (unfinished) {
        fs.rmSync(legalDir, { recursive: true, force: true });
        this.warn('Policy pages still contain ADD- placeholders; left out of this build.');
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  if (command === 'build' && mode === 'production') {
    const env = { ...loadEnv(mode, __dirname, ''), ...process.env };
    const apiBase = (env.VITE_API_BASE_URL || '').trim();
    if (!apiBase) {
      throw new Error(
        '[Admin Build Error] VITE_API_BASE_URL is required for production builds. ' +
          'Never deploy a build without an explicit API origin.',
      );
    }
    if (
      env.VITE_ALLOW_LOCALHOST_BUILD !== 'true' &&
      (!/^https:\/\//i.test(apiBase) || /localhost|127\.0\.0\.1/i.test(apiBase))
    ) {
      throw new Error(
        '[Admin Build Error] VITE_API_BASE_URL must be an https:// non-localhost origin in production builds ' +
          '(or pass VITE_ALLOW_LOCALHOST_BUILD=true explicitly for local preview builds).',
      );
    }
  }

  return {
    plugins: [react(), tailwindcss(), dropUnfinishedPolicyPages()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: 3001,
    },
  };
});
