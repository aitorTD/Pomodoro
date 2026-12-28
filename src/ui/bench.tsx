/**
 * Panel de pruebas: adelanta el reloj para ver paradas, descansos y llegada sin
 * esperar. Solo existe con `npm run dev` y en la versión de `npm run build:pruebas`.
 */
import { useSignal } from '@preact/signals';
import { timelineOf } from '../../shared/timeline.ts';
import type { Segment } from '../../shared/timeline.ts';
import { nextShot, resetWelcome } from '../app/director.ts';
import { countdown } from '../app/format.ts';
import { active, arrivedAt, elapsedNow, go, pace, place, route as currentRoute, setPace, travel } from '../app/hike.ts';
import { hiking, say } from '../app/nav.ts';
import { fakeMedals } from '../app/session.ts';
import { load, save } from '../app/storage.ts';
import styles from './bench.css?inline';

const PACES = [1, 10, 60, 300];

/** «90», «1:30» o «1:02:00» en milisegundos. */
function parse(text: string): number | null {
  const parts = text.trim().split(':').map(Number);
  if (!parts.length || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return parts.reduce((sum, n) => sum * 60 + n, 0) * 1000;
}

export function Bench() {
  // En ruta empieza abierto; en el resto estorba más de lo que ayuda.
  const walking = hiking.value && active.value !== null;
  const key = walking ? 'pruebas' : 'pruebas-menu';
  const open = useSignal({ 'pruebas': load('pruebas', true), 'pruebas-menu': load('pruebas-menu', false) });
  const show = (value: boolean) => {
    open.value = { ...open.value, [key]: value };
    save(key, value);
  };
  return (
    <>
      <style>{styles}</style>
      {open.value[key] ? (
        <aside class="pruebas" aria-label="Panel de pruebas">
          <button class="pruebas-fuera" onClick={() => show(false)}>Ocultar</button>
          {walking ? <Trail /> : <Menu />}
        </aside>
      ) : <button class="pruebas-asa" onClick={() => show(true)}>Pruebas</button>}
    </>
  );
}

function Paces() {
  return (
    <div class="pruebas-fila" role="group" aria-label="Velocidad del reloj">
      <span>Ritmo</span>
      {PACES.map((n) => <button key={n} aria-pressed={pace.value === n} onClick={() => setPace(n)}>×{n}</button>)}
    </div>
  );
}

function Trail() {
  const typed = useSignal<string | null>(null);
  const route = currentRoute.value!;
  const at = place.value!;
  const { segments, total } = timelineOf(route);
  const { segment } = at;
  const arrived = arrivedAt.value !== null;
  const rests = segments.filter((s) => s.kind === 'rest');
  const nextRest = rests.find((s) => s.start > segment.start) ?? (segment.kind === 'rest' ? null : rests[0]);

  /** Va a un momento de la ruta y la pone en marcha para que se vea. */
  const jump = (to: number) => {
    travel(to);
    go();
  };
  const leave = (left: number) => jump(Math.max(segment.start, segment.end - left));
  const submit = (e: Event) => {
    e.preventDefault();
    const left = typed.value === null ? null : parse(typed.value);
    if (left !== null) leave(left);
    else if (typed.value !== null) say('Escribe el tiempo así: 0:30');
    typed.value = null;
  };
  const name = (s: Segment) => (s.kind === 'rest' ? `Descanso en ${s.stop.the}` : `Tramo ${s.index + 1}`);

  return (
    <>
      <form class="pruebas-fila" onSubmit={submit}>
        <label for="pruebas-queda">Quedan</label>
        <input id="pruebas-queda" inputMode="numeric" autocomplete="off" disabled={arrived} value={typed.value ?? countdown(at.left)}
          onFocus={(e) => { typed.value = countdown(at.left); requestAnimationFrame(() => (e.target as HTMLInputElement).select()); }}
          onInput={(e) => (typed.value = e.currentTarget.value)} onBlur={() => (typed.value = null)} />
        {/* El campo se vacía al perder el foco: hay que actuar antes. */}
        <button type="submit" onPointerDown={(e) => e.preventDefault()} disabled={arrived}>Cambiar</button>
        <button type="button" onClick={() => leave(5000)} disabled={arrived}>Terminar</button>
      </form>
      <input class="pruebas-mando" type="range" min={0} max={total - 1000} step={1000} value={elapsedNow()} aria-label="Momento de la ruta" aria-valuetext={name(segment)} disabled={arrived} onInput={(e) => travel(Number(e.currentTarget.value))} />
      <div class="pruebas-fila">
        {nextRest && <button onClick={() => jump(nextRest.start - 4000)} disabled={arrived}>Ir al descanso</button>}
        <button onClick={() => jump(total - 4000)} disabled={arrived}>Ir al final</button>
        <button onClick={nextShot}>Otro plano</button>
      </div>
      <Paces />
    </>
  );
}

function Menu() {
  return (
    <>
      <p>Empieza una ruta para controlar su tiempo desde aquí.</p>
      <div class="pruebas-fila">
        <button onClick={() => { fakeMedals(true); say('Tienes las 6 medallas.'); }}>Dar las medallas</button>
        <button onClick={() => { fakeMedals(false); say('Ya no tienes medallas.'); }}>Quitar las medallas</button>
      </div>
      <div class="pruebas-fila"><button onClick={resetWelcome}>Ver la bienvenida</button></div>
      <Paces />
    </>
  );
}
