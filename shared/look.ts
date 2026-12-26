/** El aspecto del senderista y de su perro. Lo comparten el editor, el mundo 3D y el servidor. */

export const SKINS = ['#f2cfb3', '#e0ad88', '#c98f69', '#a66f4c', '#7f5038', '#5a392b'] as const;
export const HAIRS = ['#2c2523', '#5a3d2e', '#8d5b38', '#c98f4e', '#e3c98d', '#b4532f', '#a9a7a2', '#7d5a8c'] as const;
/** Tintes de tela, en el orden en que se enseñan. */
export const CLOTHS = ['#c04a32', '#d99b3a', '#e8dcc0', '#7f8f55', '#466656', '#2f7183', '#8fb3bf', '#2f4050', '#74445e', '#d38c86', '#8a6a4f', '#3b3d40'] as const;
/** Pelaje de base y manchas. */
export const COATS = [['#f1e9da', '#7d4f38'], ['#34302f', '#b0713f'], ['#c48b56', '#e8cfa6'], ['#a3a19c', '#e9e4da'], ['#6a4636', '#8d6149']] as const;

export const CHOICES = {
  build: ['media', 'menuda', 'grande'],
  hair: ['corto', 'rizos', 'melena', 'coleta', 'mono', 'trenzas', 'cero'],
  beard: ['no', 'bigote', 'corta', 'larga'],
  glasses: ['no', 'redondas', 'sol'],
  hat: ['gorro', 'gorra', 'sombrero', 'boina', 'cinta', 'tomate', 'no'],
  top: ['cortavientos', 'forro', 'cuadros', 'chaleco', 'camiseta'],
  legs: ['largo', 'desmontable', 'corto'],
  pack: ['travesia', 'dia', 'pan', 'no'],
  sticks: ['uno', 'dos', 'vara', 'no'],
  dog: ['ratonera', 'salchicha', 'mastin', 'no'],
} as const;

export const TINTS = {
  skin: SKINS,
  hairColor: HAIRS,
  hatColor: CLOTHS,
  topColor: CLOTHS,
  legsColor: CLOTHS,
  bootsColor: CLOTHS,
  packColor: CLOTHS,
  coat: COATS,
} as const;

export type Choices = { [K in keyof typeof CHOICES]: (typeof CHOICES)[K][number] };
/** Los colores se guardan como posición en su paleta. */
export type Tints = Record<keyof typeof TINTS, number>;
export type Look = Choices & Tints;

export const DEFAULT_LOOK: Look = {
  build: 'media', skin: 1,
  hair: 'corto', hairColor: 1, beard: 'no', glasses: 'no',
  hat: 'gorro', hatColor: 1,
  top: 'cortavientos', topColor: 0,
  legs: 'largo', legsColor: 7, bootsColor: 10,
  pack: 'travesia', packColor: 4, sticks: 'uno',
  dog: 'ratonera', coat: 0,
};

/** Da por bueno lo que se reconoce y completa el resto: así un aspecto viejo sigue valiendo. */
export function toLook(value: unknown): Look {
  const from = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const look: Record<string, unknown> = { ...DEFAULT_LOOK };
  for (const [key, options] of Object.entries(CHOICES)) {
    if ((options as readonly unknown[]).includes(from[key])) look[key] = from[key];
  }
  for (const [key, colors] of Object.entries(TINTS)) {
    const i = from[key];
    if (Number.isInteger(i) && (i as number) >= 0 && (i as number) < colors.length) look[key] = i;
  }
  return look as unknown as Look;
}

export const isLook = (value: unknown): value is Look =>
  !!value && typeof value === 'object' && Object.keys(DEFAULT_LOOK).every((key) => Object.hasOwn(value, key)) &&
  JSON.stringify(toLook(value)) === JSON.stringify(Object.fromEntries(Object.keys(DEFAULT_LOOK).map((k) => [k, (value as Record<string, unknown>)[k]])));

const any = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const other = (count: number, not: number): number => (not + 1 + Math.floor(Math.random() * (count - 1))) % count;

/** Un aspecto al azar en el que la ropa no se confunde entre sí. */
export function randomLook(): Look {
  const topColor = Math.floor(Math.random() * CLOTHS.length);
  const legsColor = other(CLOTHS.length, topColor);
  const choices = Object.fromEntries(Object.entries(CHOICES).map(([key, options]) => [key, any(options as readonly string[])]));
  return {
    ...(choices as unknown as Choices),
    // La barba y las gafas, de vez en cuando.
    beard: Math.random() < 0.6 ? 'no' : any(CHOICES.beard),
    glasses: Math.random() < 0.6 ? 'no' : any(CHOICES.glasses),
    dog: any(['ratonera', 'salchicha', 'mastin'] as const),
    skin: Math.floor(Math.random() * SKINS.length),
    hairColor: Math.floor(Math.random() * HAIRS.length),
    hatColor: other(CLOTHS.length, topColor),
    topColor,
    legsColor,
    bootsColor: any([10, 11, 1, 7]),
    packColor: other(CLOTHS.length, topColor),
    coat: Math.floor(Math.random() * COATS.length),
  };
}
