/**
 * A ResizeObserver that also reports once, right away, when it starts observing.
 *
 * React Three Fiber creates its renderer only after its ResizeObserver first reports, and browsers
 * hold those reports back while a page is hidden. Without this, a colony opened in the background
 * does nothing at all until it is shown. Later changes, including growing from zero size, still
 * come from the browser's own observer.
 */
export class EagerResizeObserver implements ResizeObserver {
  private readonly native: ResizeObserver;
  private readonly reportNow: () => void;

  constructor(callback: ResizeObserverCallback) {
    this.native = new window.ResizeObserver(callback);
    this.reportNow = () => callback([], this);
  }

  observe(target: Element, options?: ResizeObserverOptions): void {
    this.native.observe(target, options);
    this.reportNow();
  }

  unobserve(target: Element): void {
    this.native.unobserve(target);
  }

  disconnect(): void {
    this.native.disconnect();
  }
}
