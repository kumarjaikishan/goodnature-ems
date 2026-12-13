import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { apiClient } from "../../utils/apiClient";
import Loader from "../../utils/loader";
import DataTable from '@/components/common/DataTable';
import { useCustomStyles } from "../admin/attandence/attandencehelper";
import {
  Edit2, Eye, Trash2, Plus, Search, X,
  CheckCircle2, XCircle, CreditCard, FileText, Check, MoreHorizontal
} from "lucide-react";
import { toast } from "../../utils/toast";
import { swal } from "../../utils/confirmDialog";
import dayjs from "dayjs";
import Input from "@/components/ui/Input";
import NumberInput from "@/components/ui/NumberInput";
import Select from "@/components/ui/Select";
import SearchableSelect from "@/components/ui/SearchableSelect";
import DateInput from "@/components/ui/DateInput";
import Button from "@/components/ui/Button";
import Modalbox from "@/components/custommodal/Modalbox";
import { usePermission } from "../../utils/CheckPermission";
import ReceiverBankFields, {
  EMPTY_RECEIVER_BANK,
  extractReceiverBankDetails,
  sanitizeReceiverBankPayload,
} from "./ReceiverBankFields";
import CustomLedgerReportTab from "./CustomLedgerReportTab";

const VoucherList = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const themes = useCustomStyles();

  const profile = useSelector((state) => state.user?.profile);
  const userRole = profile?.role;
  const [openActionMenuId, setOpenActionMenuId] = useState(null);

  useEffect(() => {
    if (!openActionMenuId) return undefined;
    const handleOutsideClick = () => setOpenActionMenuId(null);
    document.addEventListener("click", handleOutsideClick);
    return () => document.removeEventListener("click", handleOutsideClick);
  }, [openActionMenuId]);

  const voucherTableStyles = React.useMemo(
    () => ({
      ...themes,
      rows: {
        ...(themes?.rows || {}),
        style: {
          ...(themes?.rows?.style || {}),
          minHeight: "58px",
          backgroundColor: "#ffffff",
          borderBottom: "1px solid #e2e8f0",
          transition: "background-color 150ms ease",
          "&:hover": {
            backgroundColor: "#f8fafc",
          },
        },
        stripedStyle: {
          backgroundColor: "#ffffff",
        },
      },
    }),
    [themes]
  );

  // Granular RBAC permission checks (matches server-side checkPermission middleware)
  // 1=Read, 2=Create, 3=Update, 4=Delete
  const canCreate = usePermission('voucher', 2);  // create voucher & record payment
  const canUpdate = usePermission('voucher', 3);  // edit voucher
  const canDelete = usePermission('voucher', 4);  // delete
  // Voucher approval is strictly restricted to managerial/administrative roles with update permission
  const canApproveVoucher = ['superadmin', 'admin', 'manager', 'developer', 'grant', 'demo'].includes(userRole) && canUpdate;
  const canCreateLedger = usePermission('ledger', 2);  // create custom ledger
  const canUpdateLedger = usePermission('ledger', 3);  // edit custom ledger
  const canDeleteLedger = usePermission('ledger', 4);  // delete custom ledger

  // Tab State: "vouchers" or "ledgers" synced with ?tab= query parameter
  const tabFromUrl = searchParams.get('tab');
  const activeTab = tabFromUrl === 'ledgers' ? 'ledgers' : (tabFromUrl === 'report' ? 'report' : 'vouchers');

  const handleTabChange = (newTab) => {
    const nextParams = new URLSearchParams(searchParams);
    if (newTab === 'ledgers' || newTab === 'report') {
      nextParams.set('tab', newTab);
    } else {
      nextParams.delete('tab');
    }
    setSearchParams(nextParams, { replace: true });
    setSearchText('');
  };

  // Voucher Status Filter Tab
  const [statusFilter, setStatusFilter] = useState("all"); // "all" | "PENDING" | "APPROVED" | "PARTIALLY_PAID" | "PAID" | "REJECTED"

  const [vouchers, setVouchers] = useState([]);
  const [ledgers, setLedgers] = useState([]);
  const [treasuryLedgers, setTreasuryLedgers] = useState({ bankLedgers: [], cashLedgers: [] });
  const [myCashLedger, setMyCashLedger] = useState(null);
  const [loading, setLoading] = useState(true);

  // Search & Filter state
  const [searchText, setSearchText] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedReferenceType, setSelectedReferenceType] = useState("all");
  const [voucherSortKey, setVoucherSortKey] = useState(() => {
    return localStorage.getItem("voucher_sort_key") || "voucherNo";
  }); // "voucherNo" | "date"

  const handleSortKeyChange = (key) => {
    setVoucherSortKey(key);
    try {
      localStorage.setItem("voucher_sort_key", key);
    } catch {
      // LocalStorage error fallback
    }
  };

  // Create / Edit Voucher Modal State
  const [openModal, setOpenModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState(null);

  // Voucher Form State
  const [selectedLedgerId, setSelectedLedgerId] = useState("");
  const [voucherDate, setVoucherDate] = useState(dayjs().format("YYYY-MM-DD"));
  const [voucherAmount, setVoucherAmount] = useState("");
  const [voucherNarration, setVoucherNarration] = useState("");

  // Initial Payment during creation
  const [enableInitialPayment, setEnableInitialPayment] = useState(false);
  const [initialPaymentAmount, setInitialPaymentAmount] = useState("");
  const [initialPaymentMode, setInitialPaymentMode] = useState("CASH");
  const [initialPaymentLedgerId, setInitialPaymentLedgerId] = useState("");
  const [initialReferenceNo, setInitialReferenceNo] = useState("");

  // Approval Modal State
  const [openApproveModal, setOpenApproveModal] = useState(false);
  const [approvingVoucher, setApprovingVoucher] = useState(null);
  const [submittingApproval, setSubmittingApproval] = useState(false);
  const [approvedAmount, setApprovedAmount] = useState("");
  const [approvedLedgerId, setApprovedLedgerId] = useState("");
  const [approvedDate, setApprovedDate] = useState("");
  const [approvedNarration, setApprovedNarration] = useState("");
  const [approveDisburseAmount, setApproveDisburseAmount] = useState("0");
  const [approvePaymentMode, setApprovePaymentMode] = useState("CASH");
  const [approvePaymentLedgerId, setApprovePaymentLedgerId] = useState("");
  const [approveReferenceNo, setApproveReferenceNo] = useState("");
  const [approveReceiverBank, setApproveReceiverBank] = useState({ ...EMPTY_RECEIVER_BANK });

  // Rejection Modal State
  const [openRejectModal, setOpenRejectModal] = useState(false);
  const [rejectingVoucher, setRejectingVoucher] = useState(null);
  const [submittingReject, setSubmittingReject] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");

  // Disburse / Payment Modal State
  const [openPaymentModal, setOpenPaymentModal] = useState(false);
  const [payingVoucher, setPayingVoucher] = useState(null);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(dayjs().format("YYYY-MM-DD"));
  const [paymentMode, setPaymentMode] = useState("CASH");
  const [paymentLedgerId, setPaymentLedgerId] = useState("");
  const [paymentReferenceNo, setPaymentReferenceNo] = useState("");
  const [paymentRemarks, setPaymentRemarks] = useState("");
  const [paymentReceiverBank, setPaymentReceiverBank] = useState({ ...EMPTY_RECEIVER_BANK });

  // Custom Ledger Management Modal State
  const [openLedgerModal, setOpenLedgerModal] = useState(false);
  const [submittingLedger, setSubmittingLedger] = useState(false);
  const [editingLedger, setEditingLedger] = useState(null);
  const [ledgerNameInput, setLedgerNameInput] = useState("");

  useEffect(() => {
    fetchVouchers();
    fetchLedgers();
    fetchTreasury();
  }, []);

  const fetchVouchers = async () => {
    try {
      setLoading(true);
      const data = await apiClient({ url: "vouchers" });
      setVouchers(Array.isArray(data) ? data : (data?.list || []));
    } catch (err) {
      console.error("Error fetching vouchers:", err);
      toast.error("Failed to load vouchers");
    } finally {
      setLoading(false);
    }
  };

  const fetchLedgers = async () => {
    try {
      const data = await apiClient({ url: "ledger?view=vouchers" });
      setLedgers(data.ledgers || []);
    } catch (err) {
      console.error("Error fetching ledgers:", err);
    }
  };

  const fetchTreasury = async () => {
    try {
      const [treasuryData, myCashData] = await Promise.all([
        apiClient({ url: "ledger/treasury", params: { intent: "payment" } }),
        apiClient({ url: "ledger/my-cash-account" }).catch(() => null)
      ]);
      if (treasuryData) {
        setTreasuryLedgers({
          bankLedgers: treasuryData.bankLedgers || treasuryData.bankAccounts || [],
          cashLedgers: treasuryData.cashLedgers || treasuryData.cashAccounts || []
        });
      }
      if (myCashData) {
        setMyCashLedger(myCashData?.data || myCashData || null);
      }
    } catch (err) {
      console.error("Error fetching treasury ledgers:", err);
    }
  };

  // ----------------------------------------------------
  // Voucher Operations
  // ----------------------------------------------------
  const handleOpenCreate = () => {
    fetchTreasury();
    setEditingVoucher(null);
    setSelectedLedgerId("");
    setVoucherDate(dayjs().format("YYYY-MM-DD"));
    setVoucherAmount("");
    setVoucherNarration("");
    setEnableInitialPayment(false);
    setInitialPaymentAmount("");
    setInitialPaymentMode("CASH");
    setInitialPaymentLedgerId(myCashLedger?._id || "");
    setInitialReferenceNo("");
    setOpenModal(true);
  };

  const handleOpenEdit = (v) => {
    setEditingVoucher(v);

    const debitEntry = v.entries?.find(e => e.type === 'DEBIT');
    const ledgerName = debitEntry ? debitEntry.accountName : '';
    const matchingLedger = ledgers.find(l => l.name === ledgerName);

    setSelectedLedgerId(matchingLedger ? matchingLedger._id : (v.ledgerId?._id || v.ledgerId || ""));
    setVoucherDate(dayjs(v.date).format("YYYY-MM-DD"));

    const totalAmt = v.totalAmount || v.entries?.filter(e => e.type === 'DEBIT').reduce((s, e) => s + e.amount, 0) || 0;
    setVoucherAmount(totalAmt.toString());
    setVoucherNarration(v.remarks || "");
    setEnableInitialPayment(false);
    setOpenModal(true);
  };

  const handleDeleteVoucher = async (id) => {
    swal({
      title: "Are you sure you want to Delete this voucher?",
      text: "Once deleted, the ledger entry and financial balances will be adjusted.",
      icon: "warning",
      buttons: true,
      dangerMode: true,
    }).then(async (proceed) => {
      if (proceed) {
        try {
          const res = await apiClient({
            url: `vouchers/${id}`,
            method: "DELETE"
          });
          toast.success(res.message || "Voucher deleted successfully");
          fetchVouchers();
          window.dispatchEvent(new CustomEvent('ems-refresh-approvals'));
        } catch (error) {
          console.error(error);
          toast.error(error.message || "Failed to delete voucher");
        }
      }
    });
  };

  const handleSubmitVoucher = async (e) => {
    e.preventDefault();

    if (!selectedLedgerId) {
      return toast.warn("Please select a ledger");
    }
    if (!voucherAmount || parseFloat(voucherAmount) <= 0) {
      return toast.warn("Please enter a valid amount greater than 0");
    }

    try {
      setSubmitting(true);
      const isDisbursing = false;
      const payload = {
        date: voucherDate,
        amount: parseFloat(voucherAmount),
        narration: voucherNarration,
        ledgerId: selectedLedgerId,
        initialPayment: 0,
        paymentMode: initialPaymentMode,
        paymentLedgerId: null,
        referenceNo: "",
        autoApprove: false
      };

      if (editingVoucher) {
        await apiClient({
          url: `vouchers/${editingVoucher._id}`,
          method: "PUT",
          body: payload
        });
        toast.success("Voucher updated successfully");
      } else {
        await apiClient({
          url: "vouchers",
          method: "POST",
          body: payload
        });
        toast.success("Voucher submitted for approval");
      }

      setOpenModal(false);
      fetchVouchers();
      fetchLedgers();
      fetchTreasury();
      window.dispatchEvent(new CustomEvent('ems-refresh-approvals'));
    } catch (error) {
      console.error(error);
      toast.error(error.message || "Failed to save voucher");
    } finally {
      setSubmitting(false);
    }
  };

  // ----------------------------------------------------
  // Approval Operations
  // ----------------------------------------------------
  const handleOpenApprove = (v) => {
    fetchTreasury();
    setApprovingVoucher(v);
    const totalAmt = v.totalAmount || v.entries?.filter(e => e.type === 'DEBIT').reduce((s, e) => s + e.amount, 0) || 0;
    setApprovedAmount(totalAmt.toString());

    const debitEntry = v.entries?.find(e => e.type === 'DEBIT');
    const matchingLedger = ledgers.find(l => l.name === debitEntry?.accountName);
    setApprovedLedgerId(matchingLedger ? matchingLedger._id : (v.ledgerId?._id || v.ledgerId || ""));

    setApprovedDate(dayjs(v.date).format("YYYY-MM-DD"));
    setApprovedNarration(v.remarks || "");

    // If creator requested an immediate disbursement on creation, populate it, otherwise 0 (Unpaid)
    const initPaid = Number(v.paidAmount) > 0 ? Number(v.paidAmount) : Number(v.initialPayment || 0);
    setApproveDisburseAmount(initPaid.toString());

    const defPaymentMode = v.paymentTranches?.[0]?.paymentMode || "CASH";
    const isCashMode = defPaymentMode === "CASH";
    const defPaymentLedger = v.paymentLedgerId?._id || v.paymentLedgerId ||
      (isCashMode ? (myCashLedger?._id || "") : (treasuryLedgers.bankLedgers?.[0]?._id || ""));
    setApprovePaymentMode(defPaymentMode);
    setApprovePaymentLedgerId(defPaymentLedger);
    setApproveReferenceNo(v.paymentTranches?.[0]?.referenceNo || "");
    setApproveReceiverBank(extractReceiverBankDetails(v, ledgers));
    setOpenApproveModal(true);
  };

  const handleConfirmApprove = async (e) => {
    e.preventDefault();
    if (!approvingVoucher) return;

    if (!approvedAmount || parseFloat(approvedAmount) <= 0) {
      return toast.warn("Please enter a valid approved amount");
    }

    const disbAmt = parseFloat(approveDisburseAmount) || 0;
    if (disbAmt > parseFloat(approvedAmount)) {
      return toast.warn("Disbursement amount cannot exceed the approved voucher total");
    }

    try {
      setSubmittingApproval(true);
      await apiClient({
        url: `vouchers/${approvingVoucher._id}/approve`,
        method: "PUT",
        body: {
          approvedAmount: parseFloat(approvedAmount),
          ledgerId: approvedLedgerId,
          date: approvedDate,
          narration: approvedNarration,
          disbursementAmount: disbAmt,
          paymentMode: approvePaymentMode,
          paymentLedgerId: disbAmt > 0 ? approvePaymentLedgerId : null,
          referenceNo: approveReferenceNo,
          receiverBankDetails: approvePaymentMode !== "CASH" ? sanitizeReceiverBankPayload(approveReceiverBank) : null
        }
      });

      toast.success(`Voucher ${approvingVoucher.voucherNo} approved successfully`);
      setOpenApproveModal(false);
      fetchVouchers();
      fetchLedgers();
      fetchTreasury();
      window.dispatchEvent(new CustomEvent('ems-refresh-approvals'));
    } catch (error) {
      console.error(error);
      toast.error(error.message || "Failed to approve voucher");
    } finally {
      setSubmittingApproval(false);
    }
  };

  // ----------------------------------------------------
  // Reject Operations
  // ----------------------------------------------------
  const handleOpenReject = (v) => {
    setRejectingVoucher(v);
    setRejectionReason("");
    setOpenRejectModal(true);
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectingVoucher) return;

    try {
      setSubmittingReject(true);
      await apiClient({
        url: `vouchers/${rejectingVoucher._id}/reject`,
        method: "PUT",
        body: {
          rejectionReason: rejectionReason.trim() || "Rejected by authorized manager"
        }
      });

      toast.success(`Voucher ${rejectingVoucher.voucherNo} rejected`);
      setOpenRejectModal(false);
      fetchVouchers();
      fetchLedgers();
      fetchTreasury();
      window.dispatchEvent(new CustomEvent('ems-refresh-approvals'));
    } catch (error) {
      console.error(error);
      toast.error(error.message || "Failed to reject voucher");
    } finally {
      setSubmittingReject(false);
    }
  };

  // ----------------------------------------------------
  // Disburse / Payment Operations
  // ----------------------------------------------------
  const handleOpenPayment = (v) => {
    fetchTreasury();
    setPayingVoucher(v);
    const total = v.totalAmount || v.entries?.filter(e => e.type === 'DEBIT').reduce((s, e) => s + e.amount, 0) || 0;
    const paid = Number(v.paidAmount) || 0;
    const remaining = v.remainingAmount !== undefined ? Number(v.remainingAmount) : Math.max(total - paid, 0);

    setPaymentAmount(remaining.toString());
    setPaymentDate(dayjs().format("YYYY-MM-DD"));
    setPaymentMode("CASH");
    setPaymentLedgerId(myCashLedger?._id || "");
    setPaymentReferenceNo("");
    setPaymentRemarks("");
    setPaymentReceiverBank(extractReceiverBankDetails(v, ledgers));
    setOpenPaymentModal(true);
  };

  const handleConfirmPayment = async (e) => {
    e.preventDefault();
    if (!payingVoucher) return;

    const amt = parseFloat(paymentAmount) || 0;
    if (amt <= 0) {
      return toast.warn("Please enter a payment amount greater than 0");
    }

    const total = payingVoucher.totalAmount || payingVoucher.entries?.filter(e => e.type === 'DEBIT').reduce((s, e) => s + e.amount, 0) || 0;
    const paid = Number(payingVoucher.paidAmount) || 0;
    const maxRemaining = Math.max(total - paid, 0);

    if (amt > maxRemaining) {
      return toast.warn(`Disbursement cannot exceed remaining balance (₹ ${maxRemaining.toLocaleString()})`);
    }

    try {
      setSubmittingPayment(true);
      await apiClient({
        url: `vouchers/${payingVoucher._id}/payments`,
        method: "POST",
        body: {
          amount: amt,
          paymentDate,
          paymentMode,
          paymentLedgerId: paymentLedgerId || null,
          referenceNo: paymentReferenceNo,
          remarks: paymentRemarks,
          receiverBankDetails: paymentMode !== "CASH" ? sanitizeReceiverBankPayload(paymentReceiverBank) : null
        }
      });

      toast.success(`Disbursement of ₹ ${amt.toLocaleString()} recorded successfully`);
      setOpenPaymentModal(false);
      fetchVouchers();
      fetchLedgers();
      fetchTreasury();
    } catch (error) {
      console.error(error);
      toast.error(error.message || "Failed to record payment");
    } finally {
      setSubmittingPayment(false);
    }
  };

  // ----------------------------------------------------
  // Custom Ledger Operations
  // ----------------------------------------------------
  const handleOpenCreateLedger = () => {
    setEditingLedger(null);
    setLedgerNameInput("");
    setOpenLedgerModal(true);
  };

  const handleOpenEditLedger = (ledger) => {
    setEditingLedger(ledger);
    setLedgerNameInput(ledger.name);
    setOpenLedgerModal(true);
  };

  const handleDeleteLedger = async (id) => {
    swal({
      title: "Are you sure you want to Delete this custom ledger?",
      text: "Warning: This will delete the ledger account and all manual entries associated with it.",
      icon: "warning",
      buttons: true,
      dangerMode: true,
    }).then(async (proceed) => {
      if (proceed) {
        try {
          await apiClient({
            url: `ledger/${id}`,
            method: "DELETE"
          });
          toast.success("Custom ledger deleted successfully");
          fetchLedgers();
          fetchVouchers();
          fetchTreasury();
        } catch (error) {
          console.error(error);
          toast.error(error.message || "Failed to delete custom ledger");
        }
      }
    });
  };

  const handleSubmitLedger = async (e) => {
    e.preventDefault();
    if (!ledgerNameInput.trim()) {
      return toast.warn("Ledger name is required");
    }

    try {
      setSubmittingLedger(true);
      const payload = {
        name: ledgerNameInput.trim(),
        isVoucherLedger: true
      };

      if (editingLedger) {
        await apiClient({
          url: `ledger/${editingLedger._id}`,
          method: "PUT",
          body: payload
        });
        toast.success("Custom ledger updated successfully");
      } else {
        await apiClient({
          url: "ledger",
          method: "POST",
          body: payload
        });
        toast.success("Custom ledger created successfully");
      }

      setOpenLedgerModal(false);
      fetchLedgers();
      fetchTreasury();
    } catch (error) {
      console.error(error);
      toast.error(error.message || "Failed to save custom ledger");
    } finally {
      setSubmittingLedger(false);
    }
  };

  const getTreasuryOptions = (mode) => {
    if (mode === "CASH") {
      // Always lock to the logged-in user's own cash ledger only
      if (!myCashLedger) return [{ label: "My Cash Account (Personal Custody)", value: "" }];
      const bal = myCashLedger.availableBalance ?? myCashLedger.netBalance ?? 0;
      return [{
        label: `${myCashLedger.name || 'My Cash Account'} (₹ ${Number(bal).toLocaleString('en-IN')})`,
        value: myCashLedger._id
      }];
    } else {
      const bankList = treasuryLedgers.bankLedgers || [];
      if (bankList.length === 0) return [{ label: "No Company Bank Accounts Found", value: "" }];
      return bankList.map(b => {
        const bankTitle = [b.bankName, b.name].filter(Boolean).filter((v, idx, arr) => arr.indexOf(v) === idx).join(' - ') || 'Bank Account';
        const accSuffix = b.accountNumber ? ` (A/C: ${b.accountNumber})` : '';
        const balSuffix = ` - ₹ ${(b.availableBalance ?? b.netBalance ?? 0).toLocaleString('en-IN')}`;
        return {
          label: `${bankTitle}${accSuffix}${balSuffix}`,
          value: b._id
        };
      });
    }
  };

  // Filter vouchers based on search text and status
  const filteredVouchers = (Array.isArray(vouchers) ? vouchers : []).filter((v) => {
    const debitEntry = v.entries?.find(e => e.type === 'DEBIT');
    const ledgerName = debitEntry ? debitEntry.accountName : (v.employeeId?.userid?.name || v.ledgerId?.name || "N/A");
    const vStatus = v.status || "APPROVED";

    // Status filter
    if (statusFilter !== "all" && vStatus !== statusFilter) {
      return false;
    }

    // Search filter
    const q = searchText.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (v.voucherNo || "").toLowerCase().includes(q) ||
      ledgerName.toLowerCase().includes(q) ||
      (v.remarks && v.remarks.toLowerCase().includes(q));

    // Reference Type filter
    const matchesRefType =
      selectedReferenceType === "all" ||
      (selectedReferenceType === "MANUAL" && v.referenceType === "MANUAL") ||
      (selectedReferenceType === "SYSTEM" && v.referenceType !== "MANUAL");

    // Date Range filter
    let matchesDate = true;
    const vDateStr = dayjs(v.date).format("YYYY-MM-DD");
    if (startDate) {
      matchesDate = matchesDate && vDateStr >= startDate;
    }
    if (endDate) {
      matchesDate = matchesDate && vDateStr <= endDate;
    }

    return matchesSearch && matchesRefType && matchesDate;
  });

  // Filter custom ledgers based on search text
  const customLedgers = ledgers.filter(l => l.ledgerType === 'custom');
  const filteredCustomLedgers = customLedgers.filter((l) => {
    return l.name.toLowerCase().includes(searchText.toLowerCase());
  });

  // Calculate high-level stats
  const pendingVouchersCount = vouchers.filter(v => v.status === 'PENDING').length;
  const approvedVouchersCount = vouchers.filter(v => v.status === 'APPROVED' || v.status === 'PARTIALLY_PAID').length;
  const totalAmountSum = filteredVouchers.reduce((sum, v) => {
    if (v.status === 'REJECTED' || v.status === 'CANCELLED') return sum;
    const amt = v.totalAmount || v.entries?.filter(e => e.type === 'DEBIT').reduce((s, e) => s + e.amount, 0) || 0;
    return sum + amt;
  }, 0);
  const totalPaidSum = filteredVouchers.reduce((sum, v) => {
    if (v.status === 'REJECTED' || v.status === 'CANCELLED') return sum;
    return sum + (Number(v.paidAmount) || 0);
  }, 0);
  const totalDueSum = filteredVouchers.reduce((sum, v) => {
    if (v.status === 'REJECTED' || v.status === 'CANCELLED') return sum;
    const amt = v.totalAmount || v.entries?.filter(e => e.type === 'DEBIT').reduce((s, e) => s + e.amount, 0) || 0;
    const paid = Number(v.paidAmount) || 0;
    return sum + Math.max(amt - paid, 0);
  }, 0);

  // Helper to extract Payment Source (Cash / Bank Account Name)
  const getPaymentSource = (row) => {
    // If not paid at all and pending, show dash
    if (row.status === "PENDING" && (!row.paymentTranches || row.paymentTranches.length === 0) && !row.paidAmount) {
      return null;
    }

    // Check tranches first (disbursements)
    if (row.paymentTranches && row.paymentTranches.length > 0) {
      const uniqueSources = [];
      row.paymentTranches.forEach(t => {
        let label = "";
        const mode = t.paymentMode || "CASH";
        const ledger = t.paymentLedgerId;
        if (mode === "CASH") {
          label = ledger?.name || "Cash";
        } else if (ledger) {
          const bankName = ledger.bankName || ledger.name || "Bank";
          const accSuffix = ledger.accountNumber ? ` (${ledger.accountNumber.slice(-4)})` : "";
          label = `${bankName}${accSuffix}`;
        } else {
          label = mode.replace(/_/g, " ");
        }
        if (label && !uniqueSources.includes(label)) {
          uniqueSources.push(label);
        }
      });
      if (uniqueSources.length > 0) {
        return uniqueSources.join(", ");
      }
    }

    // Top-level payment ledger or entries credit side
    if (row.paymentLedgerId) {
      const pl = row.paymentLedgerId;
      if (pl.ledgerType === "user_cash" || pl.name?.toLowerCase().includes("cash")) {
        return pl.name || "Cash";
      }
      const bankName = pl.bankName || pl.name || "Bank";
      const accSuffix = pl.accountNumber ? ` (${pl.accountNumber.slice(-4)})` : "";
      return `${bankName}${accSuffix}`;
    }

    // Fallback: check credit entries for source account name
    const creditEntry = row.entries?.find(e => e.type === "CREDIT");
    if (creditEntry && creditEntry.accountName) {
      return creditEntry.accountName;
    }

    return row.paidAmount > 0 ? "Paid" : null;
  };

  // Status Badge Helper (quiet dot + plain text, sentence case)
  const renderStatusBadge = (status) => {
    const s = status || "APPROVED";
    const statusMap = {
      PENDING: { dot: "bg-amber-500", text: "text-amber-700 font-medium", label: "Pending" },
      APPROVED: { dot: "bg-sky-500", text: "text-slate-700 font-medium", label: "Approved" },
      PARTIALLY_PAID: { dot: "bg-teal-500", text: "text-slate-700 font-medium", label: "Partially paid" },
      PAID: { dot: "bg-emerald-500", text: "text-slate-700 font-medium", label: "Fully paid" },
      REJECTED: { dot: "bg-rose-500", text: "text-rose-700 font-medium", label: "Rejected" },
    };
    const cfg = statusMap[s] || { dot: "bg-slate-400", text: "text-slate-600 font-medium", label: s };
    return (
      <span className={`inline-flex items-center gap-2 text-xs whitespace-nowrap ${cfg.text}`}>
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot}`} />
        <span>{cfg.label}</span>
      </span>
    );
  };

  // Columns for Vouchers List
  const voucherColumns = [
    {
      name: "Voucher",
      selector: (row) => {
        if (voucherSortKey === "date") {
          return row.date ? new Date(row.date).getTime() : (row.createdAt ? new Date(row.createdAt).getTime() : 0);
        }
        return (row.voucherNo || "").toLowerCase();
      },
      sortFunction: (a, b) => {
        if (voucherSortKey === "date") {
          const timeA = a.date ? new Date(a.date).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
          const timeB = b.date ? new Date(b.date).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
          return timeA - timeB;
        }
        return (a.voucherNo || "").localeCompare(b.voucherNo || "", undefined, { numeric: true, sensitivity: 'base' });
      },
      cell: (row) => {
        const formattedDate = dayjs(row.date || row.createdAt).format("DD MMM YYYY");
        const creator = row.createdBy?.name;
        const metaText = creator ? `${formattedDate} · By: ${creator}` : formattedDate;
        return (
          <div className="flex flex-col py-1.5 min-w-0 leading-snug">
            <button
              onClick={() => navigate(`/dashboard/vouchers/${row._id}`)}
              className="text-slate-900 hover:text-teal-700 font-medium text-xs hover:underline cursor-pointer text-left truncate"
            >
              {(row.voucherNo || "").replace(/^(GN-)?INV-/, "INV-")}
            </button>
            <span className="text-[11px] text-slate-500 mt-0.5 truncate" title={metaText}>
              {metaText}
            </span>
          </div>
        );
      },
      sortable: true,
      width: "190px"
    },
    {
      name: "Ledger",
      selector: (row) => {
        const debitEntry = row.entries?.find(e => e.type === 'DEBIT');
        return debitEntry ? debitEntry.accountName : (row.ledgerId?.name || row.employeeId?.userid?.name || row.sponsorId?.name || "N/A");
      },
      cell: (row) => {
        const debitEntry = row.entries?.find(e => e.type === 'DEBIT');
        const name = debitEntry ? debitEntry.accountName : (row.ledgerId?.name || row.employeeId?.userid?.name || row.sponsorId?.name || "N/A");
        const isSponsor = Boolean(row.sponsorId);
        const isEmployee = Boolean(row.employeeId);
        const sponsorCode = row.sponsorId?.sponsorCode || row.ledgerId?.empId || "";
        const employeeCode = row.employeeId?.empId || row.ledgerId?.empId || "";
        const subText = isSponsor
          ? `Sponsor${sponsorCode ? ` (${sponsorCode})` : ""}`
          : isEmployee
          ? `Employee${employeeCode ? ` (${employeeCode})` : ""}`
          : null;

        return (
          <div className="flex flex-col py-1.5 min-w-0 max-w-[170px] leading-snug">
            <span className="font-medium text-slate-900 text-xs truncate" title={name}>{name}</span>
            {subText && (
              <span className="text-[11px] text-slate-500 mt-0.5 truncate" title={subText}>
                {subText}
              </span>
            )}
          </div>
        );
      },
      sortable: true,
      width: "175px",
    },
    {
      name: "Amount",
      right: true,
      selector: (row) => row.totalAmount || row.entries?.filter(e => e.type === 'DEBIT').reduce((s, e) => s + e.amount, 0) || 0,
      cell: (row) => {
        const total = row.totalAmount || row.entries?.filter(e => e.type === 'DEBIT').reduce((s, e) => s + e.amount, 0) || 0;
        const paid = Number(row.paidAmount) || 0;
        const status = row.status || "APPROVED";
        const isCancelled = status === "REJECTED" || status === "CANCELLED";
        const isPartial = !isCancelled && paid > 0 && paid !== total;
        const isUnpaid = !isCancelled && paid === 0 && total > 0;

        return (
          <div className="flex flex-col items-end justify-center py-1.5 text-right tabular-nums" style={{ fontVariantNumeric: 'tabular-nums' }}>
            <span
              className={`text-xs font-medium tabular-nums ${
                isCancelled ? "text-slate-400 line-through" : "text-slate-900"
              }`}
            >
              ₹{total.toLocaleString('en-IN')}
            </span>
            {isPartial && (
              <span className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                ₹{paid.toLocaleString('en-IN')} of ₹{total.toLocaleString('en-IN')}
              </span>
            )}
            {isUnpaid && (
              <span className="text-[11px] text-amber-700 mt-0.5">
                Unpaid
              </span>
            )}
          </div>
        );
      },
      sortable: true,
      width: "145px"
    },
    {
      name: "Payment Source",
      selector: (row) => getPaymentSource(row) || "—",
      cell: (row) => {
        const source = getPaymentSource(row);
        if (!source) {
          return <span className="text-slate-400 text-xs">—</span>;
        }

        const match = source.match(/^(.*?)\s*\((.*?)\)$/);
        const mainName = match ? match[1].trim() : source;
        const rawSub = match ? match[2].trim() : null;
        const subName = (rawSub && rawSub.toLowerCase() !== mainName.toLowerCase()) ? rawSub : null;

        return (
          <div className="flex flex-col py-1.5 min-w-0 max-w-[155px] leading-snug" title={source}>
            <span className="truncate font-medium text-slate-900 text-xs" title={mainName}>
              {mainName}
            </span>
            {subName && (
              <span className="text-[11px] text-slate-500 mt-0.5 truncate" title={subName}>
                {subName}
              </span>
            )}
          </div>
        );
      },
      sortable: false,
      width: "160px"
    },
    {
      name: "Status",
      selector: (row) => row.status || "APPROVED",
      cell: (row) => renderStatusBadge(row.status),
      sortable: false,
      width: "125px"
    },
    {
      name: "Narration",
      selector: (row) => row.remarks || "-",
      cell: (row) => {
        const narration = row.remarks || "-";
        return (
          <span
            className="text-xs text-slate-600 line-clamp-2 leading-snug py-1"
            title={narration !== "-" ? narration : undefined}
          >
            {narration}
          </span>
        );
      },
      minWidth: "200px",
    },
    {
      name: "Actions",
      width: "95px",
      cell: (row) => {
        const isManual = row.referenceType === "MANUAL";
        const status = row.status || "APPROVED";
        const canApproveRow = canApproveVoucher && status === "PENDING";
        const canPayRow = canCreate && (status === "APPROVED" || status === "PARTIALLY_PAID");
        const canEditRow = canUpdate && isManual;
        const canDeleteRow = canDelete || import.meta.env.DEV;
        const hasSecondaryActions = canApproveRow || canPayRow || canEditRow || canDeleteRow;
        const isMenuOpen = openActionMenuId === row._id;

        return (
          <div className="relative flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            {/* Primary Action: View */}
            <button
              title="View Details"
              onClick={() => navigate(`/dashboard/vouchers/${row._id}`)}
              className="p-1.5 rounded-md text-slate-500 hover:text-teal-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Eye size={15} />
            </button>

            {/* Secondary Actions Overflow Menu */}
            {hasSecondaryActions && (
              <div className="relative">
                <button
                  type="button"
                  title="More actions"
                  onClick={() => setOpenActionMenuId(isMenuOpen ? null : row._id)}
                  className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <MoreHorizontal size={15} />
                </button>

                {isMenuOpen && (
                  <div className="absolute right-0 top-full mt-1 w-44 bg-white border border-slate-200 rounded-lg shadow-sm py-1 z-30">
                    {canApproveRow && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenActionMenuId(null);
                            handleOpenApprove(row);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs font-medium text-emerald-700 hover:bg-emerald-50 flex items-center gap-2 cursor-pointer"
                        >
                          <CheckCircle2 size={14} /> Review &amp; Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenActionMenuId(null);
                            handleOpenReject(row);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs font-medium text-amber-700 hover:bg-amber-50 flex items-center gap-2 cursor-pointer"
                        >
                          <XCircle size={14} /> Reject Voucher
                        </button>
                      </>
                    )}

                    {canPayRow && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenActionMenuId(null);
                          handleOpenPayment(row);
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs font-medium text-teal-700 hover:bg-teal-50 flex items-center gap-2 cursor-pointer"
                      >
                        <CreditCard size={14} /> Record Payment
                      </button>
                    )}

                    {canEditRow && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenActionMenuId(null);
                          handleOpenEdit(row);
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                      >
                        <Edit2 size={14} /> Edit Voucher
                      </button>
                    )}

                    {canDeleteRow && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenActionMenuId(null);
                          handleDeleteVoucher(row._id);
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer border-t border-slate-100 mt-0.5 pt-1.5"
                      >
                        <Trash2 size={14} /> Delete Voucher
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      }
    }
  ];

  // Columns for Ledgers List
  const ledgerColumns = [
    {
      name: "S.No",
      selector: (row, index) => index + 1,
      width: "80px",
    },
    {
      name: "Ledger Name",
      selector: (row) => row.name,
      sortable: true,
      wrap: true
    },
    {
      name: "Actions",
      width: "120px",
      cell: (row) => (
        <div className="flex gap-1.5 items-center">
          {canUpdateLedger && (
            <button
              title="Edit Ledger Name"
              onClick={() => handleOpenEditLedger(row)}
              className="p-1 rounded text-slate-500 hover:text-teal-700 hover:bg-teal-50 transition cursor-pointer"
            >
              <Edit2 size={15} />
            </button>
          )}
          {canDeleteLedger && (
            <button
              title="Delete Ledger"
              onClick={() => handleDeleteLedger(row._id)}
              className="p-1 rounded text-slate-500 hover:text-red-700 hover:bg-red-50 transition cursor-pointer"
            >
              <Trash2 size={15} />
            </button>
          )}
          {!canUpdateLedger && !canDeleteLedger && (
            <span className="text-xs text-slate-400 italic">—</span>
          )}
        </div>
      )
    }
  ];

  // Prepare select options: Custom expense ledgers only for voucher creation
  const ledgerSelectOptions = customLedgers.map(l => ({
    label: l.name,
    value: l._id
  }));

  const allLedgersSelectOptions = ledgers.map(l => {
    const tag = l.ledgerType === 'sponsor'
      ? ` [Sponsor${l.empId ? `: ${l.empId}` : ''}]`
      : l.ledgerType === 'employee' && l.empId
        ? ` [Emp: ${l.empId}]`
        : '';
    return {
      label: `${l.name}${tag}`,
      value: l._id
    };
  });

  return (
    <div className="w-full max-w-7xl mx-auto p-3 md:p-6 space-y-4">
      {/* Unified 3-column Summary Strip */}
      <div className="bg-white rounded-lg border border-slate-200 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="px-4 py-3.5 flex flex-col justify-between">
          <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
            {activeTab === "vouchers" ? "Total Vouchers" : "Total Custom Ledgers"}
          </span>
          <span className="text-xl font-semibold tracking-tight text-slate-900 tabular-nums mt-1">
            {activeTab === "vouchers" ? vouchers.length : customLedgers.length}
          </span>
        </div>

        <div className="px-4 py-3.5 flex flex-col justify-between">
          <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
            Pending Approval
          </span>
          <span className={`text-xl font-semibold tracking-tight tabular-nums mt-1 ${pendingVouchersCount > 0 ? 'text-amber-700' : 'text-slate-900'}`}>
            {pendingVouchersCount}
          </span>
        </div>

        <div className="px-4 py-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">Total Amount</span>
            <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/70 rounded px-1.5 py-0.5 tabular-nums">
              Paid: ₹{totalPaidSum.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold tracking-tight text-slate-900 tabular-nums">
              ₹{totalAmountSum.toLocaleString('en-IN')}
            </span>
            {totalDueSum > 0 && (
              <span className="text-xs font-medium text-amber-700 tabular-nums">
                Due: ₹{totalDueSum.toLocaleString('en-IN')}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Main Container */}
      <div className="bg-white rounded-lg border border-slate-200 overflow-visible">
        {/* Main Tabs System */}
        <div className="flex flex-wrap items-center justify-between border-b border-slate-200 px-5 pt-2.5 gap-3 bg-slate-50/60 rounded-t-lg">
          <div className="flex gap-1">
            <button
              className={`py-2.5 px-3.5 font-medium border-b-2 text-xs sm:text-sm transition-colors outline-none cursor-pointer ${activeTab === "vouchers"
                ? "border-teal-700 text-teal-800 font-semibold"
                : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              onClick={() => handleTabChange("vouchers")}
            >
              Vouchers List
            </button>
            <button
              className={`py-2.5 px-3.5 font-medium border-b-2 text-xs sm:text-sm transition-colors outline-none cursor-pointer ${activeTab === "ledgers"
                ? "border-teal-700 text-teal-800 font-semibold"
                : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              onClick={() => handleTabChange("ledgers")}
            >
              Manage Custom Ledgers
            </button>
            <button
              onClick={() => handleTabChange("report")}
              className={`py-2.5 px-3.5 font-medium border-b-2 text-xs sm:text-sm transition-colors outline-none cursor-pointer ${activeTab === "report"
                ? "border-teal-700 text-teal-800 font-semibold"
                : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
            >
              Custom Ledger Report
            </button>
          </div>

          <div className="pb-2">
            {activeTab === "vouchers" ? (
              canCreate && (
                <Button
                  variant="primary"
                  size="sm"
                  startIcon={Plus}
                  onClick={handleOpenCreate}
                >
                  Create Voucher
                </Button>
              )
            ) : activeTab === "ledgers" ? (
              canCreateLedger && (
                <Button
                  variant="secondary"
                  size="sm"
                  startIcon={Plus}
                  onClick={handleOpenCreateLedger}
                >
                  Create Custom Ledger
                </Button>
              )
            ) : null}
          </div>
        </div>

        {/* Voucher Status Underline Tabs (Only on Vouchers tab, hides 0-count tabs except All) */}
        {activeTab === "vouchers" && (
          <div className="flex items-center gap-4 px-5 border-b border-slate-200 bg-white overflow-x-auto">
            {[
              { label: "All", value: "all", count: vouchers.length },
              { label: "Pending", value: "PENDING", count: pendingVouchersCount },
              { label: "Approved", value: "APPROVED", count: vouchers.filter(v => v.status === 'APPROVED').length },
              { label: "Partially paid", value: "PARTIALLY_PAID", count: vouchers.filter(v => v.status === 'PARTIALLY_PAID').length },
              { label: "Fully paid", value: "PAID", count: vouchers.filter(v => v.status === 'PAID').length },
              { label: "Rejected", value: "REJECTED", count: vouchers.filter(v => v.status === 'REJECTED').length },
            ]
              .filter((tab) => tab.value === "all" || tab.count > 0)
              .map((tab) => (
                <button
                  key={tab.value}
                  onClick={() => setStatusFilter(tab.value)}
                  className={`py-2.5 border-b-2 text-xs transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                    statusFilter === tab.value
                      ? "border-teal-700 text-teal-800 font-semibold"
                      : "border-transparent text-slate-500 hover:text-slate-800 font-medium"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {tab.count}
                  </span>
                </button>
              ))}
          </div>
        )}

        {/* Filter and Search Bar (Unified 40px height inputs, consistent border & radius) */}
        {activeTab !== "report" && (
        <div className="p-4 border-b border-slate-200 bg-slate-50/40 flex flex-col gap-3">
          {activeTab === "vouchers" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-2 lg:col-span-4">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Search</label>
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search Voucher No, Ledger, Narration..."
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    className="w-full h-10 pl-8 pr-3 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
                  />
                </div>
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Start Date</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">End Date</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Source Type</label>
                <select
                  value={selectedReferenceType}
                  onChange={(e) => setSelectedReferenceType(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
                >
                  <option value="all">All Vouchers</option>
                  <option value="MANUAL">Manual Receipts</option>
                  <option value="SYSTEM">System Generated</option>
                </select>
              </div>
              <div className="lg:col-span-2 flex items-end gap-2">
                <div className="flex-1 min-w-0">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Sort By</label>
                  <select
                    value={voucherSortKey}
                    onChange={(e) => handleSortKeyChange(e.target.value)}
                    className="w-full h-10 px-3 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
                  >
                    <option value="date">Voucher Date</option>
                    <option value="voucherNo">INV Number</option>
                  </select>
                </div>
                {(startDate || endDate || selectedReferenceType !== "all" || statusFilter !== "all" || searchText.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate("");
                      setEndDate("");
                      setSelectedReferenceType("all");
                      setStatusFilter("all");
                      setSearchText("");
                    }}
                    title="Clear Filters"
                    className="h-10 w-10 shrink-0 flex items-center justify-center bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 rounded-lg transition-colors cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="w-full md:w-80 relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder="Search Custom Ledgers..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                className="w-full h-10 pl-8 pr-3 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-600"
              />
            </div>
          )}
        </div>
        )}

        {/* Data Table / Tab Body */}
        <div className="overflow-visible">
          {activeTab === "vouchers" ? (
            <DataTable
              columns={voucherColumns}
              data={filteredVouchers}
              pagination
              customStyles={voucherTableStyles}
              striped={false}
              highlightOnHover
              progressPending={loading}
              progressComponent={<Loader />}
              footerComponent={({ displayData }) => {
                const visibleSum = (displayData || []).reduce((acc, row) => {
                  const amt = row.totalAmount || row.entries?.filter(e => e.type === 'DEBIT').reduce((s, e) => s + e.amount, 0) || 0;
                  return acc + amt;
                }, 0);
                return (
                  <div className="flex items-center gap-2 py-0.5 text-xs">
                    <span className="font-bold text-slate-500 uppercase tracking-wider text-[11px]">TOTAL:</span>
                    <span className="font-extrabold text-teal-800 text-sm">
                      ₹ {visibleSum.toLocaleString('en-IN')}
                    </span>
                  </div>
                );
              }}
              noDataComponent={
                <div className="py-12 text-center text-slate-500 font-medium text-sm">
                  No financial vouchers found matching the criteria.
                </div>
              }
            />
          ) : activeTab === "ledgers" ? (
            <DataTable
              columns={ledgerColumns}
              data={filteredCustomLedgers}
              pagination
              customStyles={themes}
              highlightOnHover
              progressPending={loading}
              progressComponent={<Loader />}
              noDataComponent={
                <div className="py-12 text-center text-slate-500 font-medium text-sm">
                  No custom ledgers found. Click "Create Custom Ledger" to start.
                </div>
              }
            />
          ) : (
            <CustomLedgerReportTab
              vouchers={vouchers}
              customLedgers={customLedgers}
              loading={loading}
              themes={themes}
            />
          )}
        </div>
      </div>

      {/* ── CREATE / EDIT VOUCHER MODAL ── */}
      <Modalbox
        open={openModal}
        onClose={() => !submitting && setOpenModal(false)}
        title={editingVoucher ? `Edit Voucher [${editingVoucher.voucherNo}]` : "Create Financial Voucher"}
        subtitle="Custom expense voucher creation & approval submission"
        maxWidth="max-w-lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpenModal(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="voucher-form"
              variant="primary"
              loading={submitting}
            >
              {editingVoucher ? "Update Voucher" : "Submit for Approval"}
            </Button>
          </>
        }
      >
        <form id="voucher-form" onSubmit={handleSubmitVoucher} className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-700 tracking-wide block mb-1">
              Select Custom Ledger <span className="text-rose-500">*</span>
            </label>
            <SearchableSelect
              options={ledgerSelectOptions}
              placeholder="Select Custom Expense Ledger..."
              value={selectedLedgerId}
              onChange={(val) => setSelectedLedgerId(val)}
              disabled={Boolean(editingVoucher)}
              allowClear={false}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <DateInput
              label="Voucher Date"
              required
              value={voucherDate}
              onChange={(e) => setVoucherDate(e.target.value)}
            />
            <NumberInput
              label="Total Voucher Amount (₹)"
              currency
              required
              min="1"
              step="any"
              placeholder="Enter amount"
              value={voucherAmount}
              onChange={(e) => setVoucherAmount(e.target.value)}
            />
          </div>

          {/* Payment & Source Treasury Account Selection (Hidden for now as requested; disbursements are handled upon Approval or via the Record Payment action) */}

          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold text-slate-700 tracking-wide">Narration / Particulars</label>
            <textarea
              rows={2}
              placeholder="Enter transactional particulars or remarks..."
              value={voucherNarration}
              onChange={(e) => setVoucherNarration(e.target.value)}
              className="w-full rounded-lg border border-slate-300 hover:border-slate-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-100/80 p-3 text-sm text-slate-800 outline-none transition"
            />
          </div>
        </form>
      </Modalbox>

      {/* ── APPROVE & EDIT VOUCHER MODAL ── */}
      <Modalbox
        open={openApproveModal}
        onClose={() => !submittingApproval && setOpenApproveModal(false)}
        title={approvingVoucher ? `Review & Approve Voucher [${approvingVoucher.voucherNo}]` : "Approve Voucher"}
        subtitle="Verify amount, ledger account, and optionally authorize disbursement"
        maxWidth="max-w-lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpenApproveModal(false)}
              disabled={submittingApproval}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="approve-voucher-form"
              variant="primary"
              startIcon={Check}
              loading={submittingApproval}
            >
              Approve Voucher
            </Button>
          </>
        }
      >
        <form id="approve-voucher-form" onSubmit={handleConfirmApprove} className="space-y-4">
          <div className="p-3 bg-teal-50/70 border border-teal-200/80 rounded-lg flex items-center justify-between">
            <div>
              <span className="text-xs text-teal-800 font-bold block">Voucher Authorization</span>
              <span className="text-xs text-teal-700">Review requested values and adjust if needed before approving.</span>
            </div>
          </div>

          <SearchableSelect
            label="Ledger Account"
            required
            options={allLedgersSelectOptions}
            value={approvedLedgerId}
            onChange={(val) => setApprovedLedgerId(val)}
            allowClear={false}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <DateInput
              label="Approved Date"
              required
              value={approvedDate}
              onChange={(e) => setApprovedDate(e.target.value)}
            />
            <NumberInput
              label="Approved Total (₹)"
              currency
              required
              min="1"
              step="any"
              value={approvedAmount}
              onChange={(e) => setApprovedAmount(e.target.value)}
            />
          </div>

          {/* Optional immediate disbursement during approval */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
            <span className="text-xs font-bold text-slate-700 block">Initial Disbursement (Optional)</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <NumberInput
                label="Disburse Now (₹)"
                size="sm"
                currency
                min="0"
                max={approvedAmount || undefined}
                placeholder="0 for Unpaid"
                value={approveDisburseAmount}
                onChange={(e) => setApproveDisburseAmount(e.target.value)}
              />
              <Select
                label="Payment Mode"
                size="sm"
                options={[
                  { label: "Cash", value: "CASH" },
                  { label: "Bank Transfer", value: "BANK_TRANSFER" },
                  { label: "UPI", value: "UPI" },
                  { label: "Cheque", value: "CHEQUE" },
                ]}
                value={approvePaymentMode}
                onChange={(e) => {
                  const newMode = e?.target?.value !== undefined ? e.target.value : e;
                  setApprovePaymentMode(newMode);
                  if (newMode === "CASH") {
                    setApprovePaymentLedgerId(myCashLedger?._id || "");
                  } else {
                    const bankList = treasuryLedgers.bankLedgers || [];
                    setApprovePaymentLedgerId(bankList[0]?._id || "");
                  }
                }}
              />
              {approvePaymentMode !== "CASH" && (
                <Input
                  label="Reference No"
                  size="sm"
                  placeholder="Ref / Cheque #"
                  value={approveReferenceNo}
                  onChange={(e) => setApproveReferenceNo(e.target.value)}
                />
              )}
            </div>
            {parseFloat(approveDisburseAmount) > 0 && (
              <div className="pt-2">
                <Select
                  label={approvePaymentMode === "CASH" ? "Source: My Cash Account" : "Source Bank Account"}
                  size="sm"
                  required
                  disabled={approvePaymentMode === "CASH"}
                  options={getTreasuryOptions(approvePaymentMode)}
                  value={approvePaymentLedgerId}
                  onChange={(e) => {
                    const val = e?.target?.value !== undefined ? e.target.value : e;
                    setApprovePaymentLedgerId(val);
                  }}
                />
              </div>
            )}
            <ReceiverBankFields
              paymentMode={approvePaymentMode}
              value={approveReceiverBank}
              onChange={setApproveReceiverBank}
              size="sm"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold text-slate-700 tracking-wide">Approval Remarks</label>
            <textarea
              rows={2}
              placeholder="Approval comments or particulars..."
              value={approvedNarration}
              onChange={(e) => setApprovedNarration(e.target.value)}
              className="w-full rounded-lg border border-slate-300 hover:border-slate-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-100/80 p-3 text-sm text-slate-800 outline-none transition"
            />
          </div>
        </form>
      </Modalbox>

      {/* ── REJECT VOUCHER MODAL ── */}
      <Modalbox
        open={openRejectModal}
        onClose={() => !submittingReject && setOpenRejectModal(false)}
        title={rejectingVoucher ? `Reject Voucher [${rejectingVoucher.voucherNo}]` : "Reject Voucher"}
        subtitle="Please provide a reason for rejecting this financial voucher"
        maxWidth="max-w-md"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpenRejectModal(false)}
              disabled={submittingReject}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="reject-voucher-form"
              variant="danger"
              startIcon={XCircle}
              loading={submittingReject}
            >
              Confirm Rejection
            </Button>
          </>
        }
      >
        <form id="reject-voucher-form" onSubmit={handleConfirmReject} className="space-y-4">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-bold text-slate-700 tracking-wide">
              Rejection Reason <span className="text-rose-500">*</span>
            </label>
            <textarea
              rows={3}
              required
              placeholder="Enter reason for rejection (e.g., Incomplete documentation, incorrect amount)..."
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 hover:border-slate-400 focus:border-rose-600 focus:ring-2 focus:ring-rose-100 p-3 text-sm text-slate-800 outline-none transition"
            />
          </div>
        </form>
      </Modalbox>

      {/* ── RECORD PAYMENT / DISBURSEMENT MODAL ── */}
      <Modalbox
        open={openPaymentModal}
        onClose={() => !submittingPayment && setOpenPaymentModal(false)}
        title={payingVoucher ? `Record Payment [${payingVoucher.voucherNo}]` : "Record Voucher Payment"}
        subtitle="Disburse partial or full funds against this approved voucher"
        size="xl"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpenPaymentModal(false)}
              disabled={submittingPayment}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="payment-voucher-form"
              variant="primary"
              startIcon={CreditCard}
              loading={submittingPayment}
            >
              Record Payment
            </Button>
          </>
        }
      >
        <form id="payment-voucher-form" onSubmit={handleConfirmPayment} className="space-y-4">
          {payingVoucher && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Total Approved:</span>
                <span className="font-bold text-slate-800">
                  ₹ {(payingVoucher.totalAmount || payingVoucher.entries?.[0]?.amount || 0).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Already Paid:</span>
                <span className="font-bold text-emerald-700">
                  ₹ {(Number(payingVoucher.paidAmount) || 0).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1">
                <span className="font-bold text-slate-700">Remaining Balance:</span>
                <span className="font-bold text-amber-700">
                  ₹ {(payingVoucher.remainingAmount !== undefined
                    ? Number(payingVoucher.remainingAmount)
                    : Math.max((payingVoucher.totalAmount || 0) - (payingVoucher.paidAmount || 0), 0)
                  ).toLocaleString()}
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <NumberInput
              label="Disbursement Amount (₹)"
              currency
              required
              min="1"
              step="any"
              value={paymentAmount}
              onChange={(e) => setPaymentAmount(e.target.value)}
            />
            <DateInput
              label="Payment Date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Payment Mode"
              required
              options={[
                { label: "Cash", value: "CASH" },
                { label: "Bank Transfer", value: "BANK_TRANSFER" },
                { label: "UPI", value: "UPI" },
                { label: "Cheque", value: "CHEQUE" },
              ]}
              value={paymentMode}
              onChange={(e) => {
                const newMode = e?.target?.value !== undefined ? e.target.value : e;
                setPaymentMode(newMode);
                if (newMode === "CASH") {
                  setPaymentLedgerId(myCashLedger?._id || "");
                } else {
                  const bankList = treasuryLedgers.bankLedgers || [];
                  setPaymentLedgerId(bankList[0]?._id || "");
                }
              }}
            />
            <Select
              label={paymentMode === "CASH" ? "Source: My Cash Account" : "Source Bank Account"}
              required
              disabled={paymentMode === "CASH"}
              options={getTreasuryOptions(paymentMode)}
              value={paymentLedgerId}
              onChange={(e) => {
                const val = e?.target?.value !== undefined ? e.target.value : e;
                setPaymentLedgerId(val);
              }}
            />
          </div>

          {paymentMode !== "CASH" && (
            <Input
              label="Reference / Transaction No"
              placeholder="e.g. UTR / Cheque #"
              value={paymentReferenceNo}
              onChange={(e) => setPaymentReferenceNo(e.target.value)}
            />
          )}

          <ReceiverBankFields
            paymentMode={paymentMode}
            value={paymentReceiverBank}
            onChange={setPaymentReceiverBank}
            size="sm"
          />

          <Input
            label="Payment Remarks / Notes"
            placeholder="e.g. 2nd Installment disbursement"
            value={paymentRemarks}
            onChange={(e) => setPaymentRemarks(e.target.value)}
          />
        </form>
      </Modalbox>

      {/* ── CREATE / EDIT CUSTOM LEDGER MODAL ── */}
      <Modalbox
        open={openLedgerModal}
        onClose={() => !submittingLedger && setOpenLedgerModal(false)}
        title={editingLedger ? "Edit Custom Ledger" : "Create Custom Ledger"}
        subtitle="Manage standalone custom expense ledger accounts"
        maxWidth="max-w-md"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpenLedgerModal(false)}
              disabled={submittingLedger}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="ledger-modal-form"
              variant="primary"
              loading={submittingLedger}
            >
              {editingLedger ? "Save Changes" : "Create"}
            </Button>
          </>
        }
      >
        <form id="ledger-modal-form" onSubmit={handleSubmitLedger} className="space-y-4">
          <Input
            label="Ledger Name"
            placeholder="Enter custom ledger name (e.g. Tea, Newspaper, Generator Fuel)"
            required
            value={ledgerNameInput}
            onChange={(e) => setLedgerNameInput(e.target.value)}
          />
        </form>
      </Modalbox>
    </div>
  );
};

export default VoucherList;
