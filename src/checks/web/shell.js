// Whether a page is only a frame that a script fills in the browser
export const isShell = (html) => /<(div|main)\s+id=["']?(root|app|__next|___gatsby|q-app|svelte)["']?[^>]*>\s*<\/(div|main)>|<app-root[^>]*>\s*<\/app-root>/i.test(html);
