import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Removes duplicate uncompressed PNG/JPG source masters from `dist/` ONLY when a
 * matching `.webp` sibling already exists in `dist/` (source files in `public/` stay untouched).
 */
function pruneDuplicateDistMasters(): Plugin {
  let outDir = 'dist';
  return {
    name: 'prune-duplicate-dist-masters',
    apply: 'build',
    configResolved(cfg) {
      outDir = path.resolve(cfg.root, cfg.build.outDir);
    },
    closeBundle() {
      const scanRoots = [
        path.join(outDir, 'assets', 'textures'),
        path.join(outDir, 'assets', 'ui', 'environments'),
      ];
      let removed = 0;
      let savedBytes = 0;
      const walk = (dir: string) => {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
          } else if (/\.(png|jpe?g)$/i.test(entry.name)) {
            const webpSibling = full.replace(/\.(png|jpe?g)$/i, '.webp');
            if (fs.existsSync(webpSibling)) {
              savedBytes += fs.statSync(full).size;
              fs.unlinkSync(full);
              removed++;
            }
          }
        }
      };
      for (const r of scanRoots) walk(r);
      if (removed > 0) {
        console.log(`[prune-dist] Removed ${removed} duplicate PNG/JPG masters (${(savedBytes / 1048576).toFixed(2)} MB saved in dist/)`);
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [pruneDuplicateDistMasters()],
  server: {
    port: 5173,
    host: true,
    open: false,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    assetsInlineLimit: 4096,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('node_modules/@dimforge/rapier3d-compat')) return 'rapier';
        },
      },
    },
  },
  optimizeDeps: {
    exclude: ['@dimforge/rapier3d-compat'],
  },
});
