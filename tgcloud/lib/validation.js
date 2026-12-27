// Pure trust-boundary validation shared by Serverless endpoints and handlers.

const LANGUAGES = new Set(['kk', 'ru', 'en']);
const PHONE_CONSENT_SOURCES = new Set(['telegram_contact', 'explicit']);
const FULFILMENT_TYPES = new Set(['pickup', 'delivery']);
const IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export class ValidationError extends Error {
  constructor(code, message, { category = 'validation', field = null } = {}) {
    super(message);
    this.name = 'ValidationError';
    this.code = code;
    this.category = category;
    this.field = field;
  }
}

function invalid(code, message, category, field) {
  throw new ValidationError(code, message, { category, field });
}

function nonEmptyString(value, code, message, category, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    invalid(code, message, category, field);
  }
  return value.trim();
}

export function normalizePhone(value) {
  if (typeof value !== 'string') {
    invalid('INVALID_PHONE', 'Phone number is invalid.', 'phone', 'phone');
  }
  const compact = value.trim().replace(/[\s()-]/g, '');
  if (!/^\+7\d{10}$/.test(compact)) {
    invalid('INVALID_PHONE', 'Phone number is invalid.', 'phone', 'phone');
  }
  return compact;
}

export function validatePhoneConsentSource(value) {
  if (!PHONE_CONSENT_SOURCES.has(value)) {
    invalid(
      'INVALID_PHONE_CONSENT_SOURCE',
      'Phone consent source is invalid.',
      'consent',
      'phone_consent.source',
    );
  }
  return value;
}

export function validatePhoneConsent(phone, consent) {
  if (!consent || consent.confirmed !== true) {
    invalid(
      'PHONE_CONSENT_REQUIRED',
      'Phone consent is required.',
      'consent',
      'phone_consent.confirmed',
    );
  }
  return {
    phone: normalizePhone(phone),
    phone_consent_source: validatePhoneConsentSource(consent.source),
  };
}

export function validateLanguage(value) {
  if (!LANGUAGES.has(value)) {
    invalid('INVALID_LANGUAGE', 'Language is invalid.', 'language', 'language');
  }
  return value;
}

export function validateProductId(value, { allowedPrefixes = ['200'] } = {}) {
  if (typeof value !== 'string' || !/^\d{13}$/.test(value)) {
    invalid('INVALID_PRODUCT_ID', 'Product identifier is invalid.', 'product', 'product_id');
  }
  const digits = value.split('').map(Number);
  const checksum = digits
    .slice(0, 12)
    .reduce((sum, digit, index) => sum + digit * (index % 2 === 0 ? 1 : 3), 0);
  if ((10 - (checksum % 10)) % 10 !== digits[12]) {
    invalid('INVALID_PRODUCT_ID', 'Product identifier is invalid.', 'product', 'product_id');
  }
  if (!Array.isArray(allowedPrefixes) || !allowedPrefixes.some((prefix) => value.startsWith(prefix))) {
    invalid('INVALID_PRODUCT_ID', 'Product identifier is invalid.', 'product', 'product_id');
  }
  return value;
}

export function validatePrice(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    invalid('INVALID_PRICE', 'Price must be a non-negative whole KZT amount.', 'product', 'price_kzt');
  }
  return value;
}

export function validateQuantity(value) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    invalid('INVALID_QUANTITY', 'Quantity must be a positive integer.', 'cart', 'quantity');
  }
  return value;
}

export function validateSubmissionId(value) {
  const normalized = nonEmptyString(
    value,
    'INVALID_SUBMISSION_ID',
    'Submission identifier is invalid.',
    'order',
    'submission_id',
  );
  if (normalized.length > 200) {
    invalid('INVALID_SUBMISSION_ID', 'Submission identifier is invalid.', 'order', 'submission_id');
  }
  return normalized;
}

function validateImage(image) {
  if (!image || typeof image !== 'object' || Array.isArray(image)) {
    invalid('INVALID_PRODUCT_IMAGE', 'Product image is invalid.', 'product', 'images');
  }
  const hasUrl = image.url !== undefined;
  const hasStorageKey = image.storage_key !== undefined;
  if (hasUrl === hasStorageKey) {
    invalid('INVALID_PRODUCT_IMAGE', 'Image must contain exactly one external source.', 'product', 'images');
  }
  const result = {};
  if (hasUrl) {
    const url = nonEmptyString(image.url, 'INVALID_PRODUCT_IMAGE', 'Image URL is invalid.', 'product', 'images');
    try {
      if (new URL(url).protocol !== 'https:') throw new Error();
    } catch {
      invalid('INVALID_PRODUCT_IMAGE', 'Image URL is invalid.', 'product', 'images');
    }
    result.url = url;
  } else {
    const key = nonEmptyString(image.storage_key, 'INVALID_PRODUCT_IMAGE', 'Image storage key is invalid.', 'product', 'images');
    const segments = key.split(/[\\/]/);
    if (key.startsWith('/') || key.startsWith('\\') || /^[A-Za-z]:[\\/]/.test(key) || segments.includes('..')) {
      invalid('INVALID_PRODUCT_IMAGE', 'Image storage key is invalid.', 'product', 'images');
    }
    result.storage_key = key;
  }
  if (!IMAGE_MIME_TYPES.has(image.mime_type)) {
    invalid('INVALID_PRODUCT_IMAGE', 'Image MIME type is invalid.', 'product', 'images');
  }
  if (!Number.isSafeInteger(image.width) || image.width < 1 || image.width > 10000 ||
      !Number.isSafeInteger(image.height) || image.height < 1 || image.height > 10000) {
    invalid('INVALID_PRODUCT_IMAGE', 'Image dimensions are invalid.', 'product', 'images');
  }
  result.mime_type = image.mime_type;
  result.width = image.width;
  result.height = image.height;
  if (image.file_id !== undefined) {
    result.file_id = nonEmptyString(image.file_id, 'INVALID_PRODUCT_IMAGE', 'Image file identifier is invalid.', 'product', 'images');
  }
  return result;
}

export function validateImages(value) {
  if (!Array.isArray(value)) {
    invalid('INVALID_PRODUCT_IMAGES', 'Product images must be an array.', 'product', 'images');
  }
  return value.map(validateImage);
}

export function validateFulfilmentType(value) {
  if (!FULFILMENT_TYPES.has(value)) {
    invalid('INVALID_FULFILMENT_TYPE', 'Fulfilment type is invalid.', 'order', 'fulfilment.type');
  }
  return value;
}

export function validateDelivery(fulfilment) {
  if (!fulfilment || typeof fulfilment !== 'object' || Array.isArray(fulfilment)) {
    invalid('INVALID_FULFILMENT_TYPE', 'Fulfilment choice is required.', 'order', 'fulfilment');
  }
  const type = validateFulfilmentType(fulfilment.type);
  const result = { type };
  if (type === 'delivery') {
    result.address = nonEmptyString(
      fulfilment.address,
      'INVALID_DELIVERY_ADDRESS',
      'Delivery address is required.',
      'delivery',
      'fulfilment.address',
    );
  } else if (fulfilment.address !== undefined && typeof fulfilment.address === 'string' && fulfilment.address.trim()) {
    result.address = fulfilment.address.trim();
  }
  if (fulfilment.comment !== undefined) {
    if (typeof fulfilment.comment !== 'string') {
      invalid('INVALID_DELIVERY_COMMENT', 'Delivery comment is invalid.', 'delivery', 'fulfilment.comment');
    }
    result.comment = fulfilment.comment.trim();
  }
  return result;
}

export const validatePhone = normalizePhone;
export const validateProductImages = validateImages;
export const validateFulfilment = validateDelivery;
