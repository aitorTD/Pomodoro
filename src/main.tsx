import '@fontsource-variable/grandstander/index.css';
import '@fontsource-variable/rubik/index.css';
import './ui/style.css';
import { render } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { haptic } from './app/device.ts';
import { boot, flat, ready } from './app/director.ts';
import { hiking, tab, toast } from './app/nav.ts';
import type { Tab } from './app/nav.ts';
import { medals } from './app/session.ts';
import { AccountIcon, MedalIcon, RouteIcon } from './ui/icons.tsx';
import { Account, Home, Hud, Medals, Sheets } from './ui/screens.tsx';

const TABS: [Tab, string, () => preact.JSX.Element][] = [
  ['rutas', 'Rutas', RouteIcon],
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
          {hiking.value ? <Hud /> : <Home />}
          {/* Las otras pestañas suben como una nube y tapan el mundo. */}
          <Rise open={page === 'medallas'}><Medals /></Rise>
          <Rise open={page === 'cuenta'}><Account /></Rise>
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
                {id === 'medallas' && medals.value.size > 0 && <span class="cuenta-medallas">{medals.value.size}</span>}
              </button>
            ))}
          </nav>
        )}
        <div class="aviso-zona" role="status">{toast.value && <p key={toast.value.id} class="aviso">{toast.value.text}</p>}</div>
      </div>
      {ready.value && <Sheets />}
    </>
  );
}

function Rise({ open, children }: { open: boolean; children: preact.ComponentChildren }) {
  return (
    <section class={`subida nube ${open ? 'abierta' : ''}`} inert={!open} aria-hidden={!open}>
      <div class="desliza">{children}</div>
    </section>
  );
}

render(<App />, document.getElementById('app')!);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined));
}
