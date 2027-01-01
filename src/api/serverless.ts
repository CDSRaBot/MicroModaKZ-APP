import { createApiClient, type EndpointCall } from './client.ts';
import type { ApiClient } from './types.ts';
import type { TelegramWebApp } from '../host/telegram.ts';

export function createServerlessClient(webApp: TelegramWebApp | undefined): ApiClient | null {
  if (!webApp?.initData?.trim() || typeof webApp.Serverless?.call !== 'function') return null;

  const call: EndpointCall = <T>(name: string, input: Record<string, unknown>) =>
    new Promise<T>((resolve, reject) => {
      webApp.Serverless?.call<T>(name, input, (error, result) => {
        if (error) {
          reject(error);
          return;
        }
        if (result === undefined) {
          reject(new Error('The endpoint returned no result.'));
          return;
        }
        resolve(result);
      });
    });

  return createApiClient(call);
}
