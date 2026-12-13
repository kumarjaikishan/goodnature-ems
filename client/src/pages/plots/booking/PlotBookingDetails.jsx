import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import api from '../../../api/axios';
import { toast } from '../../../utils/toast';
import PageLoader from '../../../components/common/PageLoader';
import { confirmDialog } from '../../../utils/confirmDialog';
import { getBookingPlotNumbers, getBookingPlotArea } from '../../../utils/plotBookingHelpers';
import {
  ArrowLeft,
  BookOpen,
  User,
  MapPin,
  Banknote,
  Users,
  FileText,
  ClipboardCheck,
  Printer,
  Calendar,
  Calculator,
  RotateCcw,
  History,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Edit3,
  Landmark,
} from 'lucide-react';
import { cloudinaryUrl } from '../../../utils/imageurlsetter';
import Modalbox from '../../../components/custommodal/Modalbox';
import RegistrationMutationModal from '../reports/components/RegistrationMutationModal';

const PlotBookingDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const user = useSelector((state) => state.user);

  const getRole = () => {
    if (user?.profile?.role) return user.profile.role;
    if (user?.role) return user.role;
    try {
      const token = localStorage.getItem('emstoken');
      if (token) {
        const payload = JSON.parse(atob(token.split('.')[1]));
        return payload?.role;
      }
    } catch {
      return null;
    }
    return null;
  };

  const userRole = getRole();
  const isSponsor = userRole === 'sponsor';

  const formatPercent = (val, fallback = null) => {
    if (val === undefined || val === null) {
      return fallback !== null ? `${fallback}%` : '—';
    }
    const num = Number(val);
    if (isNaN(num)) return fallback !== null ? `${fallback}%` : '—';
    return `${Number(num.toFixed(3))}%`;
  };

  const [booking, setBooking] = useState(null);
  const [installments, setInstallments] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState('registration');
  const [revisions, setRevisions] = useState([]);
  const [loading, setLoading] = useState(true);

  // Refund Modal state
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundLoading, setRefundLoading] = useState(false);
  const [refundForm, setRefundForm] = useState({
    deductionAmount: 0,
    paymentMode: 'BANK_TRANSFER',
    transactionReference: '',
    remarks: '',
    refundDate: new Date().toISOString().split('T')[0],
  });

  // Approval & Rejection state
  const [approveLoading, setApproveLoading] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectLoading, setRejectLoading] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');

  const fetchBookingData = () => {
    if (!id) return;
    setLoading(true);

    Promise.all([
      api.get(`/plots/bookings/${id}`),
      api.get(`/plots/bookings/${id}/installments`).catch(() => ({ data: { data: [] } })),
      api.get(`/plots/receipts/list?bookingId=${id}`).catch(() => ({ data: { data: [] } })),
      api.get(`/plots/bookings/${id}/revisions`).catch(() => ({ data: { data: [] } })),
    ])
      .then(([bookingRes, instRes, receiptRes, revRes]) => {
        const bData = bookingRes.data.data;
        setBooking(bData);
        setInstallments(instRes.data.data || []);
        setReceipts(receiptRes.data.data || []);
        setRevisions(revRes.data.data || []);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Failed to load booking details:', err);
        toast.error('Failed to load plot booking details');
        setLoading(false);
      });
  };

  const handleApproveBooking = async () => {
    const proceed = await confirmDialog({
      title: 'Approve Plot Booking?',
      text: 'Are you sure you want to APPROVE this plot booking? The contract will become ACTIVE and land inventory will be locked.',
      confirmText: 'Approve Booking',
      cancelText: 'Cancel',
      isDanger: false,
    });

    if (!proceed) {
      return;
    }
    try {
      setApproveLoading(true);
      await api.put(`/plots/bookings/${id}/approve`);
      toast.success('Plot booking approved and activated successfully!');
      fetchBookingData();
    } catch (err) {
      console.error('Failed to approve booking:', err);
      toast.error(err.response?.data?.message || 'Failed to approve booking');
    } finally {
      setApproveLoading(false);
    }
  };

  const handleRejectBooking = async (e) => {
    e.preventDefault();
    if (!rejectionReason.trim()) {
      toast.error('Please specify a reason for rejecting this booking');
      return;
    }
    try {
      setRejectLoading(true);
      await api.put(`/plots/bookings/${id}/reject`, { reason: rejectionReason });
      toast.success('Booking rejected. Plot has been released back to AVAILABLE status.');
      setRejectModalOpen(false);
      setRejectionReason('');
      fetchBookingData();
    } catch (err) {
      console.error('Failed to reject booking:', err);
      toast.error(err.response?.data?.message || 'Failed to reject booking');
    } finally {
      setRejectLoading(false);
    }
  };

  useEffect(() => {
    fetchBookingData();
  }, [id]);

  if (loading) {
    return <PageLoader title="Loading Booking Details..." subtitle="Fetching real-time plot contract & ledger state" />;
  }

  if (!booking) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
        <p className="text-sm font-bold text-slate-500">Booking details not found.</p>
        <button
          onClick={() => navigate(isSponsor ? '/dashboard/my-bookings' : '/dashboard/plots/booking')}
          className="px-4 py-2 text-white rounded-xl text-xs font-bold bg-primary shadow-sm cursor-pointer"
        >
          Back to Bookings
        </button>
      </div>
    );
  }

  const customer = booking.customerId || {};
  const sponsor = (booking.sponsorId && typeof booking.sponsorId === 'object' && booking.sponsorId._id)
    ? booking.sponsorId
    : (customer.sponsorId && typeof customer.sponsorId === 'object' && customer.sponsorId._id)
      ? customer.sponsorId
      : (booking.sponsorId || customer.sponsorId || {});
  const plot = booking.plotId || {};
  const series = plot.seriesId || {};
  const displayPlotNumbers = getBookingPlotNumbers(booking, '-');

  const plotAreaSize = getBookingPlotArea(booking) || Number(plot.plotSize) || 0;
  // Calculate dynamic effective booked rate from booking.plotValue / plotArea or booking.basePlotRate
  const bookingEffectiveRate = plotAreaSize > 0 && booking.plotValue > 0
    ? Math.round((Number(booking.plotValue) / plotAreaSize) * 100) / 100
    : (booking.basePlotRate || plot.effectiveRate || plot.baseRate || 0);

  const manualDiscount = Number(booking.discount || 0);
  const tenureDiscount = booking.emiTenureAdjustmentAction === 'DEDUCT' ? Number(booking.emiTenureAdjustmentAmount || 0) : 0;
  const tenureMarkup = booking.emiTenureAdjustmentAction === 'ADD' ? Number(booking.emiTenureAdjustmentAmount || 0) : 0;
  const totalCombinedDiscount = manualDiscount + tenureDiscount;
  const baseGrossValue = Number(booking.plotValue || 0) + tenureDiscount - tenureMarkup;

  const netPlotValue = Math.max(0, (booking.plotValue || 0) - (booking.discount || 0));
  const paidAmount = Math.max(0, netPlotValue - (booking.remainingAmount || 0));

  // Downpayment completion check:
  // For FULL_PAYMENT: 100% of net value must be paid (or remainingAmount === 0)
  // For MONTHLY_INSTALLMENT: Initial booking/downpayment amount must be completed
  const downpaymentRequired = booking.scheme === 'FULL_PAYMENT'
    ? netPlotValue
    : (booking.downpaymentAmount || booking.bookingAmount || (booking.downpaymentRate && plotAreaSize > 0 ? booking.downpaymentRate * plotAreaSize : Math.round(netPlotValue * 0.40)));
  const isDownpaymentCompleted = paidAmount >= (downpaymentRequired - 1); // 1 rupee margin for rounding

  // Determine scheme display label
  const schemeLabel = booking.scheme === 'FULL_PAYMENT' ? 'One Time (Full Payment)' : 'EMI (Monthly Installment)';

  return (
    <div className="p-6 bg-slate-50 min-h-screen space-y-6 max-w-7xl mx-auto">
      {/* Top Header / Navigation Bar */}
      <div className="bg-white border border-slate-200 p-4 sm:p-5 rounded-2xl shadow-xs flex flex-col gap-3.5">
        {/* Top Row: Back Button + Booking Identity & Primary Actions */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => navigate(isSponsor ? '/dashboard/my-bookings' : -1)}
              className="p-2 bg-slate-100 hover:bg-slate-200 rounded-xl transition text-slate-600 font-medium text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft size={16} /> Back
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 font-mono tracking-tight whitespace-nowrap">
                  {booking.bookingNumber}
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${booking.status === 'ACTIVE'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : booking.status === 'PENDING'
                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                        : booking.status === 'REJECTED'
                          ? 'bg-rose-100 text-rose-800 border border-rose-300'
                          : booking.status === 'CANCELLED'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : booking.status === 'COMPLETED'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : 'bg-slate-100 text-slate-700 border border-slate-200'
                    }`}
                >
                  {booking.status}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 whitespace-nowrap">
                Customer: <strong className="text-slate-800">{customer.name || booking.customerName || '-'}</strong>
                <span className="mx-2 text-slate-300">|</span>
                Plot: <strong className="text-teal-800 font-bold">#{displayPlotNumbers}</strong>
              </p>
            </div>
          </div>

          {/* Primary Action Button (Collect Payment) */}
          <div className="flex items-center gap-2 self-start md:self-auto shrink-0 flex-wrap">
            {!isSponsor && !['PENDING', 'CANCELLED', 'REJECTED'].includes(booking.status) && (
              <button
                onClick={() => {
                  const isEmi = booking.scheme === 'MONTHLY_INSTALLMENT' && (booking.downpaymentCleared || (booking.bookingAmount && booking.bookingAmount > 0));
                  const target = isEmi
                    ? `/dashboard/plots/collections/emi/add?bookingId=${booking._id}`
                    : `/dashboard/plots/collections/downpayment/add?bookingId=${booking._id}`;
                  navigate(target);
                }}
                className="flex items-center gap-1.5 px-4 py-2 text-white font-bold text-xs rounded-xl transition cursor-pointer shadow-2xs bg-teal-700 hover:bg-teal-800"
              >
                <Banknote size={16} /> Collect Payment
              </button>
            )}
          </div>
        </div>

        {/* Bottom Row: Document, Ledger & Contract Management Tools */}
        <div className="flex items-center gap-2 flex-wrap border-t border-slate-100 pt-3">
          {(() => {
            const isPendingOrRejected = ['PENDING', 'REJECTED'].includes(booking.status);
            const isInactive = ['PENDING', 'CANCELLED', 'REJECTED'].includes(booking.status);
            const canOpenAgreement = !isInactive && isDownpaymentCompleted;

            return (
              <>
                <button
                  onClick={() => !isPendingOrRejected && navigate(`/dashboard/plots/booking/${booking._id}/ledger`)}
                  disabled={isPendingOrRejected}
                  title={isPendingOrRejected ? `Ledger unavailable (${booking.status})` : 'Open Booking Account Ledger'}
                  className={`flex items-center gap-1.5 px-3.5 py-2 border font-bold text-xs rounded-xl transition shadow-2xs ${
                    isPendingOrRejected
                      ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed opacity-75'
                      : 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 cursor-pointer'
                  }`}
                >
                  <BookOpen size={16} className={isPendingOrRejected ? 'text-slate-400' : 'text-emerald-700'} /> Account Ledger
                </button>
                {!isSponsor && (
                  <button
                    onClick={() => !isInactive && window.open(`/dashboard/plots/certificates/${booking._id}`, '_blank')}
                    disabled={isInactive}
                    title={isInactive ? `Certificate unavailable (${booking.status})` : 'Print Booking Certificate'}
                    className={`flex items-center gap-1.5 px-3.5 py-2 border font-medium text-xs rounded-xl transition shadow-2xs ${
                      isInactive
                        ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed opacity-75'
                        : 'border-slate-300 hover:bg-slate-50 text-slate-700 cursor-pointer'
                    }`}
                  >
                    <FileText size={16} className={isInactive ? 'text-slate-400' : 'text-slate-500'} /> Certificate
                  </button>
                )}
                {!isSponsor && (
                  <button
                    onClick={() => {
                      if (isInactive) return;
                      if (!isDownpaymentCompleted) {
                        toast.warning(`Agreement available only after downpayment is completed. Required: ₹${downpaymentRequired.toLocaleString('en-IN')}, Paid: ₹${paidAmount.toLocaleString('en-IN')}`);
                        return;
                      }
                      window.open(`/dashboard/plots/agreements/${booking._id}`, '_blank');
                    }}
                    disabled={isInactive}
                    title={
                      isInactive
                        ? `Agreement unavailable (${booking.status})`
                        : !isDownpaymentCompleted
                        ? `Agreement locked: Downpayment pending (Paid: ₹${paidAmount.toLocaleString('en-IN')} / Required: ₹${downpaymentRequired.toLocaleString('en-IN')})`
                        : 'Open Customer Plot Agreement'
                    }
                    className={`flex items-center gap-1.5 px-3.5 py-2 border font-medium text-xs rounded-xl transition shadow-2xs ${canOpenAgreement
                        ? 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 cursor-pointer'
                        : 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed opacity-75'
                      }`}
                  >
                    <ClipboardCheck size={16} className={canOpenAgreement ? 'text-amber-600' : 'text-slate-400'} />
                    Agreement {!isInactive && !isDownpaymentCompleted && <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded ml-1">Pending DP</span>}
                  </button>
                )}
                {!isSponsor && (
                  <button
                    onClick={() => !isInactive && navigate(`/dashboard/plots/interest-calculator?bookingId=${booking._id}&bookingNumber=${booking.bookingNumber}`)}
                    disabled={isInactive}
                    title={isInactive ? `Calculator unavailable (${booking.status})` : 'Open Growth & Interest Calculator'}
                    className={`flex items-center gap-1.5 px-3.5 py-2 border font-medium text-xs rounded-xl transition shadow-2xs ${
                      isInactive
                        ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed opacity-75'
                        : 'border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-800 cursor-pointer'
                    }`}
                  >
                    <Calculator size={16} className={isInactive ? 'text-slate-400' : 'text-teal-700'} /> Growth & Interest
                  </button>
                )}
                {!isSponsor && !['CANCELLED', 'REJECTED'].includes(booking.status) && (
                  <button
                    onClick={() => navigate(`/dashboard/plots/booking/edit/${booking._id}`)}
                    className="flex items-center gap-1.5 px-3.5 py-2 border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-bold text-xs rounded-xl transition cursor-pointer shadow-2xs"
                  >
                    <Edit3 size={15} className="text-indigo-700" /> Edit Contract
                  </button>
                )}
                {!isSponsor && !isInactive && (
                  <button
                    onClick={() => {
                      setLegalModalTab('registration');
                      setLegalModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 font-bold text-xs rounded-xl transition cursor-pointer shadow-2xs"
                  >
                    <Landmark size={15} className="text-teal-700" /> Registry, Mutation &amp; Position
                  </button>
                )}
              </>
            );
          })()}
          {!isSponsor && !['PENDING', 'CANCELLED', 'REJECTED'].includes(booking.status) && (
            <button
              onClick={() => setRefundOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold text-xs rounded-xl transition cursor-pointer shadow-2xs sm:ml-auto"
            >
              <RotateCcw size={15} className="text-rose-600" /> Cancel & Refund
            </button>
          )}
        </div>
      </div>

      {/* Pending Authorization Banner */}
      {booking.status === 'PENDING' && (
        <div className="p-4 bg-gradient-to-r from-amber-50 via-amber-100/60 to-orange-50 border border-amber-300 rounded-2xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500 text-white rounded-xl shadow-2xs shrink-0">
              <AlertTriangle size={20} />
            </div>
            <div>
              <h3 className="text-sm font-black text-amber-950 uppercase tracking-wide">
                Booking Authorization Required (Pending Approval Stage)
              </h3>
              <p className="text-xs text-amber-900 mt-0.5">
                This booking was submitted in <strong>PENDING</strong> status. An authorized administrator can review and approve it to activate the contract, or reject it to release the plot and restore land stock.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setRejectModalOpen(true)}
              disabled={approveLoading}
              className="px-4 py-2 bg-white hover:bg-rose-50 text-rose-700 border border-rose-300 rounded-xl text-xs font-bold transition cursor-pointer shadow-2xs flex items-center gap-1.5"
            >
              <RotateCcw size={14} /> Reject Booking
            </button>
            <button
              onClick={handleApproveBooking}
              disabled={approveLoading}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition cursor-pointer shadow-2xs flex items-center gap-1.5"
            >
              <CheckCircle2 size={15} /> {approveLoading ? 'Approving...' : 'Approve Booking'}
            </button>
          </div>
        </div>
      )}

      {/* Rejected Status Banner */}
      {booking.status === 'REJECTED' && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-3 text-xs text-rose-900">
          <AlertTriangle size={18} className="text-rose-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold block text-sm">Booking Rejected:</span>
            <span>
              This booking was rejected on {booking.rejectedAt ? new Date(booking.rejectedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A'}.
              {booking.rejectionReason ? ` Reason: "${booking.rejectionReason}"` : ''} The plot and land stock allocations have been restored to available stock.
            </span>
          </div>
        </div>
      )}

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-xs">
          <p className="text-[0.68rem] font-semibold text-slate-500 uppercase tracking-wider">Total Plot Value (Gross)</p>
          <p className="text-xl font-bold text-slate-900 mt-1">₹{(baseGrossValue > 0 ? baseGrossValue : (booking.plotValue || 0)).toLocaleString('en-IN')}</p>
          <p className="text-[10px] text-slate-500 mt-1 font-medium">{plotAreaSize} Sq Ft @ ₹{bookingEffectiveRate.toLocaleString('en-IN')}/Sq Ft</p>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-xs">
          <p className="text-[0.68rem] font-semibold text-slate-500 uppercase tracking-wider">Discount Granted (Total)</p>
          <p className="text-xl font-bold text-emerald-800 mt-1">₹{totalCombinedDiscount.toLocaleString('en-IN')}</p>
          <p className="text-[10px] text-slate-500 mt-1 font-medium">
            {tenureDiscount > 0 && manualDiscount > 0
              ? `₹${tenureDiscount.toLocaleString('en-IN')} + ₹${manualDiscount.toLocaleString('en-IN')}`
              : `Net Payable: ₹${netPlotValue.toLocaleString('en-IN')}`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-xs">
          <p className="text-[0.68rem] font-semibold text-slate-500 uppercase tracking-wider">Total Amount Paid</p>
          <p className="text-xl font-bold text-slate-900 mt-1">₹{paidAmount.toLocaleString('en-IN')}</p>
          <p className="text-[10px] text-slate-500 mt-1 font-medium">Includes downpayment & EMIs</p>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-xs">
          <p className="text-[0.68rem] font-semibold text-slate-500 uppercase tracking-wider">Outstanding Balance</p>
          <p className="text-xl font-bold text-slate-900 mt-1">₹{(booking.remainingAmount || 0).toLocaleString('en-IN')}</p>
          <p className="text-[10px] text-slate-500 mt-1 font-medium">Remaining liability</p>
        </div>
      </div>

      {/* Details Cards Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Card 1: Customer Details */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center flex-shrink-0">
                {customer?.photo || customer?.profileImage ? (
                  <img
                    src={cloudinaryUrl(customer.photo || customer.profileImage, { format: 'webp', width: 80, height: 80, crop: 'fill' })}
                    alt={customer.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User size={16} className="text-slate-500" />
                )}
              </div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Customer Details</h3>
            </div>
            {customer?.signature && (
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded-md">
                <span className="text-[10px] text-slate-500 font-semibold uppercase">Sign:</span>
                <img
                  src={cloudinaryUrl(customer.signature, { format: 'webp', width: 100, height: 40, crop: 'fit' })}
                  alt="Customer Signature"
                  className="h-5 w-auto object-contain"
                />
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Customer Name</span>
              <span className="font-semibold text-slate-800 text-sm">{customer.name || booking.customerName || '-'}</span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Customer ID</span>
              <span className="font-semibold text-slate-800">
                {typeof customer?.customerCode === 'string' ? customer.customerCode :
                  typeof customer?.customerId === 'string' ? customer.customerId :
                    typeof booking?.customerCode === 'string' ? booking.customerCode :
                      typeof booking?.customerId === 'string' ? booking.customerId : '-'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Father / Husband</span>
              <span className="font-medium text-slate-700">
                {customer.fatherOrHusbandName ? `${customer.relationType ? customer.relationType + ' ' : ''}${customer.fatherOrHusbandName}` : '-'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Gender & Age</span>
              <span className="font-medium text-slate-700">
                {customer.gender || 'Male'} {customer.age ? `(${customer.age} yrs)` : ''}
              </span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Mobile Number</span>
              <span className="font-medium text-slate-700">{customer.mobile || booking.customerMobile || '-'}</span>
            </div>
            <div className="min-w-0">
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Email Address</span>
              <span
                className="font-medium text-slate-700 block truncate"
                title={customer.email || booking.customerEmail || '-'}
              >
                {customer.email || booking.customerEmail || '-'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Aadhaar Card</span>
              <span className="font-medium text-slate-700">{customer.aadhaarCard || '-'}</span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">PAN Card</span>
              <span className="font-medium text-slate-700 uppercase">{customer.panCard || '-'}</span>
            </div>
            <div className="col-span-2 sm:col-span-3">
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Residential Address</span>
              <span className="font-medium text-slate-700">{customer.address || '-'}</span>
            </div>
          </div>
        </div>

        {/* Card 2: Booking Contract & Financial Terms */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Banknote size={16} className="text-slate-500" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Booking Contract & Financial Terms</h3>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Booking ID</span>
              <span className="font-semibold text-slate-800">{booking.bookingNumber}</span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Booking Date</span>
              <span className="font-medium text-slate-700">
                {new Date(booking.bookingDate || booking.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
              </span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Payment Scheme</span>
              <span className="font-medium text-slate-700 flex items-center flex-wrap gap-1.5">
                {schemeLabel}
                {booking.planName && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200">
                    Plan: {booking.planName}
                  </span>
                )}
              </span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Downpayment Paid</span>
              <span className="font-medium text-slate-700">₹{(booking.bookingAmount || 0).toLocaleString('en-IN')}</span>
            </div>
            {tenureDiscount > 0 && (
              <div>
                <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Periodic / Tenure Discount</span>
                <span className="font-bold text-amber-800">
                  -₹{tenureDiscount.toLocaleString('en-IN')}{booking.emiTenureAdjustmentPercent ? ` (-${booking.emiTenureAdjustmentPercent}%)` : ''}
                </span>
              </div>
            )}
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Manual Discount</span>
              <span className="font-medium text-slate-700">
                {manualDiscount > 0 ? `-₹${manualDiscount.toLocaleString('en-IN')}` : '₹0'}
              </span>
            </div>
            {tenureDiscount > 0 && manualDiscount > 0 && (
              <div>
                <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Total Combined Discount</span>
                <span className="font-extrabold text-emerald-800">
                  -₹{totalCombinedDiscount.toLocaleString('en-IN')}
                </span>
              </div>
            )}
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Net Plot Value</span>
              <span className="font-bold text-slate-900">₹{netPlotValue.toLocaleString('en-IN')}</span>
            </div>
            {booking.scheme === 'FULL_PAYMENT' ? (
              <div>
                <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">One Time Period</span>
                <span className="font-medium text-slate-700">{booking.oneTimeMonths || 1} Months</span>
              </div>
            ) : (
              <>
                <div>
                  <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Total Installments</span>
                  <span className="font-medium text-slate-700">{installments.filter(i => i.installmentNumber > 0).length || '-'} Months</span>
                </div>
                <div>
                  <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Monthly EMI Amount</span>
                  <span className="font-medium text-slate-700">
                    {(() => {
                      const regularInsts = (installments || []).filter(i => i.installmentNumber > 0);
                      const months = regularInsts.length || booking.installmentCount || booking.tenureMonths || 0;
                      const net = Math.max(0, (booking.plotValue || 0) - (booking.discount || 0));
                      const dp = booking.bookingAmount || booking.downpaymentAmount || 0;
                      const rem = Math.max(0, net - dp);
                      const rawEmi = months > 0 ? (rem / months) : (regularInsts[0]?.dueAmount || 0);
                      const emiFormatted = rawEmi % 1 === 0
                        ? rawEmi.toLocaleString('en-IN')
                        : rawEmi.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                      return `₹${emiFormatted}`;
                    })()}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Card 3: Plot Specifications */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <MapPin size={16} className="text-slate-500" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Plot Specifications</h3>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Plot Number</span>
              <span className="font-bold text-slate-800 text-sm">#{displayPlotNumbers}</span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Series / Block</span>
              <span className="font-medium text-slate-700">{series.seriesName || 'Default Series'}</span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Plot Type</span>
              <span className="font-medium text-slate-700">{plot.plotType?.replace('_', ' ') || 'NORMAL'}</span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Plot Area / Size</span>
              <span className="font-medium text-slate-700">{plotAreaSize} Sq Ft</span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Booked Rate (Effective)</span>
              <span className="font-bold text-slate-900">₹{bookingEffectiveRate.toLocaleString('en-IN')} / Sq Ft</span>
            </div>
            {/* Dimensions (N/S/E/W) */}
            <div className="col-span-2 sm:col-span-3 pt-2 border-t border-slate-100">
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase mb-1">Plot Dimensions / पैमाइश (Ft)</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="bg-slate-50 p-2 rounded-xl border border-slate-100 flex flex-col justify-between">
                  <div>
                    <span className="text-[10px] text-slate-700 font-bold block">North (उत्तर)</span>
                    <span className="text-[9px] text-teal-700 font-medium block">पूरब-पश्चिम जानिब उत्तर</span>
                  </div>
                  <strong className="text-slate-800 font-mono text-sm mt-1">{plot.dimensions?.north || '-'} ft</strong>
                </div>
                <div className="bg-slate-50 p-2 rounded-xl border border-slate-100 flex flex-col justify-between">
                  <div>
                    <span className="text-[10px] text-slate-700 font-bold block">South (दक्षिण)</span>
                    <span className="text-[9px] text-teal-700 font-medium block">पूरब-पश्चिम जानिब दक्षिण</span>
                  </div>
                  <strong className="text-slate-800 font-mono text-sm mt-1">{plot.dimensions?.south || '-'} ft</strong>
                </div>
                <div className="bg-slate-50 p-2 rounded-xl border border-slate-100 flex flex-col justify-between">
                  <div>
                    <span className="text-[10px] text-slate-700 font-bold block">East (पूरब)</span>
                    <span className="text-[9px] text-teal-700 font-medium block">उत्तर-दक्षिण जानिब पूरब</span>
                  </div>
                  <strong className="text-slate-800 font-mono text-sm mt-1">{plot.dimensions?.east || '-'} ft</strong>
                </div>
                <div className="bg-slate-50 p-2 rounded-xl border border-slate-100 flex flex-col justify-between">
                  <div>
                    <span className="text-[10px] text-slate-700 font-bold block">West (पश्चिम)</span>
                    <span className="text-[9px] text-teal-700 font-medium block">उत्तर-दक्षिण जानिब पश्चिम</span>
                  </div>
                  <strong className="text-slate-800 font-mono text-sm mt-1">{plot.dimensions?.west || '-'} ft</strong>
                </div>
              </div>
            </div>

            {/* Boundaries / Chaudhi */}
            <div className="col-span-2 sm:col-span-3 pt-2 border-t border-slate-100">
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase mb-1">Boundaries / चौहद्दी (Surroundings)</span>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <span className="text-[10px] text-slate-500 font-bold block">North (उत्तर चौहद्दी)</span>
                  <span className="text-slate-800 font-semibold">{plot.boundaries?.north || '-'}</span>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <span className="text-[10px] text-slate-500 font-bold block">South (दक्षिण चौहद्दी)</span>
                  <span className="text-slate-800 font-semibold">{plot.boundaries?.south || '-'}</span>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <span className="text-[10px] text-slate-500 font-bold block">East (पूरब चौहद्दी)</span>
                  <span className="text-slate-800 font-semibold">{plot.boundaries?.east || '-'}</span>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <span className="text-[10px] text-slate-500 font-bold block">West (पश्चिम चौहद्दी)</span>
                  <span className="text-slate-800 font-semibold">{plot.boundaries?.west || '-'}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Card 4: Dedicated Nominee Details */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <User size={16} className="text-slate-500" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Nominee Information</h3>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Nominee Name</span>
              <span className="font-semibold text-slate-800 text-sm">{customer.nomineeName || customer.nominee?.name || '-'}</span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Relation to Allottee</span>
              <span className="font-medium text-slate-700">{customer.nomineeRelation || customer.nominee?.relation || '-'}</span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Nominee Age</span>
              <span className="font-medium text-slate-700">{(customer.nomineeAge || customer.nominee?.age) ? `${customer.nomineeAge || customer.nominee.age} Years` : '-'}</span>
            </div>
          </div>
        </div>

        {/* Card 5: Sponsor & Locked Hierarchy Commission */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Users size={16} className="text-teal-700" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Sponsor &amp; Commission</h3>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200">
              Locked Contract Rates
            </span>
          </div>
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Sponsor Name</span>
              <span className="font-semibold text-slate-800 text-sm">
                {(!sponsor._id || sponsor._id === customer._id) ? 'Direct / Company' : (sponsor.name || 'Direct / Company')}
              </span>
            </div>
            <div>
              <span className="text-slate-400 font-medium block text-[0.68rem] uppercase">Sponsor ID</span>
              <span className="font-semibold text-slate-800">
                {(!sponsor._id || sponsor._id === customer._id)
                  ? 'N/A'
                  : (
                    sponsor.sponsorCode ||
                    sponsor.customerCode ||
                    sponsor.customerId ||
                    sponsor.code ||
                    (customer.sponsorId && typeof customer.sponsorId === 'object' ? (customer.sponsorId.sponsorCode || customer.sponsorId.customerCode || customer.sponsorId.customerId) : null) ||
                    'N/A'
                  )}
              </span>
            </div>
          </div>

          {/* Locked Hierarchy Commission Rates */}
          <div className="mt-1 pt-3 border-t border-slate-100 space-y-2">
            <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider block">
              Contract Fixed Commission
            </span>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              {/* Business Associate */}
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between">
                <span className="text-[10px] font-bold text-slate-600 block uppercase">BA (Associate)</span>
                <div className="mt-1 flex items-center justify-center gap-1.5 font-mono text-xs">
                  <span className="text-emerald-700 font-bold" title="Downpayment Rate">
                    DP: {formatPercent(booking.downpaymentPromoterCommissionPercent ?? booking.promoterCommissionPercent)}
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-teal-700 font-bold" title="EMI Rate">
                    EMI: {formatPercent(booking.emiPromoterCommissionPercent ?? booking.promoterCommissionPercent)}
                  </span>
                </div>
              </div>

              {/* Business Partner */}
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between">
                <span className="text-[10px] font-bold text-slate-600 block uppercase">BP (Partner)</span>
                <div className="mt-1 flex items-center justify-center gap-1.5 font-mono text-xs">
                  <span className="text-emerald-700 font-bold" title="Downpayment Rate">
                    DP: {formatPercent(booking.downpaymentBpCommissionPercent ?? booking.bpCommissionPercent ?? booking.developerCommissionPercent)}
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-teal-700 font-bold" title="EMI Rate">
                    EMI: {formatPercent(booking.emiBpCommissionPercent ?? booking.bpCommissionPercent ?? booking.developerCommissionPercent)}
                  </span>
                </div>
              </div>

              {/* Branch Partner */}
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between">
                <span className="text-[10px] font-bold text-slate-600 block uppercase">Branch Partner</span>
                <div className="mt-1 flex items-center justify-center gap-1.5 font-mono text-xs">
                  <span className="text-emerald-700 font-bold" title="Downpayment Rate">
                    DP: {formatPercent(booking.downpaymentBranchCommissionPercent ?? booking.branchCommissionPercent)}
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-teal-700 font-bold" title="EMI Rate">
                    EMI: {formatPercent(booking.emiBranchCommissionPercent ?? booking.branchCommissionPercent)}
                  </span>
                </div>
              </div>
            </div>
            <p className="text-[10px] text-slate-400 font-medium">
              * Commission rates are permanently locked at booking creation. All future deposits for this contract will strictly credit these percentages.
            </p>
          </div>
        </div>

        {/* Card 5B: Registry / Kewala (निबंधन) */}
        {!['PENDING', 'CANCELLED', 'REJECTED'].includes(booking.status) && (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Landmark size={16} className="text-teal-700" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Registry / Kewala (निबंधन)
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                  booking.registration?.status === 'REGISTERED'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : booking.registration?.status === 'IN_PROGRESS'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}>
                  {booking.registration?.status?.replace(/_/g, ' ') || 'NOT REGISTERED'}
                </span>
                {!isSponsor && (
                  <button
                    onClick={() => {
                      setLegalModalTab('registration');
                      setLegalModalOpen(true);
                    }}
                    className="px-2.5 py-1 text-[11px] font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition cursor-pointer"
                  >
                    Update
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Deed / Kewala No.</span>
                <span className="font-bold text-slate-800">{booking.registration?.deedNumber || '-'}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Registration Date</span>
                <span className="font-bold text-slate-800">
                  {booking.registration?.deedDate ? new Date(booking.registration.deedDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-'}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Registry Office</span>
                <span className="font-bold text-slate-800">{booking.registration?.registryOffice || '-'}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Seller / Executant</span>
                <span className="font-bold text-slate-800">{booking.registration?.executantName || '-'}</span>
              </div>
              <div className="sm:col-span-2 p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Registry Remarks</span>
                <span className="font-medium text-slate-700">{booking.registration?.remarks || '-'}</span>
              </div>
            </div>
          </div>
        )}

        {/* Card 5C: Mutation / Dakhil-Kharij (दाखिल-खारिज) */}
        {!['PENDING', 'CANCELLED', 'REJECTED'].includes(booking.status) && (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Landmark size={16} className="text-teal-700" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Mutation / Dakhil-Kharij (दाखिल-खारिज)
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                  booking.mutation?.status === 'MUTATED'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : booking.mutation?.status === 'OBJECTION' || booking.mutation?.status === 'REJECTED'
                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                    : booking.mutation?.status === 'APPLIED_PENDING'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}>
                  {booking.mutation?.status?.replace(/_/g, ' ') || 'NOT APPLIED'}
                </span>
                {!isSponsor && (
                  <button
                    onClick={() => {
                      setLegalModalTab('mutation');
                      setLegalModalOpen(true);
                    }}
                    className="px-2.5 py-1 text-[11px] font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition cursor-pointer"
                  >
                    Update
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Mutation Case No.</span>
                <span className="font-bold text-slate-800">{booking.mutation?.caseNumber || '-'}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Applied / Order Date</span>
                <span className="font-bold text-slate-800">
                  {booking.mutation?.appliedDate ? new Date(booking.mutation.appliedDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-'}
                  {booking.mutation?.mutatedDate ? ` / ${new Date(booking.mutation.mutatedDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Anchal / Halka (Mauza)</span>
                <span className="font-bold text-slate-800">
                  {[booking.mutation?.circleOffice, booking.mutation?.halkaName].filter(Boolean).join(' / ') || '-'}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Current Officer Stage</span>
                <span className="font-bold text-slate-800">{booking.mutation?.currentStage || '-'}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Thana / Khata / Khesra</span>
                <span className="font-bold text-slate-800">
                  {[booking.mutation?.thanaNumber, booking.mutation?.khataNumber, booking.mutation?.khesraNumber].some(Boolean)
                    ? `${booking.mutation?.thanaNumber || '-'} / ${booking.mutation?.khataNumber || '-'} / ${booking.mutation?.khesraNumber || '-'}`
                    : '-'}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Jamabandi / Bhag / Page</span>
                <span className="font-bold text-slate-800">
                  {[booking.mutation?.newJamabandiNumber, booking.mutation?.bhagNumber, booking.mutation?.pageNumber].some(Boolean)
                    ? `${booking.mutation?.newJamabandiNumber || '-'} / ${booking.mutation?.bhagNumber || '-'} / ${booking.mutation?.pageNumber || '-'}`
                    : '-'}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Correction Slip No.</span>
                <span className="font-bold text-slate-800">{booking.mutation?.correctionSlipNo || '-'}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50/80 border border-slate-100">
                <span className="text-[10px] font-semibold uppercase text-slate-400 block">Mutation Remarks</span>
                <span className="font-medium text-slate-700">{booking.mutation?.remarks || '-'}</span>
              </div>
            </div>
          </div>
        )}

        {/* Card 6: Land Acquisition Sourcing / किसान एग्रीमेंट & रजिस्ट्री डीड (Admin Only) */}
        {!isSponsor && (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Building2 size={16} className="text-teal-700" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Land Acquisition & Sourcing (किसान एग्रीमेंट / रजिस्ट्री डीड विवरण)
                </h3>
              </div>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                {booking.landSourcing?.length || 0} Source{booking.landSourcing?.length === 1 ? '' : 's'} Linked
              </span>
            </div>

            {(!booking.landSourcing || booking.landSourcing.length === 0) ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex flex-col sm:flex-row items-center justify-between gap-2">
                <span>⚠️ No specific land agreement linked to this booking yet.</span>
                <button
                  type="button"
                  onClick={() => navigate(`/dashboard/plots/booking/edit/${booking._id}`)}
                  className="px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white font-bold rounded-xl transition cursor-pointer shadow-xs"
                >
                  + Link Land Agreement in Contract Edit
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {booking.landSourcing.map((src, idx) => {
                  const agr = src.agreementId && typeof src.agreementId === 'object' ? src.agreementId : null;
                  const parcels = Array.isArray(agr?.landParcels) ? agr.landParcels : [];
                  const matchedParcel =
                    parcels.find((p) => src.parcelId && String(p._id) === String(src.parcelId)) ||
                    parcels.find((p) => src.khesraNumber && p.khesraNumber === src.khesraNumber) ||
                    parcels[0];
                  const mauja = src.mauja || matchedParcel?.mauja || agr?.mauja || '-';
                  const thanaNumber = src.thanaNumber || matchedParcel?.thanaNumber || agr?.thanaNumber || '-';
                  const khataNumber = src.khataNumber || matchedParcel?.khataNumber || agr?.khataNumber || '-';
                  const khesraNumber = src.khesraNumber || matchedParcel?.khesraNumber || agr?.khesraNumber || '-';

                  return (
                  <div key={idx} className="p-3.5 bg-teal-50/40 border border-teal-200 rounded-xl flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-teal-950 text-xs flex items-center gap-1.5">
                        <FileText size={15} className="text-teal-700" />
                        {src.sourceType === 'REGISTRY_DEED' ? (
                          <>Registry Deed No: {src.deedNumber || 'N/A'}</>
                        ) : (
                          <>Agreement No: {src.agreementNumber || agr?.agreementNumber || 'N/A'}{khesraNumber !== '-' ? ` (Plot: ${khesraNumber})` : ''}</>
                        )}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white text-teal-800 border border-teal-200 uppercase">
                        {src.sourceType === 'REGISTRY_DEED' ? 'REGISTRY DEED' : 'AGREEMENT'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] pt-2 border-t border-teal-100 text-slate-600">
                      <div>
                        <span className="text-slate-400 block text-[9px] uppercase font-bold">Mauja / मौजा</span>
                        <span className="font-semibold text-slate-800">{mauja}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[9px] uppercase font-bold">Thana # / थाना</span>
                        <span className="font-semibold text-slate-800">{thanaNumber}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[9px] uppercase font-bold">Khata / Khesra</span>
                        <span className="font-semibold text-slate-800">{khataNumber}/{khesraNumber}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[9px] uppercase font-bold">Allocated Area</span>
                        <span className="font-bold text-teal-800">{src.allocatedSqFt || 0} SqFt ({src.allocatedDismil || (src.allocatedSqFt ? (src.allocatedSqFt / 435.6).toFixed(2) : 0)} Dismil)</span>
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

      </div>

      {/* Installments Ledger Section */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-5 flex flex-col gap-4 mt-2">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Calendar size={16} className="text-slate-500" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Installments Schedule ({installments.length})
            </h3>
          </div>
          <span className="text-xs font-medium text-slate-500">
            Paid: {installments.filter(i => i.status === 'PAID').length} / {installments.length}
          </span>
        </div>

        {installments.length === 0 ? (
          <p className="text-xs text-slate-400 italic py-4">No installments schedule generated yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 select-none">
                  <th className="p-2.5 font-semibold uppercase">Inst #</th>
                  <th className="p-2.5 font-semibold uppercase">Due Date</th>
                  <th className="p-2.5 font-semibold uppercase text-right">Principal Due</th>
                  <th className="p-2.5 font-semibold uppercase text-right">Late Fine</th>
                  <th className="p-2.5 font-semibold uppercase text-right">Total Due</th>
                  <th className="p-2.5 font-semibold uppercase text-right">Paid Amount</th>
                  <th className="p-2.5 font-semibold uppercase">Status</th>
                  <th className="p-2.5 font-semibold uppercase">Paid Date</th>
                  <th className="p-2.5 font-semibold uppercase">Receipt #</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {installments.map(inst => {
                  const lateFine = inst.lateFine || 0;
                  const totalDue = inst.dueAmount + lateFine;

                  return (
                    <tr key={inst._id} className="hover:bg-slate-50 transition">
                      <td className="p-2.5 font-semibold text-slate-800">
                        {inst.installmentNumber === 0 ? 'Downpmt' : `#${inst.installmentNumber}`}
                      </td>
                      <td className="p-2.5 text-slate-600">
                        {inst.dueDate ? (
                          new Date(inst.dueDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-sm text-[0.68rem] font-medium bg-amber-50 text-amber-700 border border-amber-200">
                            Awaiting DP Completion
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 text-right font-medium text-slate-700">₹{(inst.dueAmount || 0).toLocaleString('en-IN')}</td>
                      <td className="p-2.5 text-right font-medium text-slate-700">
                        {lateFine > 0 ? `₹${lateFine.toLocaleString('en-IN')}` : '-'}
                      </td>
                      <td className="p-2.5 text-right font-semibold text-slate-800">₹{totalDue.toLocaleString('en-IN')}</td>
                      <td className="p-2.5 text-right font-semibold text-slate-800">₹{(inst.paidAmount || 0).toLocaleString('en-IN')}</td>
                      <td className="p-2.5">
                        <span className="px-2 py-0.5 rounded-sm text-[0.62rem] font-bold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200">
                          {inst.status}
                        </span>
                      </td>
                      <td className="p-2.5 text-slate-500">
                        {inst.paidDate ? new Date(inst.paidDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-'}
                      </td>
                      <td className="p-2.5 font-medium text-slate-800">
                        {inst.receiptNumber ? (
                          <button
                            onClick={() => {
                              const rec = receipts.find(r => r.receiptNumber === inst.receiptNumber);
                              if (rec) navigate(`/dashboard/plots/receipts/${rec._id}`);
                            }}
                            className="hover:underline cursor-pointer flex items-center gap-1"
                          >
                            <span>{inst.receiptNumber}</span>
                            <Printer size={12} className="text-slate-400" />
                          </button>
                        ) : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 bg-slate-50/90 font-bold text-slate-900">
                <tr>
                  <td colSpan={2} className="p-2.5 uppercase tracking-wider text-slate-700">
                    Total
                  </td>
                  <td className="p-2.5 text-right font-mono">
                    ₹{installments.reduce((sum, i) => sum + (Number(i.dueAmount) || 0), 0).toLocaleString('en-IN')}
                  </td>
                  <td className="p-2.5 text-right font-mono text-rose-700">
                    {(() => {
                      const totalFine = installments.reduce((sum, i) => sum + (Number(i.lateFine) || 0), 0);
                      return totalFine > 0 ? `₹${totalFine.toLocaleString('en-IN')}` : '-';
                    })()}
                  </td>
                  <td className="p-2.5 text-right font-mono text-slate-900">
                    ₹{installments.reduce((sum, i) => sum + (Number(i.dueAmount) || 0) + (Number(i.lateFine) || 0), 0).toLocaleString('en-IN')}
                  </td>
                  <td className="p-2.5 text-right font-mono text-emerald-700">
                    ₹{installments.reduce((sum, i) => sum + (Number(i.paidAmount) || 0), 0).toLocaleString('en-IN')}
                  </td>
                  <td colSpan={3} className="p-2.5"></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Payment Receipts History Section */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-5 flex flex-col gap-4 mt-2">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Printer size={16} className="text-slate-500" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Payment Receipts Ledger ({receipts.length})
          </h3>
        </div>

        {receipts.length === 0 ? (
          <p className="text-xs text-slate-400 italic py-4">No receipts recorded for this booking yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 select-none">
                  <th className="p-2.5 font-semibold uppercase">Receipt #</th>
                  <th className="p-2.5 font-semibold uppercase">Date</th>
                  <th className="p-2.5 font-semibold uppercase">Type</th>
                  <th className="p-2.5 font-semibold uppercase text-right">Amount Paid</th>
                  <th className="p-2.5 font-semibold uppercase text-right">Late Fine Paid</th>
                  <th className="p-2.5 font-semibold uppercase">Payment Mode</th>
                  <th className="p-2.5 font-semibold uppercase">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {receipts.map(rec => (
                  <tr key={rec._id} className="hover:bg-slate-50 transition">
                    <td className="p-2.5 font-medium text-slate-800">{rec.receiptNumber}</td>
                    <td className="p-2.5 text-slate-600">
                      {new Date(rec.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                    </td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full text-[0.68rem] font-semibold uppercase tracking-wider ${rec.receiptType === 'DOWNPAYMENT'
                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                          : rec.receiptType === 'FULL_PAYMENT'
                            ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                        }`}>
                        {rec.receiptType === 'DOWNPAYMENT' ? 'Down Payment' : rec.receiptType === 'FULL_PAYMENT' ? 'Full Payment' : 'Installment'}
                      </span>
                    </td>
                    <td className="p-2.5 text-right font-semibold text-slate-800">
                      ₹{(rec.amount || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="p-2.5 text-right font-medium text-slate-700">
                      ₹{(rec.lateFinePaid || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="p-2.5 text-slate-700 font-medium uppercase">
                      {rec.paymentMode} {rec.transactionReference ? `(${rec.transactionReference})` : ''}
                    </td>
                    <td className="p-2.5">
                      <button
                        onClick={() => navigate(`/dashboard/plots/receipts/${rec._id}`)}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl font-medium text-[0.68rem] transition cursor-pointer flex items-center gap-1"
                      >
                        <Printer size={14} /> Print
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 bg-slate-50/90 font-bold text-slate-900">
                <tr>
                  <td colSpan={3} className="p-2.5 uppercase tracking-wider text-slate-700">
                    Total
                  </td>
                  <td className="p-2.5 text-right font-mono text-emerald-700">
                    ₹{receipts.reduce((sum, r) => sum + (Number(r.amount) || 0), 0).toLocaleString('en-IN')}
                  </td>
                  <td className="p-2.5 text-right font-mono text-rose-700">
                    ₹{receipts.reduce((sum, r) => sum + (Number(r.lateFinePaid) || 0), 0).toLocaleString('en-IN')}
                  </td>
                  <td colSpan={2} className="p-2.5"></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Revisions & Restructuring History Section (Admin Only) */}
      {!isSponsor && revisions.length > 0 && (
        <div className="bg-white border border-indigo-200 rounded-2xl shadow-xs p-5 flex flex-col gap-4 mt-2">
          <div className="flex items-center gap-2 border-b border-indigo-100 pb-3">
            <History size={16} className="text-indigo-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-900">
              Contract Revision & Restructuring History ({revisions.length})
            </h3>
          </div>

          <div className="space-y-3">
            {revisions.map((rev) => (
              <div key={rev._id} className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-900">
                    Revision #{rev.revisionNumber} — {new Date(rev.revisionDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">Edited by: {rev.editedBy?.name || 'Admin'}</span>
                </div>
                <p className="text-xs text-slate-700 italic">"{rev.reason}"</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200 text-xs">
                  <div>
                    <span className="text-[10px] text-slate-400 block uppercase">Area Change</span>
                    <span className="font-bold text-slate-800">{rev.previousSnapshot?.plotSize} → {rev.newSnapshot?.plotSize} SqFt ({rev.deltas?.deltaPlotSize >= 0 ? `+${rev.deltas?.deltaPlotSize}` : rev.deltas?.deltaPlotSize})</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block uppercase">Tenure</span>
                    <span className="font-bold text-slate-800">{rev.previousSnapshot?.tenureMonths}M → {rev.newSnapshot?.tenureMonths}M</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block uppercase">Plot Value</span>
                    <span className="font-bold text-slate-800">₹{rev.previousSnapshot?.plotValue?.toLocaleString('en-IN')} → ₹{rev.newSnapshot?.plotValue?.toLocaleString('en-IN')}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block uppercase">Monthly EMI</span>
                    <span className="font-bold text-slate-800">₹{rev.previousSnapshot?.emiMonthlyAmount?.toLocaleString('en-IN')} → ₹{rev.newSnapshot?.emiMonthlyAmount?.toLocaleString('en-IN')}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── MODAL: CUSTOMER CANCELLATION & REFUND ── */}
      <Modalbox
        open={refundOpen}
        onClose={() => setRefundOpen(false)}
        title="Cancel Booking & Process Refund"
        icon={<RotateCcw size={18} className="text-rose-600" />}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 space-y-1">
            <p className="font-bold flex items-center gap-1.5"><AlertTriangle size={14} /> Total Collections Paid: ₹{paidAmount.toLocaleString('en-IN')}</p>
            <p className="text-[11px] text-amber-700">Cancelling will release the plot to AVAILABLE status and restore allocated land stock to the Kisan agreement.</p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setRefundLoading(true);
              try {
                await api.post(`/plots/bookings/${booking._id}/refund`, refundForm);
                toast.success('Booking cancelled and refund voucher generated successfully');
                setRefundOpen(false);
                fetchBookingData();
              } catch (err) {
                toast.error(err.response?.data?.message || 'Failed to process refund');
              } finally {
                setRefundLoading(false);
              }
            }}
            className="space-y-3"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Deduction / Cancellation Fee (₹)</label>
              <input
                type="number"
                min={0}
                className="h-10 w-full bg-white border border-slate-300 focus:ring-2 focus:ring-rose-600 outline-none px-3.5 rounded-xl text-xs font-bold"
                value={refundForm.deductionAmount}
                onChange={(e) => setRefundForm({ ...refundForm, deductionAmount: Number(e.target.value) })}
              />
              <span className="text-[11px] text-slate-500">
                Net Refund: <strong className="text-emerald-700 font-mono">₹{Math.max(0, paidAmount - (refundForm.deductionAmount || 0)).toLocaleString('en-IN')}</strong>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Refund Payment Mode</label>
                <select
                  className="h-10 w-full bg-white border border-slate-300 focus:ring-2 focus:ring-rose-600 outline-none px-3.5 rounded-xl text-xs font-medium"
                  value={refundForm.paymentMode}
                  onChange={(e) => setRefundForm({ ...refundForm, paymentMode: e.target.value })}
                >
                  <option value="BANK_TRANSFER">Bank Transfer (NEFT/RTGS)</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                </select>
              </div>

              {refundForm.paymentMode !== 'CASH' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Transaction Ref / Cheque #</label>
                  <input
                    type="text"
                    className="h-10 w-full bg-white border border-slate-300 focus:ring-2 focus:ring-rose-600 outline-none px-3.5 rounded-xl text-xs font-medium"
                    placeholder="e.g. UTR1084920"
                    value={refundForm.transactionReference}
                    onChange={(e) => setRefundForm({ ...refundForm, transactionReference: e.target.value })}
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Cancellation Remarks</label>
              <textarea
                rows={2}
                className="w-full bg-white border border-slate-300 focus:ring-2 focus:ring-rose-600 outline-none p-3 rounded-xl text-xs font-medium resize-none"
                placeholder="Reason for cancellation and refund notes..."
                value={refundForm.remarks}
                onChange={(e) => setRefundForm({ ...refundForm, remarks: e.target.value })}
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setRefundOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
              >
                Dismiss
              </button>
              <button
                type="submit"
                disabled={refundLoading}
                className="px-5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition cursor-pointer"
              >
                {refundLoading ? 'Processing...' : 'Confirm Cancellation & Issue Refund'}
              </button>
            </div>
          </form>
        </div>
      </Modalbox>

      {/* ── MODAL: REJECT BOOKING ── */}
      <Modalbox
        open={rejectModalOpen}
        onClose={() => setRejectModalOpen(false)}
        title="Reject Plot Booking"
        icon={<RotateCcw size={18} className="text-rose-600" />}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 space-y-1">
            <p className="font-bold flex items-center gap-1.5">
              <AlertTriangle size={14} /> Rejection Warning
            </p>
            <p className="text-[11px] text-amber-700">
              Rejecting will change this booking to <strong>REJECTED</strong>, release Plot #{plot.plotNumber} back to <strong>AVAILABLE</strong>, and restore allocated land stock to the respective Kisan agreements.
            </p>
          </div>

          <form onSubmit={handleRejectBooking} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Rejection Reason *
              </label>
              <textarea
                rows={3}
                required
                className="w-full bg-white border border-slate-300 focus:ring-2 focus:ring-rose-600 outline-none p-3 rounded-xl text-xs font-medium resize-none"
                placeholder="Reason for rejecting this booking (e.g., credit check failed, customer withdrew, documentation issue)..."
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setRejectModalOpen(false)}
                disabled={rejectLoading}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={rejectLoading || !rejectionReason.trim()}
                className="px-5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition cursor-pointer"
              >
                {rejectLoading ? 'Rejecting...' : 'Confirm Rejection'}
              </button>
            </div>
          </form>
        </div>
      </Modalbox>

      {/* Bihar Registry, Mutation & Land Position Modal */}
      <RegistrationMutationModal
        open={legalModalOpen}
        onClose={() => setLegalModalOpen(false)}
        booking={booking}
        initialTab={legalModalTab}
        onSuccess={(updatedBooking) => {
          if (updatedBooking) setBooking(updatedBooking);
        }}
      />
    </div>
  );
};

export default PlotBookingDetails;
