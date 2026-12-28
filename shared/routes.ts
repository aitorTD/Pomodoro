/**
 * Catálogo de rutas. Lo usan el cliente (mundo 3D e interfaz) y el servidor
 * (para comprobar que una ruta completada ha durado lo que tenía que durar).
 */

export type RouteId = 'fuente' | 'hayedo' | 'faro' | 'ibon' | 'barrancos' | 'cumbre';

/**
 * Marcas de pintura de los senderos señalizados: verde para los locales,
 * amarilla para los de pequeño recorrido y roja para los de gran recorrido.
 */
export type Blaze = 'verde' | 'amarilla' | 'roja';

export type StopKind =
  | 'fuente'
  | 'claro'
  | 'cabana'
  | 'mirador'
  | 'cala'
  | 'faro'
  | 'hoguera'
  | 'refugio'
  | 'lago'
  | 'pozo'
  | 'cortijo'
  | 'arco'
  | 'cumbre';

export interface Stop {
  kind: StopKind;
  /** Nombre del lugar, para rótulos: «Mirador». No se repite dentro de una ruta. */
  name: string;
  /** Con artículo, para frases: «Hacia el mirador». */
  the: string;
  /** Minutos de descanso. La última parada es la llegada y no descansa. */
  rest: number;
  /** Qué hacer lejos de la pantalla mientras dura el descanso. */
  tip: string;
}

export interface Route {
  id: RouteId;
  name: string;
  /** Para qué trabajo viene bien una ruta de esta duración. */
  blurb: string;
  blaze: Blaze;
  /** Minutos de concentración de cada tramo. */
  walk: number;
  stops: Stop[];
  /** Perfil de elevación en metros, repartido por igual a lo largo del camino. */
  profile: number[];
  /** «Medalla del faro» */
  medal: string;
}

export const ROUTES: readonly Route[] = [
  {
    id: 'fuente',
    name: 'La fuente',
    blurb: 'Para esa tarea que llevas toda la semana aplazando.',
    blaze: 'verde',
    walk: 25,
    stops: [
      {
        kind: 'fuente',
        name: 'Fuente',
        the: 'la fuente',
        rest: 0,
        tip: '',
      },
    ],
    profile: [620, 628, 646, 640, 662, 684, 690],
    medal: 'Medalla de la fuente',
  },
  {
    id: 'hayedo',
    name: 'El bosque',
    blurb: 'Para leer un documento entero, no solo el resumen.',
    blaze: 'verde',
    walk: 25,
    stops: [
      {
        kind: 'claro',
        name: 'Claro del bosque',
        the: 'el claro del bosque',
        rest: 5,
        tip: 'Mira por la ventana, lo más lejos que puedas.',
      },
      {
        kind: 'cabana',
        name: 'Cabaña',
        the: 'la cabaña',
        rest: 0,
        tip: '',
      },
    ],
    profile: [810, 838, 826, 866, 902, 888, 930, 948],
    medal: 'Medalla del bosque',
  },
  {
    id: 'faro',
    name: 'El faro',
    blurb: 'Para escribir la primera versión. Mañana la corriges.',
    blaze: 'amarilla',
    walk: 25,
    stops: [
      {
        kind: 'mirador',
        name: 'Mirador',
        the: 'el mirador',
        rest: 5,
        tip: 'Baja los hombros y suelta la mandíbula.',
      },
      {
        kind: 'cala',
        name: 'Cala',
        the: 'la cala',
        rest: 5,
        tip: 'Come algo, lejos del teclado.',
      },
      {
        kind: 'faro',
        name: 'Faro',
        the: 'el faro',
        rest: 0,
        tip: '',
      },
    ],
    profile: [18, 34, 46, 30, 22, 14, 26, 48, 40, 52],
    medal: 'Medalla del faro',
  },
  {
    id: 'ibon',
    name: 'El lago',
    blurb: 'Para casi dos horas sin reuniones, si las encuentras.',
    blaze: 'amarilla',
    walk: 25,
    stops: [
      {
        kind: 'cabana',
        name: 'Cabaña',
        the: 'la cabaña',
        rest: 5,
        tip: 'Bebe agua y rellena la botella.',
      },
      {
        kind: 'hoguera',
        name: 'Hoguera',
        the: 'la hoguera',
        rest: 5,
        tip: 'Estira los brazos hacia el techo y luego hacia los pies.',
      },
      {
        kind: 'refugio',
        name: 'Refugio',
        the: 'el refugio',
        rest: 5,
        tip: 'Date una vuelta. El móvil se queda en la mesa.',
      },
      {
        kind: 'lago',
        name: 'Lago',
        the: 'el lago',
        rest: 0,
        tip: '',
      },
    ],
    profile: [1340, 1420, 1480, 1590, 1620, 1700, 1810, 1920, 1980, 1960, 2085, 2110],
    medal: 'Medalla del lago',
  },
  {
    id: 'barrancos',
    name: 'El cañón',
    blurb: 'Para una mañana de estudio. Incluye un descanso de 15\u00a0min.',
    blaze: 'roja',
    walk: 25,
    stops: [
      {
        kind: 'pozo',
        name: 'Pozo',
        the: 'el pozo',
        rest: 5,
        tip: 'Bebe un vaso de agua. El café no cuenta.',
      },
      {
        kind: 'mirador',
        name: 'Mirador',
        the: 'el mirador',
        rest: 5,
        tip: 'Cierra los ojos y respira despacio veinte veces.',
      },
      {
        kind: 'hoguera',
        name: 'Hoguera',
        the: 'la hoguera',
        rest: 5,
        tip: 'Levántate y sacude los brazos y las piernas.',
      },
      {
        kind: 'cortijo',
        name: 'Cortijo',
        the: 'el cortijo',
        rest: 15,
        tip: 'Tienes quince minutos: come algo y sal a la calle.',
      },
      {
        kind: 'hoguera',
        name: 'Campamento',
        the: 'el campamento',
        rest: 5,
        tip: 'Estira las muñecas y los dedos.',
      },
      {
        kind: 'arco',
        name: 'Arco de piedra',
        the: 'el arco de piedra',
        rest: 0,
        tip: '',
      },
    ],
    profile: [410, 380, 352, 398, 470, 440, 390, 372, 430, 520, 560, 530, 600, 655],
    medal: 'Medalla del cañón',
  },
  {
    id: 'cumbre',
    name: 'La cumbre',
    blurb: 'Para el día antes de la entrega. Incluye un descanso de 20\u00a0min.',
    blaze: 'roja',
    walk: 25,
    stops: [
      {
        kind: 'cabana',
        name: 'Cabaña',
        the: 'la cabaña',
        rest: 5,
        tip: 'Abre la ventana y bebe agua.',
      },
      {
        kind: 'claro',
        name: 'Claro del bosque',
        the: 'el claro del bosque',
        rest: 5,
        tip: 'Mira durante veinte segundos algo que esté lejos.',
      },
      {
        kind: 'mirador',
        name: 'Mirador',
        the: 'el mirador',
        rest: 5,
        tip: 'Lleva los hombros hacia atrás diez veces.',
      },
      {
        kind: 'refugio',
        name: 'Refugio',
        the: 'el refugio',
        rest: 20,
        tip: 'Come algo caliente en una mesa sin pantalla.',
      },
      {
        kind: 'lago',
        name: 'Lago',
        the: 'el lago',
        rest: 5,
        tip: 'Sube y baja unas escaleras. Con una vez vale.',
      },
      {
        kind: 'hoguera',
        name: 'Campamento',
        the: 'el campamento',
        rest: 5,
        tip: 'Estira los gemelos, treinta segundos cada pierna.',
      },
      {
        kind: 'mirador',
        name: 'Último mirador',
        the: 'el último mirador',
        rest: 5,
        tip: 'Respira hondo cinco veces. Queda un tramo.',
      },
      {
        kind: 'cumbre',
        name: 'Cumbre',
        the: 'la cumbre',
        rest: 0,
        tip: '',
      },
    ],
    profile: [
      1480, 1560, 1690, 1740, 1860, 1990, 1960, 2120, 2280, 2320, 2300, 2450, 2590, 2560, 2740, 2900,
      3040,
    ],
    medal: 'Medalla de la cumbre',
  },
];

export const ROUTE_BY_ID = Object.fromEntries(ROUTES.map((r) => [r.id, r])) as Record<RouteId, Route>;

export function isRouteId(value: unknown): value is RouteId {
  return typeof value === 'string' && Object.hasOwn(ROUTE_BY_ID, value);
}
