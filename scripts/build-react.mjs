import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const ASSETS_DIR = path.join(DIST_DIR, 'assets');
const PUBLIC_DIR = path.join(ROOT, 'public');
const TEMPLATE_HTML = path.join(ROOT, 'index.html');
const IS_WATCH = process.argv.includes('--watch');

function toPosixRelative(filePath) {
  const full = path.resolve(ROOT, filePath);
  return path.relative(DIST_DIR, full).split(path.sep).join('/');
}

function copyPublicAssets() {
  if (!fs.existsSync(PUBLIC_DIR)) return;
  for (const entry of fs.readdirSync(PUBLIC_DIR, { withFileTypes: true })) {
    const src = path.join(PUBLIC_DIR, entry.name);
    const dest = path.join(DIST_DIR, entry.name);
    if (entry.isDirectory()) {
      fs.cpSync(src, dest, { recursive: true });
    } else if (entry.isFile()) {
      fs.copyFileSync(src, dest);
    }
  }
}

function writeDistHtml(result) {
  const outputs = result?.metafile?.outputs || {};
  let entryJs = '';
  let entryCss = '';

  for (const [outFile, meta] of Object.entries(outputs)) {
    if (meta.entryPoint && meta.entryPoint.replace(/\\/g, '/').endsWith('src/main.tsx')) {
      entryJs = toPosixRelative(outFile);
      if (meta.cssBundle) {
        entryCss = toPosixRelative(meta.cssBundle);
      }
      break;
    }
  }

  if (!entryJs) {
    throw new Error('React build succeeded but src/main.tsx output bundle was not found.');
  }

  const headCssTag = entryCss ? `    <link rel="stylesheet" href="/${entryCss}" />\n` : '';
  const scriptTag = `    <script type="module" src="/${entryJs}"></script>`;

  let html = fs.readFileSync(TEMPLATE_HTML, 'utf8');
  if (html.includes('<!-- APP_HEAD_CSS -->')) {
    html = html.replace('<!-- APP_HEAD_CSS -->', headCssTag.trimEnd());
  } else if (headCssTag) {
    html = html.replace('</head>', `${headCssTag}  </head>`);
  }

  if (html.includes('<!-- APP_SCRIPTS -->')) {
    html = html.replace('<!-- APP_SCRIPTS -->', scriptTag);
  } else {
    html = html.replace(/<script[^>]*src="\/src\/main\.tsx"[^>]*><\/script>/i, scriptTag);
  }

  fs.writeFileSync(path.join(DIST_DIR, 'index.html'), html, 'utf8');
}

const tailwindPlugin = {
  name: 'react-tailwind-postcss',
  setup(build) {
    build.onLoad({ filter: /\.css$/ }, async (args) => {
      const raw = await fs.promises.readFile(args.path, 'utf8');
      const result = await postcss([
        tailwindcss(path.join(ROOT, 'tailwind.config.js')),
        autoprefixer,
      ]).process(raw, { from: args.path });

      return {
        contents: result.css,
        loader: 'css',
        watchFiles: [args.path, path.join(ROOT, 'tailwind.config.js')],
      };
    });
  },
};

const htmlAndLogPlugin = {
  name: 'spoc-html-emitter',
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length > 0) return;
      copyPublicAssets();
      writeDistHtml(result);
      const outputs = Object.entries(result.metafile?.outputs || {}).filter(
        ([f]) => f.endsWith('.js') || f.endsWith('.css')
      );
      console.log(`[React Build] Emitted ${outputs.length} bundle asset(s) to dist/`);
      for (const [file, meta] of outputs) {
        const kb = (meta.bytes / 1024).toFixed(2);
        console.log(`  - ${file} (${kb} kB)`);
      }
    });
  },
};

fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(ASSETS_DIR, { recursive: true });

const buildOptions = {
  entryPoints: [path.join(ROOT, 'src/main.tsx')],
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2020'],
  jsx: 'automatic',
  minify: !IS_WATCH,
  sourcemap: IS_WATCH,
  metafile: true,
  outdir: ASSETS_DIR,
  entryNames: IS_WATCH ? '[name]' : '[name]-[hash]',
  chunkNames: IS_WATCH ? 'chunks/[name]' : 'chunks/[name]-[hash]',
  assetNames: IS_WATCH ? 'media/[name]' : 'media/[name]-[hash]',
  loader: {
    '.jpg': 'dataurl',
    '.jpeg': 'dataurl',
    '.png': 'dataurl',
    '.svg': 'dataurl',
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify(IS_WATCH ? 'development' : 'production'),
  },
  plugins: [tailwindPlugin, htmlAndLogPlugin],
};

if (IS_WATCH) {
  const ctx = await esbuild.context(buildOptions);
  await ctx.watch();
  console.log('[React Build] Watching src/ for changes -> dist/');
} else {
  const start = Date.now();
  await esbuild.build(buildOptions);
  console.log(`[React Build] Complete in ${Date.now() - start}ms`);
  process.exit(0);
}
