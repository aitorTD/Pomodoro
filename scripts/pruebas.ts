/**
 * Deja en `pruebas/tomate.html` la app entera en un solo archivo, con el panel
 * que mueve el reloj. Se abre con doble clic: ni servidor ni instalación.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';
import type { Rolldown } from 'vite';

process.env.VITE_PRUEBAS = '1';
process.env.VITE_SIN_CUENTAS = '1';

const { output } = (await build({
  logLevel: 'warn',
  build: {
    write: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    chunkSizeWarningLimit: 5000,
    rolldownOptions: { output: { codeSplitting: false } },
  },
})) as Rolldown.RolldownOutput;

const text = (test: RegExp): string => {
  const file = output.find((f) => test.test(f.fileName));
  if (!file) throw new Error(`Falta ${test} en la compilación.`);
  return file.type === 'chunk' ? file.code : String(file.source);
};
/** Solo el alfabeto latino: con los demás el archivo engorda para nada. */
const css = text(/\.css$/).replace(/@font-face\{[^}]*\}/g, (face) => (/U\+20-7E/i.test(face) ? face : ''));
const js = text(/\.js$/).replaceAll('</script', '<\\/script');
const icon = Buffer.from(readFileSync(resolve('public/icons/icon.svg'))).toString('base64');

const html = text(/index\.html$/)
  .replace(/<link rel="(manifest|apple-touch-icon|modulepreload)"[^>]*>\s*/g, '')
  .replace(/<link rel="icon"[^>]*>/, () => `<link rel="icon" href="data:image/svg+xml;base64,${icon}" />`)
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`)
  .replace(/<script type="module"[^>]*><\/script>\s*/, '')
  .replace('</body>', () => `<script type="module">${js}</script>\n  </body>`);

mkdirSync(resolve('pruebas'), { recursive: true });
writeFileSync(resolve('pruebas/tomate.html'), html);
console.log(`pruebas/tomate.html (${(html.length / 1e6).toFixed(1)} MB)`);
