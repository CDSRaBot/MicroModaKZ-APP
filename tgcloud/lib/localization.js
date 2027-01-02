const SUPPORTED_LOCALES = Object.freeze(['kk', 'ru', 'en']);
const DEFAULT_LOCALE = 'ru';
const DISPLAY_TIME_ZONE = 'Asia/Almaty';

const LOCALE_TAGS = Object.freeze({
  kk: 'kk-KZ',
  ru: 'ru-KZ',
  en: 'en-US',
});

const SYSTEM_MESSAGES = Object.freeze({
  START_WELCOME: Object.freeze({
    kk: '{catalogName} каталогына қош келдіңіз!',
    ru: 'Добро пожаловать в каталог «{catalogName}»!',
    en: 'Welcome to the “{catalogName}” catalog!',
  }),
  OPEN_MINI_APP: Object.freeze({
    kk: 'Дүкенді ашу',
    ru: 'Открыть магазин',
    en: 'Open shop',
  }),
  MINI_APP_NOT_CONFIGURED: Object.freeze({
    kk: 'Дүкен уақытша қолжетімсіз. Кейінірек қайталап көріңіз.',
    ru: 'Магазин пока недоступен. Попробуйте позже.',
    en: 'The shop is not available yet. Please try again later.',
  }),
  MINI_APP_PRIVATE_CHAT_REQUIRED: Object.freeze({
    kk: 'Дүкенді ашу үшін боттың жеке чатын ашыңыз.',
    ru: 'Чтобы открыть магазин, перейдите в личный чат с ботом.',
    en: 'Open the bot in a private chat to access the store.',
  }),
  INQUIRY_MODE_STATUS: Object.freeze({
    kk: 'Себет сұраулары режимі: {status}',
    ru: 'Режим запросов по корзине: {status}',
    en: 'Cart inquiry mode: {status}',
  }),
  INQUIRY_MODE_ON: Object.freeze({
    kk: 'қосулы',
    ru: 'включён',
    en: 'on',
  }),
  INQUIRY_MODE_OFF: Object.freeze({
    kk: 'өшірулі',
    ru: 'выключен',
    en: 'off',
  }),
  INQUIRY_MODE_ENABLE: Object.freeze({
    kk: 'Сұраулар режимін қосу',
    ru: 'Включить запросы по корзине',
    en: 'Enable cart inquiries',
  }),
  INQUIRY_MODE_DISABLE: Object.freeze({
    kk: 'Сұраулар режимін өшіру',
    ru: 'Выключить запросы по корзине',
    en: 'Disable cart inquiries',
  }),
  INQUIRY_MODE_UPDATED: Object.freeze({
    kk: 'Сұраулар режимі жаңартылды.',
    ru: 'Режим запросов обновлён.',
    en: 'Cart inquiry mode updated.',
  }),
  INQUIRY_MODE_COMMAND: Object.freeze({
    kk: 'Сұраулар режимін басқару үшін жеке чатта /inquiry пәрменін пайдаланыңыз.',
    ru: 'Управляйте режимом запросов в личном чате командой /inquiry.',
    en: 'Manage inquiry mode in the bot private chat with /inquiry.',
  }),
  INQUIRY_CLOSE_SUCCESS: Object.freeze({
    kk: 'Өтініш жабылды.',
    ru: 'Запрос закрыт.',
    en: 'Inquiry closed.',
  }),
  INQUIRY_RETRY_BUTTON: Object.freeze({
    kk: 'Қайталау: {inquiryId}',
    ru: 'Повторить: {inquiryId}',
    en: 'Retry: {inquiryId}',
  }),
  INQUIRY_RETRY_SUMMARY: Object.freeze({
    kk: 'Қайталау аяқталды: {delivered} жіберілді, {failed} қате, {unknown} белгісіз.',
    ru: 'Повтор завершён: доставлено {delivered}, ошибок {failed}, неизвестно {unknown}.',
    en: 'Retry finished: {delivered} delivered, {failed} failed, {unknown} unknown.',
  }),
  INQUIRY_RETRY_NOTHING: Object.freeze({
    kk: 'Қайталауға дайын хабарламалар жоқ.',
    ru: 'Нет уведомлений, доступных для повтора.',
    en: 'There are no eligible notifications to retry.',
  }),
  INQUIRY_ADMIN_REPLY_HINT: Object.freeze({
    kk: 'Жауапты хабарламаның өзіне Reply арқылы жіберіңіз.',
    ru: 'Чтобы ответить покупателю, используйте Reply на уведомление.',
    en: 'Reply directly to the inquiry notification to message the customer.',
  }),
  INQUIRY_RELAY_TAG: Object.freeze({
    kk: 'Өтініш ID: {inquiryId}',
    ru: 'ID запроса: {inquiryId}',
    en: 'Inquiry ID: {inquiryId}',
  }),
  INQUIRY_ACTION_FAILED: Object.freeze({
    kk: 'Әрекетті орындау мүмкін болмады.',
    ru: 'Не удалось выполнить действие.',
    en: 'The action could not be completed.',
  }),
  ADMIN_NOT_AUTHORIZED: Object.freeze({
    kk: 'Әкімші ретінде әрекет етуге рұқсат жоқ.',
    ru: 'У вас нет прав администратора.',
    en: 'You are not authorized as an administrator.',
  }),
  INVALID_DELIVERY_ADDRESS: Object.freeze({
    kk: 'Жеткізу мекенжайы көрсетілмеген.',
    ru: 'Укажите адрес доставки.',
    en: 'Delivery address is required.',
  }),
  INVALID_INPUT: Object.freeze({
    kk: 'Енгізілген деректерді тексеріңіз.',
    ru: 'Проверьте введённые данные.',
    en: 'Please check the submitted data.',
  }),
  INVALID_PHONE_CONSENT: Object.freeze({
    kk: 'Телефон нөмірін пайдалануға келісім беріңіз.',
    ru: 'Подтвердите согласие на использование телефона.',
    en: 'Confirm consent to use the phone number.',
  }),
  INVALID_FULFILMENT: Object.freeze({
    kk: 'Жеткізу түрін тексеріңіз.',
    ru: 'Проверьте способ получения заказа.',
    en: 'Check the fulfilment type.',
  }),
  INVALID_SUBMISSION: Object.freeze({
    kk: 'Тапсырыс кілті жарамсыз.',
    ru: 'Неверный ключ заказа.',
    en: 'The order submission key is invalid.',
  }),
  EMPTY_CART: Object.freeze({
    kk: 'Себетіңіз бос.',
    ru: 'Корзина пуста.',
    en: 'Your cart is empty.',
  }),
  PRICE_CHANGED: Object.freeze({
    kk: 'Тауар бағасы өзгерді.',
    ru: 'Цена товара изменилась.',
    en: 'A product price has changed.',
  }),
  INVALID_PHONE: Object.freeze({
    kk: 'Телефон нөмірі жарамсыз.',
    ru: 'Неверный номер телефона.',
    en: 'The phone number is invalid.',
  }),
  ORDER_NOT_FOUND: Object.freeze({
    kk: 'Тапсырыс табылмады.',
    ru: 'Заказ не найден.',
    en: 'Order not found.',
  }),
  NO_RETRYABLE_DELIVERIES: Object.freeze({
    kk: 'Қайта жіберуге дайын хабарламалар жоқ.',
    ru: 'Нет уведомлений, готовых к повторной отправке.',
    en: 'No notifications are ready for retry.',
  }),
  ORDER_STATUS_UPDATED: Object.freeze({
    kk: 'Тапсырыс мәртебесі жаңартылды: {status}.',
    ru: 'Статус заказа обновлён: {status}.',
    en: 'Order status updated: {status}.',
  }),
  INVALID_STATUS_TRANSITION: Object.freeze({
    kk: 'Тапсырыс мәртебесін бұл күйге өзгертуге болмайды.',
    ru: 'Невозможно изменить статус заказа на это состояние.',
    en: 'This order status transition is not allowed.',
  }),
  ORDER_STATUS_CONFLICT: Object.freeze({
    kk: 'Тапсырыс мәртебесі өзгеріп кетті. Қайта тексеріп көріңіз.',
    ru: 'Статус заказа уже изменился. Проверьте его и повторите попытку.',
    en: 'The order status changed. Review it and try again.',
  }),
  STATUS_PERSISTENCE_FAILED: Object.freeze({
    kk: 'Тапсырыс мәртебесін сақтау мүмкін болмады.',
    ru: 'Не удалось сохранить статус заказа.',
    en: 'The order status could not be saved.',
  }),
  PRODUCT_NOT_FOUND: Object.freeze({
    kk: 'Тауар табылмады.',
    ru: 'Товар не найден.',
    en: 'Product not found.',
  }),
  PRODUCT_HIDDEN: Object.freeze({
    kk: 'Бұл тауар қолжетімсіз.',
    ru: 'Этот товар недоступен.',
    en: 'This product is unavailable.',
  }),
  ORDER_CREATED: Object.freeze({
    kk: 'Тапсырысыңыз қабылданды.',
    ru: 'Ваш заказ принят.',
    en: 'Your order has been received.',
  }),
});

function normalizeLocale(value) {
  if (typeof value !== 'string') return null;
  const language = value.trim().toLowerCase().split(/[-_]/u, 1)[0];
  return SUPPORTED_LOCALES.includes(language) ? language : null;
}

/**
 * Select a supported locale. Explicit customer language wins; otherwise the
 * first supported language in the preference list is used.
 */
export function selectLocale(language, preferences = []) {
  const explicit = normalizeLocale(language);
  if (explicit) return explicit;

  const candidates = typeof preferences === 'string' ? [preferences] : preferences;
  if (Array.isArray(candidates)) {
    for (const candidate of candidates) {
      const selected = normalizeLocale(candidate);
      if (selected) return selected;
    }
  }
  return DEFAULT_LOCALE;
}

export function getMessage(key, language, variables = {}) {
  const locale = selectLocale(language);
  const message = SYSTEM_MESSAGES[key]?.[locale] ?? SYSTEM_MESSAGES.INVALID_INPUT[locale];
  return message.replace(/\{(\w+)\}/gu, (_, name) =>
    Object.hasOwn(variables, name) ? String(variables[name]) : `{${name}}`,
  );
}

export function formatDisplayTime(value, language, options = {}) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError('Invalid date');

  return new Intl.DateTimeFormat(LOCALE_TAGS[selectLocale(language)], {
    ...options,
    dateStyle: 'medium',
    timeStyle: 'short',
    hourCycle: 'h23',
    timeZone: DISPLAY_TIME_ZONE,
  }).format(date);
}

export function getPrimaryProductText(product) {
  if (!product || typeof product !== 'object') {
    throw new TypeError('Product must be an object');
  }
  return {
    name: product.name,
    description: product.description ?? null,
  };
}

export function localizeProduct(product) {
  return {
    ...product,
    ...getPrimaryProductText(product),
  };
}

export {
  DEFAULT_LOCALE,
  DISPLAY_TIME_ZONE,
  SUPPORTED_LOCALES,
  SYSTEM_MESSAGES,
};
