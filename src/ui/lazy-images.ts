import { isWithinImagePrefetchRange } from './layout.ts';

export function observeLazyImages(
  container: ParentNode,
  observerFactory: typeof IntersectionObserver | undefined = globalThis.IntersectionObserver,
  viewportHeight?: number,
): () => void {
  const images = [...container.querySelectorAll<HTMLImageElement>('img[data-src]')];
  if (!observerFactory) {
    const loadNearbyImages = (): void => {
      if (typeof window === 'undefined') return;
      for (const image of images) {
        if (!image.dataset.src) continue;
        if (!isWithinImagePrefetchRange(image.getBoundingClientRect().top, window.innerHeight)) continue;
        image.src = image.dataset.src;
        image.removeAttribute('data-src');
      }
    };
    if (typeof window === 'undefined') return () => {};
    window.addEventListener('scroll', loadNearbyImages, { passive: true });
    window.addEventListener('resize', loadNearbyImages);
    loadNearbyImages();
    return () => {
      window.removeEventListener('scroll', loadNearbyImages);
      window.removeEventListener('resize', loadNearbyImages);
    };
  }

  const currentViewportHeight = (): number => viewportHeight
    ?? (typeof window === 'undefined' ? 0 : window.innerHeight);
  const createObserver = (): IntersectionObserver =>
    new observerFactory((entries, activeObserver) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const image = entry.target as HTMLImageElement;
        image.src = image.dataset.src ?? '';
        image.removeAttribute('data-src');
        activeObserver.unobserve(image);
      }
    }, { rootMargin: `${2 * currentViewportHeight()}px 0px` });

  let observer = createObserver();
  for (const image of images) observer.observe(image);

  const resizeObserverMargin = (): void => {
    observer.disconnect();
    observer = createObserver();
    for (const image of images) {
      if (image.dataset.src) observer.observe(image);
    }
  };
  const canObserveResize = viewportHeight === undefined && typeof window !== 'undefined';
  if (canObserveResize) window.addEventListener('resize', resizeObserverMargin);

  return () => {
    observer.disconnect();
    if (canObserveResize) window.removeEventListener('resize', resizeObserverMargin);
  };
}
