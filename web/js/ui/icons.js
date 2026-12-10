// Встроенные SVG-иконки для кнопок интерфейса (без шрифтов-иконок и внешних файлов).
const S = (body, fill = false) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  stop: S('<rect x="6" y="6" width="12" height="12" rx="2"/>', true),
  amove: S('<circle cx="12" cy="12" r="6.5"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>'),
  patrol: S('<path d="M5 9a7.5 7.5 0 0 1 13-2.5"/><path d="M19 15a7.5 7.5 0 0 1-13 2.5"/><path d="M18.5 2.5v4.5H14"/><path d="M5.5 21.5V17H10"/>'),
  guard: S('<path d="M12 3l7 3v5.5c0 4.4-3 7.8-7 9.5-4-1.7-7-5.1-7-9.5V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>'),
  unload: S('<path d="M12 3v11"/><path d="M7 10l5 5 5-5"/><path d="M4 20h16"/>'),
  rally: S('<path d="M6 21V4"/><path d="M6 4h11l-2.5 4L17 12H6"/>'),
  repeat: S('<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>'),
  upgrade: S('<path d="M6 12l6-6 6 6"/><path d="M6 19l6-6 6 6"/>'),
  sell: S('<circle cx="12" cy="12" r="8.5"/><path d="M14.8 9.2c-.6-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2.1 0 2.9 5.8 1.5 5.8 4.3 0 1.3-1.3 2.2-3 2.2-1.3 0-2.4-.6-3-1.5M12 6v1.8M12 16.2V18"/>'),
  close: S('<path d="M6 6l12 12M18 6L6 18"/>'),
  attack: S('<path d="M14.5 4.5l5 5-9 9H5.5v-5z"/><path d="M12 7l5 5"/>'),
  nuke: S('<circle cx="12" cy="12" r="2.2"/><path d="M12 9.8V3.5a8.5 8.5 0 0 1 7.4 4.3l-5.5 3.2M10.1 13.1l-5.5 3.2a8.5 8.5 0 0 0 7.4 4.2M13.9 13.1l5.5 3.2a8.5 8.5 0 0 1-7.4 4.2"/>'),
  load: S('<path d="M12 21V10"/><path d="M7 14l5-5 5 5"/><path d="M4 4h16"/>'),
};
