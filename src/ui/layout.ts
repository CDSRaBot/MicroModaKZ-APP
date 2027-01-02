export function catalogColumnCount(viewportWidth: number): 2 | 3 | 4 {
  if (viewportWidth >= 1024) return 4;
  if (viewportWidth >= 640) return 3;
  return 2;
}

export function isWithinImagePrefetchRange(
  imageTop: number,
  viewportHeight: number,
  prefetchViewports = 2,
): boolean {
  return imageTop <= viewportHeight * (1 + prefetchViewports)
    && imageTop >= -viewportHeight;
}
