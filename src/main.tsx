import '@fontsource-variable/national-park/index.css';
import './ui/style.css';
import { render } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { haptic } from './app/device.ts';
import { boot, flat, ready } from './app/director.ts';
import { hiking, tab, toast } from './app/nav.ts';
import type { Tab } from './app/nav.ts';
import { Bench } from './ui/bench.tsx';
import { Closet } from './ui/closet.tsx';
import { AccountIcon, LookIcon, MedalIcon, RouteIcon } from './ui/icons.tsx';
import { Account, Home, Hud, Medals, Sheets } from './ui/screens.tsx';

const TABS: [Tab, string, () => preact.JSX.Element][] = [
  ['rutas', 'Rutas', RouteIcon],
  ['pinta', 'Personaje', LookIcon],
  ['medallas', 'Medallas', MedalIcon],
  ['cuenta', 'Cuenta', AccountIcon],
];

function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    void boot(canvas.current!).then(() => {
      const splash = document.getElementById('portada');
      splash?.classList.add('fuera');
      setTimeout(() => splash?.remove(), 700);
    });
  }, []);
  const page = hiking.value ? null : tab.value;

  return (
    <>
      <div id="escenario" class={flat.value ? 'plano' : ''}>
        <canvas ref={canvas} id="mundo" aria-hidden="true" />
        <main>
          {hiking.value ? <Hud /> : page === 'pinta' ? <Closet /> : <Home />}
          <Page open={page === 'medallas'}><Medals /></Page>
          <Page open={page === 'cuenta'}><Account /></Page>
        </main>
        {!hiking.value && (
          <nav class="pestanas" aria-label="Secciones">
            {TABS.map(([id, label, Icon]) => (
              <button key={id} aria-current={page === id ? 'page' : undefined} onClick={() => {
                if (tab.value !== id) haptic();
                tab.value = id;
              }}>
                <Icon />
                {label}
              </button>
            ))}
          </nav>
        )}
        <div class="aviso-zona" role="status">{toast.value && <p key={toast.value.id} class="aviso">{toast.value.text}</p>}</div>
      </div>
      {__PRUEBAS__ && ready.value && <Bench />}
      {ready.value && <Sheets />}
    </>
  );
}

function Page({ open, children }: { open: boolean; children: preact.ComponentChildren }) {
  return (
    <section class={`pagina ${open ? 'abierta' : ''}`} inert={!open} aria-hidden={!open}>
      <div class="desliza">{children}</div>
    </section>
  );
}

render(<App />, document.getElementById('app')!);

if (import.meta.env.PROD && !__PRUEBAS__) {
  addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register('./sw.js');
    } catch {
      // Sin permiso para guardarse (ventana aislada, HTTP): la app funciona igual, pero necesita red.
    }
  });
}
