/** Iconos de línea fina. Lo marcado con «relleno» se pinta cuando su pestaña está activa. */
import type { ComponentChildren } from 'preact';

const icon = (children: ComponentChildren) => () => (
  <svg class="icono" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const RouteIcon = icon(<path class="relleno" d="M2.500 19L9.300 6.500l4 7.300 2.200-3.300L21.500 19Z" />);
export const MedalIcon = icon(<><path d="M8.500 2.500v5.200M15.500 2.500v5.200M8.500 2.500h7" /><path class="relleno" d="M12 8.200l5.600 3.200v6.400L12 21l-5.600-3.200v-6.400Z" /></>);
export const AccountIcon = icon(<><circle class="relleno" cx="12" cy="8" r="4" /><path class="relleno" d="M4 20.500c.7-4.300 4-6 8-6s7.300 1.700 8 6Z" /></>);
export const LookIcon = icon(<><circle class="relleno" cx="12" cy="6.500" r="3.800" /><path class="relleno" d="M8.500 12h7l3.500 3-1.800 2.300-1.700-1.200v5.400h-7v-5.400l-1.700 1.200L5 15Z" /></>);
export const UndoIcon = icon(<path d="M8.500 4.500L4 9l4.500 4.500M4.500 9H14a5.500 5.500 0 0 1 0 11h-4" />);
export const DiceIcon = icon(<><path d="M4.500 7.500a3 3 0 0 1 3-3h9a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3Z" /><path d="M8.700 8.700h.01M15.300 8.700h.01M12 12h.01M8.700 15.300h.01M15.300 15.300h.01" stroke-width="2.400" /></>);
export const CloseIcon = icon(<path d="M6 6l12 12M18 6L6 18" />);
export const PauseIcon = icon(<path d="M8.500 5.500v13M15.500 5.500v13" stroke-width="3.400" stroke-linecap="butt" />);
export const PlayIcon = icon(<path d="M8 5l11 7-11 7Z" fill="currentColor" />);
export const SoundIcon = icon(<><path d="M3.500 9.500v5h4l5 4.500V5l-5 4.500Z" fill="currentColor" /><path d="M16.500 9a4.500 4.500 0 0 1 0 6M19 6.300a8.500 8.500 0 0 1 0 11.400" /></>);
export const MuteIcon = icon(<><path d="M3.500 9.500v5h4l5 4.500V5l-5 4.500Z" fill="currentColor" /><path d="M16.500 9.500l5 5M21.500 9.500l-5 5" /></>);
export const LeftIcon = icon(<path d="M15 4.500L7.500 12l7.500 7.500" />);
export const RightIcon = icon(<path d="M9 4.500l7.500 7.500L9 19.500" />);
export const BellIcon = icon(<><path d="M5.500 17V11a6.500 6.500 0 0 1 13 0v6l1.500 1.500H4Z" /><path d="M10 21.500h4" /></>);
