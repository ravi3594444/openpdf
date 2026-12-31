import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  renderPrerenderedRouteHtml,
} from './src/site/prerenderSeo';
import {DEFAULT_SITE_ORIGIN} from './src/site/seoCatalog';
import {ALL_INDEXABLE_ROUTES, SITE_ROUTE_PATHS} from './src/site/siteRoutes';

export default defineConfig(() => {
  const rootDir = import.meta.dirname;
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'prerender-seo-routes',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(rootDir, 'dist');
          const indexHtmlPath = path.join(distDir, 'index.html');
          if (!fs.existsSync(indexHtmlPath)) return;

          const templateHtml = fs.readFileSync(indexHtmlPath, 'utf-8');
          const vercelProdUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
            ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/^https?:\/\//i, '')}`
            : '';
          const siteOrigin = (
            process.env.SITE_URL ||
            process.env.VITE_SITE_URL ||
            process.env.CF_PAGES_URL ||
            vercelProdUrl ||
            process.env.URL ||
            DEFAULT_SITE_ORIGIN
          ).trim();

          for (const route of ALL_INDEXABLE_ROUTES) {
            const renderedHtml = renderPrerenderedRouteHtml({
              templateHtml,
              route,
              origin: siteOrigin,
            });
            if (route === 'editor') {
              fs.writeFileSync(indexHtmlPath, renderedHtml, 'utf-8');
            } else {
              const routePath = SITE_ROUTE_PATHS[route].replace(/^\/+/, '');
              const routeDir = path.join(distDir, routePath);
              fs.mkdirSync(routeDir, {recursive: true});
              fs.writeFileSync(path.join(routeDir, 'index.html'), renderedHtml, 'utf-8');
            }
          }

          const notFoundHtml = renderPrerenderedRouteHtml({
            templateHtml,
            route: 'not-found',
            origin: siteOrigin,
          });
          fs.writeFileSync(path.join(distDir, '404.html'), notFoundHtml, 'utf-8');
          fs.writeFileSync(
            path.join(distDir, 'sitemap.xml'),
            buildSitemapXml({origin: siteOrigin}),
            'utf-8'
          );
          fs.writeFileSync(
            path.join(distDir, 'robots.txt'),
            buildRobotsTxt(siteOrigin),
            'utf-8'
          );
          fs.writeFileSync(
            path.join(distDir, 'llms.txt'),
            buildLlmsTxt(siteOrigin),
            'utf-8'
          );
          fs.writeFileSync(
            path.join(distDir, 'llms-full.txt'),
            buildLlmsFullTxt(siteOrigin),
            'utf-8'
          );
        },
      },
      {
        name: 'serve-llms-txt-dev',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const rawPath = (req.url || '').split('?')[0];
            if (rawPath !== '/llms.txt' && rawPath !== '/llms-full.txt') {
              return next();
            }
            const origin = (
              process.env.SITE_URL ||
              process.env.VITE_SITE_URL ||
              DEFAULT_SITE_ORIGIN
            ).trim();
            const body =
              rawPath === '/llms.txt'
                ? buildLlmsTxt(origin)
                : buildLlmsFullTxt(origin);
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
            res.end(body);
          });
        },
      },
      {
        name: 'serve-onnxruntime-wasm',
        configureServer(server) {
          const ortDist = path.resolve(rootDir, 'node_modules/onnxruntime-web/dist');
          server.middlewares.use('/ort', (req, res, next) => {
            const rawUrl = (req.url || '').split('?')[0].replace(/^\/+/, '');
            if (!rawUrl || rawUrl.includes('..')) return next();
            const target = path.join(ortDist, rawUrl);
            if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return next();
            if (target.endsWith('.wasm')) {
              res.setHeader('Content-Type', 'application/wasm');
            } else if (target.endsWith('.mjs') || target.endsWith('.js')) {
              res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            }
            res.setHeader('Cache-Control', 'public, max-age=86400');
            fs.createReadStream(target).pipe(res);
          });
        },
        apply: undefined,
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(rootDir, 'dist');
          const distOrt = path.resolve(distDir, 'ort');
          const ortDist = path.resolve(rootDir, 'node_modules/onnxruntime-web/dist');
          if (fs.existsSync(ortDist)) {
            fs.mkdirSync(distOrt, {recursive: true});
            const files = [
              'ort-wasm-simd-threaded.mjs',
              'ort-wasm-simd-threaded.wasm',
            ];
            for (const f of files) {
              const src = path.join(ortDist, f);
              if (fs.existsSync(src)) {
                fs.copyFileSync(src, path.join(distOrt, f));
              }
            }
          }
          // Strip duplicate bundler-emitted WASM files in dist/assets (workers/engines load from /ort/ and /wasm/)
          // and exclude private workspace chat screenshots in public/assets/aistudio from production dist.
          const distAssetsDir = path.join(distDir, 'assets');
          if (fs.existsSync(distAssetsDir)) {
            for (const entry of fs.readdirSync(distAssetsDir)) {
              if (/\.wasm$/i.test(entry)) {
                fs.rmSync(path.join(distAssetsDir, entry), {force: true});
              }
            }
            const leakedScreenshotsDir = path.join(distAssetsDir, 'aistudio');
            if (fs.existsSync(leakedScreenshotsDir)) {
              fs.rmSync(leakedScreenshotsDir, {recursive: true, force: true});
            }
          }
        },
      },
      {
        name: 'serve-core-wasm',
        configureServer(server) {
          const wasmSources: Record<string, string> = {
            'squoosh_oxipng_bg.wasm': path.resolve(
              rootDir,
              'node_modules/@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm'
            ),
            'mozjpeg_enc.wasm': path.resolve(
              rootDir,
              'node_modules/@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm'
            ),
            'qpdf.wasm': path.resolve(
              rootDir,
              'node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm'
            ),
          };
          server.middlewares.use('/wasm', (req, res, next) => {
            const rawUrl = (req.url || '').split('?')[0].replace(/^\/+/, '');
            if (!rawUrl || rawUrl.includes('..') || rawUrl.includes('/')) return next();
            const target = wasmSources[rawUrl];
            if (!target || !fs.existsSync(target)) return next();
            res.setHeader('Content-Type', 'application/wasm');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            fs.createReadStream(target).pipe(res);
          });
        },
        apply: undefined,
        closeBundle(error?: Error): void {
          if (error) return;
          const distWasm = path.resolve(rootDir, 'dist/wasm');
          const wasmCopies: Array<[string, string]> = [
            [
              path.resolve(rootDir, 'node_modules/@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm'),
              'squoosh_oxipng_bg.wasm',
            ],
            [
              path.resolve(rootDir, 'node_modules/@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm'),
              'mozjpeg_enc.wasm',
            ],
            [
              path.resolve(rootDir, 'node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm'),
              'qpdf.wasm',
            ],
          ];
          fs.mkdirSync(distWasm, {recursive: true});
          for (const [src, destName] of wasmCopies) {
            if (fs.existsSync(src)) {
              fs.copyFileSync(src, path.join(distWasm, destName));
            }
          }
        },
      },
    ],
    build: {
      chunkSizeWarningLimit: 650,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 30,
              },
              {
                name: 'vendor-pdfjs',
                test: /node_modules[\\/]pdfjs-dist[\\/]/,
                priority: 25,
              },
              {
                name: 'vendor-pdflib',
                test: /node_modules[\\/](pdf-lib|@pdf-lib)[\\/]/,
                priority: 25,
              },
              {
                name: 'vendor-icons',
                test: /node_modules[\\/]lucide-react[\\/]/,
                priority: 20,
              },
            ],
          },
        },
      },
    },
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
