export const verifiedCustomerContext = {
  initData: {
    user: {
      id: 1001,
    },
  },
};

export const malformedContexts = [
  {},
  { initData: {} },
  { initData: { user: {} } },
  { initData: { user: { id: '1001' } } },
  { initData: { user: { id: 0 } } },
];

export const catalogInputs = {
  list: {},
  inStock: { availability: 'in_stock' },
  product: { product_id: '2000000000008', availability: 'all' },
  invalidProduct: { product_id: 'not-an-ean' },
};

export const cartInputs = {
  get: { operation: 'get' },
  add: { operation: 'add', product_id: '2000000000008', quantity: 2 },
  update: { operation: 'update', product_id: '2000000000008', quantity: 1 },
  remove: { operation: 'remove', product_id: '2000000000008' },
  invalidQuantity: {
    operation: 'add',
    product_id: '2000000000008',
    quantity: 0,
  },
};

export const orderInputs = {
  pickup: {
    submission_id: 'submission-001',
    phone: '+77001234567',
    phone_consent: { confirmed: true, source: 'explicit' },
    fulfilment: { type: 'pickup' },
    language: 'ru',
  },
  delivery: {
    submission_id: 'submission-002',
    phone: '+77001234567',
    phone_consent: { confirmed: true, source: 'telegram_contact' },
    fulfilment: {
      type: 'delivery',
      address: 'Almaty, Abay Avenue 1',
      comment: 'Call on arrival',
    },
    language: 'kk',
  },
  missingDeliveryAddress: {
    submission_id: 'submission-003',
    phone: '+77001234567',
    phone_consent: { confirmed: true, source: 'explicit' },
    fulfilment: { type: 'delivery' },
    language: 'en',
  },
};

export const orderSuccess = {
  order_id: 'order_public_001',
  status: 'created',
  items: [
    {
      product_id: '2000000000008',
      name: 'Test product',
      quantity: 2,
      unit_price_kzt: 1500,
      line_total_kzt: 3000,
    },
  ],
  total_kzt: 3000,
  fulfilment: { type: 'pickup' },
  submission_id: 'submission-001',
};
