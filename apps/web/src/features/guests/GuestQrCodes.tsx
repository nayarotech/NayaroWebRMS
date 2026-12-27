import { useEffect, useRef, useState, type JSX } from 'react';
import { createPortal } from 'react-dom';
import { Printer, RefreshCw } from 'lucide-react';
import type { GuestTableQrDto } from '@nayaro/shared';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { QrCode } from '@/features/connect/components/QrCode';
import { errorText, useGuestTables, useReissueTableQr } from './useGuests';

/** The link a table's QR code opens: the menu, with the table's token. */
export function tableQrUrl(workspace: string, qrToken: string): string {
  return `${window.location.origin}/m/${workspace}?t=${qrToken}`;
}

/**
 * One QR code per table. Scanning opens the menu; a guest who joins the list
 * from it is checked in at that table, which is how the cashier knows whose
 * bill is whose without asking.
 */
export function GuestQrCodes({ signupEnabled }: { signupEnabled: boolean }): JSX.Element {
  const tables = useGuestTables();
  const reissue = useReissueTableQr();
  const [printing, setPrinting] = useState<readonly GuestTableQrDto[] | null>(null);
  const [confirming, setConfirming] = useState<GuestTableQrDto | null>(null);

  if (tables.isPending) return <LoadingState label="Loading tables" />;
  if (tables.isError) return <ErrorState error={tables.error} onRetry={() => void tables.refetch()} />;
  const { workspace } = tables.data;
  const list = tables.data.tables;

  return (
    <Card>
      <CardHeader
        title="Table QR codes"
        description="Print one for each table. Guests scan it to see the menu and join your guest list."
        actions={
          list.length > 0 ? (
            <Button
              icon={Printer}
              onClick={() => {
                setPrinting(list);
              }}
            >
              Print all
            </Button>
          ) : undefined
        }
      />
      <CardBody className="flex flex-col gap-4">
        {!signupEnabled && (
          <InlineAlert tone="warning">
            Guest sign-up is off, so these codes show only the menu. Turn it on under Sign-up and messages.
          </InlineAlert>
        )}
        {reissue.isError && <InlineAlert tone="danger">{errorText(reissue.error, 'Could not make a new code.')}</InlineAlert>}
        {list.length === 0 ? (
          <EmptyState title="No tables yet" description="Add tables under Tables first, then print their codes here." />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {list.map((table) => (
              <li key={table.id} className="border-border flex flex-col items-center gap-2 rounded-card border p-4">
                <QrCode value={tableQrUrl(workspace, table.qrToken)} size={140} label={`QR code for ${table.name}`} />
                <p className="font-semibold">{table.name}</p>
                <p className="text-muted-2 -mt-2 text-caption">{table.areaName}</p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Printer}
                    onClick={() => {
                      setPrinting([table]);
                    }}
                  >
                    Print
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={RefreshCw}
                    onClick={() => {
                      setConfirming(table);
                    }}
                  >
                    New code
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      {confirming !== null && (
        <Modal
          open
          title={`Make a new code for ${confirming.name}?`}
          description="The printed code on this table stops working. Use this if a code was copied or taken home."
          onClose={() => {
            setConfirming(null);
          }}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setConfirming(null);
                }}
              >
                Keep the old one
              </Button>
              <Button
                variant="danger"
                loading={reissue.isPending}
                onClick={() => {
                  reissue.mutate(confirming.id, {
                    onSettled: () => {
                      setConfirming(null);
                    },
                  });
                }}
              >
                Make a new code
              </Button>
            </>
          }
        >
          <p className="text-muted p-5 text-body">Remember to print the new code and replace the old one.</p>
        </Modal>
      )}
      {printing !== null && (
        <PrintTableQrs
          workspace={workspace}
          tables={printing}
          onDone={() => {
            setPrinting(null);
          }}
        />
      )}
    </Card>
  );
}

/** Table cards on paper, four to a page, through #print-root (see the @media print block). */
function PrintTableQrs({
  workspace,
  tables,
  onDone,
}: {
  workspace: string;
  tables: readonly GuestTableQrDto[];
  onDone: () => void;
}): JSX.Element | null {
  const target = document.getElementById('print-root');
  // Kept in a ref so a parent re-render does not restart the countdown.
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (target === null) return;
    // The QR encoder is asynchronous: give it a moment to draw every code before printing.
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      window.print();
      done.current();
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [target]);

  if (target === null) return null;
  return createPortal(
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: tables.length === 1 ? '1fr' : '1fr 1fr',
        gap: '24px',
        padding: '24px',
        fontFamily: '"Archivo Variable", "Noto Sans Devanagari Variable", system-ui, sans-serif',
        textAlign: 'center',
      }}
    >
      {tables.map((table) => (
        <div
          key={table.id}
          style={{
            breakInside: 'avoid',
            border: '1px dashed #999',
            borderRadius: '12px',
            padding: '24px 16px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <p style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>Scan for the menu</p>
          <QrCode value={tableQrUrl(workspace, table.qrToken)} size={tables.length === 1 ? 320 : 220} label={table.name} />
          <p style={{ margin: 0, fontSize: '24px', fontWeight: 800 }}>{table.name}</p>
          <p style={{ margin: 0, fontSize: '12px', opacity: 0.7 }}>Join our guest list for birthday treats and offers</p>
        </div>
      ))}
    </div>,
    target,
  );
}
