const P: Record<string, string> = {
  map: '<path d="M3.5 6.2 9 4l6 2.2L20.5 4v13.8L15 20l-6-2.2L3.5 20V6.2Z"/><path d="M9 4v13.8M15 6.2V20"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15.5H6.5A2.5 2.5 0 0 0 4 21V5.5Z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20M8 7.5h8M8 11h6"/>',
  volume: '<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4v-5Z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.5a8 8 0 0 1 0 11"/>',
  volumeOff: '<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4v-5Z"/><path d="m16 9 5 6M21 9l-5 6"/>',
  arrow: '<path d="M4.5 12h14M13 6.5l5.5 5.5L13 17.5"/>',
  back: '<path d="M19.5 12h-14M11 6.5 5.5 12l5.5 5.5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  home: '<path d="m3.5 11 8.5-7 8.5 7v8.5a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1V11Z"/>',
  star: '<path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8L12 3Z" fill="currentColor" stroke="none"/>',
  starOutline: '<path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8L12 3Z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 6.8"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2.5"/>',
  play: '<path d="M8 5.5v13l10.5-6.5L8 5.5Z" fill="currentColor" stroke="none"/>',
  download: '<path d="M12 3.5v11M7.5 10.5 12 15l4.5-4.5M4.5 18.5h15"/>',
  upload: '<path d="M12 15.5v-11M7.5 8.5 12 4l4.5 4.5M4.5 18.5h15"/>',
  trash: '<path d="M4.5 6.5h15M9 6.5V4.2h6v2.3M6.5 6.5l1 13h9l1-13M10 10.5v5M14 10.5v5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 10.5v6M12 7.8v.2"/>',
  warn: '<path d="M12 3.5 21 19.5H3L12 3.5Z"/><path d="M12 9.5v4.5M12 16.8v.2"/>',
  install: '<rect x="5" y="2.8" width="14" height="18.4" rx="3"/><path d="M12 7v7M9 11l3 3 3-3M9.5 18h5"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7"/>',
  hint: '<path d="M9 18h6M10 21h4M8.2 14.2A6.5 6.5 0 1 1 15.8 14.2c-.9.8-1.3 1.5-1.3 2.3h-5c0-.8-.4-1.5-1.3-2.3Z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5.2-5.2 2 2-5.2 5.2-2Z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.2l3.2 2"/>',
  sparkle: '<path d="M12 2.5c.5 5.6 2.4 7.5 8 8-5.6.5-7.5 2.4-8 8-.5-5.6-2.4-7.5-8-8 5.6-.5 7.5-2.4 8-8ZM19 16c.2 2 1 2.8 3 3-2 .2-2.8 1-3 3-.2-2-1-2.8-3-3 2-.2 2.8-1 3-3Z" fill="currentColor" stroke="none"/>',
  logout: '<path d="M9.5 4.5H5v15h4.5M14 8l4 4-4 4M18 12H9.5"/>',
  eye: '<path d="M2.8 12S6 6 12 6s9.2 6 9.2 6-3.2 6-9.2 6-9.2-6-9.2-6Z"/><circle cx="12" cy="12" r="2.8"/>',
  flag: '<path d="M6 21V3.5M6 4.5h11l-2.2 4 2.2 4H6"/>',
  jump: '<path d="M12 3.5v11M7.5 8 12 3.5 16.5 8M5 20.5h14"/><path d="m18.8 11.2 1.7 2.8M5.2 11.2 3.5 14"/>',
  chat: '<path d="M4 5.5h16v11H9.5l-5.5 4v-15Z"/><path d="M8 10h8M8 13.2h5.5"/>',
};

export function icon(name: string, size = 20, extraClass = ""): string {
  const body = P[name] ?? P.info;
  return `<svg class="icon ${extraClass}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function brandMark(size = 40): string {
  return `<svg class="brand-mark" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="星芽岛标志">
    <circle cx="32" cy="32" r="30" fill="#FBF7EC"/>
    <g transform="translate(32 32)">
      <ellipse cx="0" cy="-13" rx="11" ry="7" fill="#E8B04A" transform="rotate(0)"/>
      <ellipse cx="15" cy="3" rx="11" ry="7" fill="#4F97C4" transform="rotate(90)"/>
      <ellipse cx="0" cy="18" rx="11" ry="7" fill="#5BA875" transform="rotate(0)"/>
      <ellipse cx="-15" cy="3" rx="11" ry="7" fill="#E8795A" transform="rotate(90)"/>
      <circle r="8" fill="#FBF7EC"/>
      <circle r="3.4" fill="#B47E1E"/>
    </g>
    <path d="M49 44c2-5 5-7 8-7-1 4-3 7-8 7Z" fill="#5BA875"/>
  </svg>`;
}
