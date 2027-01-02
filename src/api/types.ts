export type Locale = 'kk' | 'ru' | 'en';

export interface ProductImage {
  url?: string;
  storage_key?: string;
  mime_type?: string;
  width?: number;
  height?: number;
  file_id?: string;
}

export interface CatalogProduct {
  id: string;
  name: string;
  description: string | null;
  images: ProductImage[];
  price_kzt: number;
  attributes: Record<string, string | number | boolean | null>;
  availability: string;
  available: boolean;
}

export interface CatalogResponse {
  products: CatalogProduct[];
  language: Locale;
}

export interface CartItem {
  product_id: string;
  quantity: number;
  unit_price_kzt: number;
  line_total_kzt: number;
}

export interface CartResponse {
  items: CartItem[];
  total_kzt: number;
}

export interface CreateOrderInput {
  submission_id: string;
  phone: string;
  phone_consent: { confirmed: true; source: 'explicit' };
  fulfilment: {
    type: 'pickup' | 'delivery';
    address: string | null;
    comment: string | null;
  };
  language: Locale;
}

export interface OrderItem {
  product_id: string;
  name: string;
  attributes: Record<string, string | number | boolean | null>;
  quantity: number;
  unit_price_kzt: number;
  line_total_kzt: number;
}

export interface OrderConfirmation {
  order_id: string;
  status: string;
  items: OrderItem[];
  total_kzt: number;
  fulfilment: {
    type: 'pickup' | 'delivery';
    address: string | null;
    comment: string | null;
  };
  submission_id: string;
}

export type CheckoutMode = 'order' | 'inquiry';

export interface CheckoutConfig {
  mode: CheckoutMode;
}

export interface InquiryDeliveryCounts {
  attempted: number;
  delivered: number;
  failed: number;
  unknown: number;
  skipped: number;
}

export interface InquiryPublication {
  publication_state: 'delivered' | 'failed' | 'unknown' | 'not_attempted';
  customer_control_state: 'not_needed' | 'delivered' | 'failed' | 'unknown' | 'not_attempted';
  administrator_notifications: InquiryDeliveryCounts;
}

export interface InquiryOutcome {
  inquiry_id: string;
  status: 'open' | 'closed';
  items: OrderItem[];
  total_kzt: number;
  submission_id: string;
  replayed: boolean;
  publication: InquiryPublication;
}

export interface CreateInquiryInput {
  submission_id: string;
  language: Locale;
}

export interface EndpointError {
  code?: string;
  description?: string;
  parameters?: { field?: string };
}

export interface ApiClient {
  getCatalog(language: Locale): Promise<CatalogResponse>;
  getCart(language: Locale): Promise<CartResponse>;
  addToCart(productId: string, quantity: number, language: Locale): Promise<CartResponse>;
  updateCart(productId: string, quantity: number, language: Locale): Promise<CartResponse>;
  removeFromCart(productId: string, language: Locale): Promise<CartResponse>;
  getCheckoutMode(language: Locale): Promise<CheckoutConfig>;
  createOrder(input: CreateOrderInput): Promise<OrderConfirmation>;
  createInquiry(input: CreateInquiryInput): Promise<InquiryOutcome>;
}
