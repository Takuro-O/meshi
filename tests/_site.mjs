// テスト用の共通部品: 疑似サーバー（https://takuro-o.github.io/meshi/）から返すファイルと、ソース全体の読み込み
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { extname } from 'node:path';
export const ORIGIN = 'https://takuro-o.github.io/meshi/';
const ROOT = new URL('../', import.meta.url);
const TYPES = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.png':'image/png', '.webmanifest':'application/manifest+json' };
// 本番と同じURLで取りに来たものを、リポジトリ内の同名ファイルで返す（なければ null）
export function staticFor(url) {
  if (!url.startsWith(ORIGIN)) return null;
  let p = url.slice(ORIGIN.length).split('?')[0].split('#')[0];
  if (p === '') p = 'index.html';
  if (p.includes('..')) return null;
  const f = new URL(p, ROOT);
  if (!existsSync(f) || !statSync(f).isFile()) return null;
  const ext = extname(p);
  return { status: 200, contentType: TYPES[ext] || 'application/octet-stream', body: readFileSync(f) };
}
// index.html と js/*.js をつなげた全ソース（コード内の文字列を調べるテスト用）
export function appSource() {
  const js = readdirSync(new URL('js/', ROOT)).filter(n => n.endsWith('.js')).sort().map(n => readFileSync(new URL('js/' + n, ROOT), 'utf8'));
  return readFileSync(new URL('index.html', ROOT), 'utf8') + '\n' + js.join('\n');
}
