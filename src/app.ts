import type {
  ApiClient,
  CartResponse,
  CheckoutMode,
  CatalogProduct,
  InquiryOutcome,
  Locale,
  OrderConfirmation,
} from './api/types.ts';
import { imageCredits } from './api/demo-images.ts';
import { bindTelegramTheme, type TelegramWebApp } from './host/telegram.ts';
import { messages } from './i18n/messages.ts';
import type { RequestState, View } from './state/navigation.ts';
import {
  normalizeCheckoutPhone,
  validateCheckoutDraft,
  type CheckoutDraft,
  type CheckoutField,
} from './state/checkout.ts';
import { createSubmissionManager } from './state/submission.ts';
import { isConfirmedInquiryOutcome } from './state/inquiry.ts';
import { UiApiError } from './api/client.ts';
import { changeCartQuantity } from './ui/cart-quantity.ts';
import { observeLazyImages } from './ui/lazy-images.ts';
import {
  canSubmitCart,
  isCartItemAvailable,
  runCartMutation,
} from './state/cart.ts';
import { addProductToCart, applyAddedCartChoice } from './state/product-cart.ts';

export function catalogDisplayState(request: RequestState, productCount: number): 'loading' | 'error' | 'empty' | 'populated' {
  if (request === 'loading') return 'loading';
  if (request === 'error') return 'error';
  return productCount === 0 ? 'empty' : 'populated';
}

interface AppOptions {
  root: HTMLElement;
  api: ApiClient;
  locale: Locale;
  host?: TelegramWebApp;
}

export function mountApp({ root, api, locale, host }: AppOptions): () => void {
  const text = messages[locale];
  const stopThemeChanges = bindTelegramTheme(host, document.documentElement.style);
  let submission: ReturnType<typeof createSubmissionManager> | null = null;
  let inquirySubmission: ReturnType<typeof createSubmissionManager> | null = null;
  try {
    const storage = window.sessionStorage;
    submission = createSubmissionManager(storage);
    inquirySubmission = createSubmissionManager(storage, undefined, 'inquiry');
  } catch {
    // Checkout remains available, but submissions need durable retry protection.
  }
  const state: {
    view: View;
    products: CatalogProduct[];
    cart: CartResponse;
    selected: CatalogProduct | null;
    catalogRequest: RequestState;
    cartRequest: RequestState;
    cartMutationPending: boolean;
    cartMutationError: string | null;
    checkoutDraft: CheckoutDraft;
    checkoutFieldError: CheckoutField | null;
    checkoutMode: CheckoutMode | null;
    checkoutConfigRequest: RequestState;
    checkoutError: string | null;
    checkoutPending: boolean;
    checkoutUncertain: boolean;
    checkoutRecovery: boolean;
    confirmation: OrderConfirmation | null;
    inquiryConfirmation: InquiryOutcome | null;
  } = {
    view: 'catalog',
    products: [],
    cart: { items: [], total_kzt: 0 },
    selected: null,
    catalogRequest: 'loading',
    cartRequest: 'idle',
    cartMutationPending: false,
    cartMutationError: null,
    checkoutDraft: {
      phone: '',
      phoneConsentConfirmed: false,
      fulfilmentType: 'pickup',
      address: '',
      comment: '',
    },
    checkoutFieldError: null,
    checkoutMode: null,
    checkoutConfigRequest: 'idle',
    checkoutError: null,
    checkoutPending: false,
    checkoutUncertain: false,
    checkoutRecovery: false,
    confirmation: null,
    inquiryConfirmation: null,
  };

  let stopObserving = (): void => {};
  let mainButtonHandler: (() => void) | null = null;
  let backButtonHandler: (() => void) | null = null;
  const numberFormat = new Intl.NumberFormat(locale === 'kk' ? 'kk-KZ' : `${locale}-KZ`, {
    style: 'currency',
    currency: 'KZT',
    maximumFractionDigits: 0,
  });
  const price = (amount: number): string => numberFormat.format(amount);

  const element = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    value?: string,
  ): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  };

  const clearHostControls = (): void => {
    if (backButtonHandler) host?.BackButton?.offClick(backButtonHandler);
    backButtonHandler = null;
    host?.BackButton?.hide();
    if (mainButtonHandler) host?.MainButton?.offClick(mainButtonHandler);
    mainButtonHandler = null;
    host?.MainButton?.hide();
  };

  const clearRoot = (): HTMLElement => {
    stopObserving();
    clearHostControls();
    root.replaceChildren();
    const shell = element('main', 'app-shell');
    root.append(shell);
    return shell;
  };

  const defaultBack = (): void => {
    state.view = 'catalog';
    state.selected = null;
    render();
  };

  const renderHeader = (
    shell: HTMLElement,
    options: { back?: boolean; onBack?: () => void } = {},
  ): HTMLElement => {
    const header = element('header', 'topbar');
    const brand = element('button', 'brand', text.title);
    brand.type = 'button';
    brand.setAttribute('aria-label', text.title);
    brand.addEventListener('click', () => {
      state.view = 'catalog';
      state.selected = null;
      render();
    });
    header.append(brand);
    const right = element('div', 'topbar-actions');
    if (options.back) {
      const back = element('button', 'icon-button back-button', '‹');
      back.type = 'button';
      back.setAttribute('aria-label', text.back);
      back.addEventListener('click', options.onBack ?? defaultBack);
      right.append(back);
    }
    const cartButton = element('button', 'cart-button');
    cartButton.type = 'button';
    const cartLabel = element('span', '', text.cart);
    const cartCount = element('span', 'cart-count', String(state.cart.items.reduce((sum, item) => sum + item.quantity, 0)));
    cartButton.append(cartLabel, cartCount);
    cartButton.addEventListener('click', () => {
      state.view = 'cart';
      void loadCart();
    });
    right.append(cartButton);
    header.append(right);
    shell.append(header);
    return header;
  };

  const renderStatus = (shell: HTMLElement, message: string, retry?: () => void): void => {
    const status = element('section', 'status-panel');
    status.setAttribute('role', 'status');
    status.append(element('p', 'status-message', message));
    if (retry) {
      const button = element('button', 'button button-primary', text.retry);
      button.type = 'button';
      button.addEventListener('click', retry);
      status.append(button);
    }
    shell.append(status);
  };

  const renderCatalog = (): void => {
    const shell = clearRoot();
    renderHeader(shell);
    const intro = element('section', 'collection-intro');
    intro.append(
      element('p', 'eyebrow', 'MICROMODA • KZ'),
      element('h1', 'collection-title', text.collection),
      element('p', 'collection-note', text.collectionNote),
    );
    shell.append(intro);

    const displayState = catalogDisplayState(state.catalogRequest, state.products.length);
    if (displayState === 'loading') {
      renderStatus(shell, text.loading);
      return;
    }
    if (displayState === 'error') {
      renderStatus(shell, text.error, () => void loadCatalog());
      return;
    }
    if (displayState === 'empty') {
      renderStatus(shell, text.empty);
      return;
    }

    const grid = element('section', 'product-grid');
    grid.setAttribute('aria-label', text.collection);
    for (const product of state.products) {
      const card = element('button', 'product-card');
      card.type = 'button';
      card.setAttribute('aria-label', `${product.name}, ${price(product.price_kzt)}`);
      const figure = element('span', 'product-image-frame');
      const placeholder = element('span', 'image-placeholder', 'MM');
      placeholder.setAttribute('aria-hidden', 'true');
      figure.append(placeholder);
      if (product.images[0]?.url) {
        const image = element('img', 'product-image');
        image.dataset.src = product.images[0].url;
        image.alt = product.name;
        image.decoding = 'async';
        image.addEventListener('error', () => {
          image.classList.add('is-broken');
          image.removeAttribute('src');
        });
        figure.append(image);
      }
      figure.append(element('span', 'stock-badge', product.available ? text.inStock : text.unavailable));
      const details = element('span', 'product-card-details');
      details.append(
        element('span', 'product-name', product.name),
        element('span', 'product-price', price(product.price_kzt)),
      );
      card.append(figure, details);
      card.addEventListener('click', () => {
        state.selected = product;
        state.view = 'detail';
        render();
      });
      grid.append(card);
    }
    shell.append(grid);
    const credits = element('footer', 'photo-credits');
    const disclosure = element('details', 'credits-disclosure');
    disclosure.append(element('summary', '', text.photoCredits));
    const creditList = element('ul', 'credits-list');
    for (const credit of imageCredits) {
      const item = element('li');
      const titleLink = element('a', '', credit.title);
      titleLink.href = credit.page;
      titleLink.target = '_blank';
      titleLink.rel = 'noreferrer';
      const licenseLink = element('a', '', credit.license);
      licenseLink.href = credit.licenseUrl;
      licenseLink.target = '_blank';
      licenseLink.rel = 'noreferrer';
      item.append(
        titleLink,
        document.createTextNode(` — ${credit.creator}, `),
        licenseLink,
      );
      creditList.append(item);
    }
    disclosure.append(creditList);
    credits.append(disclosure);
    shell.append(credits);
    stopObserving = observeLazyImages(grid);
  };

  const setupBackButton = (onBack: () => void = defaultBack): void => {
    if (!host?.BackButton) return;
    const handleBack = onBack;
    backButtonHandler = handleBack;
    host.BackButton.onClick(handleBack);
    host.BackButton.show();
  };

  const addSelectedProduct = async (): Promise<void> => {
    const product = state.selected;
    if (!product || !product.available) return;
    const button = host?.MainButton;
    button?.disable();
    button?.showProgress();
    const localButton = root.querySelector<HTMLButtonElement>('[data-order-button]');
    if (localButton) {
      localButton.disabled = true;
      localButton.textContent = text.loading;
    }
    try {
      state.cart = await addProductToCart(
        product,
        locale,
        (productId, quantity, language) => api.addToCart(productId, quantity, language),
      );
      render();
      showAddedChoice();
    } catch {
      renderDetail(text.requestError);
    } finally {
      button?.hideProgress();
      button?.enable();
    }
  };

  const showAddedChoice = (): void => {
    const dialog = element('dialog', 'added-dialog');
    dialog.setAttribute('aria-label', text.added);
    dialog.append(element('p', 'added-message', text.added));
    const actions = element('div', 'dialog-actions');
    const continueButton = element('button', 'button button-secondary', text.continue);
    continueButton.type = 'button';
    continueButton.addEventListener('click', () => {
      dialog.close();
      applyAddedCartChoice(state, 'continue');
      render();
    });
    const openCart = element('button', 'button button-primary', text.openCart);
    openCart.type = 'button';
    openCart.addEventListener('click', () => {
      dialog.close();
      applyAddedCartChoice(state, 'cart');
      void loadCart();
    });
    actions.append(continueButton, openCart);
    dialog.append(actions);
    root.append(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  };

  const renderDetail = (errorMessage?: string): void => {
    const product = state.selected;
    if (!product) {
      state.view = 'catalog';
      render();
      return;
    }
    const shell = clearRoot();
    renderHeader(shell, { back: true });
    setupBackButton();

    const detail = element('article', 'product-detail');
    detail.append(element('p', 'eyebrow detail-eyebrow', text.productDetails));
    detail.append(element('h1', 'detail-title', product.name));
    const gallery = element('div', 'detail-gallery');
    gallery.setAttribute('aria-label', product.name);
    if (product.images.length === 0) {
      const placeholder = element('div', 'image-placeholder detail-placeholder', 'MM');
      placeholder.setAttribute('aria-hidden', 'true');
      gallery.append(placeholder);
    } else {
      for (const [index, imageData] of product.images.entries()) {
        const frame = element('figure', 'detail-image-frame');
        const placeholder = element('span', 'image-placeholder', 'MM');
        placeholder.setAttribute('aria-hidden', 'true');
        frame.append(placeholder);
        if (imageData.url) {
          const image = element('img', 'detail-image');
          image.src = imageData.url;
          image.alt = `${product.name} — ${index + 1}`;
          image.decoding = 'async';
          image.addEventListener('error', () => {
            image.classList.add('is-broken');
            image.removeAttribute('src');
          });
          frame.append(image);
        }
        gallery.append(frame);
      }
    }
    detail.append(gallery);

    const info = element('section', 'detail-info');
    const priceRow = element('div', 'detail-price-row');
    priceRow.append(
      element('span', 'detail-price', price(product.price_kzt)),
      element('span', 'stock-label', `• ${product.available ? text.inStock : text.unavailable}`),
    );
    info.append(priceRow);
    if (product.description) {
      info.append(
        element('h2', 'section-title', text.description),
        element('p', 'detail-description', product.description),
      );
    }
    const attributes = Object.entries(product.attributes);
    if (attributes.length > 0) {
      info.append(element('h2', 'section-title', text.characteristics));
      const facts = element('dl', 'product-facts');
      for (const [name, value] of attributes) {
        facts.append(
          element('dt', '', name),
          element('dd', '', value === null ? '—' : String(value)),
        );
      }
      info.append(facts);
    }
    detail.append(info);
    if (errorMessage) {
      const alert = element('p', 'inline-error', errorMessage);
      alert.setAttribute('role', 'alert');
      detail.append(alert);
    }
    shell.append(detail);

    if (product.available && host?.MainButton) {
      host.MainButton.setText(text.order);
      host.MainButton.show();
      const click = (): void => { void addSelectedProduct(); };
      host.MainButton.onClick(click);
      mainButtonHandler = click;
    } else if (product.available) {
      const actionArea = element('div', 'bottom-action-area');
      const orderButton = element('button', 'button button-primary bottom-action');
      orderButton.type = 'button';
      orderButton.dataset.orderButton = 'true';
      orderButton.textContent = text.order;
      orderButton.addEventListener('click', () => void addSelectedProduct());
      actionArea.append(orderButton);
      shell.append(actionArea);
    }
  };

  const loadCart = async (): Promise<void> => {
    state.cartRequest = 'loading';
    state.cartMutationError = null;
    renderCart();
    try {
      state.cart = await api.getCart(locale);
      state.cartRequest = 'success';
    } catch {
      state.cartRequest = 'error';
    } finally {
      if (state.view === 'cart') renderCart();
    }
  };

  const mutateCart = async (mutation: () => Promise<CartResponse>): Promise<void> => {
    if (state.cartMutationPending) return;
    const mutationResult = runCartMutation(state, mutation, text.cartUpdateError);
    renderCart();
    await mutationResult;
    if (state.view === 'cart') renderCart();
  };

  const showContinueShopping = (shell: HTMLElement): void => {
    const button = element('button', 'button button-secondary continue-shopping', text.continueShopping);
    button.type = 'button';
    button.addEventListener('click', () => {
      state.view = 'catalog';
      state.selected = null;
      render();
    });
    shell.append(button);
  };

  const checkoutBack = (): void => {
    state.view = 'cart';
    renderCart();
  };

  const loadCheckoutConfiguration = async (): Promise<void> => {
    state.checkoutConfigRequest = 'loading';
    state.checkoutMode = null;
    state.checkoutError = null;
    renderCheckout();
    let mode: CheckoutMode;
    try {
      const configuration = await api.getCheckoutMode(locale);
      if (configuration.mode !== 'order' && configuration.mode !== 'inquiry') {
        throw new Error('Checkout configuration returned an unsupported mode.');
      }
      mode = configuration.mode;
    } catch {
      state.checkoutConfigRequest = 'error';
      state.checkoutError = text.checkoutConfigError;
      if (state.view === 'checkout') renderCheckout();
      return;
    }

    state.checkoutMode = mode;
    state.checkoutConfigRequest = 'success';
    const activeSubmission = mode === 'inquiry' ? inquirySubmission : submission;
    if (!activeSubmission) {
      state.checkoutRecovery = false;
      state.checkoutError = text.submissionStorageError;
    } else {
      try {
        state.checkoutRecovery = activeSubmission.getCurrent() !== null;
      } catch {
        state.checkoutRecovery = false;
        state.checkoutError = text.submissionStorageError;
      }
    }
    if (state.view === 'checkout') renderCheckout();
  };

  const beginCheckout = (): void => {
    if (!canSubmitCart(state.cart, state.products)) return;
    state.checkoutFieldError = null;
    state.checkoutUncertain = false;
    state.checkoutError = null;
    state.checkoutRecovery = false;
    state.view = 'checkout';
    state.checkoutConfigRequest = 'loading';
    state.checkoutMode = null;
    renderCheckout();
    void loadCheckoutConfiguration();
  };

  const fieldMessage = (field: CheckoutField): string => {
    if (field === 'phone') return text.phoneError;
    if (field === 'phoneConsentConfirmed') return text.consentError;
    if (field === 'fulfilmentType') return text.fulfilmentError;
    return text.addressError;
  };

  const serverField = (field: string | undefined): CheckoutField | null => {
    if (field === 'phone') return 'phone';
    if (field === 'phone_consent' || field === 'phone_consent.confirmed') return 'phoneConsentConfirmed';
    if (field === 'fulfilment.type') return 'fulfilmentType';
    if (field === 'fulfilment.address') return 'address';
    return null;
  };

  const submitOrder = async (): Promise<void> => {
    if (state.checkoutPending || !canSubmitCart(state.cart, state.products)) return;
    if (!submission) {
      state.checkoutError = text.submissionStorageError;
      renderCheckout();
      return;
    }
    const invalidField = validateCheckoutDraft(state.checkoutDraft);
    if (invalidField) {
      state.checkoutFieldError = invalidField;
      state.checkoutError = null;
      renderCheckout();
      root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${invalidField}"]`)?.focus();
      return;
    }

    const normalizedPhone = normalizeCheckoutPhone(state.checkoutDraft.phone);
    if (!normalizedPhone) return;
    let submissionId: string;
    try {
      submissionId = submission.getOrCreate();
    } catch {
      state.checkoutError = text.submissionStorageError;
      renderCheckout();
      return;
    }
    state.checkoutPending = true;
    state.checkoutFieldError = null;
    state.checkoutError = null;
    renderCheckout();

    try {
      const confirmation = await api.createOrder({
        submission_id: submissionId,
        phone: normalizedPhone,
        phone_consent: { confirmed: true, source: 'explicit' },
        fulfilment: {
          type: state.checkoutDraft.fulfilmentType,
          address: state.checkoutDraft.fulfilmentType === 'delivery'
            ? state.checkoutDraft.address.trim()
            : null,
          comment: state.checkoutDraft.comment.trim() || null,
        },
        language: locale,
      });
      state.confirmation = confirmation;
      submission.clear();
      state.checkoutDraft = {
        phone: '',
        phoneConsentConfirmed: false,
        fulfilmentType: 'pickup',
        address: '',
        comment: '',
      };
      state.checkoutRecovery = false;
      state.checkoutUncertain = false;
      state.view = 'confirmation';
    } catch (error) {
      const endpointError = error instanceof UiApiError && error.code;
      state.checkoutUncertain = !endpointError;
      state.checkoutRecovery = true;
      state.checkoutError = endpointError
        ? error.message
        : text.orderUncertain;
      state.checkoutFieldError = error instanceof UiApiError
        ? serverField(error.field)
        : null;
    } finally {
      state.checkoutPending = false;
      if (state.view === 'confirmation') renderConfirmation();
      else if (state.view === 'checkout') renderCheckout();
    }
  };

  const submitInquiry = async (): Promise<void> => {
    if (state.checkoutPending || state.checkoutMode !== 'inquiry'
      || !canSubmitCart(state.cart, state.products)) return;
    if (!inquirySubmission) {
      state.checkoutError = text.submissionStorageError;
      renderCheckout();
      return;
    }
    let submissionId: string;
    try {
      submissionId = inquirySubmission.getOrCreate();
    } catch {
      state.checkoutError = text.submissionStorageError;
      renderCheckout();
      return;
    }

    state.checkoutPending = true;
    state.checkoutError = null;
    state.checkoutUncertain = false;
    state.checkoutRecovery = true;
    renderCheckout();
    try {
      const outcome = await api.createInquiry({ submission_id: submissionId, language: locale });
      if (!isConfirmedInquiryOutcome(outcome, submissionId)) {
        throw new Error('Inquiry outcome did not confirm persistence and publication state.');
      }
      inquirySubmission.clear();
      state.inquiryConfirmation = outcome;
      state.checkoutRecovery = false;
      state.checkoutUncertain = false;
      state.view = 'inquiry-confirmation';
    } catch (error) {
      const endpointError = error instanceof UiApiError && error.code ? error : null;
      state.checkoutUncertain = !endpointError;
      state.checkoutRecovery = true;
      if (!endpointError) state.checkoutError = text.inquiryUncertain;
      else if (endpointError.code === 'ACTIVE_INQUIRY') state.checkoutError = text.activeInquiry;
      else if (endpointError.code === 'INQUIRY_MODE_DISABLED') state.checkoutError = text.inquiryModeChanged;
      else if (endpointError.code === 'EMPTY_CART') state.checkoutError = text.inquiryEmptyCart;
      else if (endpointError.code === 'PRODUCT_UNAVAILABLE' || endpointError.code === 'PRODUCT_NOT_FOUND'
        || endpointError.code === 'INVALID_CART') state.checkoutError = text.unavailableCartCheckout;
      else state.checkoutError = endpointError.message || text.inquiryError;
    } finally {
      state.checkoutPending = false;
      if (state.view === 'inquiry-confirmation') renderInquiryConfirmation();
      else if (state.view === 'checkout') renderCheckout();
    }
  };

  const appendCheckoutSummary = (shell: HTMLElement): void => {
    const summary = element('section', 'checkout-summary');
    summary.append(element('h2', 'section-title', state.checkoutMode === 'inquiry' ? text.inquiryItems : text.orderItems));
    for (const item of state.cart.items) {
      const product = state.products.find(({ id }) => id === item.product_id);
      summary.append(element(
        'p',
        'checkout-summary-line',
        `${product?.name ?? item.product_id} × ${item.quantity} — ${price(item.line_total_kzt)}`,
      ));
    }
    summary.append(element(
      'p',
      'checkout-summary-total',
      `${state.checkoutMode === 'inquiry' ? text.inquiryTotal : text.orderTotal}: ${price(state.cart.total_kzt)}`,
    ));
    shell.append(summary);
  };

  const renderCheckout = (): void => {
    if (!canSubmitCart(state.cart, state.products)) {
      state.view = 'cart';
      renderCart();
      return;
    }
    const shell = clearRoot();
    renderHeader(shell, { back: true, onBack: checkoutBack });
    setupBackButton(checkoutBack);
    if (state.checkoutConfigRequest === 'loading') {
      shell.append(element('h1', 'screen-title', text.checkout));
      renderStatus(shell, text.loading);
      return;
    }
    if (state.checkoutConfigRequest === 'error' || !state.checkoutMode) {
      shell.append(element('h1', 'screen-title', text.checkout));
      renderStatus(shell, text.checkoutConfigError, () => void loadCheckoutConfiguration());
      return;
    }
    const inquiryMode = state.checkoutMode === 'inquiry';
    shell.append(element('h1', 'screen-title', inquiryMode ? text.inquiryCheckout : text.checkout));

    if (state.checkoutRecovery || state.checkoutUncertain) {
      const recovery = element('p', 'recovery-notice', inquiryMode ? text.inquiryRecoveryNotice : text.recoveryNotice);
      recovery.setAttribute('role', 'status');
      shell.append(recovery);
    }

    const form = element('form', 'checkout-form');
    form.noValidate = true;
    if (inquiryMode) {
      const disclosure = element('p', 'inquiry-disclosure', text.inquiryDisclosure);
      disclosure.setAttribute('role', 'note');
      form.append(disclosure);
      form.append(element('p', 'inquiry-disclosure', text.inquiryRelayDisclosure));
      if (state.checkoutError) {
        const error = element('p', 'inline-error checkout-error', state.checkoutError);
        error.setAttribute('role', 'alert');
        form.append(error);
      }
      const submit = element(
        'button',
        'button button-primary checkout-submit',
        state.checkoutPending
          ? text.inquirySending
          : state.checkoutUncertain ? text.retryInquiry : text.submitInquiry,
      );
      submit.type = 'submit';
      submit.disabled = state.checkoutPending || !inquirySubmission;
      form.append(submit);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        void submitInquiry();
      });
      shell.append(form);
      appendCheckoutSummary(shell);
      return;
    }

    const phoneLabel = element('label', 'form-label', text.phone);
    const phone = element('input', 'form-input');
    phone.type = 'tel';
    phone.name = 'phone';
    phone.autocomplete = 'tel';
    phone.inputMode = 'tel';
    phone.placeholder = '+7 700 123 45 67';
    phone.required = true;
    phone.value = state.checkoutDraft.phone;
    phone.disabled = state.checkoutPending;
    if (state.checkoutFieldError === 'phone') phone.setAttribute('aria-invalid', 'true');
    phone.addEventListener('input', () => {
      state.checkoutDraft.phone = phone.value;
      if (state.checkoutFieldError === 'phone') {
        state.checkoutFieldError = null;
        phone.removeAttribute('aria-invalid');
        phone.removeAttribute('aria-describedby');
        form.querySelector('.field-error')?.remove();
      }
    });
    phoneLabel.append(phone);
    form.append(phoneLabel);
    if (state.checkoutFieldError === 'phone') {
      const error = element('p', 'field-error', fieldMessage('phone'));
      error.id = 'checkout-phone-error';
      phone.setAttribute('aria-describedby', error.id);
      form.append(error);
    }

    const consentLabel = element('label', 'consent-label');
    const consent = element('input');
    consent.type = 'checkbox';
    consent.name = 'phoneConsentConfirmed';
    consent.checked = state.checkoutDraft.phoneConsentConfirmed;
    consent.disabled = state.checkoutPending;
    if (state.checkoutFieldError === 'phoneConsentConfirmed') consent.setAttribute('aria-invalid', 'true');
    consent.addEventListener('change', () => {
      state.checkoutDraft.phoneConsentConfirmed = consent.checked;
      if (state.checkoutFieldError === 'phoneConsentConfirmed') {
        state.checkoutFieldError = null;
        consent.removeAttribute('aria-invalid');
        consent.removeAttribute('aria-describedby');
        form.querySelector('.field-error')?.remove();
      }
    });
    consentLabel.append(consent, document.createTextNode(text.phoneConsent));
    form.append(consentLabel);
    if (state.checkoutFieldError === 'phoneConsentConfirmed') {
      const error = element('p', 'field-error', fieldMessage('phoneConsentConfirmed'));
      error.id = 'checkout-consent-error';
      consent.setAttribute('aria-describedby', error.id);
      form.append(error);
    }

    const fulfilment = element('fieldset', 'fulfilment-options');
    const legend = element('legend', 'form-label', text.fulfilment);
    fulfilment.append(legend);
    for (const [value, label] of [
      ['pickup', text.pickup],
      ['delivery', text.delivery],
    ] as const) {
      const optionLabel = element('label', 'radio-label');
      const option = element('input');
      option.type = 'radio';
      option.name = 'fulfilmentType';
      option.value = value;
      option.checked = state.checkoutDraft.fulfilmentType === value;
      option.disabled = state.checkoutPending;
      option.addEventListener('change', () => {
        state.checkoutDraft.fulfilmentType = value;
        state.checkoutFieldError = null;
        state.checkoutError = null;
        renderCheckout();
        root.querySelector<HTMLInputElement>(`[name="fulfilmentType"][value="${value}"]`)?.focus();
      });
      optionLabel.append(option, document.createTextNode(label));
      fulfilment.append(optionLabel);
    }
    form.append(fulfilment);
    if (state.checkoutFieldError === 'fulfilmentType') {
      form.append(element('p', 'field-error', fieldMessage('fulfilmentType')));
    }

    if (state.checkoutDraft.fulfilmentType === 'delivery') {
      const addressLabel = element('label', 'form-label', text.address);
      const address = element('textarea', 'form-input form-textarea');
      address.name = 'address';
      address.autocomplete = 'street-address';
      address.required = true;
      address.value = state.checkoutDraft.address;
      address.disabled = state.checkoutPending;
      if (state.checkoutFieldError === 'address') address.setAttribute('aria-invalid', 'true');
      address.addEventListener('input', () => {
        state.checkoutDraft.address = address.value;
        if (state.checkoutFieldError === 'address') {
          state.checkoutFieldError = null;
          address.removeAttribute('aria-invalid');
          address.removeAttribute('aria-describedby');
          form.querySelector('.field-error')?.remove();
        }
      });
      addressLabel.append(address);
      form.append(addressLabel);
      if (state.checkoutFieldError === 'address') {
        const error = element('p', 'field-error', fieldMessage('address'));
        error.id = 'checkout-address-error';
        address.setAttribute('aria-describedby', error.id);
        form.append(error);
      }
    }

    const commentLabel = element('label', 'form-label', text.comment);
    const comment = element('textarea', 'form-input form-textarea');
    comment.name = 'comment';
    comment.value = state.checkoutDraft.comment;
    comment.disabled = state.checkoutPending;
    comment.addEventListener('input', () => { state.checkoutDraft.comment = comment.value; });
    commentLabel.append(comment);
    form.append(commentLabel);

    if (state.checkoutError) {
      const error = element('p', 'inline-error checkout-error', state.checkoutError);
      error.setAttribute('role', 'alert');
      form.append(error);
    }

    const submit = element('button', 'button button-primary checkout-submit',
      state.checkoutPending
        ? text.orderSending
        : state.checkoutUncertain ? text.retryOrder : text.placeOrder);
    submit.type = 'submit';
    submit.disabled = state.checkoutPending;
    form.append(submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void submitOrder();
    });
    shell.append(form);
    appendCheckoutSummary(shell);
  };

  const renderInquiryConfirmation = (): void => {
    const outcome = state.inquiryConfirmation;
    if (!outcome) {
      state.view = 'catalog';
      renderCatalog();
      return;
    }
    const shell = clearRoot();
    renderHeader(shell);
    const content = element('article', 'order-confirmation inquiry-confirmation');
    content.append(element('p', 'eyebrow', text.inquirySaved));
    content.append(element('h1', 'confirmation-title', text.inquirySaved));
    content.append(element('p', 'confirmation-number', `${text.inquiryId}: ${outcome.inquiry_id}`));
    const publication = outcome.publication;
    const publicationMessage = publication.publication_state === 'delivered'
      ? text.inquiryPublished
      : publication.customer_control_state === 'delivered'
        ? text.inquirySavedControl
        : text.inquirySavedNoChat;
    content.append(element('p', 'inquiry-publication-state', publicationMessage));
    content.append(element(
      'p',
      'inquiry-admin-state',
      publication.administrator_notifications.delivered > 0
        ? text.inquiryAdminNotified
        : text.inquiryAdminDelayed,
    ));
    content.append(element('p', 'inquiry-conversation-note', text.inquiryConversationNote));
    for (const item of outcome.items) {
      content.append(element(
        'p',
        'checkout-summary-line',
        `${item.name} × ${item.quantity} — ${price(item.line_total_kzt)}`,
      ));
    }
    content.append(element('p', 'checkout-summary-total', `${text.inquiryTotal}: ${price(outcome.total_kzt)}`));
    const returnButton = element('button', 'button button-primary return-catalog', text.returnToCatalog);
    returnButton.type = 'button';
    returnButton.addEventListener('click', () => {
      state.inquiryConfirmation = null;
      state.view = 'catalog';
      renderCatalog();
    });
    content.append(returnButton);
    shell.append(content);
  };

  const renderConfirmation = (): void => {
    const confirmation = state.confirmation;
    if (!confirmation) {
      state.view = 'catalog';
      renderCatalog();
      return;
    }
    const shell = clearRoot();
    renderHeader(shell);
    const content = element('article', 'order-confirmation');
    content.append(element('p', 'eyebrow', text.orderConfirmed));
    content.append(element('h1', 'confirmation-title', text.orderConfirmed));
    content.append(element('p', 'confirmation-number', `${text.orderNumber}: ${confirmation.order_id}`));
    const status = confirmation.status === 'created'
      ? text.orderStatusCreated
      : confirmation.status === 'confirmed'
        ? text.orderStatusConfirmed
        : confirmation.status === 'completed'
          ? text.orderStatusCompleted
          : confirmation.status === 'cancelled'
            ? text.orderStatusCancelled
            : confirmation.status;
    content.append(element('p', 'confirmation-status', `${text.orderStatus}: ${status}`));
    content.append(element('h2', 'section-title', text.orderItems));
    const lines = element('section', 'confirmation-items');
    for (const item of confirmation.items) {
      lines.append(element(
        'p',
        'checkout-summary-line',
        `${item.name} × ${item.quantity} — ${price(item.line_total_kzt)}`,
      ));
    }
    if (confirmation.items.length === 0) {
      lines.append(element('p', 'empty-cart', text.noOrderItems));
    }
    content.append(lines);
    content.append(element('p', 'checkout-summary-total', `${text.orderTotal}: ${price(confirmation.total_kzt)}`));
    const fulfilmentLabel = confirmation.fulfilment.type === 'delivery' ? text.delivery : text.pickup;
    content.append(element('p', 'confirmation-fulfilment', `${text.orderFulfilment}: ${fulfilmentLabel}`));
    if (confirmation.fulfilment.address) {
      content.append(element('p', 'confirmation-address', confirmation.fulfilment.address));
    }
    if (confirmation.fulfilment.comment) {
      content.append(element('p', 'confirmation-comment', confirmation.fulfilment.comment));
    }
    const returnButton = element('button', 'button button-primary return-catalog', text.returnToCatalog);
    returnButton.type = 'button';
    returnButton.addEventListener('click', () => {
      state.confirmation = null;
      state.view = 'catalog';
      renderCatalog();
    });
    content.append(returnButton);
    shell.append(content);
  };

  const renderCart = (): void => {
    const shell = clearRoot();
    renderHeader(shell, { back: true });
    setupBackButton();
    shell.append(element('h1', 'screen-title', text.cart));
    if (state.cartRequest === 'loading') {
      renderStatus(shell, text.loading);
      return;
    }
    if (state.cartRequest === 'error') {
      renderStatus(shell, text.requestError, () => void loadCart());
      return;
    }
    const rows = element('section', 'cart-lines');
    for (const item of state.cart.items) {
      const product = state.products.find(({ id }) => id === item.product_id);
      const row = element('article', 'cart-line');
      const details = element('div', 'cart-line-details');
      details.append(element('span', 'cart-line-name', product?.name ?? item.product_id));
      if (!isCartItemAvailable(item.product_id, state.products)) {
        details.append(element('span', 'cart-line-unavailable', text.unavailableCartItem));
      }
      details.append(
        element('span', 'cart-line-unit-price', `${price(item.unit_price_kzt)} × ${item.quantity}`),
        element('span', 'cart-line-price', price(item.line_total_kzt)),
      );

      const actions = element('div', 'cart-line-actions');
      const quantityControls = element('div', 'quantity-controls');
      const decrease = element('button', 'quantity-button', '−');
      decrease.type = 'button';
      decrease.setAttribute('aria-label', `${text.decreaseQuantity}: ${product?.name ?? item.product_id}`);
      decrease.disabled = state.cartMutationPending || item.quantity <= 1;
      decrease.addEventListener('click', () => {
        const quantity = changeCartQuantity(item.quantity, -1);
        if (quantity !== undefined) {
          void mutateCart(() => api.updateCart(item.product_id, quantity, locale));
        }
      });
      const quantity = element('span', 'quantity-value', String(item.quantity));
      quantity.setAttribute('aria-live', 'polite');
      const increase = element('button', 'quantity-button', '+');
      increase.type = 'button';
      increase.setAttribute('aria-label', `${text.increaseQuantity}: ${product?.name ?? item.product_id}`);
      increase.disabled = state.cartMutationPending
        || changeCartQuantity(item.quantity, 1) === undefined;
      increase.addEventListener('click', () => {
        const nextQuantity = changeCartQuantity(item.quantity, 1);
        if (nextQuantity !== undefined) {
          void mutateCart(() => api.updateCart(item.product_id, nextQuantity, locale));
        }
      });
      quantityControls.append(decrease, quantity, increase);

      const remove = element('button', 'remove-item-button', text.removeItem);
      remove.type = 'button';
      remove.disabled = state.cartMutationPending;
      remove.setAttribute('aria-label', `${text.removeItem}: ${product?.name ?? item.product_id}`);
      remove.addEventListener('click', () => {
        void mutateCart(() => api.removeFromCart(item.product_id, locale));
      });
      actions.append(quantityControls, remove);
      row.append(details, actions);
      rows.append(row);
    }
    if (state.cart.items.length === 0) {
      rows.append(element('p', 'empty-cart', text.empty));
      shell.append(rows);
      showContinueShopping(shell);
      return;
    }
    shell.append(rows);
    if (state.cartMutationError) {
      const error = element('p', 'inline-error cart-error', state.cartMutationError);
      error.setAttribute('role', 'alert');
      shell.append(error);
    }
    const total = element('p', 'cart-total', price(state.cart.total_kzt));
    shell.append(total);
    const checkout = element('button', 'button button-primary checkout-entry', text.checkout);
    checkout.type = 'button';
    checkout.disabled = !canSubmitCart(state.cart, state.products);
    checkout.addEventListener('click', beginCheckout);
    shell.append(checkout);
    if (!canSubmitCart(state.cart, state.products)) {
      const unavailable = element('p', 'inline-error checkout-blocked', text.unavailableCartCheckout);
      unavailable.setAttribute('role', 'status');
      shell.append(unavailable);
    }
    showContinueShopping(shell);
  };

  function render(): void {
    if (state.view === 'detail') {
      renderDetail();
      return;
    }
    if (state.view === 'cart') {
      renderCart();
      return;
    }
    if (state.view === 'checkout') {
      renderCheckout();
      return;
    }
    if (state.view === 'confirmation') {
      renderConfirmation();
      return;
    }
    if (state.view === 'inquiry-confirmation') {
      renderInquiryConfirmation();
      return;
    }
    renderCatalog();
  }

  const loadCatalog = async (): Promise<void> => {
    state.catalogRequest = 'loading';
    if (state.view === 'catalog') renderCatalog();
    try {
      const result = await api.getCatalog(locale);
      state.products = result.products;
      state.catalogRequest = 'success';
    } catch {
      state.catalogRequest = 'error';
    } finally {
      if (state.view === 'catalog') renderCatalog();
    }
  };

  void loadCatalog();
  return () => {
    clearHostControls();
    stopObserving();
    stopThemeChanges();
  };
}
