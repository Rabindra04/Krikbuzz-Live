/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional. Full address of the API, for when the web app is not served next to it. */
  readonly VITE_API_URL?: string;
}
