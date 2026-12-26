/** Las medallas: insignias esmaltadas con el paisaje de cada ruta y una cinta con las marcas del sendero. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { RouteId } from '../../shared/routes.ts';
import { ROUTE_BY_ID } from '../../shared/routes.ts';
import { BLAZE_COLOR } from '../world/props.ts';

const BRASS = '#c09a55';
const BRASS_LIGHT = '#ead2a0';
const BRASS_DARK = '#8a6832';

/** Contornos dentro de un cuadro de 200 × 200. */
const SHAPES: Record<RouteId, string> = {
  fuente: 'M100 10C130 48 172 82 172 124A72 66 0 0 1 28 124C28 82 70 48 100 10Z',
  hayedo: 'M66 16H134Q140 16 144 20L180 56Q184 60 184 66V134Q184 140 180 144L144 180Q140 184 134 184H66Q60 184 56 180L20 144Q16 140 16 134V66Q16 60 20 56L56 20Q60 16 66 16Z',
  faro: 'M190 100A90 90 0 1 1 10 100A90 90 0 1 1 190 100Z',
  ibon: 'M94 12Q100 8.500 106 12L172 50Q178 53.500 178 60V140Q178 146.500 172 150L106 188Q100 191.500 94 188L28 150Q22 146.500 22 140V60Q22 53.500 28 50Z',
  barrancos: 'M93 14Q100 7 107 14L186 93Q193 100 186 107L107 186Q100 193 93 186L14 107Q7 100 14 93Z',
  cumbre: 'M100 8C128 24 154 28 182 26C188 92 172 154 100 192C28 154 12 92 18 26C46 28 72 24 100 8Z',
};

/** Paisajes en capas planas, con la misma luz de lado que el mundo. */
const SCENES: Record<RouteId, ComponentChildren> = {
  fuente: (
    <>
      <rect width="200" height="200" fill="#d6e4dc" />
      <path d="M0 96Q46 74 96 92T200 82V200H0Z" fill="#a8c1ae" />
      <path d="M0 118Q60 98 120 114T200 108V200H0Z" fill="#94aa66" />
      <path d="M44 128V96h6v32Z" fill="#5b4a3a" />
      <path d="M47 52c17 0 29 11 29 26s-12 26-29 26-29-11-29-26 12-26 29-26Z" fill="#5f7c48" />
      <path d="M47 52c17 0 29 11 29 26 0 8-4 15-10 20 2-20-8-38-28-45 3-1 6-1 9-1Z" fill="#7f9a55" />
      <path d="M0 146Q70 130 200 142V200H0Z" fill="#6f8c4a" />
      <path d="M86 146V94a27 27 0 0 1 54 0v52Z" fill="#d8d0be" />
      <path d="M86 146V94a27 27 0 0 1 27-27c-10 8-14 16-14 29v50Z" fill="#a9a18f" />
      <path d="M113 98v34" stroke="#f3faf8" stroke-width="4" stroke-linecap="round" />
      <path d="M70 132h86v22H70Z" fill="#b7ae9b" />
      <path d="M70 132h30v22H70Z" fill="#938b7b" />
      <path d="M76 132h74v5H76Z" fill="#6fa3ab" />
    </>
  ),
  hayedo: (
    <>
      <rect width="200" height="200" fill="#efcf97" />
      <circle cx="136" cy="66" r="26" fill="#f8e6bd" />
      <path d="M0 128Q60 108 200 124V200H0Z" fill="#d69a55" />
      <path d="M100 176C46 148 42 88 100 24C158 88 154 148 100 176Z" fill="#a5432c" />
      <path d="M100 176C154 148 158 88 100 24Z" fill="#c8643a" />
      <path d="M100 194V42M100 150L68 126M100 150L132 126M100 122L64 98M100 122L136 98M100 94L74 74M100 94L126 74" fill="none" stroke="#f0c98f" stroke-width="2.800" stroke-linecap="round" />
    </>
  ),
  faro: (
    <>
      <rect width="200" height="200" fill="#27495f" />
      <path d="M0 96Q100 78 200 96V140H0Z" fill="#3b6478" />
      <path d="M112 58L-20 22V92Z" fill="#f4dc9a" opacity=".5" />
      <path d="M112 58L220 30V86Z" fill="#f4dc9a" opacity=".85" />
      <path d="M0 128H200V200H0Z" fill="#2c8299" />
      <path d="M20 146h46M128 152h52M30 166h26M96 172h60" stroke="#86c8c4" stroke-width="3" stroke-linecap="round" />
      <path d="M60 200C64 162 82 144 112 142C146 144 168 164 178 200Z" fill="#7d8a55" />
      <path d="M112 142C146 144 168 164 178 200H128C130 176 124 156 112 142Z" fill="#a3a868" />
      <path d="M102 70h20l8 76H94Z" fill="#efe8d8" />
      <path d="M102 70h8l-3 76H94Z" fill="#b9bdb8" />
      <path d="M99.700 92h24.600l2.200 20h-29Z" fill="#b8432c" />
      <path d="M96.300 124h31.400l2.300 22H94Z" fill="#b8432c" />
      <path d="M103 50h18v20h-18Z" fill="#fbe9b4" />
      <path d="M98 68h28v4H98Z" fill="#3a4a52" />
      <path d="M100 51a12 13 0 0 1 24 0Z" fill="#9a3624" />
    </>
  ),
  ibon: (
    <>
      <rect width="200" height="200" fill="#dbe7e6" />
      <path d="M0 102L40 66L74 94L110 58L150 92L200 64V130H0Z" fill="#b3c6cd" />
      <path d="M4 122L70 38L112 104L136 70L196 122Z" fill="#6e8594" />
      <path d="M70 38L112 104L120 122H78L84 96L68 74Z" fill="#8fa3ad" />
      <path d="M136 70L196 122H146L148 100Z" fill="#8fa3ad" />
      <path d="M70 38L92 72L82 80L74 68L64 76L58 62L48 66Z" fill="#f5f6f2" />
      <path d="M136 70L154 86L144 92L136 84L126 90L124 87Z" fill="#f5f6f2" />
      <rect y="120" width="200" height="80" fill="#2f7f93" />
      <path d="M22 120L70 172L108 126L136 152L178 120Z" fill="#4f9cad" />
      <path d="M44 144h30M112 138h36M76 160h46" stroke="#bfe0e0" stroke-width="2.600" stroke-linecap="round" />
      <path d="M30 168l12-46 12 46ZM48 176l10-38 10 38ZM150 172l11-44 11 44Z" fill="#2c5046" />
      <path d="M0 164Q40 152 76 172T200 166V200H0Z" fill="#54734f" />
    </>
  ),
  barrancos: (
    <>
      <rect width="200" height="200" fill="#f3cf95" />
      <circle cx="104" cy="92" r="27" fill="#fbeac0" />
      <path d="M0 112H28L36 92H66L74 112H130L138 98H172L180 112H200V160H0Z" fill="#dca06d" />
      <path d="M0 140Q100 128 200 140V200H0Z" fill="#b8613f" />
      <path d="M34 150C32 92 56 52 100 52S168 92 166 150H138C140 112 126 82 100 82S60 112 62 150Z" fill="#c8693f" />
      <path d="M34 150C32 92 56 52 100 52C80 62 50 92 52 150Z" fill="#96432e" />
      <path d="M138 150C140 112 126 82 100 82C120 78 148 104 146 150Z" fill="#96432e" />
      <path d="M118 57Q132 62 143 74M150 84Q160 100 162 118" fill="none" stroke="#e39a63" stroke-width="4" stroke-linecap="round" />
      <path d="M0 158Q80 142 200 160V200H0Z" fill="#8d3f2c" />
    </>
  ),
  cumbre: (
    <>
      <rect width="200" height="200" fill="#2c4168" />
      <path d="M0 84Q100 64 200 84V200H0Z" fill="#6b739c" />
      <path d="M0 106Q100 90 200 106V200H0Z" fill="#e2a68f" />
      <path d="M0 140L44 100L78 130L128 96L200 144V200H0Z" fill="#8790ad" />
      <path d="M6 182L100 56L194 182Z" fill="#4d6284" />
      <path d="M100 56L194 182H112L120 140L104 110Z" fill="#8ba0b8" />
      <path d="M100 56L136 104L122 112L112 100L102 116L90 102L78 110L68 99Z" fill="#dfe6ec" />
      <path d="M100 56L136 104L122 112L112 100L104 110Z" fill="#ffffff" />
      <path d="M100 58V34" stroke="#efe8d8" stroke-width="2.600" stroke-linecap="round" />
      <path d="M101 34L121 40L101 46Z" fill="#c8472f" />
      <path d="M52 50v0M146 44v0M70 70v0M40 76v0M158 72v0M130 62v0" stroke="#ffffff" stroke-width="3.600" stroke-linecap="round" />
    </>
  ),
};

const inset = (k: number) => `translate(100 100) scale(${k}) translate(-100 -100)`;

/** Cara de la medalla, sin cinta. */
function Coin({ id, uid }: { id: RouteId; uid: string }) {
  const shape = SHAPES[id];
  const key = `${uid}-${id}`;
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <clipPath id={key}>
        <path d={shape} transform={inset(0.89)} />
      </clipPath>
      <linearGradient id={`${key}-canto`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color={BRASS_LIGHT} />
        <stop offset=".5" stop-color={BRASS} />
        <stop offset="1" stop-color={BRASS_DARK} />
      </linearGradient>
      <path d={shape} fill={`url(#${key}-canto)`} />
      <g clip-path={`url(#${key})`}>{SCENES[id]}</g>
      <path d={shape} fill="none" stroke={BRASS_DARK} stroke-opacity=".5" stroke-width="1.500" transform={inset(0.89)} />
    </svg>
  );
}

function Ribbon({ id, earned = true }: { id: RouteId; earned?: boolean }) {
  return (
    <svg class="cinta" viewBox="0 0 60 90" aria-hidden="true">
      <path d="M0 0H60V90H0Z" fill={earned ? BLAZE_COLOR[ROUTE_BY_ID[id].blaze] : '#c9d3ce'} />
      <path d="M20 0H40V90H20Z" fill={earned ? '#f7f5ee' : '#dbe3df'} />
    </svg>
  );
}

/** Medalla plana, para la colección. */
export function MedalArt({ id, earned }: { id: RouteId; earned: boolean }) {
  return (
    <div class="medalla">
      <Ribbon id={id} earned={earned} />
      <div class="moneda">
        {earned ? (
          <Coin id={id} uid="col" />
        ) : (
          <svg viewBox="0 0 200 200" aria-hidden="true">
            <path d={SHAPES[id]} fill="#c9d3ce" />
            <path d={SHAPES[id]} fill="#dbe3df" transform={inset(0.89)} />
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
          <svg key={z} viewBox="0 0 200 200" aria-hidden="true" style={{ transform: `translateZ(${-z * 1.1}px)` }}>
            <path d={SHAPES[id]} fill={BRASS_DARK} />
          </svg>
        ))}
        <div class="cara">
          <Coin id={id} uid="giro" />
        </div>
        <div class="cara reverso">
          <svg viewBox="0 0 200 200" aria-hidden="true">
            <g transform="translate(200 0) scale(-1 1)">
              <path d={SHAPES[id]} fill={BRASS} />
              <path d={SHAPES[id]} fill="#d3b276" transform={inset(0.89)} />
            </g>
            <text x="100" y="98" text-anchor="middle">Pomontaña</text>
            <text x="100" y="121" text-anchor="middle" class="fecha">{back}</text>
          </svg>
        </div>
      </div>
    </div>
  );
}
