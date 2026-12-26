/** El perfil de elevación de la ruta: el dato que mira cualquier senderista antes de salir. */
import { useMemo } from 'preact/hooks';
import type { Route } from '../../shared/routes.ts';
import { elevationAt } from '../../shared/timeline.ts';

const POINTS = 96;

export function shape(route: Route) {
  const lo = Math.min(...route.profile);
  const hi = Math.max(...route.profile);
  // Las rutas suaves se dibujan suaves: la altura del dibujo depende del desnivel real.
  const relief = Math.min(1, 0.42 + (hi - lo) / 900);
  const height = (t: number) => 0.12 + ((elevationAt(route, t) - lo) / (hi - lo || 1)) * 0.8 * relief;
  const points = Array.from({ length: POINTS + 1 }, (_, i) => {
    const t = i / POINTS;
    return [t * 1000, 100 - height(t) * 100] as const;
  });
  const line = points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(2)}`).join('');
  return { height, line, area: `${line}V100H0Z` };
}

interface Props {
  route: Route;
  /** Parte del camino ya andada, de 0 a 1. Sin valor solo se enseña la ruta. */
  walked?: number;
  /** Parada en la que se está descansando. */
  resting?: number | null;
}

export function Profile({ route, walked, resting = null }: Props) {
  const { height, line, area } = useMemo(() => shape(route), [route]);
  const n = route.stops.length;
  const id = `andado-${route.id}`;
  return (
    <div class={`perfil ${walked === undefined ? 'previo' : 'vivo'}`} data-marca={route.blaze}>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        <path class="ladera" d={area} />
        {walked !== undefined && (
          <>
            <clipPath id={id}>
              <rect x="0" y="0" height="100" width="1000" style={{ transform: `scaleX(${walked})`, transition: 'transform 1s linear' }} />
            </clipPath>
            <path class="andado" d={area} clip-path={`url(#${id})`} />
          </>
        )}
        <path class="linea" d={line} vector-effect="non-scaling-stroke" />
      </svg>
      {route.stops.map((stop, i) => {
        const t = (i + 1) / n;
        const state = walked !== undefined && walked >= t - 1e-6 ? (resting === i ? 'aqui' : 'pasada') : '';
        return (
          <span key={stop.name} class={`banderin ${i === n - 1 ? 'meta' : ''} ${state}`} style={{ left: `${t * 100}%`, bottom: `${height(t) * 100}%` }} title={stop.name} />
        );
      })}
      {walked !== undefined && (
        <span class="caminante" style={{ left: `${walked * 100}%`, bottom: `${height(walked) * 100}%` }}>
          <svg viewBox="0 0 40 44" aria-hidden="true">
            <circle cx="20" cy="26" r="14" fill="#ffc9a0" stroke="#22304f" stroke-width="3" />
            <path d="M5 22a15 15 0 0 1 30 0Z" fill="#ffc629" stroke="#22304f" stroke-width="3" stroke-linejoin="round" />
            <rect x="3" y="19" width="34" height="7" rx="3.500" fill="#fff" stroke="#22304f" stroke-width="3" />
            <circle cx="20" cy="6" r="4" fill="#fff" stroke="#22304f" stroke-width="3" />
            <path d="M15 31v2M25 31v2" stroke="#22304f" stroke-width="3.500" stroke-linecap="round" />
          </svg>
        </span>
      )}
    </div>
  );
}
