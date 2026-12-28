/// <reference types="vite/client" />

import 'react';

declare module 'react' {
  interface InputHTMLAttributes<T> {
    /** Native switch control — Safari; checkbox elsewhere until wider support. */
    switch?: boolean;
  }

  interface DialogHTMLAttributes<T> {
    /** Light-dismiss / Esc policy for `<dialog>`. */
    closedby?: 'any' | 'closerequest' | 'none';
  }
}

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string;
  readonly VITE_APK_URL?: string;
  // Desktop installer links shown on the home page (web/DESKTOP.md).
  readonly VITE_DESKTOP_LINUX_URL?: string;
  readonly VITE_DESKTOP_LINUX_APPIMAGE_URL?: string;
  readonly VITE_DESKTOP_WINDOWS_URL?: string;
  readonly VITE_GOOGLE_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
