import { useEffect, useState, type JSX } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { FileMinus2, Printer } from 'lucide-react';
import type { InvoiceDto } from '@nayaro/shared';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { LoadingState } from '@/components/ui/States';
import { CorrectionDialog } from '@/features/corrections/components/CorrectionDialog';
import { paperSpec, readPaperPreference } from '@/features/billing/print/paperPreference';
import { ApiRequestError } from '@/services/apiClient';
import { formatPaisa } from '@/lib/money';
import { formatDateTime } from '@/lib/dates';
import { issueCreditNote, useCreditNote } from './complianceApi';
import { CreditNoteDocument } from './CreditNoteDocument';

/**
 * Sales return on the billing screen.
 *
 * For a SETTLED bill an owner or manager can issue a credit note - IRD's only
 * way to undo a sale once it is paid. Once issued, the note is shown here and
 * can be printed (the customer gets one copy, the restaurant keeps one).
 * Returning the money is still done with Refund, separately.
 */
export function CreditNotePanel({
  invoice,
  mayCorrect,
  onChanged,
}: {
  invoice: InvoiceDto;
  mayCorrect: boolean;
  onChanged: () => void;
}): JSX.Element | null {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [printId, setPrintId] = useState<string | null>(null);
  const client = useQueryClient();

  const settled = invoice.settlement.status === 'PAID' && invoice.status === 'ACTIVE';
  const note = invoice.creditNote;

  if (note === null && !(settled && mayCorrect)) return null;

  return (
    <div className="border-border-3 mt-4 rounded-card border px-4 py-3">
      {note === null ? (
        <>
          <p className="text-[14px] font-semibold">Sales return</p>
          <p className="text-muted mt-0.5 text-[12.5px] leading-relaxed">
            A paid bill cannot be voided. If the sale has to be undone, issue a credit note: it cancels
            this bill in the sales register{invoice.cbms.syncedAt ? ' and in IRD' : ''}. Give the money
            back with Refund.
          </p>
          <Button
            variant="secondary"
            icon={FileMinus2}
            className="mt-3"
            onClick={() => {
              setError(null);
              setAsking(true);
            }}
          >
            Issue credit note
          </Button>
        </>
      ) : (
        <>
          <p className="text-danger-fg text-[14px] font-semibold">
            Returned · credit note {note.documentNumber}
          </p>
          <p className="text-muted mt-0.5 text-[12.5px]">
            {formatDateTime(note.issuedAt)} · {note.reason}
          </p>
          <Button
            variant="secondary"
            icon={Printer}
            className="mt-3"
            onClick={() => {
              setPrintId(note.id);
            }}
          >
            Print credit note
          </Button>
        </>
      )}

      <CorrectionDialog
        open={asking}
        title={`Credit note for invoice #${invoice.documentNumber}?`}
        consequence={`A credit note for the full ${formatPaisa(invoice.grandTotalPaisa)} will be issued against invoice #${invoice.documentNumber}. It gets its own number, cannot be undone, and the sale will no longer count in sales or VAT. Money is not returned automatically: use Refund for that.`}
        confirmLabel="Issue credit note"
        busy={busy}
        error={error}
        onClose={() => {
          setAsking(false);
        }}
        onConfirm={(reason) => {
          setBusy(true);
          setError(null);
          issueCreditNote(invoice.id, reason)
            .then(({ creditNote }) => {
              setAsking(false);
              client.setQueryData(['compliance', 'credit-note', creditNote.id], { creditNote });
              onChanged();
              setPrintId(creditNote.id);
            })
            .catch((cause: unknown) => {
              setError(
                cause instanceof ApiRequestError && cause.kind === 'http'
                  ? cause.message
                  : 'Could not reach Nayaro RMS. Nothing was issued; try again.',
              );
            })
            .finally(() => {
              setBusy(false);
            });
        }}
      />

      {printId !== null && (
        <PrintCreditNote
          id={printId}
          onClose={() => {
            setPrintId(null);
          }}
        />
      )}
    </div>
  );
}

function PrintCreditNote({ id, onClose }: { id: string; onClose: () => void }): JSX.Element {
  const note = useCreditNote(id);
  const [printing, setPrinting] = useState(false);
  const spec = paperSpec(readPaperPreference());
  const target = document.getElementById('print-root');

  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = `@page { size: ${spec.pageSize}; margin: ${spec.continuous ? '0' : '12mm'}; }`;
    document.head.append(style);
    return () => {
      style.remove();
    };
  }, [spec.pageSize, spec.continuous]);

  useEffect(() => {
    if (!printing) return;
    // Two frames: after React commits, then after the browser paints.
    const first = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
        setPrinting(false);
      });
    });
    return () => {
      cancelAnimationFrame(first);
    };
  }, [printing]);

  return (
    <>
      <Modal
        open
        title="Credit note"
        onClose={onClose}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            <Button
              icon={Printer}
              disabled={note.data === undefined || printing}
              onClick={() => {
                setPrinting(true);
              }}
            >
              Print
            </Button>
          </>
        }
      >
        <div className="border-border-2 bg-neutral-tint max-h-[60vh] overflow-auto rounded-card border p-5">
          {note.data === undefined ? (
            <LoadingState label="Loading the credit note…" />
          ) : (
            <div className="mx-auto w-fit bg-white p-4 shadow-sm">
              <CreditNoteDocument note={note.data} paper={spec} />
            </div>
          )}
        </div>
      </Modal>
      {printing && note.data !== undefined && target !== null &&
        createPortal(<CreditNoteDocument note={note.data} paper={spec} />, target)}
    </>
  );
}
