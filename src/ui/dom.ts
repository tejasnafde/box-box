export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  const { class: cls, ...rest } = props;
  if (cls) e.className = cls;
  Object.assign(e, rest);
  e.append(...children);
  return e;
}
export function lapTime(t: number): string {
  if (!(t > 0)) return '-';
  const ms = Math.round(t * 1000);
  const m = Math.floor(ms / 60000);
  return `${m}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}

/** Moves the focus with a controller. Returns true when it did something. */
export function navigate(root: HTMLElement, action: string): boolean {
  const all = [...root.querySelectorAll<HTMLElement>('button, input, select, summary, textarea')].filter((e) => e.checkVisibility({ visibilityProperty: true }) && !(e as HTMLButtonElement).disabled);
  if (!all.length) return false;
  const now = document.activeElement as HTMLElement;
  const i = all.indexOf(now);
  const slider = now instanceof HTMLInputElement && now.type === 'range' ? now : null;
  if (slider && (action === 'left' || action === 'right')) {
    if (action === 'left') slider.stepDown();
    else slider.stepUp();
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  if (action === 'press' && i >= 0) {
    now.click();
    return true;
  }
  const d = action === 'down' || action === 'right' ? 1 : action === 'up' || action === 'left' ? -1 : 0;
  if (!d) return false;
  const next = all[i < 0 ? 0 : (i + d + all.length) % all.length];
  next.focus();
  next.scrollIntoView({ block: 'nearest' });
  return true;
}
