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
        <path class="linea" d={line} vector-effect="non-scaling-stroke" />
        {walked !== undefined && (
          <>
            <clipPath id={id}>
              <rect x="0" y="-10" height="120" width="1000" style={{ transform: `scaleX(${walked})`, transition: 'transform 1s linear' }} />
            </clipPath>
            <path class="linea hecha" d={line} vector-effect="non-scaling-stroke" clip-path={`url(#${id})`} />
          </>
        )}
      </svg>
      {route.stops.map((stop, i) => {
        const t = (i + 1) / n;
        const state = walked !== undefined && walked >= t - 1e-6 ? (resting === i ? 'aqui' : '') : '';
        return (
          <span key={stop.name} class={`baliza ${i === n - 1 ? 'meta' : ''} ${state}`} style={{ left: `${t * 100}%`, bottom: `${height(t) * 100}%` }} title={stop.name} />
        );
      })}
      {walked !== undefined && <span class="caminante" style={{ left: `${walked * 100}%`, bottom: `${height(walked) * 100}%` }} />}
    </div>
  );
}
