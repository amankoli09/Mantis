/** Compare declared route IDs within an independently labeled scope. */
export function compareRouteInventory(expectedRoutes, actualRoutes, completeWithinScope) {
  const expected = new Set(expectedRoutes);
  const actual = new Set(actualRoutes);
  const missing = [...expected].filter((route) => !actual.has(route)).sort();
  const matched = expected.size - missing.length;
  // Unlabeled routes cannot be classified as false positives in a partial inventory.
  const extra = completeWithinScope ? [...actual].filter((route) => !expected.has(route)).sort() : [];
  const recall = expected.size ? matched / expected.size : null;
  const precision = completeWithinScope && actual.size ? matched / actual.size : null;
  return { expected: expected.size, detected: actual.size, matched, missing, extra, recall, precision };
}
