import React, { useState, useEffect, useMemo } from 'react';
import api from '../../../api/axios';
import { toast } from '../../../utils/toast';
import { confirmDialog } from '../../../utils/confirmDialog';
import { useNavigate, useLocation } from 'react-router-dom';
import DataTable from '@/components/common/DataTable';
import PageLoader from '../../../components/common/PageLoader';
import Modalbox from '../../../components/custommodal/Modalbox';
import Button from '@/components/ui/Button';
import { Plus, FileSpreadsheet } from 'lucide-react';
import { exportJsonToExcel } from '../../../utils/excelHelper';
import usePermission from '../../../utils/CheckPermission';

import { getBookingColumns } from './components/BookingColumns';
import { getDueColumns } from './components/DueAndHoldColumns';
import DeleteBookingModal from './components/DeleteBookingModal';
import SponsorLedgerModal from './components/SponsorLedgerModal';
import RevisionsAuditModal from './components/RevisionsAuditModal';
import GenerateAgreementModal from './components/GenerateAgreementModal';
import ReportFilterBar from './components/ReportFilterBar';

const PlotReports = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const isReportsPage = location.pathname.includes('/reports');

  const canCreate = usePermission('plot_booking', 2);
  const canUpdate = usePermission('plot_booking', 3);
  const canDelete = usePermission('plot_booking', 4);

  const [activeTab, setActiveTab] = useState(isReportsPage ? 'dues' : 'bookings');
  const [duePage, setDuePage] = useState(1);
  const [dueRowsPerPage, setDueRowsPerPage] = useState(10);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportScope, setExportScope] = useState('filtered');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (isReportsPage) {
      setActiveTab('dues');
    } else {
      setActiveTab('bookings');
    }
  }, [location.pathname]);

  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);

  // Search & Filter States
  const [searchTerm, setSearchTerm] = useState('');
  const [schemeFilter, setSchemeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [balanceFilter, setBalanceFilter] = useState('');

  const fetchReport = async (type) => {
    setLoading(true);
    setData([]);
    try {
      const res = await api.get(`/plots/reports/${type}`);
      setData(res.data.data || []);
    } catch {
      toast.error('Failed to load report data');
      setData([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSearchTerm('');
    setSchemeFilter('');
    setStatusFilter('');
    setBalanceFilter('');
    fetchReport(activeTab);
  }, [activeTab]);

  const getHoldHoursLeft = (expiryDate) => {
    const diff = new Date(expiryDate) - new Date();
    if (diff <= 0) return 'Expired';
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${mins}m`;
  };

  // Navigation to full-page edit booking contract
  const handleEditClick = (booking) => {
    if (booking?._id) {
      navigate(`/dashboard/plots/booking/edit/${booking._id}`);
    }
  };

  const [deletingId, setDeletingId] = useState(null);

  // Sponsor Ledger Modal state
  const [selectedSponsorLedger, setSelectedSponsorLedger] = useState(null);
  const [sponsorLedgerData, setSponsorLedgerData] = useState([]);
  const [sponsorLedgerLoading, setSponsorLedgerLoading] = useState(false);

  // Booking Revisions Modal state
  const [selectedRevisionsBooking, setSelectedRevisionsBooking] = useState(null);
  const [revisionsData, setRevisionsData] = useState([]);
  const [revisionsLoading, setRevisionsLoading] = useState(false);
  const [editingNarrationId, setEditingNarrationId] = useState(null);
  const [editingNarrationText, setEditingNarrationText] = useState('');
  const [savingNarration, setSavingNarration] = useState(false);

  const openRevisionsModal = async (booking) => {
    if (!booking || !booking._id) return;
    setSelectedRevisionsBooking(booking);
    setRevisionsLoading(true);
    setEditingNarrationId(null);
    try {
      const res = await api.get(`/plots/bookings/${booking._id}/revisions`);
      setRevisionsData(res.data.data || []);
    } catch {
      toast.error('Failed to load contract revisions');
      setRevisionsData([]);
    } finally {
      setRevisionsLoading(false);
    }
  };

  const handleSaveNarration = async (revId) => {
    if (!revId) return;
    setSavingNarration(true);
    try {
      const res = await api.put(`/plots/bookings/revisions/${revId}/narration`, {
        adminNarration: editingNarrationText,
      });
      toast.success('Narration updated successfully');
      setRevisionsData((prev) =>
        prev.map((r) =>
          r._id === revId
            ? { ...r, adminNarration: res.data.data?.adminNarration || editingNarrationText, reason: res.data.data?.reason || editingNarrationText }
            : r
        )
      );
      setEditingNarrationId(null);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to update narration');
    } finally {
      setSavingNarration(false);
    }
  };

  // Delete Booking Modal State
  const [bookingToDelete, setBookingToDelete] = useState(null);
  const [agreementModalBooking, setAgreementModalBooking] = useState(null);

  const openDeleteBookingModal = (booking) => {
    setBookingToDelete(booking);
  };

  const handleConfirmDeleteBooking = async () => {
    if (!bookingToDelete) return;
    const bookingId = bookingToDelete._id;
    const paidAmt = (bookingToDelete.plotValue || 0) - (bookingToDelete.discount || 0) - (bookingToDelete.remainingAmount || 0);

    if (paidAmt > 0) {
      toast.error(
        `Cannot delete Booking #${bookingToDelete.bookingNumber || ''} because ₹${paidAmt.toLocaleString(
          'en-IN'
        )} has already been collected. Please reverse or delete all collections from the Collections tab first.`
      );
      setBookingToDelete(null);
      return;
    }

    setDeletingId(bookingId);
    try {
      await api.delete(`/plots/bookings/${bookingId}`);
      toast.success('Booking deleted successfully and plot restored to Available');
      setBookingToDelete(null);
      fetchReport(activeTab);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to delete booking');
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteBooking = async (id) => {
    const proceed = await confirmDialog({
      title: 'Delete Hold Reservation?',
      text: 'Are you sure you want to delete this hold reservation? The plot will be released back to Available.',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      isDanger: true,
    });
    if (!proceed) return;

    setDeletingId(id);
    try {
      await api.delete(`/plots/bookings/${id}`);
      toast.success('Hold deleted successfully');
      fetchReport(activeTab);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to delete hold');
    } finally {
      setDeletingId(null);
    }
  };

  const filteredBookings = useMemo(() => {
    if (!Array.isArray(data) || activeTab !== 'bookings') return [];
    return data.filter((b) => {
      const matchesSearch =
        b.bookingNumber?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (b.customerId?.name || b.customerName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (b.customerId?.mobile || b.customerMobile || '').includes(searchTerm);

      const matchesScheme = !schemeFilter || b.scheme === schemeFilter;
      const matchesStatus = !statusFilter || b.status === statusFilter;

      return matchesSearch && matchesScheme && matchesStatus;
    });
  }, [data, activeTab, searchTerm, schemeFilter, statusFilter]);

  const bookingTotals = useMemo(() => {
    return filteredBookings.reduce(
      (acc, row) => {
        const plotValue = Number(row.plotValue || 0);
        const discount = Number(row.discount || 0);
        const netVal = Math.max(0, plotValue - discount);
        const paid = Math.max(0, netVal - Number(row.remainingAmount || 0));
        const outstanding = Number(row.remainingAmount || 0);
        acc.netValue += netVal;
        acc.paid += paid;
        acc.outstanding += outstanding;
        return acc;
      },
      { netValue: 0, paid: 0, outstanding: 0 }
    );
  }, [filteredBookings]);

  const filteredDues = useMemo(() => {
    if (!Array.isArray(data) || activeTab !== 'dues') return [];
    return data.filter((b) => {
      const matchesSearch =
        b.bookingNumber?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (b.customerId?.name || b.customerName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (b.customerId?.mobile || b.customerMobile || '').includes(searchTerm);

      const matchesScheme = !schemeFilter || b.scheme === schemeFilter;
      const matchesDueStatus = !statusFilter || b.dueStatus === statusFilter;

      return matchesSearch && matchesScheme && matchesDueStatus;
    });
  }, [data, activeTab, searchTerm, schemeFilter, statusFilter]);

  const dueTotals = useMemo(() => {
    return filteredDues.reduce(
      (acc, row) => {
        acc.netPayable += Number(row.netPlotValue || (row.plotValue || 0) - (row.discount || 0));
        acc.paid += Number(row.totalPaid || 0);
        acc.due += Number(row.totalDue || row.remainingAmount || 0);
        return acc;
      },
      { netPayable: 0, paid: 0, due: 0 }
    );
  }, [filteredDues]);

  const allBookingsData = useMemo(() => (Array.isArray(data) && activeTab === 'bookings' ? data : []), [data, activeTab]);

  const visibleBookings = useMemo(() => {
    const startIdx = (duePage - 1) * dueRowsPerPage;
    return filteredBookings.slice(startIdx, startIdx + dueRowsPerPage);
  }, [filteredBookings, duePage, dueRowsPerPage]);

  const allDuesData = useMemo(() => (Array.isArray(data) && activeTab === 'dues' ? data : []), [data, activeTab]);

  const visibleDues = useMemo(() => {
    const startIdx = (duePage - 1) * dueRowsPerPage;
    return filteredDues.slice(startIdx, startIdx + dueRowsPerPage);
  }, [filteredDues, duePage, dueRowsPerPage]);

  useEffect(() => {
    setDuePage(1);
  }, [activeTab, searchTerm, schemeFilter, statusFilter]);

  const handleExportBookingsExcel = async (scopeToExport = exportScope) => {
    const targetRecords =
      scopeToExport === 'visible'
        ? visibleBookings
        : scopeToExport === 'all'
          ? allBookingsData
          : filteredBookings;

    if (!targetRecords.length) {
      toast.info('No booking records to export.');
      return;
    }

    setExporting(true);
    try {
      let sumPlotValue = 0;
      let sumDiscount = 0;
      let sumNetPayable = 0;
      let sumPaid = 0;
      let sumOutstanding = 0;

      const rows = targetRecords.map((row) => {
        const d = new Date(row.bookingDate || row.createdAt);
        const plotValue = Number(row.plotValue || 0);
        const discount = Number(row.discount || 0);
        const netPayable = Math.max(0, plotValue - discount);
        const outstanding = Number(row.remainingAmount || 0);
        const paidAmt = Math.max(0, netPayable - outstanding);
        const area = row.plotId?.plotSize || row.plotId?.area || row.plotId?.areaSqFt || 0;

        sumPlotValue += plotValue;
        sumDiscount += discount;
        sumNetPayable += netPayable;
        sumPaid += paidAmt;
        sumOutstanding += outstanding;

        return {
          'Booking Date': Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN'),
          'Booking No': row.bookingNumber || '',
          'Plot No': row.plotId?.plotNumber || 'N/A',
          'Area (Sq Ft)': area > 0 ? Number(area) : '',
          'Customer Name': row.customerId?.name || row.customerName || 'N/A',
          'Customer ID': row.customerId?.customerId || row.customerId?.customerCode || row.customerCode || '',
          'Mobile': row.customerId?.mobile || row.customerMobile || '',
          'Scheme': row.scheme === 'FULL_PAYMENT' ? 'One Time' : 'EMI Scheme',
          'Plot Value': plotValue,
          'Discount': discount,
          'Net Payable': netPayable,
          'Paid Amount': paidAmt,
          'Outstanding': outstanding,
          'Status': row.status || '',
        };
      });

      rows.push({
        'Booking Date': 'TOTAL',
        'Booking No': `${targetRecords.length} Bookings`,
        'Plot No': '',
        'Area (Sq Ft)': '',
        'Customer Name': '',
        'Customer ID': '',
        'Mobile': '',
        'Scheme': '',
        'Plot Value': sumPlotValue,
        'Discount': sumDiscount,
        'Net Payable': sumNetPayable,
        'Paid Amount': sumPaid,
        'Outstanding': sumOutstanding,
        'Status': '',
      });

      const dateTag = new Date().toISOString().slice(0, 10);
      await exportJsonToExcel(rows, 'Plot Bookings', `plot_bookings_${scopeToExport}_${dateTag}.xlsx`);
      setExportModalOpen(false);
      toast.success(`Exported ${targetRecords.length} booking records to Excel`);
    } catch (err) {
      toast.error(err?.message || 'Failed to export bookings');
    } finally {
      setExporting(false);
    }
  };

  const handleExportDuesExcel = async (scopeToExport = exportScope) => {
    const targetRecords =
      scopeToExport === 'visible'
        ? visibleDues
        : scopeToExport === 'all'
          ? allDuesData
          : filteredDues;

    if (!targetRecords.length) {
      toast.info('No due records to export.');
      return;
    }

    setExporting(true);
    try {
      let sumNet = 0;
      let sumPaid = 0;
      let sumDue = 0;

      const rows = targetRecords.map((row) => {
        const d = new Date(row.bookingDate || row.createdAt);
        const netPayable = Number(row.netPlotValue || (row.plotValue || 0) - (row.discount || 0));
        const paidAmt = Number(row.totalPaid || 0);
        const dueAmt = Number(row.totalDue || row.remainingAmount || 0);
        sumNet += netPayable;
        sumPaid += paidAmt;
        sumDue += dueAmt;

        const totalEmis =
          row.totalEmisCount !== undefined
            ? row.totalEmisCount
            : row.totalInstallmentsCount > 0
              ? row.hasDownpayment
                ? row.totalInstallmentsCount - 1
                : row.totalInstallmentsCount
              : row.tenureMonths || 0;
        const paidEmis =
          row.paidEmisCount !== undefined ? row.paidEmisCount : row.paidInstallmentsCount || 0;

        return {
          'Booking Date': Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN'),
          'Booking No': row.bookingNumber || '',
          'Plot No': row.plotId?.plotNumber || 'N/A',
          'Customer Name': row.customerId?.name || row.customerName || 'N/A',
          'Customer ID': row.customerId?.customerId || row.customerId?.customerCode || row.customerCode || '',
          'Mobile': row.customerId?.mobile || row.customerMobile || '',
          'Scheme': row.scheme === 'FULL_PAYMENT' ? 'One Time' : 'EMI Scheme',
          'Plot Value': Number(row.plotValue || 0),
          'Discount': Number(row.discount || 0),
          'Net Payable': netPayable,
          'Paid Amount': paidAmt,
          'Due Amount': dueAmt,
          'EMIs Paid':
            row.scheme === 'FULL_PAYMENT'
              ? row.dueStatus === 'COMPLETED'
                ? '1 / 1'
                : '0 / 1'
              : totalEmis > 0
                ? `${paidEmis} / ${totalEmis}`
                : '-',
          'Down Payment': row.hasDownpayment ? (row.downpaymentPaid ? 'Paid' : 'Due') : 'N/A',
          'Due Status': row.dueStatus || '',
        };
      });

      rows.push({
        'Booking Date': 'TOTAL',
        'Booking No': `${targetRecords.length} Records`,
        'Plot No': '',
        'Customer Name': '',
        'Customer ID': '',
        'Mobile': '',
        'Scheme': '',
        'Plot Value': '',
        'Discount': '',
        'Net Payable': sumNet,
        'Paid Amount': sumPaid,
        'Due Amount': sumDue,
        'EMIs Paid': '',
        'Down Payment': '',
        'Due Status': '',
      });

      const dateTag = new Date().toISOString().slice(0, 10);
      await exportJsonToExcel(rows, 'Due Report', `plot_due_report_${scopeToExport}_${dateTag}.xlsx`);
      setExportModalOpen(false);
      toast.success(`Exported ${targetRecords.length} due records to Excel`);
    } catch (err) {
      toast.error(err?.message || 'Failed to export due report');
    } finally {
      setExporting(false);
    }
  };

  const customStyles = useMemo(
    () => ({
      table: {
        style: {
          backgroundColor: '#ffffff',
        },
      },
      headCells: {
        style: {
          backgroundColor: '#115e59', // Good Nature Deep Teal 800
          fontWeight: '700',
          fontSize: '11px',
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          color: '#ffffff',
          paddingLeft: '12px',
          paddingRight: '12px',
          minHeight: '44px',
        },
      },
      headRow: {
        style: {
          borderBottom: '2px solid #0d9488',
        },
      },
      rows: {
        style: {
          minHeight: '58px',
          borderBottom: '1px solid #f1f5f9',
          transition: 'background-color 0.15s ease',
          '&:hover': {
            backgroundColor: '#f8fafc',
          },
        },
      },
      cells: {
        style: {
          paddingLeft: '12px',
          paddingRight: '12px',
          paddingTop: '6px',
          paddingBottom: '6px',
        },
      },
    }),
    []
  );

  const bookingColumns = useMemo(
    () =>
      getBookingColumns({
        navigate,
        handleEditClick,
        openRevisionsModal,
        openDeleteBookingModal,
        onOpenGenerateAgreementModal: (b) => setAgreementModalBooking(b),
        deletingId,
        canUpdate,
        canDelete,
      }),
    [navigate, deletingId, canUpdate, canDelete]
  );

  const dueColumns = useMemo(() => getDueColumns({ navigate }), [navigate]);

  return (
    <div className="p-6 bg-slate-50 min-h-screen space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">
            {isReportsPage ? 'Plot Due Report' : 'Plot Bookings & Management'}
          </h1>
          <p className="text-slate-500 text-xs mt-0.5">
            {isReportsPage
              ? 'Comprehensive due reports and payment schedules.'
              : 'Browse, verify, and export booking schedules, collections, and liability records.'}
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          {(activeTab === 'bookings' || activeTab === 'dues') && (
            <Button
              variant="secondary"
              size="md"
              startIcon={FileSpreadsheet}
              loading={exporting}
              disabled={
                loading ||
                exporting ||
                (activeTab === 'bookings' ? allBookingsData.length === 0 : allDuesData.length === 0)
              }
              onClick={() => setExportModalOpen(true)}
            >
              {exporting ? 'Exporting...' : 'Export Excel'}
            </Button>
          )}
          {canCreate && (
            <Button
              variant="primary"
              size="md"
              startIcon={Plus}
              onClick={() => navigate('/dashboard/plots/booking/new')}
            >
              New Booking
            </Button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      {!loading && (
        <ReportFilterBar
          activeTab={activeTab}
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          schemeFilter={schemeFilter}
          setSchemeFilter={setSchemeFilter}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          balanceFilter={balanceFilter}
          setBalanceFilter={setBalanceFilter}
        />
      )}

      {/* Summary Cards (Due Report Grand Totals) */}
      {!loading && activeTab === 'dues' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Net Payable</p>
            <p className="text-xl font-bold font-mono text-slate-900 mt-1">
              ₹{dueTotals.netPayable.toLocaleString('en-IN')}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Across {filteredDues.length} {filteredDues.length === 1 ? 'record' : 'records'}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Paid Amount</p>
            <p className="text-xl font-bold font-mono text-emerald-700 mt-1">
              ₹{dueTotals.paid.toLocaleString('en-IN')}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Realized collections</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Due Amount</p>
            <p className="text-xl font-bold font-mono text-rose-700 mt-1">
              ₹{dueTotals.due.toLocaleString('en-IN')}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Pending balance</p>
          </div>
        </div>
      )}

      {/* Table Content */}
      <div className="bg-white rounded-2xl shadow-2xs border border-slate-200 overflow-hidden">
        {activeTab === 'bookings' && (
          <DataTable
            columns={bookingColumns}
            data={filteredBookings}
            progressPending={loading}
            progressComponent={
              <PageLoader
                fullScreen={false}
                minHeight="min-h-[220px]"
                title="Loading Plot Bookings..."
                subtitle="Fetching real-time customer and plot contracts"
              />
            }
            customStyles={customStyles}
            pagination
            onChangePage={(page) => setDuePage(page)}
            onChangeRowsPerPage={(perPage) => {
              setDueRowsPerPage(perPage);
              setDuePage(1);
            }}
            responsive
            highlightOnHover
            footerRow={() => (
              <tr>
                <td colSpan={3} className="px-3 py-2.5 text-xs font-bold text-slate-700 uppercase tracking-wide">
                  Total ({filteredBookings.length} {filteredBookings.length === 1 ? 'Booking' : 'Bookings'})
                </td>
                <td className="px-3 py-2.5 font-mono text-[13px] font-bold text-slate-800 whitespace-nowrap">
                  ₹{bookingTotals.netValue.toLocaleString('en-IN')}
                </td>
                <td className="px-3 py-2.5 font-mono text-[13px] font-bold text-emerald-700 whitespace-nowrap">
                  ₹{bookingTotals.paid.toLocaleString('en-IN')}
                </td>
                <td className="px-3 py-2.5 font-mono text-[13px] font-bold text-rose-700 whitespace-nowrap">
                  ₹{bookingTotals.outstanding.toLocaleString('en-IN')}
                </td>
                <td colSpan={2} />
              </tr>
            )}
            noDataComponent={
              <div className="p-8 text-center text-slate-400 italic text-xs font-medium">
                {data.length === 0 ? 'No bookings recorded yet.' : 'No bookings match the selected filters.'}
              </div>
            }
          />
        )}

        {activeTab === 'dues' && (
          <DataTable
            columns={dueColumns}
            data={filteredDues}
            progressPending={loading}
            progressComponent={
              <PageLoader
                fullScreen={false}
                minHeight="min-h-[220px]"
                title="Loading Due Reports..."
                subtitle="Calculating outstanding installments and due schedules"
              />
            }
            customStyles={customStyles}
            pagination
            onChangePage={(page) => setDuePage(page)}
            onChangeRowsPerPage={(perPage) => {
              setDueRowsPerPage(perPage);
              setDuePage(1);
            }}
            responsive
            highlightOnHover
            footerRow={({ displayData = [] }) => {
              const pageTotals = displayData.reduce(
                (acc, row) => {
                  acc.netPayable += Number(row.netPlotValue || (row.plotValue || 0) - (row.discount || 0));
                  acc.paid += Number(row.totalPaid || 0);
                  acc.due += Number(row.totalDue || row.remainingAmount || 0);
                  return acc;
                },
                { netPayable: 0, paid: 0, due: 0 }
              );
              return (
                <tr>
                  <td colSpan={4} className="px-3 py-2.5 text-xs font-bold text-slate-700 uppercase tracking-wide">
                    Page Total ({displayData.length} {displayData.length === 1 ? 'Record' : 'Records'})
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[13px] font-bold text-slate-800 whitespace-nowrap">
                    ₹{pageTotals.netPayable.toLocaleString('en-IN')}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[13px] font-bold text-emerald-700 whitespace-nowrap">
                    ₹{pageTotals.paid.toLocaleString('en-IN')}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[13px] font-bold text-rose-700 whitespace-nowrap">
                    ₹{pageTotals.due.toLocaleString('en-IN')}
                  </td>
                  <td colSpan={3} />
                </tr>
              );
            }}
            noDataComponent={
              <div className="p-8 text-center text-slate-500 italic text-xs font-medium">
                No due records match the selected filters.
              </div>
            }
          />
        )}
      </div>

      {/* Modals */}
      <SponsorLedgerModal
        sponsor={selectedSponsorLedger}
        onClose={() => setSelectedSponsorLedger(null)}
        loading={sponsorLedgerLoading}
        ledgerData={sponsorLedgerData}
      />

      <DeleteBookingModal
        bookingToDelete={bookingToDelete}
        onClose={() => setBookingToDelete(null)}
        onConfirm={handleConfirmDeleteBooking}
        deletingId={deletingId}
      />

      <Modalbox
        open={exportModalOpen}
        onClose={() => !exporting && setExportModalOpen(false)}
        title={activeTab === 'bookings' ? 'Export Plot Bookings to Excel' : 'Export Due Report to Excel'}
        maxWidth="max-w-md"
      >
        <div className="space-y-3 text-xs text-slate-600">
          <p>Select which records you want to include in the Excel export:</p>
          <div className="space-y-2">
            {(activeTab === 'bookings'
              ? [
                  {
                    id: 'visible',
                    title: 'Current Page (Visible Data)',
                    desc: `Page ${duePage} · ${visibleBookings.length} ${visibleBookings.length === 1 ? 'record' : 'records'}`,
                    count: visibleBookings.length,
                  },
                  {
                    id: 'filtered',
                    title: 'Filtered Data',
                    desc: `Matching current search & filters · ${filteredBookings.length} ${filteredBookings.length === 1 ? 'record' : 'records'}`,
                    count: filteredBookings.length,
                  },
                  {
                    id: 'all',
                    title: 'All Records (Total)',
                    desc: `Complete bookings list ignoring filters · ${allBookingsData.length} ${allBookingsData.length === 1 ? 'record' : 'records'}`,
                    count: allBookingsData.length,
                  },
                ]
              : [
                  {
                    id: 'visible',
                    title: 'Current Page (Visible Data)',
                    desc: `Page ${duePage} · ${visibleDues.length} ${visibleDues.length === 1 ? 'record' : 'records'}`,
                    count: visibleDues.length,
                  },
                  {
                    id: 'filtered',
                    title: 'Filtered Data',
                    desc: `Matching current search & filters · ${filteredDues.length} ${filteredDues.length === 1 ? 'record' : 'records'}`,
                    count: filteredDues.length,
                  },
                  {
                    id: 'all',
                    title: 'All Records (Total)',
                    desc: `Complete due report ignoring filters · ${allDuesData.length} ${allDuesData.length === 1 ? 'record' : 'records'}`,
                    count: allDuesData.length,
                  },
                ]
            ).map((opt) => {
              const selected = exportScope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={opt.count === 0 || exporting}
                  onClick={() => setExportScope(opt.id)}
                  className={`w-full text-left p-3 rounded-xl border transition flex items-center justify-between cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    selected
                      ? 'bg-emerald-50 border-emerald-400 ring-1 ring-emerald-300'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div>
                    <p className="font-bold text-slate-800">{opt.title}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</p>
                  </div>
                  <span className="px-2 py-0.5 rounded-md font-mono font-bold text-[11px] bg-slate-100 text-slate-700">
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
            <Button variant="secondary" size="sm" disabled={exporting} onClick={() => setExportModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              startIcon={FileSpreadsheet}
              loading={exporting}
              disabled={exporting}
              onClick={() =>
                activeTab === 'bookings'
                  ? handleExportBookingsExcel(exportScope)
                  : handleExportDuesExcel(exportScope)
              }
            >
              {exporting ? 'Exporting...' : 'Export Excel'}
            </Button>
          </div>
        </div>
      </Modalbox>

      <RevisionsAuditModal
        booking={selectedRevisionsBooking}
        onClose={() => setSelectedRevisionsBooking(null)}
        loading={revisionsLoading}
        revisionsData={revisionsData}
        editingNarrationId={editingNarrationId}
        setEditingNarrationId={setEditingNarrationId}
        editingNarrationText={editingNarrationText}
        setEditingNarrationText={setEditingNarrationText}
        handleSaveNarration={handleSaveNarration}
        savingNarration={savingNarration}
      />

      {/* Generate Agreement Execution Date Modal */}
      <GenerateAgreementModal
        open={Boolean(agreementModalBooking)}
        onClose={() => setAgreementModalBooking(null)}
        booking={agreementModalBooking}
        bookingType="PLOT"
        onSuccess={(updatedBooking) => {
          setData((prev) =>
            Array.isArray(prev)
              ? prev.map((b) => (b._id === updatedBooking._id ? { ...b, ...updatedBooking } : b))
              : prev
          );
        }}
      />
    </div>
  );
};

export default PlotReports;
