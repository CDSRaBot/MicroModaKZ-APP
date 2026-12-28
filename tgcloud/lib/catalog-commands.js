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
