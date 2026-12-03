export function layoutPages(viewport: HTMLElement, article: HTMLElement, pages: boolean) {
  if (!pages) {
    article.style.removeProperty('height');
    article.style.removeProperty('column-width');
    return;
  }
  const style = getComputedStyle(article);
  const columns = parseInt(style.getPropertyValue('--reader-columns')) || 1;
  const gap = parseFloat(style.columnGap) || 0;
  // Older WebKit needs definite column dimensions inside the flex viewport.
  article.style.height = `${viewport.clientHeight}px`;
  article.style.columnWidth = `${Math.max(1, (viewport.clientWidth - gap * (columns - 1)) / columns)}px`;
}

export function pagination(viewport: HTMLElement, article: HTMLElement) {
  const gap = parseFloat(getComputedStyle(article).columnGap) || 0;
  const stride = viewport.clientWidth + gap;
  const total = Math.max(1, Math.ceil((viewport.scrollWidth + gap - 1) / stride));
  return { stride, total, current: Math.min(total, Math.round(viewport.scrollLeft / stride) + 1) };
}
