import { afterEach, expect, it, vi } from 'vitest';
import { downloadBlob } from './download';

afterEach(() => vi.useRealTimers());

it('clicks a temporary link and revokes the URL only after the download has started', () => {
  vi.useFakeTimers();
  const createObjectURL = vi.fn(() => 'blob:report');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toBe('plan.cnplan');
    expect(this.getAttribute('href')).toBe('blob:report');
  });
  try {
    downloadBlob(new Blob(['{}']), 'plan.cnplan');
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).not.toHaveBeenCalled();
    expect(document.querySelector('a[download]')).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:report');
  } finally {
    vi.unstubAllGlobals();
  }
});
