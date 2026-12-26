/** Iconos de trazo grueso, con el mismo pulso que los contornos del mundo. */
import type { ComponentChildren } from 'preact';

const icon = (children: ComponentChildren) => () => (
  <svg class="icono" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const RouteIcon = icon(<><path d="M2.500 19.500L9 7l4 7 2.500-4 6 9.500Z" /><path d="M9 7V3l3.500 1.300L9 5.600" /></>);
export const MedalIcon = icon(<><path d="M8 2.500l2.500 6M16 2.500l-2.500 6" /><circle cx="12" cy="15" r="6.500" /><path d="M12 12.300v5.400M9.300 15h5.400" /></>);
export const AccountIcon = icon(<><circle cx="12" cy="8" r="4.500" /><path d="M3.500 21c1-4.500 4.500-6.500 8.500-6.500s7.500 2 8.500 6.500" /></>);
export const CloseIcon = icon(<path d="M5 5l14 14M19 5L5 19" />);
export const PauseIcon = icon(<path d="M8 5v14M16 5v14" stroke-width="4.600" />);
export const PlayIcon = icon(<path d="M7.500 4.500l12 7.500-12 7.500Z" fill="currentColor" />);
export const SoundIcon = icon(<><path d="M3.500 9.500v5h4l5 4.500V5l-5 4.500Z" fill="currentColor" /><path d="M16.500 9a4.500 4.500 0 0 1 0 6M19 6.300a8.500 8.500 0 0 1 0 11.400" /></>);
export const MuteIcon = icon(<><path d="M3.500 9.500v5h4l5 4.500V5l-5 4.500Z" fill="currentColor" /><path d="M16.500 9.500l5 5M21.500 9.500l-5 5" /></>);
export const LeftIcon = icon(<path d="M15 4.500L7.500 12l7.500 7.500" />);
export const RightIcon = icon(<path d="M9 4.500l7.500 7.500L9 19.500" />);
export const BellIcon = icon(<><path d="M5.500 17V11a6.500 6.500 0 0 1 13 0v6l1.500 1.500H4Z" /><path d="M10 21.500h4" /></>);
