import type {
  ApiClient,
  CartResponse,
  CheckoutMode,
  CatalogProduct,
  CatalogResponse,
  CreateInquiryInput,
  CreateOrderInput,
  InquiryOutcome,
  Locale,
  OrderConfirmation,
} from './types.ts';
import { UiApiError } from './client.ts';

const photos = {
  blueDress: 'https://live.staticflickr.com/2543/4116971279_d6b3ac2218_b.jpg',
  redDress: 'https://live.staticflickr.com/2740/4116987551_e03af5fec1_b.jpg',
};

const products: CatalogProduct[] = [
  {
    id: '2000000000008',
    name: 'Платье Cambreia',
    description: 'Лёгкое платье с выразительным силуэтом — образ для особенного дня и не только.',
    images: [{ url: photos.blueDress, mime_type: 'image/jpeg', width: 681, height: 1024 }],
    price_kzt: 24900,
    attributes: { Цвет: 'Синий', Материал: 'Хлопок', Размеры: 'S–L' },
    availability: 'in_stock',
    available: true,
  },
  {
    id: '2000000000015',
    name: 'Платье Cambreia вечернее',
    description: 'Акцентная модель с лаконичной линией плеча и мягкой посадкой.',
    images: [{ url: photos.redDress, mime_type: 'image/jpeg', width: 681, height: 1024 }],
    price_kzt: 31900,
    attributes: { Цвет: 'Красный', Материал: 'Вискоза', Размеры: 'S–M' },
    availability: 'in_stock',
    available: true,
  },
  {
    id: '2000000000022',
    name: 'Платье «Вдохновение»',
    description: 'Винтажное настроение в современной интерпретации.',
    images: [{ url: photos.blueDress, mime_type: 'image/jpeg', width: 681, height: 1024 }],
    price_kzt: 18900,
    attributes: { Цвет: 'Молочный', Материал: 'Лён', Размеры: 'M–XL' },
    availability: 'in_stock',
    available: true,
  },
  {
    id: '2000000000039',
    name: 'Образ для прогулки',
    description: 'Пример карточки с длинным названием и описанием товара.',
    images: [{ url: photos.blueDress, mime_type: 'image/jpeg', width: 681, height: 1024 }],
    price_kzt: 22500,
    attributes: { Цвет: 'Голубой', Материал: 'Хлопок', Размеры: 'S–L' },
    availability: 'in_stock',
    available: true,
  },
  {
    id: '2000000000046',
    name: 'Платье на каждый день',
    description: 'Комфортная модель для повседневного гардероба.',
    images: [{ url: photos.redDress, mime_type: 'image/jpeg', width: 681, height: 1024 }],
    price_kzt: 16900,
    attributes: { Цвет: 'Терракотовый', Материал: 'Вискоза', Размеры: 'S–XL' },
    availability: 'in_stock',
    available: true,
  },
  {
    id: '2000000000053',
    name: 'Коллекция «Лето»',
    description: 'Демонстрационная карточка для проверки сетки каталога.',
    images: [{ url: photos.redDress, mime_type: 'image/jpeg', width: 681, height: 1024 }],
    price_kzt: 27900,
    attributes: { Цвет: 'Пудровый', Материал: 'Лён', Размеры: 'M–L' },
    availability: 'in_stock',
    available: true,
  },
];

export const fixtureProducts = products;

export function createFixtureClient({ checkoutMode = 'order' }: { checkoutMode?: CheckoutMode } = {}): ApiClient {
  let cart: CartResponse = { items: [], total_kzt: 0 };
  const orders = new Map<string, OrderConfirmation>();
  const inquiries = new Map<string, InquiryOutcome>();
  let activeInquiryId: string | null = null;
  return {
    async getCatalog(language: Locale): Promise<CatalogResponse> {
      return { products, language };
    },
    async getCart(): Promise<CartResponse> {
      return structuredClone(cart);
    },
    async addToCart(productId: string, quantity: number): Promise<CartResponse> {
      const product = products.find(({ id }) => id === productId);
      if (!product) throw new Error('Product not found');
      const existing = cart.items.find(({ product_id }) => product_id === productId);
      if (existing) existing.quantity += quantity;
      else cart.items.push({ product_id: productId, quantity, unit_price_kzt: product.price_kzt, line_total_kzt: product.price_kzt * quantity });
      cart = calculateCart(cart.items);
      return structuredClone(cart);
    },
    async updateCart(productId: string, quantity: number): Promise<CartResponse> {
      cart = calculateCart(cart.items.map((item) =>
        item.product_id === productId
          ? { ...item, quantity }
          : item,
      ));
      return structuredClone(cart);
    },
    async removeFromCart(productId: string): Promise<CartResponse> {
      cart = calculateCart(cart.items.filter(({ product_id }) => product_id !== productId));
      return structuredClone(cart);
    },
    async getCheckoutMode() {
      return { mode: checkoutMode };
    },
    async createOrder(input: CreateOrderInput): Promise<OrderConfirmation> {
      const existing = orders.get(input.submission_id);
      if (existing) return structuredClone(existing);
      if (cart.items.length === 0) throw new Error('EMPTY_CART');
      const items = cart.items.map((item) => {
        const product = products.find(({ id }) => id === item.product_id);
        if (!product?.available) throw new Error('PRODUCT_HIDDEN');
        return {
          product_id: item.product_id,
          name: product.name,
          attributes: product.attributes,
          quantity: item.quantity,
          unit_price_kzt: product.price_kzt,
          line_total_kzt: product.price_kzt * item.quantity,
        };
      });
      const confirmation: OrderConfirmation = {
        order_id: `demo_order_${orders.size + 1}`,
        status: 'created',
        items,
        total_kzt: items.reduce((total, item) => total + item.line_total_kzt, 0),
        fulfilment: input.fulfilment,
        submission_id: input.submission_id,
      };
      orders.set(input.submission_id, structuredClone(confirmation));
      return structuredClone(confirmation);
    },
    async createInquiry(input: CreateInquiryInput): Promise<InquiryOutcome> {
      if (checkoutMode !== 'inquiry') {
        throw new UiApiError({ code: 'INQUIRY_MODE_DISABLED', description: 'Inquiry mode is disabled.' });
      }
      const existing = inquiries.get(input.submission_id);
      if (existing) return { ...structuredClone(existing), replayed: true };
      if (activeInquiryId) {
        throw new UiApiError({ code: 'ACTIVE_INQUIRY', description: 'An inquiry is already active.' });
      }
      if (cart.items.length === 0) {
        throw new UiApiError({ code: 'EMPTY_CART', description: 'Cart is empty.' });
      }
      const items = cart.items.map((item) => {
        const product = products.find(({ id }) => id === item.product_id);
        if (!product?.available) {
          throw new UiApiError({ code: 'PRODUCT_UNAVAILABLE', description: 'A cart item is unavailable.' });
        }
        return {
          product_id: product.id,
          name: product.name,
          attributes: product.attributes,
          quantity: item.quantity,
          unit_price_kzt: product.price_kzt,
          line_total_kzt: product.price_kzt * item.quantity,
        };
      });
      const inquiry: InquiryOutcome = {
        inquiry_id: `demo_inquiry_${inquiries.size + 1}`,
        status: 'open',
        items,
        total_kzt: items.reduce((total, item) => total + item.line_total_kzt, 0),
        submission_id: input.submission_id,
        replayed: false,
        publication: {
          publication_state: 'delivered',
          customer_control_state: 'not_needed',
          administrator_notifications: {
            attempted: 1,
            delivered: 1,
            failed: 0,
            unknown: 0,
            skipped: 0,
          },
        },
      };
      inquiries.set(input.submission_id, structuredClone(inquiry));
      activeInquiryId = inquiry.inquiry_id;
      return structuredClone(inquiry);
    },
  };
}

function calculateCart(items: CartResponse['items']): CartResponse {
  const nextItems = items.map((item) => ({
    ...item,
    line_total_kzt: item.quantity * item.unit_price_kzt,
  }));
  return {
    items: nextItems,
    total_kzt: nextItems.reduce((sum, item) => sum + item.line_total_kzt, 0),
  };
}
