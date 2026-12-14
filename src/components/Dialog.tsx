import { useLayoutEffect, useRef, type ReactNode } from 'react';

interface DialogProps {
  /** Called for Esc and other close requests (Android back, the close button inside the panel). */
  onClose: () => void;
  labelledBy?: string;
  label?: string;
  children: ReactNode;
  className?: string;
}

/**
 * One modal shell for every dialog: the native <dialog> opened with showModal() keeps focus inside,
 * makes the page behind it inert and handles Esc. Focus goes to the element marked `data-autofocus`
 * (React's autoFocus fires before the dialog is visible), and returns to the opener on close.
 * Render it only while the dialog should be open.
 */
export function Dialog({ onClose, labelledBy, label, children, className = '' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    const preferred = dialog.querySelector<HTMLElement>('[data-autofocus]');
    if (preferred) preferred.focus();
    else if (!dialog.contains(document.activeElement)) dialog.focus();
    return () => {
      if (dialog.open) dialog.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-labelledby={labelledBy}
      aria-label={label}
      className={`app-dialog backdrop-in ${className}`}
      onCancel={event => {
        event.preventDefault();
        onCloseRef.current();
      }}
      onKeyDown={event => {
        if (event.key !== 'Escape') return;
        // Handled here so the browser's own cancel does not also fire, and map shortcuts behind the dialog stay put.
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }}
    >
      {children}
    </dialog>
  );
}
