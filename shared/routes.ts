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
  /** Nombre del lugar, para rótulos: «Refugio Fiscal». */
  name: string;
  /** Con artículo si lo lleva, para frases: «el Refugio Fiscal», «Cala Bocata». */
  the: string;
  /** Minutos de descanso. La última parada es la llegada y no descansa. */
  rest: number;
  /** Qué hacer lejos de la pantalla mientras dura el descanso. */
  tip: string;
}

export interface Route {
  id: RouteId;
  name: string;
  /** Una frase que cuenta qué se ve por el camino. */
  blurb: string;
  blaze: Blaze;
  /** Minutos de concentración de cada tramo. */
  walk: number;
  stops: Stop[];
  /** Perfil de elevación en metros, repartido por igual a lo largo del camino. */
  profile: number[];
  medal: string;
}

export const ROUTES: readonly Route[] = [
  {
    id: 'fuente',
    name: 'De Buena Fuente',
    blurb: 'Prados, ovejas y agua fresca. Está contrastado.',
    blaze: 'verde',
    walk: 25,
    stops: [
      {
        kind: 'fuente',
        name: 'Fuente Fiable',
        the: 'la Fuente Fiable',
        rest: 0,
        tip: '',
      },
    ],
    profile: [620, 628, 646, 640, 662, 684, 690],
    medal: 'Gota a Gota',
  },
  {
    id: 'hayedo',
    name: 'Haya Paz',
    blurb: 'Hayas, setas y silencio. Que dure.',
    blaze: 'verde',
    walk: 25,
    stops: [
      {
        kind: 'claro',
        name: 'Claro que Sí',
        the: 'el Claro que Sí',
        rest: 5,
        tip: 'Mira lejos. La pantalla no cuenta como horizonte.',
      },
      {
        kind: 'cabana',
        name: 'Cabaña Sin Wifi',
        the: 'la Cabaña Sin Wifi',
        rest: 0,
        tip: '',
      },
    ],
    profile: [810, 838, 826, 866, 902, 888, 930, 948],
    medal: 'Hoja de Ruta',
  },
  {
    id: 'faro',
    name: 'La Mar de Bien',
    blurb: 'Acantilados y gaviotas. El bocadillo, con disimulo.',
    blaze: 'amarilla',
    walk: 25,
    stops: [
      {
        kind: 'mirador',
        name: 'Mirador de Reojo',
        the: 'el Mirador de Reojo',
        rest: 5,
        tip: 'Baja los hombros. No son pendientes.',
      },
      {
        kind: 'cala',
        name: 'Cala Bocata',
        the: 'Cala Bocata',
        rest: 5,
        tip: 'Come algo. El teclado ya ha comido bastante.',
      },
      {
        kind: 'faro',
        name: 'Faro Farolero',
        the: 'el Faro Farolero',
        rest: 0,
        tip: '',
      },
    ],
    profile: [18, 34, 46, 30, 22, 14, 26, 48, 40, 52],
    medal: 'Muchas Luces',
  },
  {
    id: 'ibon',
    name: 'Ibón Voyage',
    blurb: 'Pinos, granito y un lago que no necesita filtro.',
    blaze: 'amarilla',
    walk: 25,
    stops: [
      {
        kind: 'cabana',
        name: 'Por la Borda',
        the: 'la Borda',
        rest: 5,
        tip: 'Llena la botella. Vaciarla también cuenta.',
      },
      {
        kind: 'hoguera',
        name: 'Prado Marmota',
        the: 'el Prado Marmota',
        rest: 5,
        tip: 'Manos al techo. Ahora a los pies. Hasta donde lleguen.',
      },
      {
        kind: 'refugio',
        name: 'Refugio Peor es Nada',
        the: 'el Refugio Peor es Nada',
        rest: 5,
        tip: 'Date una vuelta por casa. Sin móvil, que pesa.',
      },
      {
        kind: 'lago',
        name: 'El Ibón',
        the: 'el Ibón',
        rest: 0,
        tip: '',
      },
    ],
    profile: [1340, 1420, 1480, 1590, 1620, 1700, 1810, 1920, 1980, 1960, 2085, 2110],
    medal: 'Buenos Reflejos',
  },
  {
    id: 'barrancos',
    name: 'Tierra Trágame',
    blurb: 'Tierra roja, pitas y sol. La crema, doble.',
    blaze: 'roja',
    walk: 25,
    stops: [
      {
        kind: 'pozo',
        name: 'Pozo Sin Fondos',
        the: 'el Pozo Sin Fondos',
        rest: 5,
        tip: 'Un vaso de agua entero. El café no computa.',
      },
      {
        kind: 'mirador',
        name: 'Balcón Sin Vecinos',
        the: 'el Balcón Sin Vecinos',
        rest: 5,
        tip: 'Cierra los ojos y respira veinte veces. Roncar descuenta.',
      },
      {
        kind: 'hoguera',
        name: 'Vado Permanente',
        the: 'el Vado Permanente',
        rest: 5,
        tip: 'Sacude brazos y piernas. Nadie mira.',
      },
      {
        kind: 'cortijo',
        name: 'Cortijo Largo',
        the: 'el Cortijo Largo',
        rest: 15,
        tip: 'Quince minutos. Come, sal, existe.',
      },
      {
        kind: 'hoguera',
        name: 'Loma o Déjala',
        the: 'la Loma o Déjala',
        rest: 5,
        tip: 'Estira muñecas y dedos. Hoy han andado más que tú.',
      },
      {
        kind: 'arco',
        name: 'Arco del Triunfito',
        the: 'el Arco del Triunfito',
        rest: 0,
        tip: '',
      },
    ],
    profile: [410, 380, 352, 398, 470, 440, 390, 372, 430, 520, 560, 530, 600, 655],
    medal: 'Con Solera',
  },
  {
    id: 'cumbre',
    name: 'Las Cuatro y Pico',
    blurb: 'Sales de noche y llegas a la hora del vermú.',
    blaze: 'roja',
    walk: 25,
    stops: [
      {
        kind: 'cabana',
        name: 'Majada Madrugada',
        the: 'la Majada Madrugada',
        rest: 5,
        tip: 'Agua y ventana abierta. El frío no cobra.',
      },
      {
        kind: 'claro',
        name: 'Claro de Luna',
        the: 'el Claro de Luna',
        rest: 5,
        tip: 'Mira algo a más de seis metros, veinte segundos. Saluda.',
      },
      {
        kind: 'mirador',
        name: 'Collado y Contento',
        the: 'el Collado y Contento',
        rest: 5,
        tip: 'Hombros hacia atrás, diez veces. Como si llevaras mochila.',
      },
      {
        kind: 'refugio',
        name: 'Refugio Fiscal',
        the: 'el Refugio Fiscal',
        rest: 20,
        tip: 'Veinte minutos libres de impuestos. Come caliente.',
      },
      {
        kind: 'lago',
        name: 'Lago On the Rocks',
        the: 'el Lago On the Rocks',
        rest: 5,
        tip: 'Sube y baja unas escaleras. O míralas con respeto.',
      },
      {
        kind: 'hoguera',
        name: 'Vivac y Coleando',
        the: 'el Vivac y Coleando',
        rest: 5,
        tip: 'Estira los gemelos. Los dos, que se enfadan.',
      },
      {
        kind: 'mirador',
        name: 'Casi Casi',
        the: 'Casi Casi',
        rest: 5,
        tip: 'Respira hondo cinco veces. Queda un tomate.',
      },
      {
        kind: 'cumbre',
        name: 'Y Pico',
        the: 'el Pico',
        rest: 0,
        tip: '',
      },
    ],
    profile: [
      1480, 1560, 1690, 1740, 1860, 1990, 1960, 2120, 2280, 2320, 2300, 2450, 2590, 2560, 2740, 2900,
      3040,
    ],
    medal: 'Cumbre Laude',
  },
];

export const ROUTE_BY_ID = Object.fromEntries(ROUTES.map((r) => [r.id, r])) as Record<RouteId, Route>;

export function isRouteId(value: unknown): value is RouteId {
  return typeof value === 'string' && Object.hasOwn(ROUTE_BY_ID, value);
}
