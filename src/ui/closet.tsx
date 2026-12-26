/** El vestidor: arriba el senderista en acción, abajo el armario. */
import { useSignal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { CLOTHS, COATS, HAIRS, randomLook, SKINS } from '../../shared/look.ts';
import type { Choices, Look, Tints } from '../../shared/look.ts';
import { haptic } from '../app/device.ts';
import { flat, focus, posture, setInsets, useInset } from '../app/director.ts';
import { look } from '../app/look.ts';
import { wear } from '../app/session.ts';
import type { Pose } from '../world/hiker.ts';
import type { Focus } from '../world/studio.ts';
import { DiceIcon, UndoIcon } from './icons.tsx';

type Labels<K extends keyof Choices> = Record<Choices[K], readonly [label: string, quip: string]>;

/** Cada prenda, con su nombre y lo que hay que decir de ella. */
const WARDROBE: { [K in keyof Choices]: Labels<K> } = {
  build: {
    menuda: ['Compacta', 'Cabe en cualquier refugio.'],
    media: ['Normalita', 'La talla de todas las rebajas.'],
    grande: ['Con fundamento', 'El viento, que pida permiso.'],
  },
  hair: {
    corto: ['Corto', 'Lo peina el viento. Gratis.'],
    rizos: ['Rizos', 'Volumen de serie.'],
    melena: ['Melena', 'Para mover en la cumbre.'],
    coleta: ['Coleta', 'Va siempre un paso por detrás.'],
    mono: ['Moño', 'Nueve segundos. Ocho con prisa.'],
    trenzas: ['Trenzas', 'Dos, por simetría.'],
    cero: ['Sin pelo', 'Aerodinámica pura.'],
  },
  beard: {
    no: ['Sin barba', 'Cielo despejado.'],
    bigote: ['Bigote', 'Tiene opinión propia.'],
    corta: ['De puente', 'Viernes a martes. Se nota.'],
    larga: ['De ermitaño', 'Salió a por setas en 2019.'],
  },
  glasses: {
    no: ['Sin gafas', 'De lejos, bien. De cerca, ya veremos.'],
    redondas: ['Redondas', 'Para la letra pequeña del mapa.'],
    sol: ['De sol', 'Nadie sabrá que miras la hora.'],
  },
  hat: {
    gorro: ['Gorro', 'El pompón no se negocia.'],
    gorra: ['Gorra', 'Sombra portátil.'],
    sombrero: ['Sombrero', 'Gran expedición a la vuelta de la esquina.'],
    boina: ['Boina', 'Ya eres de aquí.'],
    cinta: ['Cinta', 'El sudor, por su carril.'],
    tomate: ['Tomate', 'Coherencia, ante todo.'],
    no: ['A pelo', 'El sol toma nota.'],
  },
  top: {
    cortavientos: ['Cortavientos', 'Corta el viento. Las reuniones, no.'],
    forro: ['Forro polar', 'Abriga y hace bolitas.'],
    cuadros: ['Camisa de cuadros', 'Leñador de oficina.'],
    chaleco: ['Chaleco', 'Los brazos, que espabilen.'],
    camiseta: ['Camiseta', 'Lleva un tomate. Es una indirecta.'],
  },
  legs: {
    largo: ['Largo', 'Ortigas, cero. Tú, uno.'],
    desmontable: ['Desmontable', 'Dos pantalones y una cremallera de dudas.'],
    corto: ['Corto', 'Enero incluido.'],
  },
  pack: {
    travesia: ['De travesía', 'Por si te quedas a vivir.'],
    dia: ['De día', 'Agua, chaqueta y optimismo.'],
    pan: ['Con pan', 'Lo primero es lo primero.'],
    no: ['Sin mochila', 'Que cargue otro.'],
  },
  sticks: {
    uno: ['Un bastón', 'El otro se quedó en el bar.'],
    dos: ['Dos bastones', 'Tracción total.'],
    vara: ['Un palo', 'Lo encontraste. Ya es de la familia.'],
    no: ['Sin bastón', 'Manos libres, como el coche.'],
  },
  dog: {
    ratonera: ['Ratonera', 'Se llama Trufa. No ha encontrado ninguna.'],
    salchicha: ['Salchicha', 'Largo recorrido, patas cortas.'],
    mastin: ['Mastín', 'Se cree ratonera.'],
    no: ['Sin perro', 'Más bocadillo para ti.'],
  },
};

const CLOTH_NAMES = ['Tomate', 'Mostaza', 'Crema', 'Musgo', 'Pino', 'Mar', 'Cielo', 'Noche', 'Ciruela', 'Rosa', 'Cuero', 'Carbón'];
const PALETTE: Record<keyof Tints, readonly [name: string, paint: string][]> = {
  skin: SKINS.map((paint, i) => [`Tono ${i + 1}`, paint]),
  hairColor: HAIRS.map((paint, i) => [['Negro', 'Castaño oscuro', 'Castaño', 'Miel', 'Rubio', 'Pelirrojo', 'Cano', 'Morado'][i]!, paint]),
  coat: COATS.map(([base, spots], i) => [['Blanco y canela', 'Negro y fuego', 'Canela y crema', 'Gris y blanco', 'Chocolate'][i]!, `linear-gradient(135deg, ${base} 52%, ${spots} 52%)`]),
  ...(Object.fromEntries((['hatColor', 'topColor', 'legsColor', 'bootsColor', 'packColor'] as const).map((k) => [k, CLOTHS.map((paint, i) => [CLOTH_NAMES[i]!, paint])])) as unknown as Record<'hatColor' | 'topColor' | 'legsColor' | 'bootsColor' | 'packColor', [string, string][]>),
};

interface Row {
  title: string;
  shape?: keyof Choices;
  tint?: keyof Tints;
  /** Cuándo no tiene sentido elegir color. */
  plain?: (look: Look) => boolean;
}

const SECTIONS: { id: string; title: string; focus: Focus; rows: Row[] }[] = [
  { id: 'cara', title: 'Cara', focus: 'cara', rows: [
    { title: 'Pelo', shape: 'hair', tint: 'hairColor', plain: (l) => l.hair === 'cero' && l.beard === 'no' },
    { title: 'Piel', tint: 'skin' },
    { title: 'Barba', shape: 'beard' },
    { title: 'Gafas', shape: 'glasses' },
  ] },
  { id: 'gorro', title: 'Gorro', focus: 'cara', rows: [{ title: 'En la cabeza', shape: 'hat', tint: 'hatColor', plain: (l) => l.hat === 'tomate' || l.hat === 'no' }] },
  { id: 'ropa', title: 'Ropa', focus: 'ropa', rows: [{ title: 'Arriba', shape: 'top', tint: 'topColor' }, { title: 'Talla', shape: 'build' }] },
  { id: 'piernas', title: 'Piernas', focus: 'piernas', rows: [{ title: 'Pantalón', shape: 'legs', tint: 'legsColor' }, { title: 'Botas', tint: 'bootsColor' }] },
  { id: 'equipo', title: 'Equipo', focus: 'equipo', rows: [{ title: 'Mochila', shape: 'pack', tint: 'packColor', plain: (l) => l.pack === 'no' }, { title: 'Bastones', shape: 'sticks' }] },
  { id: 'perro', title: 'Perro', focus: 'perro', rows: [{ title: 'Raza', shape: 'dog' }, { title: 'Pelaje', tint: 'coat', plain: (l) => l.dog === 'no' }] },
];

const POSES: [Pose, string][] = [['walk', 'Andar'], ['stand', 'Esperar'], ['sit', 'Descansar'], ['cheer', 'Celebrar']];

export function Closet() {
  const panel = useWardrobe();
  const head = useInset<HTMLElement>('top');
  const section = useSignal(SECTIONS[0]!);
  const quip = useSignal('Cámbiate sin prisa. Se guarda solo.');
  /** Lo que se llevaba antes de cada cambio, para poder volver. */
  const before = useSignal<Look[]>([]);
  const mine = look.value;

  useEffect(() => {
    focus.value = 'todo';
    posture.value = 'walk';
  }, []);

  const change = (part: Partial<Look>, say?: string) => {
    before.value = [...before.value.slice(-29), mine];
    haptic(6);
    wear(part);
    if (say) quip.value = say;
  };
  const open = (next: (typeof SECTIONS)[number]) => {
    if (next !== section.value) haptic(6);
    section.value = next;
    focus.value = next.focus;
  };

  return (
    <div class="probador">
      <header ref={head} class="cabecera">
        <div>
          <h1>¿De qué vas?</h1>
          <p aria-live="polite">{quip.value}</p>
        </div>
        <div class="probador-atajos">
          <button class="redondo" aria-label="Deshacer el último cambio" disabled={!before.value.length} onClick={() => {
            const last = before.value.at(-1)!;
            before.value = before.value.slice(0, -1);
            haptic(6);
            wear(last);
            quip.value = 'Aquí no ha pasado nada.';
          }}><UndoIcon /></button>
          <button class="redondo" aria-label="Vestir al azar" onClick={() => {
            focus.value = 'todo';
            change(randomLook(), 'Te vistes a oscuras. Y sale bien.');
          }}><DiceIcon /></button>
        </div>
      </header>

      <section ref={panel} class="banco armario" aria-label="Armario">
        {!flat.value && (
          <div class="posturas" role="group" aria-label="Verlo en acción">
            {POSES.map(([pose, title]) => (
              <button key={pose} aria-pressed={posture.value === pose} onClick={() => {
                haptic(6);
                posture.value = pose;
                focus.value = 'todo';
              }}>{title}</button>
            ))}
          </div>
        )}
        <div class="secciones" role="tablist" aria-label="Qué cambiar">
          {SECTIONS.map((s) => (
            <button key={s.id} role="tab" id={`seccion-${s.id}`} aria-controls="cajon" aria-selected={s === section.value} onClick={() => open(s)}>{s.title}</button>
          ))}
        </div>
        <div class="cajon" id="cajon" role="tabpanel" aria-labelledby={`seccion-${section.value.id}`} key={section.value.id}>
          {section.value.rows.map(({ title, shape, tint, plain }) => (
            <fieldset key={title}>
              <legend>{title}</legend>
              {shape && (
                <Strip chosen={mine[shape]}>
                  {(Object.entries(WARDROBE[shape]) as [string, readonly [string, string]][]).map(([id, [name, line]]) => (
                    <label key={id} class="prenda">
                      <input type="radio" name={shape} checked={mine[shape] === id} onChange={() => {
                        focus.value = section.value.focus;
                        change({ [shape]: id }, line);
                      }} />
                      <span>{name}</span>
                    </label>
                  ))}
                </Strip>
              )}
              {tint && !plain?.(mine) && (
                <Strip chosen={mine[tint]}>
                  {PALETTE[tint].map(([name, paint], i) => (
                    <label key={name} class="tinte" title={name}>
                      <input type="radio" name={tint} aria-label={`${title}: ${name}`} checked={mine[tint] === i} onChange={() => {
                        focus.value = section.value.focus;
                        change({ [tint]: i });
                      }} />
                      <i style={{ background: paint }} />
                    </label>
                  ))}
                </Strip>
              )}
            </fieldset>
          ))}
        </div>
      </section>
    </div>
  );
}

/** Con sitio a lo ancho el armario va a la derecha; si no, abajo. Es la misma condición que en la hoja de estilos. */
const beside = matchMedia('(min-width: 860px), (min-width: 600px) and (max-height: 560px)');

function useWardrobe() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => {
      const poses = el.querySelector<HTMLElement>('.posturas')?.offsetHeight ?? 0;
      const tabs = document.querySelector<HTMLElement>('.pestanas')?.offsetHeight ?? 0;
      setInsets(beside.matches ? { bottom: tabs + poses, right: el.offsetWidth } : { bottom: el.offsetHeight + poses, right: 0 });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    beside.addEventListener('change', measure);
    return () => {
      observer.disconnect();
      beside.removeEventListener('change', measure);
      setInsets({ right: 0 });
    };
  }, []);
  return ref;
}

/** Fila que se desliza de lado y deja a la vista lo elegido. */
function Strip({ chosen, children }: { chosen: string | number; children: preact.ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    const row = ref.current!;
    const item = row.querySelector<HTMLElement>('input:checked')?.parentElement;
    if (!item) return;
    const left = item.offsetLeft - (row.clientWidth - item.offsetWidth) / 2;
    row.scrollTo({ left, behavior: first.current ? 'instant' : 'smooth' });
    first.current = false;
  }, [chosen]);
  return <div ref={ref} class="tira">{children}</div>;
}
