// Small stroke icons (currentColor), drawn for this view.
import type { ComponentChildren } from 'preact';

const Svg = ({ children, size = 16 }: { children: ComponentChildren; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const ChevronLeft = () => <Svg><path d="M15 18l-6-6 6-6" /></Svg>;
export const ChevronRight = () => <Svg><path d="M9 18l6-6-6-6" /></Svg>;
export const RefreshIcon = () => (
  <Svg size={14}>
    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
    <path d="M21 4v5h-5" />
  </Svg>
);
export const CloseIcon = () => <Svg size={18}><path d="M18 6L6 18M6 6l12 12" /></Svg>;
export const ExternalIcon = () => (
  <Svg size={13}>
    <path d="M14 4h6v6" />
    <path d="M20 4l-9 9" />
    <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </Svg>
);
export const PinIcon = () => (
  <Svg size={13}>
    <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </Svg>
);
export const ClockIcon = () => (
  <Svg size={13}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);
export const FolderIcon = () => (
  <Svg size={15}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Svg>
);
export const NavIcon = () => (
  <Svg size={15}>
    <path d="M3 11l18-8-8 18-2-8z" />
  </Svg>
);
