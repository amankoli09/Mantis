/**
 * Strictly escapes untrusted text for safe HTML element and attribute embedding.
 * Prevents XSS, attribute breakout, and script injection.
 */
export function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return '';
  const stringVal = typeof str === 'string' ? str : String(str);
  return stringVal
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safely serializes data into JSON for embedding inside a <script type="application/json"> tag.
 * Neutralizes '</script>' injection sequences to prevent premature script tag closing.
 */
export function safeJsonForHtml(data: unknown): string {
  const json = JSON.stringify(data);
  return json.replace(/<\/script/gi, '<\\/script');
}
