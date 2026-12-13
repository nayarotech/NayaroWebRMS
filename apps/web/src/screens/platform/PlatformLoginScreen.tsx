import { useState, type FormEvent, type JSX } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import { RmsWordmark } from '@/components/brand/Brand';
import { NayaroAttribution } from '@/components/layout/NayaroBrand';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { InlineAlert } from '@/components/ui/States';
import { ApiRequestError } from '@/services/apiClient';
import { platformApi, usePlatformStore } from '@/features/platform/platformApi';

/** Sign-in for Nayaro Technology staff. Restaurant accounts cannot use it. */
export function PlatformLoginScreen(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const { token, setSession } = usePlatformStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (token !== null) return <Navigate to="/admin" replace />;

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await platformApi.login(email.trim(), password);
      setSession(result.token, result.admin);
      const from = (location.state as { from?: string } | null)?.from;
      await navigate(from?.startsWith('/admin') === true ? from : '/admin', { replace: true });
    } catch (cause: unknown) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-base relative grid min-h-dvh place-items-center px-4 py-10">
      <div className="relative w-full max-w-sm">
        <div className="mb-6 flex items-center justify-between gap-3">
          <RmsWordmark />
          <span className="border-border-3 text-text-2 rounded-control border px-2 py-0.5 text-[12px] font-semibold">
            Console
          </span>
        </div>
        <div className="bg-surface border-border rounded-panel border p-7 shadow-[0_1px_2px_rgb(28_26_23/5%),0_8px_24px_-12px_rgb(28_26_23/12%)]">
        <h1 className="font-display text-title font-bold tracking-[-0.01em]">Nayaro console</h1>
        <p className="text-muted mt-1 mb-6 flex items-center gap-1.5 text-caption">
          <ShieldCheck size={14} aria-hidden />
          For Nayaro Technology staff only.
        </p>
        <form
          noValidate
          onSubmit={(event) => {
            void onSubmit(event);
          }}
        >
          <TextField
            label="Email"
            type="email"
            autoComplete="username"
            autoFocus
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setError(null);
            }}
          />
          <TextField
            label="Password"
            secret
            autoComplete="current-password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setError(null);
            }}
          />
          {error !== null && <InlineAlert className="mb-4">{error}</InlineAlert>}
          <Button
            type="submit"
            size="lg"
            className="w-full"
            loading={busy}
            disabled={email === '' || password === ''}
          >
            Sign in
          </Button>
        </form>
        </div>
        <NayaroAttribution className="text-muted mt-5 text-center text-caption" />
      </div>
    </div>
  );
}
