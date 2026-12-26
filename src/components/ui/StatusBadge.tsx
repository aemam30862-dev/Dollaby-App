import {
  FLYER_STATUS_LABELS,
  FLYER_STATUS_TONES,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TONES,
  TICKET_STATUS_LABELS,
} from '../../lib/rbac';
import type { FlyerStatus, OrderStatus, TicketStatus } from '../../types/domain';

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${ORDER_STATUS_TONES[status]}`}
    >
      {ORDER_STATUS_LABELS[status]}
    </span>
  );
}

export function FlyerStatusBadge({ status }: { status: FlyerStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${FLYER_STATUS_TONES[status]}`}
    >
      {FLYER_STATUS_LABELS[status]}
    </span>
  );
}

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const tone =
    status === 'resolved' || status === 'closed'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : status === 'reopened'
      ? 'bg-rose-50 text-rose-800 border-rose-200'
      : status === 'waiting_for_customer'
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : 'bg-sky-50 text-sky-800 border-sky-200';
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tone}`}
    >
      {TICKET_STATUS_LABELS[status]}
    </span>
  );
}
