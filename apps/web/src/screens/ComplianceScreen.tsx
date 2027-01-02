import { useState, type JSX } from 'react';
import { Archive, CloudUpload, Download, FileSpreadsheet, RefreshCw, ShieldCheck } from 'lucide-react';
import type { CbmsSettingsDto, SalesRegisterRow } from '@nayaro/shared';
import { Page, PageHeader } from '@/components/layout/Page';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { LoadingState } from '@/components/ui/States';
import { Tabs } from '@/components/ui/Tabs';
import { TextField } from '@/components/ui/TextField';
import { useAuth } from '@/features/auth/hooks/useAuth';
import {
  downloads,
  useCbmsSettings,
  useSalesRegister,
  useSaveCbms,
  useSyncCbms,
} from '@/features/compliance/complianceApi';
import { ApiRequestError } from '@/services/apiClient';
import { formatDateTime } from '@/lib/dates';
import { formatPaisa } from '@/lib/money';
import { cn } from '@/lib/utils';

/**
 * IRD compliance, in one place: the sales register IRD asks for (its
 * "materialized view"), the connection to IRD's Central Billing Monitoring
 * System, and the audit-trail export and data backup.
 */
type Section = 'register' | 'cbms' | 'records';

export function ComplianceScreen(): JSX.Element {
  const [section, setSection] = useState<Section>('register');
  return (
    <Page>
      <PageHeader
        title="IRD compliance"
        description="Sales register, IRD (CBMS) sync, audit trail and backups, as Nepal's e-billing rules require."
      />
      <Tabs
        label="Compliance sections"
        value={section}
        onChange={setSection}
        items={[
          { value: 'register', label: 'Sales register', icon: FileSpreadsheet },
          { value: 'cbms', label: 'IRD sync (CBMS)', icon: CloudUpload },
          { value: 'records', label: 'Audit trail & backup', icon: Archive },
        ]}
        className="mb-5"
      />
      {section === 'register' && <RegisterSection />}
      {section === 'cbms' && <CbmsSection />}
      {section === 'records' && <RecordsSection />}
    </Page>
  );
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

function todayLocal(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date());
}
function monthStart(): string {
  return `${todayLocal().slice(0, 8)}01`;
}

function DateRange({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}): JSX.Element {
  const input =
    'bg-field text-text border-border-3 focus:border-accent-hover rounded-lg border px-2.5 py-1.5 text-[13.5px] outline-none';
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-medium">
      <label className="text-muted flex items-center gap-2">
        From
        <input type="date" value={from} max={to} onChange={(e) => onChange(e.target.value || from, to)} className={input} />
      </label>
      <label className="text-muted flex items-center gap-2">
        To
        <input type="date" value={to} min={from} onChange={(e) => onChange(from, e.target.value || to)} className={input} />
      </label>
    </div>
  );
}

function errorText(error: unknown): string {
  return error instanceof ApiRequestError && error.kind === 'http'
    ? error.message
    : 'Could not reach Nayaro RMS. Check your connection and try again.';
}

// ---------------------------------------------------------------------------
// Sales register
// ---------------------------------------------------------------------------

function RegisterSection(): JSX.Element {
  const [range, setRange] = useState({ from: monthStart(), to: todayLocal() });
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const register = useSalesRegister(range.from, range.to);

  const exportExcel = (): void => {
    setDownloading(true);
    setDownloadError(null);
    downloads
      .salesRegister(range.from, range.to)
      .catch((error: unknown) => setDownloadError(errorText(error)))
      .finally(() => setDownloading(false));
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
        <Button icon={Download} className="ml-auto" loading={downloading} onClick={exportExcel}>
          Download Excel
        </Button>
      </div>
      {downloadError !== null && <Alert>{downloadError}</Alert>}

      {register.isPending ? (
        <LoadingState label="Loading the sales register…" />
      ) : register.isError && register.data === undefined ? (
        <Alert>{errorText(register.error)}</Alert>
      ) : (
        <div className={cn('transition-opacity', register.isPlaceholderData && 'opacity-60')}>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Bills" value={String(register.data.totals.bills)} note={`${String(register.data.totals.returns)} sales returns`} />
            <Stat label="Taxable sales" value={formatPaisa(register.data.totals.taxablePaisa - register.data.totals.returnTaxablePaisa)} note="after returns" />
            <Stat label="VAT" value={formatPaisa(register.data.totals.vatPaisa - register.data.totals.returnVatPaisa)} note="after returns" />
            {register.data.cbms.enabled ? (
              <Stat
                label="Not yet with IRD"
                value={String(register.data.totals.notSynced)}
                note="bills and returns since IRD sync was switched on"
                tone={register.data.totals.notSynced > 0 ? 'warn' : undefined}
              />
            ) : (
              <Stat label="IRD sync" value="Off" note="Switch it on under IRD sync (CBMS)" />
            )}
          </div>
          <RegisterTable rows={register.data.rows} />
        </div>
      )}
      <p className="text-muted-2 mt-3 text-[12px] leading-relaxed">
        This is the materialized view IRD asks for. Voided bills stay on it, marked inactive, so every issued number is
        accounted for. Dates are business dates.
      </p>
    </>
  );
}

function RegisterTable({ rows }: { rows: readonly SalesRegisterRow[] }): JSX.Element {
  if (rows.length === 0) {
    return (
      <div className="border-border-2 bg-surface text-muted rounded-card border px-6 py-12 text-center text-[14px]">
        No bills in this period.
      </div>
    );
  }
  return (
    <div className="border-border-2 bg-surface overflow-x-auto rounded-card border">
      <table className="w-full text-[13px]">
        <thead className="border-border bg-surface-2 border-b">
          <tr className="text-muted text-caption font-semibold">
            <th className="px-3 py-2.5 text-left">Bill no.</th>
            <th className="px-2 py-2.5 text-left">Miti (BS)</th>
            <th className="px-2 py-2.5 text-left">Customer</th>
            <th className="px-2 py-2.5 text-right">Taxable</th>
            <th className="px-2 py-2.5 text-right">VAT</th>
            <th className="px-2 py-2.5 text-right">Non-taxable</th>
            <th className="px-2 py-2.5 text-right">Total</th>
            <th className="px-2 py-2.5 text-left">IRD</th>
            <th className="px-3 py-2.5 text-left">Entered / printed</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const inactive = row.kind === 'INVOICE' && !row.isActive;
            const isReturn = row.kind === 'CREDIT_NOTE';
            return (
              <tr key={row.id} className={cn('border-border/70 border-b last:border-b-0', inactive && 'opacity-60')}>
                <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap">
                  <span className={cn(inactive && 'line-through', isReturn && 'text-danger-fg')}>{row.billNo}</span>
                  <span className="text-muted-2 ml-1.5 text-[11px] font-normal">{row.fiscalYear}</span>
                  {isReturn && <span className="text-muted-2 block text-[11px] font-normal">returns #{row.refBillNo}</span>}
                  {inactive && <span className="text-danger-fg block text-[11px] font-normal">Voided</span>}
                </td>
                <td className="px-2 py-2 font-mono whitespace-nowrap">{row.billDateBs}</td>
                <td className="px-2 py-2">
                  {row.customerName || <span className="text-muted-3">—</span>}
                  {row.customerPan && <span className="text-muted-2 block font-mono text-[11px]">PAN {row.customerPan}</span>}
                </td>
                <Money paisa={row.taxablePaisa} negative={isReturn} />
                <Money paisa={row.vatPaisa} negative={isReturn} />
                <Money paisa={row.exemptPaisa} negative={isReturn} />
                <Money paisa={row.totalPaisa} negative={isReturn} bold />
                <td className="px-2 py-2 text-[12px] font-semibold whitespace-nowrap">
                  {row.syncWithIrd ? (
                    <span className="text-ok-fg">Synced</span>
                  ) : row.syncExpected ? (
                    <span className="text-warn-fg">Pending</span>
                  ) : (
                    <span className="text-muted-3">—</span>
                  )}
                </td>
                <td className="text-muted px-3 py-2 text-[12px]">
                  {row.enteredBy}
                  <span className="text-muted-2 block text-[11px]">
                    {row.isPrinted ? `printed by ${row.printedBy ?? '—'}` : isReturn ? row.reason : 'not printed'}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Money({ paisa, negative = false, bold = false }: { paisa: number; negative?: boolean; bold?: boolean }): JSX.Element {
  return (
    <td className={cn('px-2 py-2 text-right font-mono whitespace-nowrap', bold && 'font-semibold', negative && 'text-danger-fg')}>
      {paisa === 0 ? <span className="text-muted-3">—</span> : `${negative ? '−' : ''}${formatPaisa(paisa)}`}
    </td>
  );
}

// ---------------------------------------------------------------------------
// CBMS
// ---------------------------------------------------------------------------

function CbmsSection(): JSX.Element {
  const cbms = useCbmsSettings();
  const { staff } = useAuth();
  if (cbms.isPending) return <LoadingState label="Loading IRD connection…" />;
  if (cbms.isError) return <Alert>{errorText(cbms.error)}</Alert>;
  return <CbmsForm settings={cbms.data} canEdit={staff?.role === 'OWNER'} />;
}

function CbmsForm({ settings, canEdit }: { settings: CbmsSettingsDto; canEdit: boolean }): JSX.Element {
  const save = useSaveCbms();
  const sync = useSyncCbms();
  const [environment, setEnvironment] = useState<'TEST' | 'LIVE'>(settings.environment);
  const [username, setUsername] = useState(settings.environment === 'LIVE' ? (settings.username ?? '') : '');
  const [password, setPassword] = useState('');
  const [sellerPan, setSellerPan] = useState(
    settings.environment === 'LIVE' ? (settings.sellerPan ?? '') : settings.restaurantPan,
  );
  const [saved, setSaved] = useState<string | null>(null);

  const submit = (enabled: boolean): void => {
    setSaved(null);
    save.mutate(
      {
        enabled,
        environment,
        ...(environment === 'LIVE' ? { username, sellerPan, ...(password ? { password } : {}) } : {}),
      },
      {
        onSuccess: () => {
          setPassword('');
          setSaved(enabled ? 'Saved. New bills will be sent to IRD as they are issued.' : 'IRD sync switched off.');
        },
      },
    );
  };

  const pending = settings.queue.pendingInvoices + settings.queue.pendingCreditNotes;

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardHeader
          title="Connection"
          description="Every tax invoice and credit note is posted to IRD's Central Billing Monitoring System when it is issued. If IRD cannot be reached, it is retried automatically."
        />
        <CardBody>
          <div
            className={cn(
              'mb-4 rounded-control border px-3.5 py-2.5 text-[13px] font-semibold',
              settings.enabled ? 'border-ok/40 bg-ok/8 text-ok-fg' : 'border-border-3 text-muted',
            )}
          >
            {settings.enabled
              ? `On · ${settings.environment === 'LIVE' ? 'live IRD ledger' : 'IRD test server'}${settings.enabledAt ? ` · since ${formatDateTime(settings.enabledAt)}` : ''}`
              : 'Off · bills are not being sent to IRD'}
          </div>

          <fieldset disabled={!canEdit} className="space-y-3">
            <legend className="text-muted mb-1 text-[12.5px] font-semibold">Where to send bills</legend>
            <Choice
              checked={environment === 'TEST'}
              onSelect={() => setEnvironment('TEST')}
              title="IRD test server"
              detail="Uses IRD's public test account (PAN 999999999). Nothing reaches your real tax records. Use it to check everything works, and for IRD's demonstration."
            />
            <Choice
              checked={environment === 'LIVE'}
              onSelect={() => setEnvironment('LIVE')}
              title="Live (your IRD taxpayer login)"
              detail={
                settings.liveAllowed
                  ? 'Bills go to your real CBMS record, using your IRD taxpayer portal username and password.'
                  : 'Available once IRD has approved Nayaro RMS and your restaurant\'s own user permission. Nayaro switches it on for you then.'
              }
              disabled={!settings.liveAllowed}
            />
            {environment === 'LIVE' && (
              <div className="grid gap-3 pt-1 sm:grid-cols-2">
                <TextField label="IRD portal username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
                <TextField
                  label="IRD portal password"
                  secret
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  hint={settings.hasPassword ? 'Saved. Leave blank to keep it.' : 'Stored encrypted. Never shown again.'}
                  autoComplete="new-password"
                />
                <TextField
                  label="Seller PAN"
                  value={sellerPan}
                  inputMode="numeric"
                  maxLength={9}
                  onChange={(e) => setSellerPan(e.target.value.replace(/\D/g, ''))}
                  hint={settings.restaurantPan ? `Your restaurant's PAN is ${settings.restaurantPan}.` : undefined}
                />
              </div>
            )}
            {environment === 'LIVE' && !settings.secretConfigured && (
              <Alert>The server is not set up to store IRD passwords yet. Contact Nayaro support.</Alert>
            )}
          </fieldset>

          {save.isError && <Alert>{errorText(save.error)}</Alert>}
          {saved !== null && <p className="text-ok-fg mt-3 text-[13px] font-medium">{saved}</p>}

          {canEdit ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button loading={save.isPending} onClick={() => submit(true)}>
                {settings.enabled ? 'Save' : 'Switch on IRD sync'}
              </Button>
              {settings.enabled && (
                <Button variant="secondary" disabled={save.isPending} onClick={() => submit(false)}>
                  Switch off
                </Button>
              )}
            </div>
          ) : (
            <p className="text-muted-2 mt-4 text-[12px]">Only the owner can change the IRD connection.</p>
          )}
        </CardBody>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader title="Waiting to reach IRD" />
        <CardBody>
          <p className="font-mono text-[28px] font-bold">{pending}</p>
          <p className="text-muted text-[12.5px]">
            {settings.queue.pendingInvoices} bills · {settings.queue.pendingCreditNotes} credit notes
          </p>
          {settings.queue.lastError !== null && (
            <p className="text-warn-fg mt-3 text-[12.5px] font-medium">Last error: {settings.queue.lastError}</p>
          )}
          {sync.data !== undefined && (
            <p className="text-muted mt-3 text-[12.5px]">
              {sync.data.result.synced} sent, {sync.data.result.failed} still failing.
            </p>
          )}
          {sync.isError && <Alert>{errorText(sync.error)}</Alert>}
          <Button
            variant="secondary"
            icon={RefreshCw}
            className="mt-4"
            disabled={!settings.enabled}
            loading={sync.isPending}
            onClick={() => sync.mutate()}
          >
            Send now
          </Button>
          <p className="text-muted-2 mt-3 text-[11.5px] leading-relaxed">
            Retries run on their own every few minutes. Each bill shows whether it reached IRD in the sales register.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}

function Choice({
  checked,
  onSelect,
  title,
  detail,
  disabled = false,
}: {
  checked: boolean;
  onSelect: () => void;
  title: string;
  detail: string;
  disabled?: boolean;
}): JSX.Element {
  return (
    <label
      className={cn(
        'flex cursor-pointer gap-3 rounded-card border px-3.5 py-3',
        checked ? 'border-accent bg-accent/8' : 'border-border-3',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <input type="radio" className="mt-1" checked={checked} disabled={disabled} onChange={onSelect} />
      <span>
        <span className="block text-[14px] font-semibold">{title}</span>
        <span className="text-muted block text-[12.5px] leading-relaxed">{detail}</span>
      </span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Audit trail and backup
// ---------------------------------------------------------------------------

function RecordsSection(): JSX.Element {
  const { staff } = useAuth();
  const isOwner = staff?.role === 'OWNER';
  const [range, setRange] = useState({ from: monthStart(), to: todayLocal() });
  const [busy, setBusy] = useState<'audit' | 'backup' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);

  const run = (kind: 'audit' | 'backup'): void => {
    setBusy(kind);
    setError(null);
    (kind === 'audit' ? downloads.auditTrail(range.from, range.to) : downloads.backup())
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(null));
  };

  if (!isOwner) {
    return <Alert>The audit trail and backups are available to the owner only.</Alert>;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader
          title="Audit trail"
          description="Every sign-in, setting change, void, credit note, refund and export, with who did it, when and from where."
        />
        <CardBody>
          <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
          <Button icon={FileSpreadsheet} className="mt-4" loading={busy === 'audit'} onClick={() => run('audit')}>
            Download audit trail (Excel)
          </Button>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Backup"
          description="A complete copy of your restaurant's records: bills, credit notes, payments, orders, menu, staff (without passwords), customers and the audit trail."
        />
        <CardBody>
          <Button icon={Archive} loading={busy === 'backup'} onClick={() => run('backup')}>
            Download full backup
          </Button>
          <p className="text-muted-2 mt-3 text-[12px] leading-relaxed">
            Keep copies somewhere safe, such as an external drive. Nayaro also backs up the server database every day. To
            restore from a backup, contact Nayaro support.
          </p>

          <label className="mt-5 block">
            <span className="text-muted mb-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold">
              <ShieldCheck size={14} aria-hidden /> Check a backup file
            </span>
            <input
              type="file"
              accept="application/json,.json"
              className="text-[13px]"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void verifyBackupFile(file).then(setCheck);
              }}
            />
          </label>
          {check !== null && (
            <p className={cn('mt-2 text-[13px] font-medium', check.ok ? 'text-ok-fg' : 'text-danger-fg')}>{check.text}</p>
          )}
        </CardBody>
      </Card>
      {error !== null && (
        <div className="lg:col-span-2">
          <Alert>{error}</Alert>
        </div>
      )}
    </div>
  );
}

/** Confirms a backup file is whole and unaltered, in the browser: the file never leaves the machine. */
async function verifyBackupFile(file: File): Promise<{ ok: boolean; text: string }> {
  try {
    const parsed = JSON.parse(await file.text()) as {
      format?: string;
      sha256?: string;
      createdAt?: string;
      restaurant?: { name?: string };
      counts?: Record<string, number>;
      data?: unknown;
    };
    if (parsed.format !== 'nayaro-rms-backup' || !parsed.sha256 || parsed.data === undefined) {
      return { ok: false, text: 'This is not a Nayaro RMS backup file.' };
    }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parsed.data)));
    const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    if (hex !== parsed.sha256) return { ok: false, text: 'This backup has been changed or damaged. Do not rely on it.' };
    return {
      ok: true,
      text: `Good backup of ${parsed.restaurant?.name ?? 'your restaurant'} from ${
        parsed.createdAt ? formatDateTime(parsed.createdAt) : 'an unknown date'
      }: ${String(parsed.counts?.['invoice'] ?? 0)} bills, ${String(parsed.counts?.['order'] ?? 0)} orders.`,
    };
  } catch {
    return { ok: false, text: 'Could not read this file.' };
  }
}

// ---------------------------------------------------------------------------
// Bits
// ---------------------------------------------------------------------------

function Alert({ children }: { children: string }): JSX.Element {
  return (
    <p role="alert" className="border-danger/40 bg-danger/8 text-danger-fg mt-3 rounded-lg border px-3 py-2 text-[12.5px] font-medium">
      {children}
    </p>
  );
}

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'warn' }): JSX.Element {
  return (
    <div className="border-border bg-surface shadow-card rounded-card border px-4 py-3">
      <p className="text-muted text-caption font-semibold">{label}</p>
      <p className={cn('mt-1 font-mono text-[19px] font-bold tracking-tight', tone === 'warn' && 'text-warn-fg')}>{value}</p>
      {note !== undefined && <p className="text-muted-2 mt-0.5 text-[11px]">{note}</p>}
    </div>
  );
}
