import { useSignal } from '@preact/signals';
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { ROUTE_BY_ID, ROUTES } from '../../shared/routes.ts';
import { timelineOf, WALK_SPEED } from '../../shared/timeline.ts';
import { askToNotify, canNotify, haptic, install, installable, installed, isApple } from '../app/device.ts';
import { choose, dark, leaveHike, ready, routeIndex, setInsets, startHike, toggleHike, useInset, welcomes } from '../app/director.ts';
import { countdown, date, duration, hour, km, rhythm, routeFacts, shortDate } from '../app/format.ts';
import { arrivedAt, eta, paused, place, route as currentRoute, waiting } from '../app/hike.ts';
import { goBack, say, sheet, tab } from '../app/nav.ts';
import { accounts, ApiError, hikes, login, logout, medals, register, user } from '../app/session.ts';
import { change, settings } from '../app/settings.ts';
import type { Settings } from '../app/settings.ts';
import { sounds, unlock } from '../app/sound.ts';
import { load, save } from '../app/storage.ts';
import { BellIcon, CloseIcon, LeftIcon, MuteIcon, PauseIcon, PlayIcon, RightIcon, SoundIcon } from './icons.tsx';
import { MedalArt, MedalSpin } from './medal.tsx';
import { Profile } from './profile.tsx';
import { BottomSheet } from './sheet.tsx';

const auth = (mode: 'register' | 'login') => () => (sheet.value = { kind: 'auth', mode });

/* ------------------------------------------------------------------ */
/* Rutas                                                                */
/* ------------------------------------------------------------------ */

export function Home() {
  const bank = useInset<HTMLElement>('bottom');
  const welcome = useSignal(!user.value && !load('visto', false));
  const start = () => {
    welcome.value = false;
    save('visto', true);
  };
  useEffect(() => user.subscribe((u) => u && start()), []);
  useEffect(() => {
    if (welcomes.value) welcome.value = true;
  }, [welcomes.value]);

  return (
    <div class="rutas">
      <Masthead />
      <section ref={bank} class={`banco ${welcome.value ? 'bienvenida' : ''}`} aria-label={welcome.value ? 'Bienvenida' : 'Elige una ruta'}>
        {welcome.value ? <Welcome onSkip={start} /> : <RoutePicker />}
      </section>
    </div>
  );
}

function Masthead() {
  const ref = useInset<HTMLElement>('top');
  return (
    <header ref={ref} class="cabecera">
      <h1 class="logo">Tramo</h1>
    </header>
  );
}

function Welcome({ onSkip }: { onSkip: () => void }) {
  return (
    <div class="saludo">
      <h2>Trabaja 25 minutos y avanza un tramo</h2>
      <p>Elige una ruta de montaña. Tu personaje camina mientras trabajas y se sienta cuando te toca descansar.</p>
      {accounts ? (
        <>
          <div class="acciones">
            <button class="boton" onClick={auth('register')}>Crear cuenta</button>
            <button class="boton claro" onClick={auth('login')}>Iniciar sesión</button>
          </div>
          <button class="enlace" onClick={onSkip}>Continuar sin cuenta</button>
        </>
      ) : (
        <div class="acciones"><button class="boton" onClick={onSkip}>Elegir una ruta</button></div>
      )}
    </div>
  );
}

function RoutePicker() {
  const index = routeIndex.value;
  const route = ROUTES[index]!;
  const facts = routeFacts(route);
  const record = medals.value.get(route.id);
  const before = useRef(index);
  const direction = index === before.current ? '' : index > before.current ? 'desde-derecha' : 'desde-izquierda';
  useEffect(() => void (before.current = index), [index]);

  return (
    <>
      <nav class="selector" aria-label="Rutas, de más corta a más larga">
        <button class="redondo pequeno solo-raton" onClick={() => choose(index - 1)} disabled={index === 0} aria-label="Ruta anterior">
          <LeftIcon />
        </button>
        <div class="marcas">
          {ROUTES.map((r, i) => (
            <button key={r.id} class="marca" data-marca={r.blaze} aria-label={`${r.name}, ${routeFacts(r).time}`} aria-current={i === index ? 'true' : undefined} onClick={() => choose(i)}>
              <i />
            </button>
          ))}
        </div>
        <button class="redondo pequeno solo-raton" onClick={() => choose(index + 1)} disabled={index === ROUTES.length - 1} aria-label="Ruta siguiente">
          <RightIcon />
        </button>
      </nav>

      <div key={route.id} class={`ficha ${direction}`} aria-live="polite">
        <div class="ficha-texto">
          <h2>{route.name}</h2>
          <p>{route.blurb}</p>
        </div>
        <div class="ficha-perfil">
          <Profile route={route} />
        </div>
        <ul class="datos">
          <li><strong>{facts.time}</strong></li>
          <li>{facts.distance}</li>
          <li>{facts.climb}</li>
        </ul>
        <p class="ritmo">{rhythm(route)}</p>
      </div>

      <button class="boton salir-a-andar" onClick={() => void startHike()} disabled={!ready.value}>
        {record ? 'Repetir la ruta' : 'Empezar la ruta'}
      </button>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* En ruta                                                              */
/* ------------------------------------------------------------------ */

export function Hud() {
  // Los botones de arriba solo ocupan las esquinas: no le quitan sitio al paisaje.
  useLayoutEffect(() => setInsets({ top: 0 }), []);
  const bottom = useInset<HTMLElement>('bottom', 24);
  const quiet = useSignal(false);

  // Sin tocar nada durante unos segundos, solo quedan el tiempo y el camino.
  useEffect(() => {
    let timer = 0;
    const wake = () => {
      quiet.value = false;
      clearTimeout(timer);
      timer = window.setTimeout(() => (quiet.value = true), 6000);
    };
    wake();
    const kinds = ['pointerdown', 'pointermove', 'keydown'] as const;
    kinds.forEach((k) => addEventListener(k, wake));
    return () => {
      clearTimeout(timer);
      kinds.forEach((k) => removeEventListener(k, wake));
    };
  }, []);

  const route = currentRoute.value;
  const at = place.value;
  if (!route || !at) return <section ref={bottom} />;

  const { segment } = at;
  const resting = segment.kind === 'rest';
  const n = route.stops.length;
  const walked = at.walked / timelineOf(route).walkTotal;
  const arrived = arrivedAt.value !== null;
  const stopped = paused.value;

  const state = arrived ? 'Has llegado'
    : waiting.value ? 'Descanso terminado'
    : stopped ? 'En pausa'
    : resting ? 'Descanso'
    : `Tramo ${segment.index + 1} de ${n}`;

  const headline = arrived || (resting && !waiting.value) ? segment.stop.name : `Hacia ${segment.stop.the}`;

  const detail = arrived ? `${duration(at.walked)} de trabajo`
    : waiting.value ? 'Pulsa el botón cuando quieras seguir.'
    : resting ? segment.stop.tip
    : `La ruta termina a las ${hour(eta.value)}`;

  return (
    <div class={`marcha ${dark.value ? 'noche' : ''} ${quiet.value && !stopped && !resting ? 'calma' : ''} ${arrived ? 'llegada' : ''}`}>
      <header class="marcha-cabecera">
        <button class="redondo discreto" onClick={() => (sheet.value = { kind: 'exit' })} aria-label="Salir de la ruta" disabled={arrived}>
          <CloseIcon />
        </button>
        <SoundButton />
      </header>

      <section ref={bottom} class="marcha-pie" aria-label="Progreso de la ruta">
        <Profile route={route} walked={walked} resting={resting ? segment.index : null} />
        <div class="marcha-panel">
          <div class="reloj" role="timer" aria-label={`${state}, quedan ${countdown(at.left)}`}>
            <p class="estado">{state}</p>
            <p class={`cifras ${stopped ? 'parado' : ''}`} aria-hidden="true">
              {[...countdown(at.left)].map((c, i) => <span key={i} class={c === ':' ? 'dos-puntos' : ''}>{c}</span>)}
            </p>
          </div>
          <div class="marcha-texto" key={`${segment.kind}${segment.index}`}>
            <h2>{headline}</h2>
            <p>{detail}</p>
          </div>
          <button class="redondo mando" onClick={toggleHike} disabled={arrived} aria-label={stopped ? 'Continuar la ruta' : 'Pausar la ruta'}>
            {stopped ? <PlayIcon /> : <PauseIcon />}
          </button>
        </div>
      </section>
      <NotifyHint />
    </div>
  );
}

/** «al faro», «a la cumbre» */
const toward = (the: string) => (the.startsWith('el ') ? `al ${the.slice(3)}` : `a ${the}`);

function SoundButton() {
  const { sound } = settings.value;
  return (
    <button class="redondo discreto" aria-label={sound ? 'Quitar el sonido' : 'Poner el sonido'} aria-pressed={!sound} onClick={() => {
      unlock();
      change({ sound: !sound });
    }}>
      {sound ? <SoundIcon /> : <MuteIcon />}
    </button>
  );
}

/** Se ofrece una sola vez, cuando ya tiene sentido: con la primera ruta en marcha. */
function NotifyHint() {
  const shown = useSignal(canNotify && Notification.permission === 'default' && !load('avisos', false));
  if (!shown.value) return null;
  const close = () => {
    shown.value = false;
    save('avisos', true);
  };
  return (
    <div class="sugerencia">
      <BellIcon />
      <p>Recibe un aviso al terminar cada tramo.</p>
      <button onClick={() => { close(); void turnOnNotices(); }}>Activar avisos</button>
      <button class="no" onClick={close}>Ahora no</button>
    </div>
  );
}

async function turnOnNotices(): Promise<void> {
  const granted = await askToNotify();
  change({ notify: granted });
  if (!granted) say('Tu navegador bloquea los avisos de esta web. Permítelos en sus ajustes.');
}

/* ------------------------------------------------------------------ */
/* Medallas                                                             */
/* ------------------------------------------------------------------ */

export function Medals() {
  const won = medals.value;
  return (
    <div class="pantalla">
      <header>
        <h1>Medallas</h1>
        <p>{won.size === 0 ? 'Termina una ruta para conseguir su medalla.' : won.size === ROUTES.length ? `Tienes las ${ROUTES.length}. No quedan más.` : `Tienes ${won.size} de ${ROUTES.length}.`}</p>
      </header>
      <ul class="vitrina">
        {ROUTES.map((route, i) => {
          const record = won.get(route.id);
          return (
            <li key={route.id}>
              <button onClick={() => {
                haptic();
                if (record) sheet.value = { kind: 'medal', routeId: route.id };
                else {
                  choose(i);
                  tab.value = 'rutas';
                }
              }} aria-label={record ? `${route.medal}, conseguida. Verla de cerca` : `${route.medal}, sin conseguir. Ir a la ruta`}>
                <MedalArt id={route.id} earned={!!record} />
                <strong>{route.name}</strong>
                <span>{record ? (record.count === 1 ? 'Conseguida' : `Conseguida ${record.count} veces`) : routeFacts(route).time}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Cuenta                                                               */
/* ------------------------------------------------------------------ */

export function Account() {
  const me = user.value;
  const done = hikes.value;
  const time = done.reduce((sum, h) => sum + timelineOf(ROUTE_BY_ID[h.routeId]).walkTotal, 0);
  const leaving = useSignal(false);
  return (
    <div class="pantalla">
      <header>
        <h1>{me ? me.name : 'Cuenta'}</h1>
        <p>{me ? me.email : accounts ? 'Crea una cuenta para ver tus medallas y tu personaje en otros dispositivos.' : 'Tus medallas y tu personaje se guardan en este navegador.'}</p>
      </header>

      {accounts && !me && (
        <div class="acciones">
          <button class="boton" onClick={auth('register')}>Crear cuenta</button>
          <button class="boton claro" onClick={auth('login')}>Iniciar sesión</button>
        </div>
      )}

      {done.length > 0 && (
        <dl class="cuentas">
          <div><dt>{done.length === 1 ? 'Ruta terminada' : 'Rutas terminadas'}</dt><dd>{done.length}</dd></div>
          <div><dt>Tiempo de trabajo</dt><dd>{duration(time)}</dd></div>
          <div><dt>Distancia recorrida</dt><dd>{km((time / 1000) * WALK_SPEED)}</dd></div>
        </dl>
      )}

      <h2>Ajustes</h2>
      <div class="ajustes">
        <Toggle name="sound" title="Sonido" detail="Ambiente de la ruta y campanas en cada parada" />
        <Toggle name="autoResume" title="Continuar automáticamente" detail="Al terminar un descanso empieza el siguiente tramo" />
        {canNotify && (
          <Toggle name="notify" title="Avisos" detail="Al terminar cada tramo y cada descanso, si estás en otra ventana" on={settings.value.notify && Notification.permission === 'granted'} onChange={(on) => (on ? turnOnNotices() : change({ notify: false }))} />
        )}
        <Toggle name="saver" title="Ahorro de batería" detail="La imagen pierde nitidez y fluidez" />
      </div>

      {!installed && installable.value && <button class="boton claro ancho" onClick={() => void install()}>Instalar la app</button>}
      {!installed && isApple && <p class="nota">Para instalarla, toca Compartir y luego «Añadir a pantalla de inicio».</p>}
      {me && (
        <button class="enlace" disabled={leaving.value} onClick={async () => {
          leaving.value = true;
          try {
            await logout();
            say('Sesión cerrada.');
          } catch (error) {
            say((error as Error).message);
          }
          leaving.value = false;
        }}>Cerrar sesión</button>
      )}
    </div>
  );
}

function Toggle({ name, title, detail, on = settings.value[name], onChange }: {
  name: keyof Settings;
  title: string;
  detail: string;
  on?: boolean;
  onChange?: (on: boolean) => unknown;
}) {
  return (
    <label class="ajuste">
      <span><strong>{title}</strong><small>{detail}</small></span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => {
        const next = e.currentTarget.checked;
        haptic();
        if (onChange) void onChange(next);
        else change({ [name]: next });
      }} />
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Hojas                                                                */
/* ------------------------------------------------------------------ */

export function Sheets() {
  const open = sheet.value;
  if (!open) return null;
  const close = () => (sheet.value = null);
  switch (open.kind) {
    case 'auth':
      return <Auth mode={open.mode} onClose={close} />;
    case 'exit':
      return <Exit onClose={close} />;
    case 'medal': {
      const record = medals.value.get(open.routeId);
      const route = ROUTE_BY_ID[open.routeId];
      if (!record) return null;
      return (
        <BottomSheet label={route.medal} onClose={close} class="premio">
          <MedalSpin id={route.id} back={shortDate(record.first)} />
          <h2>{route.medal}</h2>
          <p>{record.count === 1 ? `Conseguida el ${date(record.first)}.` : `Conseguida ${record.count} veces. La primera, el ${date(record.first)}.`}</p>
          <div class="acciones"><button class="boton claro" onClick={goBack}>Cerrar</button></div>
        </BottomSheet>
      );
    }
    case 'arrival':
      return <Arrival routeId={open.routeId} first={open.first} onClose={close} />;
  }
}

function Arrival({ routeId, first, onClose }: { routeId: keyof typeof ROUTE_BY_ID; first: boolean; onClose: () => void }) {
  const route = ROUTE_BY_ID[routeId];
  const count = medals.value.get(routeId)?.count ?? 1;
  const goal = route.stops.at(-1)!;
  const guest = accounts && !user.value;
  const leave = (then?: () => void) => () => {
    onClose();
    void leaveHike().then(then);
  };
  return (
    <BottomSheet label="Ruta terminada" onClose={leave()} dismissible={false} class="premio">
      <MedalSpin id={routeId} back={shortDate(arrivedAt.value ?? Date.now())} />
      <h2>{route.medal}</h2>
      <p>
        Has trabajado {duration(timelineOf(route).walkTotal)} y has llegado {toward(goal.the)}.
        {guest ? ' Crea una cuenta para ver la medalla en todos tus dispositivos.' : first ? ' Ahora te toca caminar a ti.' : ` Ya has hecho esta ruta ${count} veces.`}
      </p>
      {!guest ? (
        <div class="acciones">
          <button class="boton" onClick={leave(() => (tab.value = 'medallas'))}>Ver mis medallas</button>
          <button class="boton claro" onClick={leave()}>Elegir otra ruta</button>
        </div>
      ) : (
        <div class="acciones">
          <button class="boton" onClick={leave(auth('register'))}>Crear cuenta</button>
          <button class="boton claro" onClick={leave()}>Elegir otra ruta</button>
        </div>
      )}
    </BottomSheet>
  );
}

function Exit({ onClose }: { onClose: () => void }) {
  const at = place.value;
  return (
    <BottomSheet label="Salir de la ruta" onClose={onClose}>
      <h2>¿Salir de la ruta?</h2>
      <p>{at && at.walked > 60_000 ? `Llevas ${duration(at.walked)}. Si sales ahora, la próxima vez empezarás desde el principio.` : 'Si sales ahora, la próxima vez empezarás desde el principio.'}</p>
      <div class="acciones">
        <button class="boton" onClick={onClose}>Seguir en la ruta</button>
        <button class="boton claro peligro" onClick={() => void leaveHike()}>Salir de la ruta</button>
      </div>
    </BottomSheet>
  );
}

function Auth({ mode: initial, onClose }: { mode: 'register' | 'login'; onClose: () => void }) {
  const mode = useSignal(initial);
  const busy = useSignal(false);
  const error = useSignal<ApiError | null>(null);
  const isNew = mode.value === 'register';
  const waitingMedals = hikes.value.length;

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    if (busy.value) return;
    const data = new FormData(e.currentTarget as HTMLFormElement);
    const get = (key: string) => String(data.get(key) ?? '');
    busy.value = true;
    error.value = null;
    try {
      if (isNew) await register(get('name'), get('email'), get('password'));
      else await login(get('email'), get('password'));
      sounds.start();
      haptic(20);
      say(isNew ? `Cuenta creada. Hola, ${user.value!.name}.` : `Hola de nuevo, ${user.value!.name}.`);
      onClose();
    } catch (caught) {
      error.value = caught as ApiError;
      haptic([20, 40, 20]);
      const field = (caught as ApiError).field;
      if (field) (e.target as HTMLFormElement).querySelector<HTMLInputElement>(`[name=${field}]`)?.focus();
    }
    busy.value = false;
  };

  return (
    <BottomSheet label={isNew ? 'Crear cuenta' : 'Iniciar sesión'} onClose={onClose}>
      <h2>{isNew ? 'Crea tu cuenta' : 'Inicia sesión'}</h2>
      <p>{waitingMedals ? 'Las medallas de este dispositivo se añadirán a tu cuenta.' : isNew ? 'Verás tus medallas y tu personaje en todos tus dispositivos.' : 'Recuperarás tus medallas y tu personaje.'}</p>
      <form onSubmit={submit} noValidate key={mode.value}>
        {isNew && <Input name="name" label="Nombre" error={error.value} autocomplete="given-name" maxLength={40} />}
        <Input name="email" label="Correo" type="email" error={error.value} autocomplete="email" inputMode="email" />
        <Input name="password" label="Contraseña" type="password" error={error.value} autocomplete={isNew ? 'new-password' : 'current-password'} hint={isNew ? '8 caracteres o más' : undefined} />
        {error.value && !error.value.field && <p class="fallo" role="alert">{error.value.message}</p>}
        <button class="boton ancho" type="submit" disabled={busy.value}>
          {isNew ? (busy.value ? 'Creando la cuenta…' : 'Crear cuenta') : busy.value ? 'Iniciando sesión…' : 'Iniciar sesión'}
        </button>
      </form>
      <button class="enlace" onClick={() => { error.value = null; mode.value = isNew ? 'login' : 'register'; }}>
        {isNew ? 'Ya tengo cuenta' : 'Crear cuenta'}
      </button>
    </BottomSheet>
  );
}

function Input({ name, label, error, hint, ...rest }: {
  name: 'name' | 'email' | 'password';
  label: string;
  error: ApiError | null;
  hint?: string | undefined;
  type?: 'text' | 'email' | 'password';
  autocomplete: string;
  inputMode?: 'email';
  maxLength?: number;
}): ComponentChildren {
  const wrong = error?.field === name ? error.message : null;
  const attributes = {
    type: 'text',
    ...rest,
    id: `campo-${name}`,
    name,
    required: true,
    'aria-invalid': wrong ? 'true' : undefined,
    'aria-describedby': wrong || hint ? `ayuda-${name}` : undefined,
  } as JSX.IntrinsicElements['input'];
  return (
    <div class="campo">
      <label for={`campo-${name}`}>{label}</label>
      <input {...attributes} />
      {(wrong ?? hint) && <small id={`ayuda-${name}`} class={wrong ? 'fallo' : ''} role={wrong ? 'alert' : undefined}>{wrong ?? hint}</small>}
    </div>
  );
}
