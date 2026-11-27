// Bundles the server and everything it imports into dist/main.js, so the runtime
// (`npm start`, the Docker image) needs Node.js and no node_modules.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));

await build({
  absWorkingDir: here,
  entryPoints: ['src/main.ts'],
  outfile: 'dist/main.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  sourcemap: true,
  legalComments: 'linked',
  logLevel: 'info',
  // Bundled CommonJS dependencies call require(); give them a real one in the ES module.
  banner: {
    js: "import { createRequire as __gopherholeCreateRequire } from 'node:module'; const require = __gopherholeCreateRequire(import.meta.url);",
  },
});
