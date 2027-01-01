import type { Locale } from '../api/types.ts';

export interface TelegramServerless {
  call<T>(
    name: string,
    input: Record<string, unknown>,
    callback: (error: unknown, result?: T) => void,
  ): void;
}

export interface TelegramWebApp {
  initData?: string;
  initDataUnsafe?: {
    user?: {
      language_code?: string;
    };
  };
  Serverless?: { call: TelegramServerless['call'] };
  BackButton?: {
    show(): void;
    hide(): void;
    onClick(callback: () => void): void;
    offClick(callback: () => void): void;
  };
  MainButton?: {
    setText(text: string): void;
    show(): void;
    hide(): void;
    enable(): void;
    disable(): void;
    showProgress(leaveActive?: boolean): void;
    hideProgress(): void;
    onClick(callback: () => void): void;
    offClick(callback: () => void): void;
  };
  ready(): void;
  onEvent(eventType: string, callback: () => void): void;
  offEvent(eventType: string, callback: () => void): void;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

export function getTelegramWebApp(): TelegramWebApp | undefined {
  return window.Telegram?.WebApp;
}

export function selectLocale(languageCode?: string): Locale {
  const language = languageCode?.toLowerCase().split('-')[0];
  return language === 'kk' || language === 'en' ? language : 'ru';
}
