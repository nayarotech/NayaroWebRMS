import type { CSSProperties, JSX, ReactNode } from 'react';
import type { BillPaperSpec, CreditNoteDto } from '@nayaro/shared';
import { NAYARO_BRAND } from '@nayaro/shared';
import { formatPaisa } from '@/lib/money';
import { amountInWords } from '@/lib/amountInWords';

/**
 * The credit note (sales return) as it goes on paper. Same rules as the bill
 * (ReceiptDocument): inline styles, one ink, dashed rules, and every figure
 * from the document itself, never from current settings.
 */
export function CreditNoteDocument({
  note,
  paper,
}: {
  note: CreditNoteDto;
  paper: BillPaperSpec;
}): JSX.Element {
  const narrow = paper.id === 'THERMAL_58';
  const base = narrow ? 10.5 : paper.id === 'A4' ? 12 : 11.5;
  const root: CSSProperties = {
    width: paper.widthCss,
    margin: '0 auto',
    padding: paper.continuous ? '0' : '10mm 0',
    color: '#000',
    background: '#fff',
    fontFamily: "'IBM Plex Mono', ui-monospace, 'Cascadia Mono', Consolas, monospace",
    fontSize: `${String(base)}px`,
    lineHeight: 1.45,
    wordBreak: 'break-word',
  };

  return (
    <div style={root}>
      <Centre>
        <div style={{ fontSize: `${String(base + 4)}px`, fontWeight: 800 }}>{note.seller.name ?? '—'}</div>
        {note.seller.address && <div>{note.seller.address}</div>}
        {note.seller.pan && <div>PAN: {note.seller.pan}</div>}
        <div style={{ marginTop: '4px', fontWeight: 800 }}>CREDIT NOTE (SALES RETURN)</div>
      </Centre>
      <Rule />
      <Row label="Credit note" value={`#${note.documentNumber}`} />
      <Row label="Fiscal yr" value={note.fiscalYearLabel} />
      {note.issuedDateBs && <Row label="Miti (BS)" value={note.issuedDateBs} />}
      <Row label="Date (AD)" value={new Date(note.issuedAt).toLocaleString()} />
      <Rule />
      <Row label="Against bill" value={`#${note.invoice.documentNumber}`} />
      <Row label="Bill FY" value={note.invoice.fiscalYearLabel} />
      {note.invoice.issuedDateBs && <Row label="Bill miti" value={note.invoice.issuedDateBs} />}
      {note.buyer.name && <Row label="Customer" value={note.buyer.name} />}
      {note.buyer.pan && <Row label="Buyer PAN" value={note.buyer.pan} />}
      <div style={{ marginTop: '3px' }}>Reason: {note.reason}</div>
      <Rule />
      {note.lines.map((line) => (
        <div key={line.lineNumber} style={{ marginBottom: '3px' }}>
          <div>{line.description}</div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>
              {line.quantity} x {money(line.unitPricePaisa)}
            </span>
            <span style={{ fontWeight: 700 }}>{money(line.lineTotalPaisa)}</span>
          </div>
        </div>
      ))}
      <Rule />
      {note.discountPaisa > 0 && <Row label="Discount" value={`-${money(note.discountPaisa)}`} />}
      {note.serviceChargePaisa > 0 && <Row label="Service charge" value={money(note.serviceChargePaisa)} />}
      {note.vatRateBp > 0 ? (
        <>
          <Row label="Taxable amount" value={money(note.taxablePaisa)} />
          <Row label={`VAT ${String(note.vatRateBp / 100)}%`} value={money(note.vatPaisa)} />
        </>
      ) : (
        <Row label="Non-taxable amount" value={money(note.exemptPaisa)} />
      )}
      {note.roundingAdjustmentPaisa !== 0 && <Row label="Rounding" value={money(note.roundingAdjustmentPaisa)} />}
      <Rule />
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: `${String(base + 3)}px`,
          fontWeight: 800,
        }}
      >
        <span>TOTAL RETURNED</span>
        <span>{formatPaisa(note.grandTotalPaisa)}</span>
      </div>
      <div style={{ fontSize: `${String(base - 1)}px` }}>{amountInWords(note.grandTotalPaisa)}</div>
      <Rule />
      <Row label="Issued by" value={note.issuedBy.name} />
      <div style={{ marginTop: '18px', display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
        <span style={{ borderTop: '1px dashed #000', flex: 1, paddingTop: '2px' }}>Customer</span>
        <span style={{ borderTop: '1px dashed #000', flex: 1, paddingTop: '2px', textAlign: 'right' }}>
          Authorised
        </span>
      </div>
      <Centre>
        <div style={{ marginTop: '8px', fontSize: `${String(base - 1.5)}px`, opacity: 0.7 }}>
          {NAYARO_BRAND.productName}
        </div>
      </Centre>
      {paper.continuous && <div style={{ height: '12mm' }} />}
    </div>
  );
}

function money(paisa: number): string {
  return (paisa / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function Centre({ children }: { children: ReactNode }): JSX.Element {
  return <div style={{ textAlign: 'center' }}>{children}</div>;
}

function Rule(): JSX.Element {
  return <div aria-hidden style={{ borderTop: '1px dashed #000', margin: '5px 0', height: 0 }} />;
}

function Row({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
      <span style={{ whiteSpace: 'pre' }}>{label}</span>
      <span style={{ textAlign: 'right' }}>{value}</span>
    </div>
  );
}
