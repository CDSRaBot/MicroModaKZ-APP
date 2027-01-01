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
  themeParams?: Record<string, string>;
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

export interface ThemeStyleTarget {
  setProperty(name: string, value: string): void;
  removeProperty(name: string): string;
}

const themeProperties: Readonly<Record<string, string>> = {
  bg_color: '--tg-theme-bg-color',
  text_color: '--tg-theme-text-color',
  hint_color: '--tg-theme-hint-color',
  secondary_bg_color: '--tg-theme-secondary-bg-color',
  button_color: '--tg-theme-button-color',
  button_text_color: '--tg-theme-button-text-color',
  link_color: '--tg-theme-link-color',
  section_separator_color: '--tg-theme-section-separator-color',
  destructive_text_color: '--tg-theme-destructive-text-color',
};

export function bindTelegramTheme(
  webApp: TelegramWebApp | undefined,
  target: ThemeStyleTarget,
): () => void {
  if (!webApp) return () => {};

  const applyTheme = (): void => {
    for (const [parameter, property] of Object.entries(themeProperties)) {
      const value = webApp.themeParams?.[parameter];
      if (typeof value === 'string' && value.trim()) {
        target.setProperty(property, value);
      } else {
        target.removeProperty(property);
      }
    }
  };

  applyTheme();
  webApp.onEvent('themeChanged', applyTheme);

  return () => {
    webApp.offEvent('themeChanged', applyTheme);
    for (const property of Object.values(themeProperties)) {
      target.removeProperty(property);
    }
  };
}
