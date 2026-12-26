/** Las medallas: una forma, una escena y una cinta con las marcas del sendero. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { RouteId } from '../../shared/routes.ts';
import { ROUTE_BY_ID } from '../../shared/routes.ts';
import { BLAZE_COLOR } from '../world/props.ts';

const INK = '#22304f';
const GOLD = '#ffc629';
const GOLD_DARK = '#c98a12';

/** Contornos dentro de un cuadro de 200 × 200. */
const SHAPES: Record<RouteId, string> = {
  fuente: 'M100 14C128 50 170 84 170 124A70 64 0 0 1 30 124C30 84 72 50 100 14Z',
  hayedo: 'M66 20H134L180 66V134L134 180H66L20 134V66Z',
  faro: 'M100 14L124 30L152 28L162 55L186 71L178 99L188 126L164 142L156 170L127 170L104 188L80 172L51 174L41 146L16 131L24 103L13 76L36 59L43 31L72 32Z',
  ibon: 'M100 12L176 56V144L100 188L24 144V56Z',
  barrancos: 'M100 10L190 100L100 190L10 100Z',
  cumbre: 'M100 6L122 40L161 27L160 68L197 86L168 114L186 151L145 153L132 192L100 167L68 192L55 153L14 151L32 114L3 86L40 68L39 27L78 40Z',
};

const SCENES: Record<RouteId, ComponentChildren> = {
  fuente: (
    <>
      <rect width="200" height="200" fill="#bdeeff" />
      <path d="M0 128Q50 104 100 122T200 116V200H0Z" fill="#8fd65a" />
      <path d="M0 150Q60 132 200 150V200H0Z" fill="#6cbb45" />
      <path d="M72 158V96a28 28 0 0 1 56 0v62Z" fill="#ccd2dc" stroke={INK} stroke-width="5" />
      <circle cx="100" cy="94" r="11" fill={GOLD} stroke={INK} stroke-width="4" />
      <path d="M100 112v32" stroke="#ffffff" stroke-width="9" stroke-linecap="round" />
      <path d="M56 146h88l-8 24H64Z" fill="#a2a9b8" stroke={INK} stroke-width="5" stroke-linejoin="round" />
      <path d="M64 148h72" stroke="#3db7e4" stroke-width="7" stroke-linecap="round" />
    </>
  ),
  hayedo: (
    <>
      <rect width="200" height="200" fill="#ffe3ac" />
      <path d="M0 150Q100 120 200 150V200H0Z" fill="#d9903a" />
      <path d="M100 172C44 146 40 88 100 30C160 88 156 146 100 172Z" fill="#f0602c" stroke={INK} stroke-width="5" stroke-linejoin="round" />
      <path d="M100 172C62 146 62 88 100 30Z" fill="#fb8a37" />
      <path d="M100 186V52M100 148L66 122M100 148L134 122M100 120L66 94M100 120L134 94M100 92L78 74M100 92L122 74" fill="none" stroke={INK} stroke-width="4.5" stroke-linecap="round" />
    </>
  ),
  faro: (
    <>
      <rect width="200" height="200" fill="#3a6fb5" />
      <path d="M100 62L0 26V96ZM100 62L200 26V96Z" fill="#ffe98a" />
      <path d="M0 146Q25 134 50 146T100 146T150 146T200 146V200H0Z" fill="#1fa3d0" />
      <path d="M0 164Q25 152 50 164T100 164T150 164T200 164V200H0Z" fill="#5fd6e6" />
      <path d="M84 78h32l9 76H75Z" fill="#ffffff" stroke={INK} stroke-width="5" stroke-linejoin="round" />
      <path d="M81.500 99h37l2.600 22H79Z" fill="#e5383b" />
      <path d="M76 143h48l1.500 11H74.500Z" fill="#e5383b" />
      <rect x="86" y="50" width="28" height="26" rx="3" fill="#fff0a0" stroke={INK} stroke-width="5" />
      <path d="M80 51a20 18 0 0 1 40 0Z" fill="#e5383b" stroke={INK} stroke-width="5" stroke-linejoin="round" />
    </>
  ),
  ibon: (
    <>
      <rect width="200" height="200" fill="#cdecfb" />
      <path d="M8 118L66 42L104 96L132 62L196 118Z" fill="#7391b8" stroke={INK} stroke-width="5" stroke-linejoin="round" />
      <path d="M66 42L84 67L74 75L64 67L54 76L46 68Z" fill="#ffffff" />
      <path d="M132 62L148 80L138 85L129 78L119 84L116 80Z" fill="#ffffff" />
      <rect y="116" width="200" height="90" fill="#1c93d2" />
      <path d="M20 119L66 164L104 126L132 152L184 119Z" fill="#4fb4e2" />
      <path d="M0 117H200" stroke={INK} stroke-width="5" />
      <path d="M44 146h34M118 138h40M84 168h44" stroke="#c6f2ff" stroke-width="5" stroke-linecap="round" />
    </>
  ),
  barrancos: (
    <>
      <rect width="200" height="200" fill="#ffc46b" />
      <circle cx="100" cy="92" r="34" fill="#ff7a3c" />
      <circle cx="100" cy="92" r="25" fill="#ffe27a" />
      <path d="M0 150H200V200H0Z" fill="#e98a51" />
      <path d="M38 156C34 96 58 50 100 50S166 96 162 156H134C138 112 124 84 100 84S62 112 66 156Z" fill="#d5643a" stroke={INK} stroke-width="5" stroke-linejoin="round" />
      <path d="M47 118l18 5M55 88l17 11M135 123l18-5M128 99l17-11" stroke="#f0a164" stroke-width="6" stroke-linecap="round" />
    </>
  ),
  cumbre: (
    <>
      <rect width="200" height="200" fill="#2b4a9b" />
      <path d="M0 120L200 90V200H0Z" fill="#f5a58f" opacity=".75" />
      <path d="M14 176L100 62L186 176Z" fill="#7f98c6" stroke={INK} stroke-width="5" stroke-linejoin="round" />
      <path d="M100 62L133 106L118 116L106 104L92 119L80 105L68 105Z" fill="#ffffff" />
      <path d="M100 62V30" stroke={INK} stroke-width="5" stroke-linecap="round" />
      <path d="M102 30L132 39L102 49Z" fill={GOLD} stroke={INK} stroke-width="4" stroke-linejoin="round" />
      <path d="M52 62v0M150 72v0M66 40v0M44 92v0M158 100v0" stroke="#ffffff" stroke-width="7" stroke-linecap="round" />
    </>
  ),
};

const inner = 'translate(100 100) scale(.8) translate(-100 -100)';

/** Cara de la medalla, sin cinta. */
function Coin({ id, uid }: { id: RouteId; uid: string }) {
  const shape = SHAPES[id];
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <clipPath id={`${uid}-${id}`}>
        <path d={shape} transform={inner} />
      </clipPath>
      <path d={shape} fill={GOLD} stroke={INK} stroke-width="6" stroke-linejoin="round" />
      <path d={shape} fill="none" stroke="#ffe89a" stroke-width="5" stroke-linejoin="round" transform="translate(100 100) scale(.9) translate(-100 -100)" />
      <g clip-path={`url(#${uid}-${id})`}>{SCENES[id]}</g>
      <path d={shape} fill="none" stroke={INK} stroke-width="6" stroke-linejoin="round" transform={inner} />
    </svg>
  );
}

function Ribbon({ id, earned = true }: { id: RouteId; earned?: boolean }) {
  const color = earned ? BLAZE_COLOR[ROUTE_BY_ID[id].blaze] : '#c3d2ec';
  const ink = earned ? INK : '#a9bbdc';
  return (
    <svg class="cinta" viewBox="0 0 90 100" aria-hidden="true">
      <path d="M12 0H78V74L45 97L12 74Z" fill={color} stroke={ink} stroke-width="5" stroke-linejoin="round" />
      <path d="M30 0H60V84.500L45 95L30 84.500Z" fill={earned ? '#ffffff' : '#dbe6f8'} />
    </svg>
  );
}

/** Medalla plana, para la colección. */
export function MedalArt({ id, earned }: { id: RouteId; earned: boolean }) {
  return (
    <div class={`medalla ${earned ? '' : 'pendiente'}`}>
      <Ribbon id={id} earned={earned} />
      <div class="moneda">
        {earned ? (
          <Coin id={id} uid="col" />
        ) : (
          <svg viewBox="0 0 200 200" aria-hidden="true">
            <path d={SHAPES[id]} fill="#dbe6f8" stroke="#a9bbdc" stroke-width="6" stroke-dasharray="13 11" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        )}
      </div>
    </div>
  );
}

const LAYERS = [1, 2, 3, 4, 5, 6, 7];

/** Medalla con volumen: entra girando y luego se le puede dar vueltas con el dedo. */
export function MedalSpin({ id, back }: { id: RouteId; back: string }) {
  const coin = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = coin.current!;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let angle = calm ? 0 : -900;
    let speed = 0;
    let held = false;
    let x = 0;
    let frame = 0;
    let before = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - before) / 1000);
      before = now;
      if (!held) {
        // Muelle hacia la cara más cercana, con un leve vaivén para que brille.
        const home = Math.round(angle / 180) * 180;
        const target = angle < -200 ? 0 : home + (calm ? 0 : Math.sin(now / 900) * 9);
        speed += ((target - angle) * 11 - speed * 4.2) * dt;
        angle += speed * dt;
      }
      el.style.transform = `rotateY(${angle.toFixed(2)}deg)`;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    const down = (e: PointerEvent) => {
      held = true;
      x = e.clientX;
      speed = 0;
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!held) return;
      const dx = e.clientX - x;
      x = e.clientX;
      angle += dx * 0.9;
      speed = dx * 40;
    };
    const up = () => (held = false);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => cancelAnimationFrame(frame);
  }, [id]);

  return (
    <div class="medalla grande" role="img" aria-label={`Medalla ${ROUTE_BY_ID[id].medal}`}>
      <Ribbon id={id} />
      <div class="moneda volumen" ref={coin} data-sin-arrastre>
        {LAYERS.map((z) => (
          <svg key={z} viewBox="0 0 200 200" aria-hidden="true" style={{ transform: `translateZ(${-z * 1.6}px)` }}>
            <path d={SHAPES[id]} fill={GOLD_DARK} stroke={INK} stroke-width="6" stroke-linejoin="round" />
          </svg>
        ))}
        <div class="cara">
          <Coin id={id} uid="giro" />
        </div>
        <div class="cara reverso">
          <svg viewBox="0 0 200 200" aria-hidden="true">
            <g transform="translate(200 0) scale(-1 1)">
              <path d={SHAPES[id]} fill={GOLD} stroke={INK} stroke-width="6" stroke-linejoin="round" />
              <path d={SHAPES[id]} fill="none" stroke={GOLD_DARK} stroke-width="5" stroke-linejoin="round" transform={inner} />
            </g>
            <text x="100" y="98" text-anchor="middle">Pomontaña</text>
            <text x="100" y="121" text-anchor="middle" class="fecha">{back}</text>
          </svg>
        </div>
      </div>
    </div>
  );
}
