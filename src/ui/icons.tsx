import type { ReactNode } from 'react';

/** Line icons drawn from SVG primitives: a 16 px box, 1.5 px stroke, square caps. Decorative (aria-hidden). */
function Icon({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      className="icon-svg" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth={1.5} strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true" focusable="false"
    >
      {children}
    </svg>
  );
}

export const UndoIcon = () => <Icon><path d="M5 3.5 2.5 6 5 8.5" /><path d="M3 6h6.5a3.5 3.5 0 0 1 0 7H7" /></Icon>;
export const RedoIcon = () => <Icon><path d="M11 3.5 13.5 6 11 8.5" /><path d="M13 6H6.5a3.5 3.5 0 0 0 0 7H9" /></Icon>;
export const HelpIcon = () => (
  <Icon><path d="M6 6a2 2 0 1 1 3 1.7c-.6.4-1 .8-1 1.5V10" /><path d="M8 12.5v.5" /></Icon>
);
/** Hide the interface: four corner brackets pulled outwards. */
export const ExpandIcon = () => (
  <Icon><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" /></Icon>
);
/**
 * Astronomical symbols for the mass units, drawn as subscripts after an "M" (the fonts have no ⊕ ♃ ☉, and a
 * system fallback would not match): a 10 px box on the same 16-unit grid and stroke as the icons.
 */
export const EarthSymbol = () => <Icon size={10}><circle cx="8" cy="8" r="5.5" /><path d="M8 2.5v11M2.5 8h11" /></Icon>;
export const SunSymbol = () => (
  <Icon size={10}><circle cx="8" cy="8" r="5.5" /><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none" /></Icon>
);
export const JupiterSymbol = () => (
  <Icon size={10}><path d="M3 5a2.5 2.5 0 0 1 5 0c0 2.4-2.4 4.2-4.6 6.8H14M11 8v6.5" /></Icon>
);
export const CloseIcon = () => <Icon><path d="M4 4l8 8M12 4l-8 8" /></Icon>;
export const ChevronDown = () => <Icon size={10}><path d="M3.5 6 8 10.5 12.5 6" /></Icon>;
export const ChevronRight = () => <Icon size={10}><path d="M6 3.5 10.5 8 6 12.5" /></Icon>;
export const PlayIcon = () => <Icon><path d="M5 3.5v9l7-4.5z" fill="currentColor" /></Icon>;
export const PauseIcon = () => <Icon><path d="M5.5 3.5v9M10.5 3.5v9" /></Icon>;
export const SlowerIcon = () => <Icon><path d="M8 4 4 8l4 4M12.5 4l-4 4 4 4" /></Icon>;
export const FasterIcon = () => <Icon><path d="M8 4l4 4-4 4M3.5 4l4 4-4 4" /></Icon>;
/** Rewind: a counter-clockwise arc with its arrow head. */
export const RewindIcon = () => <Icon><path d="M3.5 8a4.5 4.5 0 1 0 1.3-3.2" /><path d="M4.5 2v3h3" /></Icon>;
/** The camera's lock: a crosshair. */
export const LockedIcon = () => (
  <Icon size={12}><circle cx="8" cy="8" r="3.5" /><path d="M8 1v3M8 12v3M1 8h3M12 8h3" /></Icon>
);
/** Add a body: a plus. */
export const PlusIcon = () => <Icon size={12}><path d="M8 2.5v11M2.5 8h11" /></Icon>;
/** A pin for the quick bar: a pushpin, filled when pinned. */
export const PinIcon = ({ filled = false }: { filled?: boolean }) => (
  <Icon size={14}>
    <path d="M5.5 2.5h5M6.5 2.5v4l-2 2.5h7l-2-2.5v-4" fill={filled ? 'currentColor' : 'none'} />
    <path d="M8 9v4.5" />
  </Icon>
);
/** The phone's menu: three rules. */
export const MenuIcon = () => <Icon><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" /></Icon>;
/** The phone's Bodies tab: a hierarchy (a parent and two children on a rule). */
export const BodiesIcon = () => (
  <Icon size={18}>
    <rect x="2" y="2" width="4" height="4" fill="currentColor" stroke="none" />
    <path d="M4 6v6.5h4M4 9h4" />
    <rect x="9.5" y="7.5" width="3" height="3" />
    <rect x="9.5" y="11" width="3" height="3" />
  </Icon>
);
/** The phone's View tab: stacked layers (the display overlays). */
export const ViewIcon = () => (
  <Icon size={18}><path d="M8 2.5 14 5.5 8 8.5 2 5.5z" /><path d="M2 8.5l6 3 6-3" /><path d="M2 11.2l6 3 6-3" /></Icon>
);
/** The phone's Add tab: a larger plus. */
export const AddIcon = () => <Icon size={18}><path d="M8 2.5v11M2.5 8h11" /></Icon>;
/** Up: expands the time strip into its sheet. */
export const ChevronUp = () => <Icon size={10}><path d="M3.5 10 8 5.5 12.5 10" /></Icon>;
