import React from 'react';
import { Eye, BookOpen, Receipt, Printer, ScrollText, Edit3, History, Calculator, Trash2, Landmark } from 'lucide-react';
import { toast } from '@/utils/toast';
import { getBookingPlotNumbers, getBookingPlotArea } from '@/utils/plotBookingHelpers';

export const getBookingColumns = ({
  navigate,
  handleEditClick,
  openRevisionsModal,
  openDeleteBookingModal,
  openBookingLedgerModal: _openBookingLedgerModal,
  onOpenGenerateAgreementModal,
  onOpenLegalModal,
  deletingId,
  canUpdate = true,
  canDelete = false,
}) => [
  {
    name: 'Booking Date',
    selector: (row) => row.bookingDate || row.createdAt,
    cell: (row) => {
      const d = new Date(row.bookingDate || row.createdAt);
      return (
        <div className="flex flex-col leading-tight py-1">
          <span className="text-slate-800 font-semibold text-xs whitespace-nowrap">
            {d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
          </span>
          <span className="text-[11px] text-slate-400 font-medium font-mono">
            {d.getFullYear()}
          </span>
        </div>
      );
    },
    sortable: true,
    minWidth: '110px',
  },
  {
    name: 'Booking & Plot #',
    selector: (row) => row.bookingNumber,
    cell: (row) => (
      <div className="flex flex-col gap-1 py-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-bold text-slate-800">
            {getBookingPlotNumbers(row)}
          </span>
          {row.scheme && (
            <span className="text-[9px] uppercase font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
              {row.scheme === 'FULL_PAYMENT' ? 'Full' : 'EMI'}
            </span>
          )}
        </div>
        <span className="font-mono text-[11px] font-medium text-slate-500 tracking-wide">
          {row.bookingNumber}
        </span>
      </div>
    ),
    sortable: true,
    minWidth: '150px',
  },
  {
    name: 'Customer',
    selector: (row) => row.customerId?.name || row.customerName,
    cell: (row) => {
      const name = row.customerId?.name || row.customerName || 'N/A';
      const custId = row.customerId?.customerId || row.customerId?.customerCode || row.customerCode || '';
      return (
        <div className="flex flex-col py-1">
          <span className="font-bold text-slate-900 text-[13px] tracking-tight leading-snug">
            {name}
          </span>
          {custId && (
            <span className="text-[11px] text-slate-500 font-medium font-mono mt-0.5">
              {custId}
            </span>
          )}
        </div>
      );
    },
    sortable: true,
    minWidth: '170px',
    grow: 2,
  },
  {
    name: 'Net Value',
    selector: (row) => Math.max(0, Number(row.plotValue || 0) - Number(row.discount || 0)),
    cell: (row) => {
      const area = getBookingPlotArea(row);
      const netValue = Math.max(0, Number(row.plotValue || 0) - Number(row.discount || 0));
      return (
        <div className="flex flex-col leading-tight py-1">
          <span className="font-semibold text-slate-700 font-mono text-[13px]">
            ₹{netValue.toLocaleString('en-IN')}
          </span>
          {area > 0 && (
            <span className="text-[10px] text-slate-400 font-medium mt-0.5">
              {area} Sq Ft
            </span>
          )}
        </div>
      );
    },
    sortable: true,
    minWidth: '120px',
  },
  {
    name: 'Paid Amount',
    selector: (row) => Math.max(0, (row.plotValue || 0) - (row.discount || 0) - (row.remainingAmount || 0)),
    cell: (row) => {
      const netVal = Math.max(0, (row.plotValue || 0) - (row.discount || 0));
      const paid = Math.max(0, netVal - (row.remainingAmount || 0));

      return (
        <span
          className={`font-mono text-[13px] ${
            paid > 0 ? 'font-bold text-emerald-700' : 'font-medium text-slate-400'
          }`}
        >
          ₹{paid.toLocaleString('en-IN')}
        </span>
      );
    },
    sortable: true,
    minWidth: '130px',
  },
  {
    name: 'Outstanding',
    selector: (row) => row.remainingAmount || 0,
    cell: (row) => {
      const remaining = Number(row.remainingAmount || 0);
      return remaining > 0 ? (
        <span className="font-black text-rose-700 font-mono text-[13px]">
          ₹{remaining.toLocaleString('en-IN')}
        </span>
      ) : (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          ✓ Cleared
        </span>
      );
    },
    sortable: true,
    minWidth: '130px',
  },
  {
    name: 'Status',
    selector: (row) => row.status,
    cell: (row) => {
      const statusStyles = {
        ACTIVE: { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200', dot: 'bg-emerald-500' },
        PENDING: { bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-200', dot: 'bg-amber-500' },
        REJECTED: { bg: 'bg-rose-50', text: 'text-rose-800', border: 'border-rose-200', dot: 'bg-rose-500' },
        HOLD: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200', dot: 'bg-amber-400' },
        COMPLETED: { bg: 'bg-blue-50', text: 'text-blue-800', border: 'border-blue-200', dot: 'bg-blue-500' },
        CANCELLED: { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-200', dot: 'bg-slate-400' },
      };
      const style = statusStyles[row.status] || {
        bg: 'bg-slate-100',
        text: 'text-slate-700',
        border: 'border-slate-200',
        dot: 'bg-slate-400',
      };

      const regStatus = row.registration?.status;
      const mutStatus = row.mutation?.status;
      const posStatus = row.possession?.status;

      return (
        <div className="flex flex-col items-start gap-1 py-1">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${style.bg} ${style.text} border ${style.border} shadow-2xs`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
            {row.status}
          </span>
          {(regStatus === 'REGISTERED' || ['APPLIED_PENDING', 'OBJECTION', 'MUTATED'].includes(mutStatus) || posStatus === 'HANDED_OVER') && (
            <div className="flex flex-wrap gap-1">
              {regStatus === 'REGISTERED' && (
                <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 text-[9px] font-semibold">
                  Reg #{row.registration?.deedNumber || 'Done'}
                </span>
              )}
              {mutStatus === 'MUTATED' && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[9px] font-semibold">
                  Mutated
                </span>
              )}
              {mutStatus === 'APPLIED_PENDING' && (
                <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-semibold">
                  Mut: Pending
                </span>
              )}
              {mutStatus === 'OBJECTION' && (
                <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 text-[9px] font-semibold">
                  Mut: Objection
                </span>
              )}
              {posStatus === 'HANDED_OVER' && (
                <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 text-[9px] font-semibold">
                  Possession
                </span>
              )}
            </div>
          )}
        </div>
      );
    },
    sortable: true,
    minWidth: '115px',
  },
  {
    name: 'Actions',
    minWidth: '150px',
    cell: (b) => {
      const isPending = b.status === 'PENDING';
      const isInactive = ['PENDING', 'REJECTED', 'CANCELLED'].includes(b.status);
      return (
      <div className="flex flex-col gap-1.5 py-1.5 w-fit">
        {/* Row 1: 4 action buttons */}
        <div className="flex items-center gap-1.5">
          {/* 1. View Full Details */}
          <button
            onClick={() => navigate(`/dashboard/plots/booking/${b._id}`)}
            title="View Full Plot & Booking Details"
            className="w-7 h-7 flex items-center justify-center bg-white hover:bg-slate-50 text-slate-700 rounded-lg transition cursor-pointer border border-slate-200 shadow-2xs hover:border-teal-400"
          >
            <Eye size={14} />
          </button>

          {/* 2. View Booking Financial Ledger Page */}
          <button
            onClick={() => !isPending && navigate(`/dashboard/plots/booking/${b._id}/ledger`)}
            disabled={isPending}
            title={isPending ? 'Ledger available after booking is approved' : 'View Booking Financial Ledger & Statement'}
            className={`w-7 h-7 flex items-center justify-center rounded-lg transition border shadow-2xs ${
              isPending
                ? 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed opacity-60'
                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 cursor-pointer border-emerald-200 hover:border-emerald-400'
            }`}
          >
            <BookOpen size={14} />
          </button>

          {/* 3. Settlement & Interest Calculator (Disabled when pending/rejected/cancelled) */}
          <button
            onClick={() => !isInactive && navigate(`/dashboard/plots/interest-calculator?bookingId=${b._id}&bookingNumber=${b.bookingNumber}`)}
            disabled={isInactive}
            title={isInactive ? `Calculator unavailable (${b.status})` : 'Plot Refund, Return & Settlement Calculator'}
            className={`w-7 h-7 flex items-center justify-center rounded-lg transition border shadow-2xs ${
              isInactive
                ? 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed opacity-60'
                : 'bg-teal-50 hover:bg-teal-100 text-teal-800 cursor-pointer border-teal-200 hover:border-teal-400'
            }`}
          >
            <Calculator size={14} />
          </button>

          {/* 4. Print Booking Receipt (or Certificate) */}
          {b.receiptId ? (
            <button
              onClick={() => !isInactive && navigate(`/dashboard/plots/receipts/${b.receiptId}`)}
              disabled={isInactive}
              title={isInactive ? `Receipt unavailable (${b.status})` : 'Print Payment Receipt'}
              className={`w-7 h-7 flex items-center justify-center rounded-lg transition border shadow-2xs ${
                isInactive
                  ? 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed opacity-60'
                  : 'bg-sky-50 hover:bg-sky-100 text-sky-700 cursor-pointer border-sky-200'
              }`}
            >
              <Receipt size={14} />
            </button>
          ) : (
            <button
              onClick={() => !isInactive && navigate(`/dashboard/plots/certificates/${b._id}`)}
              disabled={isInactive}
              title={isInactive ? `Certificate unavailable (${b.status})` : 'Print Booking Certificate'}
              className={`w-7 h-7 flex items-center justify-center rounded-lg transition border shadow-2xs ${
                isInactive
                  ? 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed opacity-60'
                  : 'bg-purple-50 hover:bg-purple-100 text-purple-700 cursor-pointer border-purple-200'
              }`}
            >
              <Printer size={14} />
            </button>
          )}

          {/* Fallback if both receipt and certificate present */}
          {b.receiptId && (
            <button
              onClick={() => !isInactive && navigate(`/dashboard/plots/certificates/${b._id}`)}
              disabled={isInactive}
              title={isInactive ? `Certificate unavailable (${b.status})` : 'Print Booking Certificate'}
              className={`w-7 h-7 flex items-center justify-center rounded-lg transition border shadow-2xs ${
                isInactive
                  ? 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed opacity-60'
                  : 'bg-purple-50 hover:bg-purple-100 text-purple-700 cursor-pointer border-purple-200'
              }`}
            >
              <Printer size={14} />
            </button>
          )}
        </div>

        {/* Row 2: 4 action buttons */}
        <div className="flex items-center gap-1.5">
          {/* 5. Print Plot Agreement */}
          {(() => {
            const netVal = Math.max(0, (b.plotValue || 0) - (b.discount || 0));
            const paid = Math.max(0, netVal - (b.remainingAmount || 0));
            const plotArea = getBookingPlotArea(b);
            const dpReq =
              b.scheme === 'FULL_PAYMENT'
                ? netVal
                : b.downpaymentAmount ||
                  b.bookingAmount ||
                  (b.downpaymentRate && plotArea > 0 ? b.downpaymentRate * plotArea : Math.round(netVal * 0.4));
            const isDpComplete = paid >= dpReq - 1;
            const canOpenAgreement = !isInactive && isDpComplete;

            return (
              <button
                onClick={() => {
                  if (isInactive) return;
                  if (!isDpComplete) {
                    toast.warning(
                      `Agreement available only after downpayment is completed. Required: ₹${dpReq.toLocaleString('en-IN')}, Paid: ₹${paid.toLocaleString('en-IN')}`
                    );
                    return;
                  }

                  if (b.agreementDate) {
                    navigate(`/dashboard/plots/agreements/${b._id}`);
                  } else if (onOpenGenerateAgreementModal) {
                    onOpenGenerateAgreementModal(b);
                  } else {
                    navigate(`/dashboard/plots/agreements/${b._id}`);
                  }
                }}
                disabled={isInactive}
                title={
                  isInactive
                    ? `Agreement unavailable (${b.status})`
                    : !isDpComplete
                    ? `Agreement Locked: Downpayment pending (Paid: ₹${paid.toLocaleString('en-IN')} / ₹${dpReq.toLocaleString('en-IN')})`
                    : b.agreementDate
                    ? 'Print Legal Plot Agreement'
                    : 'Generate Legal Plot Agreement (Set Date)'
                }
                className={`w-7 h-7 flex items-center justify-center rounded-lg transition shadow-2xs border ${
                  canOpenAgreement
                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-200 cursor-pointer'
                    : 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed opacity-60'
                }`}
              >
                <ScrollText size={14} />
              </button>
            );
          })()}

          {/* 6. Edit Booking Contract */}
          {canUpdate && !['CANCELLED', 'REJECTED'].includes(b.status) && (
            <button
              onClick={() => {
                if (handleEditClick) {
                  handleEditClick(b);
                } else if (navigate) {
                  navigate(`/dashboard/plots/booking/edit/${b._id}`);
                }
              }}
              title="Edit Booking Contract"
              className="w-7 h-7 flex items-center justify-center bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg transition cursor-pointer border border-indigo-200 shadow-2xs hover:border-indigo-400"
            >
              <Edit3 size={14} />
            </button>
          )}

          {/* 7. View Revision & Restructuring History */}
          {canUpdate && !isInactive && (
            <button
              onClick={() => openRevisionsModal(b)}
              title="View Contract Revision History & Audits"
              className="w-7 h-7 flex items-center justify-center bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-lg transition cursor-pointer border border-purple-200 shadow-2xs relative"
            >
              <History size={14} />
              {(b.revisionCount || 0) > 0 && (
                <span className="absolute -top-1 -right-1 bg-teal-700 text-white text-[8px] font-bold rounded-full w-3.5 h-3.5 flex items-center justify-center">
                  {b.revisionCount}
                </span>
              )}
            </button>
          )}

          {/* 7b. Registry, Mutation & Land Position (Bihar) */}
          {canUpdate && !isInactive && onOpenLegalModal && (
            <button
              onClick={() => onOpenLegalModal(b)}
              title="Registry (Kewala), Mutation (Dakhil-Kharij) & Possession Details"
              className="w-7 h-7 flex items-center justify-center bg-teal-50 hover:bg-teal-100 text-teal-800 rounded-lg transition cursor-pointer border border-teal-200 shadow-2xs hover:border-teal-400"
            >
              <Landmark size={14} />
            </button>
          )}

          {/* 8. Delete Booking (Superadmin Only) */}
          {canDelete && (
            <button
              onClick={() => openDeleteBookingModal && openDeleteBookingModal(b)}
              disabled={deletingId === b._id}
              title="Delete Booking & Reverse All Linked Records (Superadmin Only)"
              className="w-7 h-7 flex items-center justify-center bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg transition cursor-pointer border border-rose-200 shadow-2xs hover:border-rose-400 disabled:opacity-50"
            >
              <Trash2 size={14} />
            </button>
          )}

        </div>
      </div>
      );
    },
  },
];
