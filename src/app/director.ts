/** Une las piezas: el mundo 3D, el reloj de la ruta, el sonido y las transiciones. */
import { effect, signal } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { ROUTES } from '../../shared/routes.ts';
import type { Route } from '../../shared/routes.ts';
import type { Segment } from '../../shared/timeline.ts';
import type { Engine, Insets } from '../world/engine.ts';
import type { Pose } from '../world/hiker.ts';
import type { Focus } from '../world/studio.ts';
import { heartbeat, haptic, keepAwake, notify } from './device.ts';
import { countdown, routeFacts } from './format.ts';
import { active, arrivedAt, begin, clear, go, paused, place, route as currentRoute, tick, toggle, view, waiting } from './hike.ts';
import type { HikeEvents } from './hike.ts';
import { look } from './look.ts';
import { hiking, setHikeBack, sheet, startNavigation, tab } from './nav.ts';
import { medals, record, restore } from './session.ts';
import { settings } from './settings.ts';
import { playAmbience, silence, sounds, unlock } from './sound.ts';
import { load, save } from './storage.ts';

const LAST = ROUTES.length - 1;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** Ruta elegida en el carrusel. Al volver se retoma la última que se miró. */
export const routeIndex = signal(Math.min(Math.max(load('route', 0), 0), LAST));
/** El mundo ya se puede enseñar. */
export const ready = signal(false);
/** Sin WebGL la app sigue funcionando como temporizador, sobre un cielo liso. */
export const flat = signal(false);
/** Es de noche en la ruta: la interfaz se oscurece con ella. */
export const dark = signal(false);

/** Lo que hace el senderista en el vestidor, y adónde mira la cámara. */
export const posture = signal<Pose>('walk');
export const focus = signal<Focus>('todo');

let engine: Engine | null = null;
let busy = false;

/* ------------------------------------------------------------------ */
/* Carrusel de islas: sigue al dedo y se asienta con un muelle          */
/* ------------------------------------------------------------------ */

const reel = { target: routeIndex.value, speed: 0, held: false };

function spin(dt: number): void {
  if (!engine || reel.held || engine.inTrail) return;
  const { islands } = engine;
  if (calm.matches) {
    islands.position = reel.target;
    return;
  }
  // Pasos cortos para que el muelle sea estable aunque caiga el ritmo.
  for (let left = dt; left > 0; left -= 1 / 120) {
    const h = Math.min(left, 1 / 120);
    reel.speed += ((reel.target - islands.position) * 95 - reel.speed * 17) * h;
    islands.position += reel.speed * h;
  }
}

export function choose(index: number): void {
  const next = Math.min(Math.max(index, 0), LAST);
  if (next !== routeIndex.value) haptic(6);
  reel.target = next;
  routeIndex.value = next;
}

effect(() => save('route', routeIndex.value));

function gestures(canvas: HTMLCanvasElement): void {
  const fingers = new Map<number, { x: number; y: number }>();
  let origin = 0;
  let startX = 0;
  let lastX = 0;
  let lastT = 0;
  let speed = 0;
  let spread = 0;

  const spreadOf = () => {
    const [a, b] = [...fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    spread = spreadOf();
    if (!engine || engine.inTrail || engine.inStudio || busy || fingers.size > 1) return;
    reel.held = true;
    origin = engine.islands.position;
    startX = lastX = e.clientX;
    lastT = e.timeStamp;
    speed = 0;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!engine) return;
    if (e.pointerType === 'mouse' && !engine.inTrail) {
      engine.islands.pointer.x = (e.clientX / innerWidth) * 2 - 1;
      engine.islands.pointer.y = (e.clientY / innerHeight) * 2 - 1;
    }
    const finger = fingers.get(e.pointerId);
    if (!finger) return;
    const dx = e.clientX - finger.x;
    const dy = e.clientY - finger.y;
    finger.x = e.clientX;
    finger.y = e.clientY;
    if (engine.inTrail || engine.inStudio) {
      if (fingers.size > 1) {
        const now = spreadOf();
        if (spread && now) engine.zoom(spread / now);
        spread = now;
      } else engine.drag(dx, dy);
      return;
    }
    if (!reel.held) return;
    // En vertical basta con recorrer dos tercios de la pantalla para cambiar de isla.
    const reach = Math.min(innerWidth, 620) * 0.72;
    let position = origin - (e.clientX - startX) / reach;
    if (position < 0) position *= 0.35;
    if (position > LAST) position = LAST + (position - LAST) * 0.35;
    engine.islands.position = position;
    const dt = Math.max(1, e.timeStamp - lastT);
    speed = speed * 0.4 + (-(e.clientX - lastX) / reach / dt) * 1000 * 0.6;
    lastX = e.clientX;
    lastT = e.timeStamp;
  });
  const release = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    spread = 0;
    if (!reel.held || !engine) return;
    reel.held = false;
    if (e.timeStamp - lastT > 90) speed = 0;
    reel.speed = speed;
    const from = Math.round(origin);
    const aim = Math.round(engine.islands.position + speed * 0.22);
    choose(Math.min(Math.max(aim, from - 1), from + 1));
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  let wheelAt = 0;
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (!engine) return;
      if (engine.inStudio) return engine.drag(-e.deltaX || -e.deltaY, 0);
      if (engine.inTrail) return engine.zoom(Math.exp(e.deltaY * 0.0012));
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) < 12 || e.timeStamp - wheelAt < 380) return;
      wheelAt = e.timeStamp;
      choose(routeIndex.value + Math.sign(delta));
    },
    { passive: false },
  );

  window.addEventListener('keydown', (e) => {
    if (sheet.value || (e.target as Element).closest?.('input')) return;
    if (hiking.value) {
      if (e.key === ' ' && !(e.target as Element).closest?.('button') && arrivedAt.value === null) {
        e.preventDefault();
        toggleHike();
      }
      return;
    }
    if (tab.value !== 'rutas') return;
    if (e.key === 'ArrowLeft') choose(routeIndex.value - 1);
    if (e.key === 'ArrowRight') choose(routeIndex.value + 1);
  });
}

export function setInsets(insets: Partial<Insets>): void {
  pendingInsets = { ...pendingInsets, ...insets };
  engine?.setInsets(insets, !ready.value);
}
let pendingInsets: Partial<Insets> = {};

/** Avisa a la cámara de cuánta pantalla tapa un elemento. */
export function useInset<T extends HTMLElement>(edge: 'top' | 'bottom', trim = 0) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setInsets({ [edge]: Math.max(0, el.offsetHeight - trim) });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return ref;
}

/* ------------------------------------------------------------------ */
/* Transición: la cámara se mete en la niebla y sale al otro lado       */
/* ------------------------------------------------------------------ */

let shut: Animation | null = null;

async function veil(open: boolean): Promise<void> {
  const stage = document.getElementById('escenario')!;
  const animation = stage.animate([{ opacity: open ? 0 : 1 }, { opacity: open ? 1 : 0 }], {
    duration: calm.matches ? 200 : open ? 900 : 480,
    easing: open ? 'ease-out' : 'ease-in',
    fill: 'forwards',
  });
  shut?.cancel();
  shut = animation;
  await animation.finished.catch(() => undefined);
  if (open) {
    animation.cancel();
    shut = null;
  }
}

const frames = (n: number) =>
  new Promise<void>((resolve) => {
    const next = () => (n-- > 0 ? requestAnimationFrame(next) : resolve());
    next();
  });

/** Entra y sale del vestidor con un parpadeo de niebla. */
let dressing = 0;
async function dress(on: boolean): Promise<void> {
  if (!engine || engine.inStudio === on) return;
  const turn = ++dressing;
  const canvas = engine.renderer.domElement;
  const quick = calm.matches ? 1 : 170;
  const shade = canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: quick, easing: 'ease-in', fill: 'forwards' });
  await shade.finished.catch(() => undefined);
  if (on && turn === dressing) await engine.enterStudio();
  if (turn === dressing) {
    engine.showStudio(on);
    await frames(2);
  }
  shade.cancel();
  if (turn === dressing) canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: quick * 2, easing: 'ease-out' });
}

/* ------------------------------------------------------------------ */
/* La ruta                                                              */
/* ------------------------------------------------------------------ */

const FIRE = new Set(['hoguera', 'arco']);

async function enter(route: Route): Promise<void> {
  if (engine) {
    const { time, distance } = routeFacts(route);
    await engine.enterTrail(route, route.name, `${time}, ${distance}`, view);
    await frames(3);
  }
  theme();
}

export async function startHike(): Promise<void> {
  if (busy || active.value) return;
  busy = true;
  unlock();
  sounds.start();
  haptic(18);
  const route = ROUTES[routeIndex.value]!;
  if (engine && !calm.matches) {
    const { islands } = engine;
    const from = performance.now();
    const dive = (now: number) => {
      if (engine?.inTrail) return;
      islands.dive = Math.min(1, (now - from) / 620);
      if (islands.dive < 1) requestAnimationFrame(dive);
    };
    requestAnimationFrame(dive);
  }
  await veil(false);
  begin(route.id);
  hiking.value = true;
  await enter(route);
  go();
  playAmbience(route.id);
  void keepAwake(true);
  await veil(true);
  busy = false;
}

export async function leaveHike(): Promise<void> {
  if (busy) return;
  busy = true;
  sheet.value = null;
  silence();
  void keepAwake(false);
  await veil(false);
  clear();
  hiking.value = false;
  engine?.leaveTrail();
  await frames(3);
  theme();
  await veil(true);
  busy = false;
}

export function toggleHike(): void {
  unlock();
  haptic(10);
  toggle();
  const on = active.value?.since !== null;
  if (on) sounds.resume();
  else sounds.tap();
  void keepAwake(on);
  if (on) ambienceForPlace();
}

function ambienceForPlace(): void {
  const segment = place.value?.segment;
  if (active.value && segment) playAmbience(active.value.routeId, segment.kind === 'rest' && FIRE.has(segment.stop.kind));
}

const announce = (title: string, body: string) => {
  if (settings.value.notify) void notify(title, body);
};

const events: HikeEvents = {
  onSegment(done: Segment, next: Segment | null) {
    if (done.kind === 'walk') {
      sounds.rest();
      haptic([30, 60, 30]);
      announce(`Descanso de ${done.stop.rest} min`, done.stop.tip);
    } else {
      sounds.resume();
      haptic([20, 50, 20, 50, 40]);
      if (paused.value) announce('Descanso terminado', 'Vuelve a la app para seguir.');
      else if (next) announce('Descanso terminado', `Empieza el tramo ${next.index + 1}. Vas hacia ${next.stop.the}.`);
    }
    if (!paused.value) ambienceForPlace();
  },
  onArrival(hike) {
    const first = !medals.value.has(hike.routeId);
    record(hike);
    sounds.arrive();
    haptic([40, 60, 40, 60, 120]);
    void keepAwake(false);
    const route = ROUTES.find((r) => r.id === hike.routeId)!;
    announce('Ruta terminada', `Has conseguido la ${route.medal.toLowerCase()}.`);
    // Primero se ve la celebración; luego sube la medalla.
    setTimeout(() => (sheet.value = { kind: 'arrival', routeId: hike.routeId, first }), calm.matches ? 400 : 3400);
  },
};

/** Solo en la versión de pruebas. */
export const nextShot = (): void => engine?.nextShot();
export const welcomes = signal(0);
export function resetWelcome(): void {
  save('visto', null);
  tab.value = 'rutas';
  welcomes.value++;
}

/** La barra de estado acompaña al cielo, y el panel a la hora del día. */
function theme(): void {
  const sky = engine?.skyColor ?? '#8fbccb';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(sky.slice(i, i + 2), 16)) as [number, number, number];
  dark.value = hiking.value && !flat.value && r * 0.3 + g * 0.59 + b * 0.11 < 104;
  const meta = document.querySelector<HTMLMetaElement>('meta[name=theme-color]');
  if (meta) meta.content = !hiking.value && (tab.value === 'medallas' || tab.value === 'cuenta') ? '#eef2ef' : sky;
}

/* ------------------------------------------------------------------ */
/* Arranque                                                             */
/* ------------------------------------------------------------------ */

export async function boot(canvas: HTMLCanvasElement): Promise<void> {
  startNavigation();
  setHikeBack(() => {
    if (arrivedAt.value === null) sheet.value = { kind: 'exit' };
  });
  void restore();

  // El rótulo de salida se pinta en un lienzo y necesita la letra ya cargada.
  const fonts = Promise.race([
    document.fonts.load('700 40px "National Park Variable"', 'ñ'),
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]).catch(() => undefined);

  try {
    const { Engine } = await import('../world/engine.ts');
    engine = new Engine(canvas);
  } catch (error) {
    console.warn('Sin gráficos 3D:', error);
    flat.value = true;
  }

  if (engine) {
    const world = engine;
    world.setInsets(pendingInsets, true);
    world.onFrame = spin;
    world.islands.position = reel.target;
    gestures(canvas);
    // Una isla por fotograma, para no bloquear la pantalla de carga.
    while (world.islands.buildNext()) await frames(1);
    effect(() => world.setLook(look.value));
    effect(() => world.setSaver(settings.value.saver));
    effect(() => world.direct(posture.value, focus.value));
    effect(() => void dress(tab.value === 'pinta' && !hiking.value));
    let cover = 0;
    effect(() => {
      const hidden = (tab.value === 'medallas' || tab.value === 'cuenta') && !hiking.value;
      clearTimeout(cover);
      if (hidden) cover = window.setTimeout(() => (world.covered = true), 520);
      else world.covered = false;
    });
    await fonts;
    if (!active.value) {
      world.islands.update(0);
      await world.renderer.compileAsync(world.islands.scene, world.islands.camera).catch(() => undefined);
    }
  }
  await fonts;

  const resumed = currentRoute.value;
  if (resumed) {
    hiking.value = true;
    await enter(resumed);
    void keepAwake(!paused.value);
    // El sonido espera al primer toque: el navegador no lo permite antes.
    window.addEventListener('pointerdown', () => {
      unlock();
      if (active.value && !paused.value && arrivedAt.value === null) ambienceForPlace();
    }, { once: true });
  }
  engine?.start();
  await frames(2);
  ready.value = true;
  theme();

  heartbeat(() => tick(events));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') tick(events);
  });
  setInterval(theme, 15_000);
  effect(() => {
    void routeIndex.value;
    void tab.value;
    setTimeout(theme, 420);
  });
  effect(() => {
    const at = place.value;
    if (!at || arrivedAt.value !== null) document.title = 'Tramo';
    else {
      const what = waiting.value ? 'Descanso terminado' : paused.value ? 'En pausa' : at.segment.kind === 'rest' ? 'Descanso' : `Tramo ${at.segment.index + 1}`;
      document.title = `${countdown(at.left)} ${what}`;
    }
  });
}
