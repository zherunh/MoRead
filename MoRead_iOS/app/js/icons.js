window.MR = window.MR || {};

(function () {
  const P = {
    library: '<path d="M4 19.2V6.6c0-.7.4-1.2 1-1.4l3.6-1.2v15.3L5 20.6c-.5.2-1-.2-1-.6Z"/><path d="M8.6 4 13 5.1v14.7L8.6 18.6"/><path d="M13 5.1l5-1.1c.6-.1 1 .3 1 .9v13.6l-6 1.3"/><path d="M19 5.2v13.9"/>',
    read: '<path d="M3.5 5.8c3.4-1.2 6.5-.7 8.5 1.1v13.2c-2-1.8-5.1-2.3-8.5-1.1V5.8Z"/><path d="M20.5 5.8c-3.4-1.2-6.5-.7-8.5 1.1v13.2c2-1.8 5.1-2.3 8.5-1.1V5.8Z"/>',
    chart: '<path d="M4 20V4"/><path d="M4 20h16"/><rect x="7" y="12" width="3" height="5" rx=".6"/><rect x="12" y="8" width="3" height="9" rx=".6"/><rect x="17" y="5" width="3" height="12" rx=".6"/>',
    settings: '<path d="M4 7h8m4 0h4M4 12h3m4 0h9M4 17h10m4 0h2"/><circle cx="14" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="16" cy="17" r="2"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.4 15.4 4.6 4.6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
    back: '<path d="M19 12H5m0 0 6-6m-6 6 6 6"/>',
    left: '<path d="m14.5 6-6 6 6 6"/>',
    right: '<path d="m9.5 6 6 6-6 6"/>',
    down: '<path d="m6 9.5 6 6 6-6"/>',
    up: '<path d="m6 14.5 6-6 6 6"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none"/>',
    bookmark: '<path d="M6 4.5h12v16l-6-4.2-6 4.2v-16Z"/>',
    bookmarkFill: '<path d="M6 4.5h12v16l-6-4.2-6 4.2v-16Z" fill="currentColor"/>',
    type: '<path d="M3 18 8 6l5 12M5.2 13.5h5.6"/><path d="M15.5 10H21M18.2 10v8"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8"/>',
    eye: '<path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12Z"/><circle cx="12" cy="12" r="2.8"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    play: '<path d="M8 5.5 19 12 8 18.5v-13Z"/>',
    trash: '<path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
    edit: '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z"/><path d="m13.5 7.5 3 3"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
    upload: '<path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5"/><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    download: '<path d="M12 4v12m0 0 4.5-4.5M12 16l-4.5-4.5"/><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    folder: '<path d="M3.5 6.5h6l2 2h9v10a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-12Z"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.6"/>',
    star: '<path d="m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8L12 3.8Z"/>',
    starFill: '<path d="m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8L12 3.8Z" fill="currentColor"/>',
    note: '<path d="M5 4.5h14v11l-4.5 4.5H5v-15Z"/><path d="M14.5 20v-4.5H19M8.5 9h7M8.5 12.5h4"/>',
    notes: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 3.5v17M12 8h4M12 12h4M12 16h2.5"/>',
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="1.5"/><path d="M15.5 8.5v-3a1 1 0 0 0-1-1h-10a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    quote: '<path d="M9.5 6.5H5.8A2.3 2.3 0 0 0 3.5 8.8v3.4a2.3 2.3 0 0 0 2.3 2.3h1.5c0 2-1 3.1-2.8 3.8M20.5 6.5h-3.7a2.3 2.3 0 0 0-2.3 2.3v3.4a2.3 2.3 0 0 0 2.3 2.3h1.5c0 2-1 3.1-2.8 3.8"/>',
    palette: '<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.4 0 2-.9 2-1.9 0-1.5-1.6-1.7-1.6-3 0-1 .8-1.7 2-1.7h1.6a4.5 4.5 0 0 0 4.5-4.5c0-3.3-3.8-5.9-8.5-5.9Z"/><circle cx="7.7" cy="10.2" r="1"/><circle cx="10.2" cy="7.2" r="1"/><circle cx="14" cy="7.2" r="1"/><circle cx="16.6" cy="10" r="1"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    flame: '<path d="M12 21c3.9 0 6.5-2.4 6.5-6 0-4.5-4-7.5-6-11.5-1 3-4 4.5-4 8 0 1.2.4 2.1 1 2.8-.7.6-1.5 1.6-1.5 3.2 0 2.3 1.6 3.5 4 3.5Z"/><path d="M12 21c-1.7 0-3-1-3-2.8 0-1.9 1.6-2.7 3-5.2 1 1.7 3 2.8 3 5.2 0 1.8-1.3 2.8-3 2.8Z"/>',
    fullscreen: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
    shrink: '<path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/>',
    external: '<path d="M14 4h6v6M20 4l-8 8"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    eyeSlash: '<path d="M4 4l16 16"/><path d="M9.5 5.7A9.8 9.8 0 0 1 12 5.4c5 0 8.5 4.1 9.4 5.6a2 2 0 0 1 0 2c-.5.8-1.6 2.3-3.2 3.5M6.1 7.7C4.5 8.9 3.4 10.4 2.9 11.2a2 2 0 0 0 0 2C3.8 14.7 7.3 18.8 12 18.8c1 0 2-.2 2.9-.5"/><path d="M10 10.2a2.7 2.7 0 0 0 3.8 3.8"/>',
    drop: '<path d="M12 3.5c3.6 4 6.5 7.3 6.5 10.6a6.5 6.5 0 0 1-13 0C5.5 10.8 8.4 7.5 12 3.5Z"/>',
    sparkle: '<path d="M12 3.2 13.8 8.4 19 10.2l-5.2 1.8L12 17.2l-1.8-5.2L5 10.2l5.2-1.8L12 3.2Z"/><path d="m18.8 15 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z"/>',
    send: '<path d="M20.5 3.5 10.2 13.8M20.5 3.5l-6.4 17-3.9-6.7-6.7-3.9 17-6.4Z"/>',
    rss: '<path d="M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14"/><circle cx="6" cy="18" r="1.5" fill="currentColor" stroke="none"/>',
    share: '<circle cx="6" cy="12" r="2.4"/><circle cx="17.5" cy="5.5" r="2.4"/><circle cx="17.5" cy="18.5" r="2.4"/><path d="m8.2 10.8 7-4.2M8.2 13.2l7 4.2"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-1.6 5.6"/><path d="M20 4.6V11h-6.2"/>',
    wifi: '<path d="M3 9.5a13.5 13.5 0 0 1 18 0M6.2 13a9 9 0 0 1 11.6 0M9.3 16.4a4.2 4.2 0 0 1 5.4 0"/><circle cx="12" cy="19.5" r="1.2" fill="currentColor" stroke="none"/>',
    slider: '<path d="M4 7h9m4 0h3M4 12h3m4 0h9M4 17h11m4 0h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
    'prev-ch': '<path d="M6 5v14"/><path d="m18 6-8 6 8 6V6Z"/>',
    'next-ch': '<path d="M18 5v14"/><path d="m6 6 8 6-8 6V6Z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5"/>',
    palette2: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M3.5 12h17"/>',
    image: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="8.5" cy="10" r="1.6"/><path d="m4 17 5-4.5 4 3.5 3-2.5 4.5 3.5"/>',
    font: '<path d="M5 19 10 5h1.5L16 19M6.8 14.5h7.4"/><path d="M18 10.5c1.8 0 3 1.1 3 2.9V19h-2v-1.1c-.5.8-1.4 1.3-2.5 1.3-1.6 0-2.7-.9-2.7-2.3 0-1.6 1.3-2.5 3.5-2.5H19c0-1-.6-1.6-1.5-1.6-.7 0-1.3.3-1.6.9l-1.6-.6c.6-1.4 1.9-2.1 3.7-2.1Z"/>',
    shield: '<path d="M12 3.5 5 6.2v5.3c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6.2L12 3.5Z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
    clock2: '<path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z"/><path d="M12 7v5l3.5 2"/>',
    bookSmall: '<path d="M4 5.5h6a2 2 0 0 1 2 2V19a2 2 0 0 0-2-2H4V5.5ZM20 5.5h-6a2 2 0 0 0-2 2V19a2 2 0 0 1 2-2h6V5.5Z"/>',
    random: '<path d="M4 7h3l10 10h3M4 17h3l10-10h3"/><path d="m17 4 3 3-3 3M17 14l3 3-3 3"/>',
    tag: '<path d="M3.5 11.5V5a1.5 1.5 0 0 1 1.5-1.5h6.5l9 9-8 8-9-9Z"/><circle cx="8" cy="8" r="1.4"/>',
  };
  P.books = P.library;
  P.gear = P.settings;
  P.chev = P.right;
  P.notebook = P.notes;

  MR.icon = function (name, cls) {
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  };

  MR.mountSprite = function () {
    const root = document.getElementById("spriteRoot");
    if (!root) return;
    root.innerHTML = '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' +
      Object.entries(P).map(function (kv) {
        return '<symbol id="i-' + kv[0] + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + kv[1] + '</symbol>';
      }).join("") + '</svg>';
  };
})();