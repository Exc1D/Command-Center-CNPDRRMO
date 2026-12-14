import { beforeEach, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom';

// jsdom has <dialog> but not its modal methods; this is enough for components/Dialog.tsx.
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

beforeEach(() => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'onLine') || {};
  Object.defineProperty(navigator, 'onLine', {
    value: true,
    writable: true,
    configurable: true,
    ...descriptor,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
