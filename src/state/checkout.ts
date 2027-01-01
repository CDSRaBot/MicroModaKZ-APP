export interface CheckoutDraft {
  phone: string;
  phoneConsentConfirmed: boolean;
  fulfilmentType: 'pickup' | 'delivery';
  address: string;
  comment: string;
}

export type CheckoutField = 'phone' | 'phoneConsentConfirmed' | 'fulfilmentType' | 'address';

export function normalizeCheckoutPhone(phone: string): string | null {
  const compact = phone.trim().replace(/[\s().-]/g, '');
  if (/^8\d{10}$/.test(compact)) return `+7${compact.slice(1)}`;
  if (/^(?:\+?7)\d{10}$/.test(compact)) return compact.startsWith('+') ? compact : `+${compact}`;
  return null;
}

export function validateCheckoutDraft(draft: CheckoutDraft): CheckoutField | null {
  if (!normalizeCheckoutPhone(draft.phone)) return 'phone';
  if (!draft.phoneConsentConfirmed) return 'phoneConsentConfirmed';
  if (draft.fulfilmentType !== 'pickup' && draft.fulfilmentType !== 'delivery') {
    return 'fulfilmentType';
  }
  if (draft.fulfilmentType === 'delivery' && !draft.address.trim()) return 'address';
  return null;
}
