export function parseCatalogCommand(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      return ['catalog.create', 'catalog.edit', 'catalog.publish', 'catalog.hide'].includes(parsed.command)
        ? parsed
        : null;
    } catch {
      return null;
    }
  }
  const match = trimmed.match(/^\/catalog(?:@\w+)?\s+(create|edit|publish|hide)\s+([\s\S]+)$/u);
  if (!match) return null;
  const [operation, rest = ''] = [match[1], match[2] ?? ''];
  if (operation === 'create') {
    try { return { command: 'catalog.create', product: JSON.parse(rest) }; } catch { return null; }
  }
  const separator = rest.indexOf(' ');
  const product_id = separator < 0 ? rest : rest.slice(0, separator);
  if (operation === 'publish' || operation === 'hide') return { command: `catalog.${operation}`, product_id };
  try {
    return { command: 'catalog.edit', product_id, changes: JSON.parse(rest.slice(separator + 1)) };
  } catch {
    return null;
  }
}

const ORDER_STATUSES = new Set(['confirmed', 'completed', 'cancelled']);

export function parseAdminCommand(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (['catalog.create', 'catalog.edit', 'catalog.publish', 'catalog.hide'].includes(parsed.command)) {
        return parsed;
      }
      if (
        parsed.command === 'order.status'
        && typeof parsed.order_id === 'string'
        && parsed.order_id.trim()
        && ORDER_STATUSES.has(parsed.target_status)
      ) {
        return {
          command: 'order.status',
          order_id: parsed.order_id.trim(),
          target_status: parsed.target_status,
          reason: parsed.reason == null ? null : String(parsed.reason).trim() || null,
        };
      }
      if (
        parsed.command === 'notification.retry'
        && (parsed.order_id == null || (typeof parsed.order_id === 'string' && parsed.order_id.trim()))
      ) {
        return {
          command: 'notification.retry',
          order_id: parsed.order_id?.trim() || null,
        };
      }
      return null;
    } catch {
      return null;
    }
  }
  const retryMatch = trimmed.match(/^\/notification(?:@\w+)?\s+retry(?:\s+(\S+))?$/u);
  if (retryMatch) {
    return { command: 'notification.retry', order_id: retryMatch[1] ?? null };
  }
  const match = trimmed.match(/^\/order(?:@\w+)?\s+status\s+(\S+)\s+(confirmed|completed|cancelled)(?:\s+([\s\S]+))?$/u);
  if (!match) return parseCatalogCommand(text);
  return {
    command: 'order.status',
    order_id: match[1],
    target_status: match[2],
    reason: match[3]?.trim() || null,
  };
}
