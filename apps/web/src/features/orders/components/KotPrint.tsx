import { useEffect, useRef, type JSX } from 'react';
import { createPortal } from 'react-dom';
import type { OrderDto, OrderTicketDto } from '@nayaro/shared';

/**
 * A kitchen order ticket on paper, for restaurants that run the kitchen from
 * printed tickets instead of a kitchen screen.
 *
 * It prints what the ticket TOLD the kitchen: the names and notes frozen when
 * it was sent, not the order as it is now. A reprint says so on the paper,
 * so a cook holding two copies knows the second is not a new order.
 */
export function KotPrint({
  order,
  ticket,
  restaurantName,
  reprint,
  onDone,
}: {
  order: OrderDto;
  ticket: OrderTicketDto;
  restaurantName: string;
  reprint: boolean;
  onDone: () => void;
}): JSX.Element | null {
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const style = document.createElement('style');
    style.setAttribute('data-nayaro-print', 'kot');
    style.textContent = '@page { size: 80mm auto; margin: 0; }';
    document.head.append(style);
    let cancelled = false;
    const frames: number[] = [];
    // Two frames: after React commits, then after the browser has drawn it.
    frames.push(
      requestAnimationFrame(() => {
        frames.push(
          requestAnimationFrame(() => {
            if (cancelled) return;
            window.print();
            doneRef.current();
          }),
        );
      }),
    );
    return () => {
      cancelled = true;
      for (const frame of frames) cancelAnimationFrame(frame);
      style.remove();
    };
  }, []);

  const target = document.getElementById('print-root');
  if (target === null) return null;
  const sentAt = new Date(ticket.createdAt);
  return createPortal(
    <div style={{ width: '72mm', padding: '4mm', fontFamily: "'Archivo Variable', sans-serif", fontSize: '12pt' }}>
      <p style={{ textAlign: 'center', fontWeight: 700, fontSize: '11pt' }}>{restaurantName}</p>
      <p style={{ textAlign: 'center', fontWeight: 800, fontSize: '16pt', marginTop: '2mm' }}>
        KOT {ticket.kotNumber}
        {reprint ? ' · REPRINT' : ''}
      </p>
      <p style={{ textAlign: 'center', fontWeight: 800, fontSize: '20pt', marginTop: '1mm' }}>
        {order.table?.name ?? 'Takeaway'}
      </p>
      <p style={{ textAlign: 'center', fontSize: '10pt', marginTop: '1mm' }}>
        Order {order.orderNumber} · {sentAt.toLocaleDateString('en-GB')}{' '}
        {sentAt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
      </p>
      <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '3mm 0' }} />
      {ticket.items.map((line, index) => (
        <div key={index} style={{ display: 'flex', gap: '3mm', marginBottom: '2mm' }}>
          <span style={{ fontWeight: 800, fontSize: '15pt', minWidth: '8mm', textAlign: 'right' }}>{line.quantity}</span>
          <span style={{ flex: 1 }}>
            <span style={{ fontWeight: 700, fontSize: '13pt', display: 'block' }}>{line.name}</span>
            {line.nameNp !== null && <span style={{ fontSize: '11pt', display: 'block' }}>{line.nameNp}</span>}
            {line.note !== null && (
              <span style={{ fontWeight: 800, fontSize: '11pt', display: 'block' }}>** {line.note}</span>
            )}
          </span>
        </div>
      ))}
      <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '3mm 0' }} />
      <p style={{ textAlign: 'center', fontSize: '9pt' }}>
        Printed {new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
      </p>
    </div>,
    target,
  );
}
