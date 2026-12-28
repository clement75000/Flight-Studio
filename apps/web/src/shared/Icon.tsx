/** Every icon, drawn as lines on a grid of 24. One is only ever beside words, or on a key that has a name. */
const PATHS = {
  bars: 'M5 20v-7M12 20V4M19 20v-11',
  chart: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  chat: 'M4 5h16v11H11l-5 4v-4H4z',
  check: 'M5 12.5l5 5L19 7',
  close: 'M6 6l12 12M18 6L6 18',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  disk: 'M4 13h16v6H4zM4 13l3-8h10l3 8M16 16h.01',
  download: 'M12 4v11M7 11l5 5 5-5M4 20h16',
  film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 12h4M16 12h4',
  flag: 'M6 21V4h12l-3 4.5L18 13H6',
  fold: 'M4 4h16v16H4zM4 15h16M9 8l3 3 3-3',
  folder: 'M3 6h6l2 3h10v10H3z',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  gauge: 'M5 19a9 9 0 1 1 14 0M12 14l4-5',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  keyboard: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8',
  land: 'M3 20h18M4 6l1 6 14 3c1-2-1-3-2-3.5l-3-.7L9 5l-1.5-.4 2 5.4L6 9 5.5 6.4z',
  leave: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  mic: 'M9 4h6v8a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3',
  music:
    'M9 18V5l11-2v13M9 18a3 2.5 0 1 1-6 0 3 2.5 0 0 1 6 0zM20 16a3 2.5 0 1 1-6 0 3 2.5 0 0 1 6 0z',
  next: 'M9 5l7 7-7 7',
  palette:
    'M12 3a9 9 0 1 0 0 18c2 0 2-1.5 1.5-2.5-.6-1.5.4-2.5 2-2.5H18a3 3 0 0 0 3-3c0-5-4-10-9-10zM7.5 12h.01M10 7.5h.01M15 7.5h.01',
  pause: 'M8 5v14M16 5v14',
  pen: 'M4 20l1-4L16 5l3 3L8 19z',
  phone: 'M7 3h10v18H7zM11 18h2',
  play: 'M7 4.5l12 7.5-12 7.5z',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  plus: 'M12 5v14M5 12h14',
  previous: 'M15 5l-7 7 7 7',
  record: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  redo: 'M15 5l5 5-5 5M20 10H9a5 5 0 0 0 0 10h3',
  refresh: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5',
  scissors:
    'M8.2 8.2L20 19M8.2 15.8L20 5M9 6.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM9 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  screen: 'M3 5h18v12H3zM8 21h8M12 17v4',
  search: 'M16.5 10.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM15 15l5 5',
  send: 'M4 4l17 8-17 8 3-8zM7 12h14',
  server: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
  settings:
    'M4 7h8M18 7h2M4 17h2M12 17h8M18 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM12 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  shorts: 'M7 3h10v18H7zM10.5 9v6l4-3z',
  stop: 'M6 6h12v12H6z',
  takeoff: 'M3 20h18M3 11l3 4 14-5c0-2-2-2.5-3.5-2l-3 1L7 6l-1.5.5 4 4-3.5 1.3L4.5 10.5z',
  timer: 'M12 7a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 10.5V14M9 3h6',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  undo: 'M9 5l-5 5 5 5M4 10h11a5 5 0 0 1 0 10h-3',
  unfold: 'M4 4h16v16H4zM4 15h16M9 11l3-3 3 3',
  upload: 'M12 16V5M7 9l5-5 5 5M4 20h16',
  wave: 'M3 10v4M7.5 6v12M12 9v6M16.5 4v16M21 10v4',
  zoomIn: 'M16.5 10.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM15 15l5 5M10.5 8v5M8 10.5h5',
  zoomOut: 'M16.5 10.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM15 15l5 5M8 10.5h5',
} as const;
export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 20 }: { name: IconName; size?: number }) => (
  <svg
    className="icon"
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={PATHS[name]} />
  </svg>
);
