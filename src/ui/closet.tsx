/** Editor de personaje: a un lado el senderista en acción, al otro las opciones. */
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

type Labels<K extends keyof Choices> = Record<Choices[K], readonly [label: string, remark?: string]>;

/** El nombre de cada opción. Unas pocas llevan comentario: si lo llevaran todas, cansaría. */
const WARDROBE: { [K in keyof Choices]: Labels<K> } = {
  build: { menuda: ['Pequeña'], media: ['Mediana'], grande: ['Grande'] },
  hair: { corto: ['Corto'], rizos: ['Rizado'], melena: ['Melena'], coleta: ['Coleta'], mono: ['Moño'], trenzas: ['Trenzas'], cero: ['Sin pelo'] },
  beard: { no: ['Sin barba'], bigote: ['Bigote'], corta: ['Corta'], larga: ['Larga', 'Lo que crece en una ruta de cuatro horas.'] },
  glasses: { no: ['Sin gafas'], redondas: ['Redondas'], sol: ['De sol', 'También tapan las ojeras.'] },
  hat: {
    gorro: ['De lana'],
    gorra: ['Gorra'],
    sombrero: ['Sombrero'],
    boina: ['Boina'],
    cinta: ['Cinta'],
    tomate: ['Tomate', 'Pomodoro significa tomate en italiano.'],
    no: ['Sin gorro'],
  },
  top: {
    cortavientos: ['Cortavientos'],
    forro: ['Forro polar', 'También sirve para el aire acondicionado de la oficina.'],
    cuadros: ['Camisa de cuadros'],
    chaleco: ['Chaleco'],
    camiseta: ['Camiseta'],
  },
  legs: { largo: ['Largo'], desmontable: ['Desmontable'], corto: ['Corto'] },
  pack: {
    travesia: ['Grande', 'Cabe todo. El portátil, mejor en casa.'],
    dia: ['Pequeña'],
    pan: ['Con pan', 'El pan no llega entero a la primera parada.'],
    no: ['Sin mochila'],
  },
  sticks: { uno: ['Un bastón'], dos: ['Dos bastones'], vara: ['Un palo'], no: ['Sin bastones'] },
  dog: {
    ratonera: ['Terrier', 'Se llama Trufa.'],
    salchicha: ['Salchicha', 'Se llama Fideo.'],
    mastin: ['Mastín', 'Se llama Pulga.'],
    no: ['Sin perro'],
  },
};

const CLOTH_NAMES = ['Rojo', 'Mostaza', 'Crema', 'Verde claro', 'Verde oscuro', 'Azul', 'Azul claro', 'Azul marino', 'Morado', 'Rosa', 'Marrón', 'Gris oscuro'];
const PALETTE: Record<keyof Tints, readonly [name: string, paint: string][]> = {
  skin: SKINS.map((paint, i) => [`Tono ${i + 1}`, paint]),
  hairColor: HAIRS.map((paint, i) => [['Negro', 'Castaño oscuro', 'Castaño', 'Castaño claro', 'Rubio', 'Pelirrojo', 'Gris', 'Morado'][i]!, paint]),
  coat: COATS.map(([base, spots], i) => [['Blanco y marrón', 'Negro y marrón', 'Canela y crema', 'Gris y blanco', 'Marrón'][i]!, `linear-gradient(135deg, ${base} 52%, ${spots} 52%)`]),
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
  { id: 'gorro', title: 'Gorro', focus: 'cara', rows: [{ title: 'Modelo', shape: 'hat', tint: 'hatColor', plain: (l) => l.hat === 'tomate' || l.hat === 'no' }] },
  { id: 'ropa', title: 'Ropa', focus: 'ropa', rows: [{ title: 'Prenda', shape: 'top', tint: 'topColor' }, { title: 'Talla', shape: 'build' }] },
  { id: 'piernas', title: 'Piernas', focus: 'piernas', rows: [{ title: 'Pantalón', shape: 'legs', tint: 'legsColor' }, { title: 'Botas', tint: 'bootsColor' }] },
  { id: 'equipo', title: 'Equipo', focus: 'equipo', rows: [{ title: 'Mochila', shape: 'pack', tint: 'packColor', plain: (l) => l.pack === 'no' }, { title: 'Bastones', shape: 'sticks' }] },
  { id: 'perro', title: 'Perro', focus: 'perro', rows: [{ title: 'Raza', shape: 'dog' }, { title: 'Pelaje', tint: 'coat', plain: (l) => l.dog === 'no' }] },
];

const SAVED = 'Los cambios se guardan solos.';

const POSES: [Pose, string][] = [['walk', 'Caminar'], ['stand', 'Esperar'], ['sit', 'Descansar'], ['cheer', 'Celebrar']];

export function Closet() {
  const panel = useWardrobe();
  const head = useInset<HTMLElement>('top');
  const section = useSignal(SECTIONS[0]!);
  const note = useSignal(SAVED);
  /** Lo que se llevaba antes de cada cambio, para poder volver. */
  const before = useSignal<Look[]>([]);
  const mine = look.value;

  useEffect(() => {
    focus.value = 'todo';
    posture.value = 'walk';
  }, []);

  const change = (part: Partial<Look>, remark = SAVED) => {
    before.value = [...before.value.slice(-29), mine];
    haptic(6);
    wear(part);
    note.value = remark;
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
          <h1>Tu personaje</h1>
          <p aria-live="polite">{note.value}</p>
        </div>
        <div class="probador-atajos">
          <button class="redondo" aria-label="Deshacer el último cambio" disabled={!before.value.length} onClick={() => {
            const last = before.value.at(-1)!;
            before.value = before.value.slice(0, -1);
            haptic(6);
            wear(last);
            note.value = 'Cambio deshecho.';
          }}><UndoIcon /></button>
          <button class="redondo" aria-label="Cambiar todo al azar" onClick={() => {
            focus.value = 'todo';
            change(randomLook(), 'Combinación al azar.');
          }}><DiceIcon /></button>
        </div>
      </header>

      <section ref={panel} class="banco armario" aria-label="Opciones">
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
                  {(Object.entries(WARDROBE[shape]) as [string, readonly [string, string?]][]).map(([id, [name, remark]]) => (
                    <label key={id} class="prenda">
                      <input type="radio" name={shape} checked={mine[shape] === id} onChange={() => {
                        focus.value = section.value.focus;
                        change({ [shape]: id }, remark);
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
                      <input type="radio" name={tint} aria-label={shape ? `Color ${name.toLowerCase()}` : name} checked={mine[tint] === i} onChange={() => {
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
