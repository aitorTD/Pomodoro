/** Lo que hace que se sienta como una app: vibración, pantalla encendida, avisos e instalación. */
import { signal } from '@preact/signals';

export function haptic(pattern: number | number[] = 8): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Algunos navegadores lo prohíben sin gesto previo.
  }
}

/* Pantalla encendida mientras se camina. */
let lock: WakeLockSentinel | null = null;
let wanted = false;

export async function keepAwake(on: boolean): Promise<void> {
  wanted = on;
  try {
    if (on && !lock && document.visibilityState === 'visible') {
      lock = await navigator.wakeLock?.request('screen');
      lock?.addEventListener('release', () => (lock = null));
    } else if (!on) {
      await lock?.release();
      lock = null;
    }
  } catch {
    lock = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (wanted && document.visibilityState === 'visible') void keepAwake(true);
});

/* Avisos del sistema. */
export const canNotify = 'Notification' in window;

export async function askToNotify(): Promise<boolean> {
  if (!canNotify) return false;
  if (Notification.permission === 'default') await Notification.requestPermission();
  return Notification.permission === 'granted';
}

export async function notify(title: string, body: string): Promise<void> {
  if (!canNotify || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
  const options = { body, icon: './icons/icon-192.png', badge: './icons/badge.png', tag: 'ruta', renotify: true };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) await registration.showNotification(title, options);
    else new Notification(title, options);
  } catch {
    // En algunos móviles solo se puede avisar desde el service worker.
  }
}

/* Instalación. */
interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPrompt | null = null;
export const installable = signal(false);
export const installed = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
  || (navigator as { standalone?: boolean }).standalone === true;
export const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferred = event as InstallPrompt;
  installable.value = true;
});

export async function install(): Promise<void> {
  if (!deferred) return;
  await deferred.prompt();
  await deferred.userChoice;
  deferred = null;
  installable.value = false;
}

/**
 * Latido que no se duerme: los temporizadores de una pestaña en segundo plano
 * se ralentizan hasta uno por minuto, pero los de un worker no.
 */
export function heartbeat(beat: () => void, every = 250): void {
  try {
    const source = `setInterval(() => postMessage(0), ${every})`;
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(url);
    worker.onmessage = beat;
    worker.onerror = () => setInterval(beat, every);
  } catch {
    setInterval(beat, every);
  }
}
