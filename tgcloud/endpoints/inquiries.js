import { getVerifiedTelegramId } from '../lib/auth.js';
import {
  createInquiryRepository,
  createInquiryService,
  deliverInquiry,
  InquiryError,
} from '../lib/inquiries.js';
import { getMessage, selectLocale } from '../lib/localization.js';

export class InquiryEndpointError extends Error {
  constructor(code, description, parameters = {}) {
    super(description);
    this.name = 'InquiryEndpointError';
    this.code = code;
    this.description = description;
    this.parameters = parameters;
  }
}

function toInquiryEndpointError(error, language) {
  if (!(error instanceof InquiryError)) return error;
  return new InquiryEndpointError(
    error.code,
    getMessage(error.code, language),
    error.field ? { field: error.field } : {},
  );
}

export function createInquiryEndpoint({ repository, options, onPersisted } = {}) {
  if (onPersisted !== undefined && typeof onPersisted !== 'function') {
    throw new TypeError('onPersisted must be a function.');
  }

  return async function inquiryEndpoint(input = {}, ctx = {}) {
    const telegramId = getVerifiedTelegramId(ctx);
    const language = selectLocale(input?.language, [ctx.initData?.user?.language_code]);
    if (!repository) throw new TypeError('Inquiry repository is required.');

    try {
      const result = await createInquiryService(repository, options).submit(telegramId, input);
      const contextQueryId = ctx.initData?.query_id;
      const queryId = typeof contextQueryId === 'string' && contextQueryId.length > 0
        ? contextQueryId
        : null;
      if (onPersisted) {
        const publication = await onPersisted(result, {
          telegramId,
          queryId,
          language,
          replayed: result.replayed,
        });
        if (publication !== undefined) return { ...result, publication };
      }
      return result;
    } catch (error) {
      throw toInquiryEndpointError(error, language);
    }
  };
}

async function toRuntimeError(error) {
  if (!(error instanceof InquiryEndpointError)) return error;
  const { EndpointError } = await import('sdk');
  return new EndpointError(error.description, {
    code: error.code,
    ...(error.parameters ?? {}),
  });
}

export default async function inquiriesEndpoint(input, ctx) {
  getVerifiedTelegramId(ctx);
  try {
    const repository = await createInquiryRepository();
    const { api } = await import('sdk');
    return await createInquiryEndpoint({
      repository,
      onPersisted: (inquiry, verified) => deliverInquiry({
        api,
        repository,
        inquiryId: inquiry.inquiry_id,
        telegramId: verified.telegramId,
        queryId: verified.queryId,
        language: verified.language,
      }),
    })(input, ctx);
  } catch (error) {
    throw await toRuntimeError(error);
  }
}
