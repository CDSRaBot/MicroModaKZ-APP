import { getVerifiedTelegramId } from '../lib/auth.js';
import { createInquiryRepository, getInquiryMode } from '../lib/inquiries.js';

export function createCheckoutConfigEndpoint({ repository } = {}) {
  return async function checkoutConfigEndpoint(_input = {}, ctx = {}) {
    getVerifiedTelegramId(ctx);
    if (!repository) throw new TypeError('Inquiry repository is required.');
    const enabled = await getInquiryMode(repository);
    return { mode: enabled ? 'inquiry' : 'order' };
  };
}

export default async function checkoutConfigEndpoint(input, ctx) {
  getVerifiedTelegramId(ctx);
  const repository = await createInquiryRepository();
  return createCheckoutConfigEndpoint({ repository })(input, ctx);
}
