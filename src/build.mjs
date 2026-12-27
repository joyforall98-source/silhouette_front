// 빌드: src/*.js + Three.js + page.html → ../index.html (한 파일)
//   npm install && node build.mjs      (node_modules가 다른 곳에 있으면: node build.mjs <node_modules 폴더>)
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), mods = path.resolve(process.argv[2] || path.join(here, 'node_modules')), { build } = createRequire(path.join(mods, 'x.js'))('esbuild');
const out = await build({ entryPoints: [path.join(here, 'main.js')], bundle: true, minify: true, format: 'iife', target: 'es2021', write: false, charset: 'utf8', nodePaths: [mods], legalComments: 'inline' });
const js = out.outputFiles[0].text.replace(/<\/script/g, '<\\/script'), html = readFileSync(path.join(here, 'page.html'), 'utf8');
if (html.split('/*JS*/').length !== 2) throw Error('page.html에 /*JS*/ 자리가 정확히 하나 있어야 합니다');
writeFileSync(path.join(here, '..', 'index.html'), html.replace('/*JS*/', () => js));
console.log(`index.html ${((html.length + js.length) / 1024).toFixed(0)}KB`);
