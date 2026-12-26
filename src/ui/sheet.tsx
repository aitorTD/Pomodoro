/** Hoja que sube desde abajo y se puede cerrar arrastrándola, con Escape o con «atrás». */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { setSheetCloser } from '../app/nav.ts';

interface Props {
  label: string;
  onClose: () => void;
  /** Si es falso solo se sale con los botones de dentro. */
  dismissible?: boolean;
  class?: string;
  children: ComponentChildren;
}

const EASE = 'cubic-bezier(.32,.72,0,1)';

export function BottomSheet({ label, onClose, dismissible = true, class: extra = '', children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const done = useRef(onClose);
  done.current = onClose;

  useEffect(() => {
    const dialog = ref.current!;
    const panel = dialog.firstElementChild as HTMLElement;
    let closing = false;
    if (!dialog.open) dialog.showModal();
    // Con ratón y teclado se empieza a escribir ya; en el móvil no se abre el teclado sin pedirlo.
    const first = matchMedia('(hover: hover) and (pointer: fine)').matches && panel.querySelector('input');
    (first || panel).focus({ preventScroll: true });

    const close = () => {
      if (closing) return;
      closing = true;
      dialog.classList.add('saliendo');
      const from = getComputedStyle(panel).transform;
      // En pantallas anchas la hoja está en el centro: se desvanece en vez de bajar.
      const out = matchMedia('(min-width: 860px)').matches
        ? panel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' })
        : panel.animate(
            [{ transform: from === 'none' ? 'translateY(0)' : from }, { transform: 'translateY(calc(100% + 40px))' }],
            { duration: 260, easing: 'cubic-bezier(.4,0,.8,.4)', fill: 'forwards' },
          );
      out.finished.catch(() => undefined).then(() => done.current());
    };
    setSheetCloser(close);

    const cancel = (e: Event) => {
      e.preventDefault();
      close();
    };
    dialog.addEventListener('cancel', cancel);

    // Arrastre hacia abajo desde cualquier punto que no sea un control.
    let startY = 0;
    let lastY = 0;
    let lastT = 0;
    let speed = 0;
    let pointer = -1;
    let dragging = false;
    const down = (e: PointerEvent) => {
      if (!dismissible || pointer >= 0) return;
      if ((e.target as Element).closest('input, button, a, [data-sin-arrastre]')) return;
      if (panel.scrollTop > 0) return;
      pointer = e.pointerId;
      startY = lastY = e.clientY;
      lastT = e.timeStamp;
      speed = 0;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      const dy = e.clientY - startY;
      if (!dragging && dy > 6) {
        dragging = true;
        panel.setPointerCapture(pointer);
      }
      if (!dragging) return;
      const dt = Math.max(1, e.timeStamp - lastT);
      speed = speed * 0.5 + ((e.clientY - lastY) / dt) * 0.5;
      lastY = e.clientY;
      lastT = e.timeStamp;
      panel.style.transform = `translateY(${dy > 0 ? dy : dy * 0.12}px)`;
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      pointer = -1;
      if (!dragging) return;
      dragging = false;
      const dy = lastY - startY;
      if (dy > panel.offsetHeight * 0.32 || speed > 0.55) close();
      else {
        const back = panel.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: 340, easing: EASE });
        panel.style.transform = '';
        back.finished.catch(() => undefined);
      }
    };
    panel.addEventListener('pointerdown', down);
    panel.addEventListener('pointermove', move);
    panel.addEventListener('pointerup', up);
    panel.addEventListener('pointercancel', up);
    const outside = (e: MouseEvent) => {
      if (dismissible && e.target === dialog) close();
    };
    dialog.addEventListener('click', outside);

    return () => {
      setSheetCloser(null);
      dialog.close();
    };
  }, []);

  return (
    <dialog ref={ref} class={`hoja ${extra}`} aria-label={label}>
      <div class="hoja-panel" tabIndex={-1}>
        {dismissible && <span class="tirador" aria-hidden="true" />}
        {children}
      </div>
    </dialog>
  );
}
