import { useId, useState } from 'react';
import { create } from 'zustand';
import { Dialog } from './Dialog';

interface TextField {
  label: string;
  placeholder?: string;
  /** The confirm button stays disabled until the typed text matches exactly (type-the-name deletes). */
  mustEqual?: string;
}

interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** 'danger' paints the confirm button as destructive. */
  tone?: 'danger' | 'default';
}

interface Request extends ConfirmOptions {
  field?: TextField;
  resolve: (value: string | null) => void;
}

const useConfirmStore = create<{ request: Request | null }>(() => ({ request: null }));

function open(options: ConfirmOptions, field?: TextField) {
  return new Promise<string | null>(resolve => {
    // A newer question replaces an unanswered one; the older caller sees "cancelled".
    useConfirmStore.getState().request?.resolve(null);
    useConfirmStore.setState({ request: { ...options, field, resolve } });
  });
}

/** In-app replacement for window.confirm(): resolves true only when the operator presses the confirm button. */
export async function askConfirm(options: ConfirmOptions) {
  return (await open(options)) !== null;
}

/** In-app replacement for window.prompt(): resolves the trimmed text, or null when cancelled. */
export function askText(options: ConfirmOptions & { field: TextField }) {
  const { field, ...rest } = options;
  return open(rest, field);
}

/** Mount once near the app root; it shows whichever question is waiting. */
export function ConfirmHost() {
  const request = useConfirmStore(state => state.request);
  if (!request) return null;
  return <ConfirmPanel key={`${request.title}:${request.message ?? ''}`} request={request} />;
}

function ConfirmPanel({ request }: { request: Request }) {
  const id = useId();
  const [text, setText] = useState('');
  const finish = (value: string | null) => {
    if (useConfirmStore.getState().request === request) useConfirmStore.setState({ request: null });
    request.resolve(value);
  };
  const { field } = request;
  const trimmed = text.trim();
  const ready = !field || (field.mustEqual !== undefined ? text === field.mustEqual : trimmed.length > 0);
  const danger = request.tone === 'danger';
  return (
    <Dialog onClose={() => finish(null)} labelledBy={`${id}-title`}>
      <form
        className="sheet-in w-full max-w-md rounded-2xl p-6 bg-surface-container-lowest shadow-ambient text-on-surface space-y-4"
        onSubmit={event => {
          event.preventDefault();
          if (ready) finish(field ? trimmed : '');
        }}
      >
        <h2 id={`${id}-title`} className="text-lg font-bold">
          {request.title}
        </h2>
        {request.message && <p className="text-sm leading-relaxed whitespace-pre-line">{request.message}</p>}
        {field && (
          <label className="block text-sm font-semibold" htmlFor={`${id}-field`}>
            {field.label}
            <input
              id={`${id}-field`}
              data-autofocus
              value={text}
              maxLength={120}
              autoComplete="off"
              placeholder={field.placeholder}
              onChange={event => setText(event.target.value)}
              className="mt-1.5 w-full min-h-12 bg-surface-container-lowest border border-outline-variant/60 px-3 rounded-xl text-base font-normal"
            />
          </label>
        )}
        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            type="button"
            data-autofocus={field ? undefined : true}
            onClick={() => finish(null)}
            className="min-h-12 rounded-xl border border-outline-variant/60 bg-surface-container-lowest text-sm font-bold"
          >
            {request.cancelLabel ?? 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={!ready}
            className={`min-h-12 rounded-xl text-sm font-bold disabled:opacity-40 ${danger ? 'bg-error-container text-on-error-container' : 'btn-primary'}`}
          >
            {request.confirmLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
