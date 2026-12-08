import React from 'react';
import Modalbox from '@/components/custommodal/Modalbox';
import Button from '@/components/ui/Button';

const DeleteBookingModal = ({ bookingToDelete, onClose, onConfirm, deletingId }) => {
  if (!bookingToDelete) return null;

  const paidAmt =
    (bookingToDelete.plotValue || 0) -
    (bookingToDelete.discount || 0) -
    (bookingToDelete.remainingAmount || 0);
  const hasCollections = paidAmt > 0;

  return (
    <Modalbox
      open={Boolean(bookingToDelete)}
      onClose={onClose}
      size="md"
      title="Delete Plot Booking?"
      subtitle={`Booking #${bookingToDelete.bookingNumber}`}
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            loading={deletingId === bookingToDelete._id}
            onClick={onConfirm}
          >
            Yes, Delete Booking
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 w-full">

        {/* Booking Info Card */}
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1.5 text-slate-700">
          <div className="flex justify-between">
            <span className="text-slate-500">Customer:</span>
            <span className="font-bold text-slate-800">
              {bookingToDelete.customerId?.name || bookingToDelete.customerName || 'N/A'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Plot #:</span>
            <span className="font-bold text-teal-800">
              {bookingToDelete.plotId?.plotNumber || 'N/A'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Plot Value:</span>
            <span className="font-bold text-slate-800">
              ₹{(bookingToDelete.plotValue || 0).toLocaleString('en-IN')}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Total Collected:</span>
            <span className={`font-bold ${hasCollections ? 'text-amber-700' : 'text-slate-600'}`}>
              ₹{paidAmt.toLocaleString('en-IN')}
            </span>
          </div>
        </div>

        {/* Warning / Confirmation message */}
        {hasCollections ? (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 leading-relaxed font-medium">
            <strong>Superadmin Full Reversal Warning:</strong> ₹{paidAmt.toLocaleString('en-IN')} has been collected on
            this booking. Deleting it will permanently remove all DP/EMI receipts, reverse all cash/bank and sponsor
            commission ledger entries, restore linked land stock, and mark plot{' '}
            <strong>{bookingToDelete.plotId?.plotNumber}</strong> as <strong>AVAILABLE</strong>.
          </div>
        ) : (
          <p className="text-xs text-slate-600 leading-relaxed">
            Are you sure you want to delete this booking? This will restore plot{' '}
            <strong className="text-slate-900">{bookingToDelete.plotId?.plotNumber}</strong> status back to{' '}
            <strong className="text-emerald-700">AVAILABLE</strong> and remove the contract schedule.
          </p>
        )}
      </div>
    </Modalbox>
  );
};

export default DeleteBookingModal;
