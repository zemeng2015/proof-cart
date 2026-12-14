import './build.mjs';
import {build} from 'vite';

await build({
  configFile: false, envPrefix: [], publicDir: false,
  build: {
    ssr: 'scripts/live-services.ts', target: 'node24', outDir: '.local/live-build',
    emptyOutDir: true, sourcemap: false, rollupOptions: {output: {entryFileNames: 'services.mjs'}},
  },
});
