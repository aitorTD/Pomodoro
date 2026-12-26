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
  /** Nombre del lugar, para rótulos: «Refugio de la Peña». */
  name: string;
  /** Con artículo y contracción, para frases: «el Refugio de la Peña». */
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
    name: 'Paseo de la Fuente',
    blurb: 'Praderas, ovejas y agua fresca al final.',
    blaze: 'verde',
    walk: 25,
    stops: [
      {
        kind: 'fuente',
        name: 'Fuente del Cuco',
        the: 'la Fuente del Cuco',
        rest: 0,
        tip: '',
      },
    ],
    profile: [620, 628, 646, 640, 662, 684, 690],
    medal: 'Gota de la Fuente',
  },
  {
    id: 'hayedo',
    name: 'Hayedo del Zorro',
    blurb: 'Un bosque en pleno otoño con parada entre setas.',
    blaze: 'verde',
    walk: 25,
    stops: [
      {
        kind: 'claro',
        name: 'Claro de las Setas',
        the: 'el Claro de las Setas',
        rest: 5,
        tip: 'Levántate y mira por la ventana. Busca lo más lejano que alcances a ver.',
      },
      {
        kind: 'cabana',
        name: 'Cabaña del Guarda',
        the: 'la Cabaña del Guarda',
        rest: 0,
        tip: '',
      },
    ],
    profile: [810, 838, 826, 866, 902, 888, 930, 948],
    medal: 'Hoja del Hayedo',
  },
  {
    id: 'faro',
    name: 'Senda del Faro',
    blurb: 'Acantilados y gaviotas, con el mar siempre al lado.',
    blaze: 'amarilla',
    walk: 25,
    stops: [
      {
        kind: 'mirador',
        name: 'Mirador de las Gaviotas',
        the: 'el Mirador de las Gaviotas',
        rest: 5,
        tip: 'Suelta los hombros y gira el cuello despacio, tres veces a cada lado.',
      },
      {
        kind: 'cala',
        name: 'Merendero de Cala Honda',
        the: 'el Merendero de Cala Honda',
        rest: 5,
        tip: 'Come algo ligero lejos del teclado. La fruta del desayuno cuenta.',
      },
      {
        kind: 'faro',
        name: 'Faro de Punta Brava',
        the: 'el Faro de Punta Brava',
        rest: 0,
        tip: '',
      },
    ],
    profile: [18, 34, 46, 30, 22, 14, 26, 48, 40, 52],
    medal: 'Luz de Punta Brava',
  },
  {
    id: 'ibon',
    name: 'Ibón Azul',
    blurb: 'Pinares y granito hasta un lago de alta montaña.',
    blaze: 'amarilla',
    walk: 25,
    stops: [
      {
        kind: 'cabana',
        name: 'Borda del Pastor',
        the: 'la Borda del Pastor',
        rest: 5,
        tip: 'Llena la botella de agua. Luego bébete la mitad antes de volver.',
      },
      {
        kind: 'hoguera',
        name: 'Prado de las Marmotas',
        the: 'el Prado de las Marmotas',
        rest: 5,
        tip: 'Estira la espalda: manos al techo, luego a la punta de los pies.',
      },
      {
        kind: 'refugio',
        name: 'Refugio de la Peña',
        the: 'el Refugio de la Peña',
        rest: 5,
        tip: 'Da una vuelta por la casa sin el móvil. Cinco minutos dan para mucho.',
      },
      {
        kind: 'lago',
        name: 'Ibón Azul',
        the: 'el Ibón Azul',
        rest: 0,
        tip: '',
      },
    ],
    profile: [1340, 1420, 1480, 1590, 1620, 1700, 1810, 1920, 1980, 1960, 2085, 2110],
    medal: 'Espejo del Ibón',
  },
  {
    id: 'barrancos',
    name: 'Barrancos del Sol',
    blurb: 'Tierra roja, pitas y un arco de piedra al atardecer.',
    blaze: 'roja',
    walk: 25,
    stops: [
      {
        kind: 'pozo',
        name: 'Pozo Seco',
        the: 'el Pozo Seco',
        rest: 5,
        tip: 'Bebe un vaso de agua entero. En el barranco no se perdona.',
      },
      {
        kind: 'mirador',
        name: 'Balcón del Cernícalo',
        the: 'el Balcón del Cernícalo',
        rest: 5,
        tip: 'Descansa la vista: cierra los ojos y cuenta veinte respiraciones.',
      },
      {
        kind: 'hoguera',
        name: 'Vado de las Pitas',
        the: 'el Vado de las Pitas',
        rest: 5,
        tip: 'Ponte de pie y sacude brazos y piernas como si tuvieras arena.',
      },
      {
        kind: 'cortijo',
        name: 'Cortijo Viejo',
        the: 'el Cortijo Viejo',
        rest: 15,
        tip: 'Descanso largo. Come sin prisa y sal un momento al aire libre.',
      },
      {
        kind: 'hoguera',
        name: 'Campamento de la Loma',
        the: 'el Campamento de la Loma',
        rest: 5,
        tip: 'Estira muñecas y dedos. Lo que queda es cuesta arriba.',
      },
      {
        kind: 'arco',
        name: 'Arco del Gigante',
        the: 'el Arco del Gigante',
        rest: 0,
        tip: '',
      },
    ],
    profile: [410, 380, 352, 398, 470, 440, 390, 372, 430, 520, 560, 530, 600, 655],
    medal: 'Sol del Barranco',
  },
  {
    id: 'cumbre',
    name: 'Pico Tresnieves',
    blurb: 'De noche a mediodía, hasta la cima más alta.',
    blaze: 'roja',
    walk: 25,
    stops: [
      {
        kind: 'cabana',
        name: 'Majada del Alba',
        the: 'la Majada del Alba',
        rest: 5,
        tip: 'Bebe agua y abre la ventana un minuto. El frío despeja.',
      },
      {
        kind: 'claro',
        name: 'Pinar del Lobo',
        the: 'el Pinar del Lobo',
        rest: 5,
        tip: 'Mira algo a más de seis metros durante veinte segundos. Repite.',
      },
      {
        kind: 'mirador',
        name: 'Collado del Viento',
        the: 'el Collado del Viento',
        rest: 5,
        tip: 'Rueda los hombros hacia atrás diez veces, como quien ajusta la mochila.',
      },
      {
        kind: 'refugio',
        name: 'Refugio de Tresnieves',
        the: 'el Refugio de Tresnieves',
        rest: 20,
        tip: 'Descanso largo. Come caliente, sentado y sin pantallas.',
      },
      {
        kind: 'lago',
        name: 'Lago Helado',
        the: 'el Lago Helado',
        rest: 5,
        tip: 'Camina por la casa. Si hay escaleras, súbelas y bájalas una vez.',
      },
      {
        kind: 'hoguera',
        name: 'Vivac de la Arista',
        the: 'el Vivac de la Arista',
        rest: 5,
        tip: 'Estira gemelos y espalda. Queda menos de lo que llevas.',
      },
      {
        kind: 'mirador',
        name: 'Antecima',
        the: 'la Antecima',
        rest: 5,
        tip: 'Respira hondo cinco veces. Solo queda un tramo.',
      },
      {
        kind: 'cumbre',
        name: 'Pico Tresnieves',
        the: 'el Pico Tresnieves',
        rest: 0,
        tip: '',
      },
    ],
    profile: [
      1480, 1560, 1690, 1740, 1860, 1990, 1960, 2120, 2280, 2320, 2300, 2450, 2590, 2560, 2740, 2900,
      3040,
    ],
    medal: 'Cima de Tresnieves',
  },
];

export const ROUTE_BY_ID = Object.fromEntries(ROUTES.map((r) => [r.id, r])) as Record<RouteId, Route>;

export function isRouteId(value: unknown): value is RouteId {
  return typeof value === 'string' && Object.hasOwn(ROUTE_BY_ID, value);
}
