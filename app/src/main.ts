import { App } from "./app";

declare global {
  interface Window {
    __xingyaApp?: App;
  }
}

function start(): void {
  const app = new App();
  window.__xingyaApp = app;
  void app.boot();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start, { once: true });
} else {
  start();
}

// Offline cache is only registered for production builds. Paths are derived
// from the document base so the app works at a GitHub Pages project subpath.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const swUrl = new URL("sw.js", document.baseURI);
    const scope = new URL("./", document.baseURI).pathname;
    navigator.serviceWorker
      .register(swUrl, { scope })
      .then((registration) => {
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") void registration.update().catch(() => undefined);
        });
      })
      .catch((err) => {
        console.warn("Service worker registration failed; the app still works online.", err);
      });
  });
}

// Surface unexpected errors in the console without breaking play; the UI keeps
// its own friendly error states for boot and save failures.
window.addEventListener("unhandledrejection", (event) => {
  console.error("Unhandled promise rejection:", event.reason);
});
