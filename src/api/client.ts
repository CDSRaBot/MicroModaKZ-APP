import type {
  ApiClient,
  CartResponse,
  CheckoutConfig,
  CatalogResponse,
  CreateInquiryInput,
  CreateOrderInput,
  EndpointError,
  InquiryOutcome,
  Locale,
  OrderConfirmation,
} from './types.ts';

export type EndpointCall = <T>(name: string, input: Record<string, unknown>) => Promise<T>;

export class UiApiError extends Error {
  readonly code: string | undefined;
  readonly field: string | undefined;

  constructor(error: EndpointError = {}) {
    super(error.description || 'Request failed');
    this.name = 'UiApiError';
    this.code = error.code;
    this.field = error.parameters?.field;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function normalizeEndpointError(error: unknown): EndpointError {
  if (!isRecord(error)) return {};

  const parameters = isRecord(error.parameters) ? error.parameters : undefined;
  const isEndpointError = error.type === 'ENDPOINT_ERROR' || typeof error.code === 'string';
  const message = typeof error.message === 'string' ? error.message : undefined;
  const description = typeof error.description === 'string'
    ? error.description
    : error.type === 'ENDPOINT_ERROR' ? message : undefined;
  const code = typeof error.code === 'string'
    ? error.code
    : typeof parameters?.code === 'string' ? parameters.code : undefined;

  if (!isEndpointError) return {};
  return {
    code,
    description,
    parameters: typeof parameters?.field === 'string'
      ? { field: parameters.field }
      : undefined,
  };
}

export function createApiClient(call: EndpointCall): ApiClient {
  const callEndpoint = async <T>(name: string, input: Record<string, unknown>): Promise<T> => {
    try {
      return await call<T>(name, input);
    } catch (error) {
      throw new UiApiError(normalizeEndpointError(error));
    }
  };

  return {
    getCatalog: (language: Locale) =>
      callEndpoint<CatalogResponse>('catalog', { availability: 'all', language }),
    getCart: (language: Locale) =>
      callEndpoint<CartResponse>('cart', { operation: 'get', language }),
    addToCart: (product_id: string, quantity: number, language: Locale) =>
      callEndpoint<CartResponse>('cart', { operation: 'add', product_id, quantity, language }),
    updateCart: (product_id: string, quantity: number, language: Locale) =>
      callEndpoint<CartResponse>('cart', { operation: 'update', product_id, quantity, language }),
    removeFromCart: (product_id: string, language: Locale) =>
      callEndpoint<CartResponse>('cart', { operation: 'remove', product_id, language }),
    getCheckoutMode: (language: Locale) =>
      callEndpoint<CheckoutConfig>('checkoutConfig', { language }),
    createOrder: (input: CreateOrderInput) =>
      callEndpoint<OrderConfirmation>('orders', { ...input }),
    createInquiry: (input: CreateInquiryInput) =>
      callEndpoint<InquiryOutcome>('inquiries', { operation: 'submit', ...input }),
  };
}
