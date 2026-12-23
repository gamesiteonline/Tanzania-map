/// <reference types="vite/client" />

declare module 'virtual:local-tiles' {
  /** Names of `.pmtiles` files present in `public/tiles` at dev-server start. */
  const files: string[];
  export default files;
}
