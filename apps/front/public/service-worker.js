// Minimal service worker so registration succeeds; extend when offline support is needed.
self.addEventListener('install', () => self.skipWaiting())
