import { mountApp } from './app.ts';
import { createFixtureClient } from './api/fixtures.ts';
import { createServerlessClient } from './api/serverless.ts';
import { getTelegramWebApp, selectLocale } from './host/telegram.ts';
import { messages } from './i18n/messages.ts';
import './styles.css';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('App root element was not found.');

const demo = import.meta.env.MODE === 'demo';
const host = demo ? undefined : getTelegramWebApp();
const demoFlow = demo && new URLSearchParams(window.location.search).get('flow');

if (!demo && !host) {
  const shell = document.createElement('main');
  shell.className = 'host-required';
  const message = document.createElement('p');
  message.textContent = messages.ru.unavailableHost;
  shell.append(message);
  root.replaceChildren(shell);
} else {
  const locale = selectLocale(host?.initDataUnsafe?.user?.language_code);
  const client = demo
    ? createFixtureClient({ checkoutMode: demoFlow === 'inquiry' ? 'inquiry' : 'order' })
    : createServerlessClient(host);

  if (!client) {
    const shell = document.createElement('main');
    shell.className = 'host-required';
    const message = document.createElement('p');
    message.textContent = messages[locale].unavailableHost;
    shell.append(message);
    root.replaceChildren(shell);
  } else {
    mountApp({ root, api: client, locale, host });
    host?.ready();
  }
}
