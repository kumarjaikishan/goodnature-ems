import React from 'react';
import Modalbox from '@/components/custommodal/Modalbox';
import Button from '@/components/ui/Button';
import { DateInput } from '@/components/ui/DateInput';
import Select from '@/components/ui/Select';
import numberToWords from '@/utils/numToWord';

const labelCls = 'block text-xs font-semibold text-slate-700 mb-1';
const inputCls =
  'w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-800 focus:ring-2 focus:ring-teal-600 focus:border-teal-600 outline-none';

export const EditReceiptModal = ({
  editingReceipt,
  onClose,
  onSubmit,
  editForm,
  setEditForm,
  editLoading,
}) => {
  if (!editingReceipt) return null;

  return (
    <Modalbox
      open={Boolean(editingReceipt)}
      onClose={onClose}
      title={`Edit Collection: ${(editingReceipt?.receiptNumber || '').replace(/^RO-/, '')}`}
      subtitle="Update payment details and remarks"
      maxWidth="max-w-xl"
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1">
            <label className={labelCls}>Collection Amount (₹)</label>
            <input
              type="text"
              inputMode="decimal"
              pattern="[0-9.]*"
              className={inputCls}
              value={editForm.amount}
              onChange={(e) => {
                const val = e.target.value.replace(/[^0-9.]/g, '');
                setEditForm({ ...editForm, amount: val });
              }}
              placeholder="Enter collected cash"
              required
            />
            {editForm.amount && Number(editForm.amount) > 0 ? (
              <p className="text-[0.7rem] font-bold text-teal-800 mt-1 capitalize bg-teal-50/70 border border-teal-100 rounded-lg px-2.5 py-1">
                {numberToWords(Math.floor(Number(editForm.amount)))} Rupees Only
              </p>
            ) : null}
          </div>

          {editingReceipt?.bookingId?.scheme === 'MONTHLY_INSTALLMENT' && (
            <div className="flex flex-col gap-1">
              <label className={labelCls}>Late Fine Rebate (₹)</label>
              <input
                type="text"
                inputMode="decimal"
                pattern="[0-9.]*"
                className={inputCls}
                value={editForm.lateFineRebate}
                onChange={(e) => {
                  const val = e.target.value.replace(/[^0-9.]/g, '');
                  setEditForm({ ...editForm, lateFineRebate: val });
                }}
                placeholder="Enter rebate amount"
              />
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label className={labelCls}>Payment Mode</label>
            <Select
              value={editForm.paymentMode}
              onChange={(e) => setEditForm({ ...editForm, paymentMode: e.target.value })}
              options={[
                { value: 'cash', label: 'Cash' },
                { value: 'upi', label: 'UPI / Online' },
                { value: 'bank_transfer', label: 'Bank Transfer' },
                { value: 'cheque', label: 'Cheque' },
                { value: 'neft_rtgs', label: 'NEFT / RTGS' },
              ]}
            />
          </div>

          <DateInput
            label="Payment Date"
            value={editForm.createdAt}
            onChange={(e) => setEditForm({ ...editForm, createdAt: e.target.value })}
          />

          {editForm.paymentMode !== 'cash' && (
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label className={labelCls}>
                {editForm.paymentMode === 'cheque' ? 'Cheque Number (6 Digits)' : 'Reference / UTR / Transaction No.'}
              </label>
              <input
                className={inputCls}
                type={editForm.paymentMode === 'cheque' ? 'tel' : 'text'}
                inputMode={editForm.paymentMode === 'cheque' ? 'numeric' : 'text'}
                maxLength={editForm.paymentMode === 'cheque' ? 6 : 50}
                pattern={editForm.paymentMode === 'cheque' ? '[0-9]{6}' : undefined}
                placeholder={editForm.paymentMode === 'cheque' ? 'e.g. 045123' : 'Enter UTR / Transaction Reference'}
                value={editForm.transactionReference}
                onChange={(e) => {
                  let val = e.target.value;
                  if (editForm.paymentMode === 'cheque') {
                    val = val.replace(/[^0-9]/g, '').slice(0, 6);
                  }
                  setEditForm({ ...editForm, transactionReference: val });
                }}
                required
              />
              {editForm.paymentMode === 'cheque' && editForm.transactionReference && editForm.transactionReference.length !== 6 && (
                <span className="text-[10px] text-amber-600 font-semibold mt-0.5">
                  {editForm.transactionReference.length}/6 digits entered
                </span>
              )}
            </div>
          )}

          {editForm.paymentMode !== 'cash' && (
            <div className="sm:col-span-2 p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-2.5">
              <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wide">
                Customer Bank Details
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className={labelCls}>Bank Name</label>
                  <input
                    type="text"
                    className={inputCls}
                    placeholder="e.g. HDFC Bank"
                    value={editForm.bankName || ''}
                    onChange={(e) => setEditForm({ ...editForm, bankName: e.target.value })}
                  />
                </div>
                <div>
                  <label className={labelCls}>Account Number</label>
                  <input
                    type="text"
                    className={inputCls}
                    placeholder="e.g. 1234567890"
                    value={editForm.accountNumber || ''}
                    onChange={(e) => setEditForm({ ...editForm, accountNumber: e.target.value })}
                  />
                </div>
                <div>
                  <label className={labelCls}>Account Holder Name</label>
                  <input
                    type="text"
                    className={inputCls}
                    placeholder="e.g. Name on Bank A/C"
                    value={editForm.accountHolderName || ''}
                    onChange={(e) => setEditForm({ ...editForm, accountHolderName: e.target.value })}
                  />
                </div>
                <div>
                  <label className={labelCls}>IFSC Code</label>
                  <input
                    type="text"
                    className={`${inputCls} uppercase`}
                    maxLength={11}
                    placeholder="e.g. HDFC0001234"
                    value={editForm.ifscCode || ''}
                    onChange={(e) => setEditForm({ ...editForm, ifscCode: e.target.value.toUpperCase() })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Branch Name</label>
                  <input
                    type="text"
                    className={inputCls}
                    placeholder="e.g. Main Branch"
                    value={editForm.bankBranch || ''}
                    onChange={(e) => setEditForm({ ...editForm, bankBranch: e.target.value })}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1 sm:col-span-2">
            <label className={labelCls}>Narration / Remarks</label>
            <textarea
              className="w-full bg-white border border-slate-300 focus:ring-2 focus:ring-teal-600 outline-none p-3 rounded-xl font-medium text-sm text-slate-800 transition min-h-[70px] resize-none"
              value={editForm.remarks}
              onChange={(e) => setEditForm({ ...editForm, remarks: e.target.value })}
              placeholder="Enter notes..."
            />
          </div>
        </div>

        <div className="flex justify-end gap-3 mt-3 pt-3 border-t border-slate-100 shrink-0">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" loading={editLoading}>
            Save Changes
          </Button>
        </div>
      </form>
    </Modalbox>
  );
};

export const ApproveReceiptModal = ({
  approvingReceipt,
  onClose,
  onSubmit,
  actionLoading,
}) => {
  if (!approvingReceipt) return null;

  return (
    <Modalbox
      open={Boolean(approvingReceipt)}
      onClose={onClose}
      title={`Approve Collection: ${(approvingReceipt?.receiptNumber || '').replace(/^RO-/, '')}`}
      maxWidth="max-w-md"
    >
      <div className="text-xs text-slate-600 font-medium leading-relaxed space-y-3">
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 space-y-1.5 text-xs text-slate-700 font-medium">
          <div className="flex justify-between">
            <span className="text-slate-600">Customer:</span>
            <strong className="text-slate-900 font-semibold">
              {approvingReceipt?.bookingId?.customerId?.name || 'Customer'}
              {approvingReceipt?.bookingId?.bookingNumber ? ` (${approvingReceipt.bookingId.bookingNumber})` : ''}
            </strong>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Amount to Realize:</span>
            <strong className="text-emerald-700 font-bold font-mono">
              ₹{(approvingReceipt?.amount || 0).toLocaleString('en-IN')}
            </strong>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Payment Mode:</span>
            <strong className="uppercase text-slate-900">{approvingReceipt?.paymentMode}</strong>
          </div>
          {!approvingReceipt?.ledgerId?.bankName && (
            <div className="flex justify-between">
              <span className="text-slate-600">Receiving Account:</span>
              <strong className="text-slate-900">
                {approvingReceipt?.ledgerId && typeof approvingReceipt.ledgerId === 'object'
                  ? approvingReceipt.ledgerId.name
                  : approvingReceipt?.paymentMode === 'cash'
                    ? 'Cash Ledger'
                    : 'Default Company Bank'}
              </strong>
            </div>
          )}
          {approvingReceipt?.ledgerId?.bankName && (
            <div className="flex justify-between">
              <span className="text-slate-600">Receiving Bank:</span>
              <strong className="text-slate-900">{approvingReceipt.ledgerId.bankName}</strong>
            </div>
          )}
          {approvingReceipt?.ledgerId?.accountNumber && (
            <div className="flex justify-between">
              <span className="text-slate-600">Receiving A/C No.:</span>
              <strong className="font-mono text-slate-900">{approvingReceipt.ledgerId.accountNumber}</strong>
            </div>
          )}
          {approvingReceipt?.transactionReference && (
            <div className="flex justify-between">
              <span className="text-slate-600">Reference / UTR / Cheque:</span>
              <strong className="font-mono text-slate-900">{approvingReceipt.transactionReference}</strong>
            </div>
          )}
          {(approvingReceipt?.bankName || approvingReceipt?.accountNumber) && (
            <div className="pt-1.5 mt-1 border-t border-emerald-200/80 text-[11px] space-y-1">
              {approvingReceipt?.bankName && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Customer Bank:</span>
                  <strong className="text-slate-800">{approvingReceipt.bankName}{approvingReceipt.bankBranch ? ` (${approvingReceipt.bankBranch})` : ''}</strong>
                </div>
              )}
              {approvingReceipt?.accountNumber && (
                <div className="flex justify-between">
                  <span className="text-slate-500">A/C Number:</span>
                  <strong className="font-mono text-slate-800">{approvingReceipt.accountNumber}</strong>
                </div>
              )}
              {approvingReceipt?.accountHolderName && (
                <div className="flex justify-between">
                  <span className="text-slate-500">A/C Holder:</span>
                  <strong className="text-slate-800">{approvingReceipt.accountHolderName}</strong>
                </div>
              )}
              {approvingReceipt?.ifscCode && (
                <div className="flex justify-between">
                  <span className="text-slate-500">IFSC Code:</span>
                  <strong className="font-mono text-slate-800">{approvingReceipt.ifscCode}</strong>
                </div>
              )}
            </div>
          )}
        </div>

        <p className="text-[11px] text-slate-500">
          Upon approval, this payment will immediately update the customer's outstanding balance, mark the installment as
          paid, and sync sponsor commission schedules.
        </p>
      </div>

      <div className="flex justify-end gap-3 mt-4 pt-3 border-t border-slate-100 shrink-0">
        <Button variant="secondary" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="success" size="sm" loading={actionLoading} onClick={onSubmit}>
          Yes, Approve & Realize
        </Button>
      </div>
    </Modalbox>
  );
};

export const RejectReceiptModal = ({
  rejectingReceipt,
  onClose,
  onSubmit,
  rejectionReason,
  setRejectionReason,
  actionLoading,
}) => {
  if (!rejectingReceipt) return null;

  return (
    <Modalbox
      open={Boolean(rejectingReceipt)}
      onClose={onClose}
      title={`Reject Collection: ${(rejectingReceipt?.receiptNumber || '').replace(/^RO-/, '')}`}
      maxWidth="max-w-md"
    >
      <div className="text-xs text-slate-600 font-medium leading-relaxed space-y-3">
        <p>
          Rejecting payment of{' '}
          <strong className="text-rose-700 font-bold">
            ₹{(rejectingReceipt?.amount || 0).toLocaleString('en-IN')}
          </strong>{' '}
          ({rejectingReceipt?.paymentMode?.toUpperCase()}). This payment will not be credited to the customer's account.
        </p>

        <div className="flex flex-col gap-1">
          <label className={labelCls}>Reason for Rejection</label>
          <textarea
            className="w-full bg-white border border-slate-300 focus:ring-2 focus:ring-rose-500 outline-none p-2.5 rounded-xl font-medium text-xs text-slate-800 transition min-h-[70px] resize-none"
            placeholder="e.g. Cheque bounced / Transaction UTR not credited in company account..."
            value={rejectionReason}
            onChange={(e) => setRejectionReason(e.target.value)}
          />
        </div>
      </div>

      <div className="flex justify-end gap-3 mt-4 pt-3 border-t border-slate-100 shrink-0">
        <Button variant="secondary" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" size="sm" loading={actionLoading} onClick={onSubmit}>
          Confirm Rejection
        </Button>
      </div>
    </Modalbox>
  );
};

export const DeleteReceiptModal = ({
  deletingReceipt,
  onClose,
  onSubmit,
  deleteLoading,
}) => {
  if (!deletingReceipt) return null;

  return (
    <Modalbox
      open={Boolean(deletingReceipt)}
      onClose={onClose}
      title={`Reverse Collection: ${(deletingReceipt?.receiptNumber || '').replace(/^RO-/, '')}`}
      maxWidth="max-w-md"
    >
      <div className="text-xs text-slate-600 font-medium leading-relaxed space-y-2">
        <p>
          Are you sure you want to reverse and delete this installment payment of{' '}
          <strong className="text-rose-600 font-bold">
            ₹{(deletingReceipt?.amount || 0).toLocaleString('en-IN')}
          </strong>
          ?
        </p>
        <ul className="list-disc pl-5 space-y-1 text-slate-500">
          <li>Restore the customer's outstanding balance.</li>
          <li>Reset the paid installments to PENDING status.</li>
          <li>Permanently delete sponsor commission schedules generated by this transaction.</li>
        </ul>
      </div>

      <div className="flex justify-end gap-3 mt-4 pt-3 border-t border-slate-100 shrink-0">
        <Button variant="secondary" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" size="sm" loading={deleteLoading} onClick={onSubmit}>
          Yes, Delete & Reverse
        </Button>
      </div>
    </Modalbox>
  );
};
