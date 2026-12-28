// Signs that a piece of a packed script belongs to a library and not to the app. Most are names of classes and settings that only the library itself writes.
const SIGNS = [
  // React, Vue and what comes with them
  /Minified React error|react\.dev\/errors|reactjs\.org\/|invariant=|Invariant failed|may be used only in the context of a <Router>|React Router default|vuejs\.org\/|\[Vue warn\]|\bvueuse\b/,
  /\bnuxt-(?:progress|loading|error)\b|__nuxt-error-page|\bnext-(?:route-announcer|error-h1)\b|\bgatsby-focus-wrapper\b|"RouterLink"|"RouterView"/,
  // Collections of ready-made parts for React
  /mui\.com\/|\bMui[A-Z]\w+-|\bant-design|\bprefixCls\b|\bbsPrefix\b|\bchakra-[a-z]+(?:-|__)|\bmantine-[A-Z]|data-headlessui-|\bheadlessui-|data-radix-|\bradix-|\bflowbite-|\breact-aria|\bcssModule:/,
  // … and for Vue
  /\b(?:v|el|q|n)-[a-z]+(?:-[a-z]+)*__[a-z]|\bbv-[\w-]+::|__BVID__|\bnormalizeSlot\(|\bsafeId\(|\bdata-pc-(?:name|section)\b|\bVue-Toastification__|\bmultiselect__|\bvs__[a-z]/,
  // Sliders, calendars, charts, maps, editors, tables and messages
  /\bslick-(?:track|slide|dots)\b|\bswiper-(?:wrapper|slide|button)\b|\breact-slideshow-|\breact-multi-carousel-|\bimage-gallery-|\bcontrol-dots\b|\bcarousel-status\b/,
  /\breact-datepicker__|\bfc-[a-z]+-[a-z]|\brbc-[a-z]|\bvc-[a-z]+-[a-z]|\bflatpickr-|\brecharts-|\bapexcharts-|\bleaflet-(?:pane|control)\b|\bmapboxgl-|\bgm-style\b/,
  /\bw-e-text\b|\bql-(?:editor|toolbar)\b|\btox-[a-z]|\bck-editor__|\bDraftEditor|\bProseMirror\b|\bCodeMirror\b|\bag-(?:root|cell|header)-/,
  /\bToastify__|data-sonner-|\bswal2-|\bReactModal__|\breact-tabs__|\baccordion__|\breact-tel-input\b|\breact-loading-skeleton\b|\blazy-load-image-|\bstar-ratings\b|data-focus-guard|data-rbd-|\breact-select-/,
  // Styles, movement, logins and payments
  /\bframer-motion\b|styled-components|\bemotion\.sh\b|\bfirebaseui-|data-clerk|\bcl-(?:root|card)Box?\b|__PrivateStripeElement|\bpaypal-buttons\b/,
];
export const LIBRARY = new RegExp(SIGNS.map((s) => s.source).join('|'));
