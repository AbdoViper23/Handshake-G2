import { defineConfig } from 'vite'

export default defineConfig({
  // VITE_* values live in the repo-root .env. Only VITE_-prefixed (public) values reach the client bundle.
  envDir: '../..',
  // Relative asset paths: the same build runs inside the .ehpk and under /preview/ on the server.
  base: './',
  server: { host: true, port: 5173 },
  build: { target: 'es2022' },
})
