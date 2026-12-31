import { useState, type FormEvent } from 'react';
export function InstitutionRequest() {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    const data = new FormData(event.currentTarget);
    try {
      const response = await fetch('/api/institutions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(data)),
      });
      if (response.status === 400)
        setMessage(
          'Check the institution name and enter only the part after @.',
        );
      else if (response.status === 429)
        setMessage('Too many requests. Please try later.');
      else if (!response.ok) throw new Error();
      else if ((await response.json()).status === 'available')
        setMessage('Already available. Sign up with your institutional email.');
      else
        setMessage(
          'Pending review. Check back here with the same domain before signing up.',
        );
    } catch {
      setMessage('Could not check this institution. Please retry.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="mt-6">
      <summary className="cursor-pointer font-semibold underline">
        Check or add your institution
      </summary>
      <form className="mt-4 grid gap-3" onSubmit={send}>
        <p>
          Any institution can request access. We review the email domain before
          opening a campus.
        </p>
        <label>
          Institution name
          <input
            required
            minLength={2}
            maxLength={120}
            name="name"
            className="form-input"
          />
        </label>
        <label>
          Student email domain
          <input
            name="domain"
            required
            maxLength={253}
            placeholder="students.example.edu"
            className="form-input"
          />
        </label>
        <button
          className="rounded-lg bg-ink p-3 text-paper dark:bg-paper dark:text-ink"
          disabled={busy}
        >
          {busy ? 'Checking…' : 'Check or request access'}
        </button>
        <p role="status">{message}</p>
      </form>
    </details>
  );
}
