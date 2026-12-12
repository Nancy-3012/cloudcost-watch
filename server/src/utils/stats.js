// Robust statistics for anomaly detection.

export function median(values) {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Median absolute deviation: median(|x - median(x)|).
export function mad(values, center = median(values)) {
  return median(values.map((v) => Math.abs(v - center)));
}
