import type { InquiryOutcome } from '../api/types.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function isConfirmedInquiryOutcome(
  value: unknown,
  expectedSubmissionId: string,
): value is InquiryOutcome {
  if (!isRecord(value)
    || typeof value.inquiry_id !== 'string'
    || !value.inquiry_id.trim()
    || !['open', 'closed'].includes(String(value.status))
    || value.submission_id !== expectedSubmissionId
    || typeof value.replayed !== 'boolean'
    || !isNonNegativeInteger(value.total_kzt)
    || !Array.isArray(value.items)
    || value.items.length === 0
    || !isRecord(value.publication)) return false;

  const publication = value.publication;
  const counts = publication.administrator_notifications;
  if (!['delivered', 'failed', 'unknown', 'not_attempted'].includes(String(publication.publication_state))
    || !['not_needed', 'delivered', 'failed', 'unknown', 'not_attempted'].includes(String(publication.customer_control_state))
    || !isRecord(counts)
    || !['attempted', 'delivered', 'failed', 'unknown', 'skipped'].every(
      (key) => isNonNegativeInteger(counts[key]),
    )) return false;

  return value.items.every((item) => isRecord(item)
    && typeof item.product_id === 'string'
    && typeof item.name === 'string'
    && isNonNegativeInteger(item.quantity)
    && item.quantity > 0
    && isNonNegativeInteger(item.unit_price_kzt)
    && isNonNegativeInteger(item.line_total_kzt));
}
