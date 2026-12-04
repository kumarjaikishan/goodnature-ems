import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../../utils/apiClient';
import { useApi } from '../../../utils/useApi';
import Modalbox from '../../../components/custommodal/Modalbox';
import DataTable from '@/components/common/DataTable';
import { Button } from '../../../components/ui/Button';
import { Plus, Eye, Edit2, Trash2, Search, User, Download, FileSpreadsheet, Loader2, X } from 'lucide-react';
import { toast } from '../../../utils/toast';
import { confirmDialog } from '../../../utils/confirmDialog';
import { useCustomStyles } from '../../admin/attandence/attandencehelper';
import PageLoader from '../../../components/common/PageLoader';
import { cloudinaryUrl } from '../../../utils/imageurlsetter';
import { exportJsonToExcel } from '../../../utils/excelHelper';
import usePermission from '../../../utils/CheckPermission';

const PlotCustomers = () => {
  const navigate = useNavigate();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [showViewModal, setShowViewModal] = useState(false);
  const [viewingUser, setViewingUser] = useState(null);
  const [customerPage, setCustomerPage] = useState(1);
  const [customerRowsPerPage, setCustomerRowsPerPage] = useState(10);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportScope, setExportScope] = useState('filtered');
  const [exporting, setExporting] = useState(false);

  const canCreate = usePermission('plot_customer', 2);
  const canUpdate = usePermission('plot_customer', 3);
  const canDelete = usePermission('plot_customer', 4);

  const customStyles = useCustomStyles();
  const { request } = useApi();

  // Debounce search input (600ms) to avoid firing API requests on every keystroke
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 600);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchPlotCustomers = async (query = debouncedSearch) => {
    setLoading(true);
    try {
      const res = await apiClient({
        url: 'plots/customers',
        params: { search: query, limit: 10000 },
      });
      setCustomers(res.data || res.customers || res || []);
    } catch (err) {
      console.error('Failed to load customers:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setCustomerPage(1);
    fetchPlotCustomers(debouncedSearch);
  }, [debouncedSearch]);

  const visibleCustomers = useMemo(() => {
    const startIdx = (customerPage - 1) * customerRowsPerPage;
    return customers.slice(startIdx, startIdx + customerRowsPerPage);
  }, [customers, customerPage, customerRowsPerPage]);

  const handleExportCustomersExcel = async (scopeToExport = exportScope) => {
    setExporting(true);
    try {
      let targetRecords = [];
      if (scopeToExport === 'visible') {
        targetRecords = visibleCustomers;
      } else if (scopeToExport === 'all' && debouncedSearch) {
        const res = await apiClient({
          url: 'plots/customers',
          params: { limit: 10000 },
        });
        targetRecords = res.data || res.customers || res || [];
      } else {
        targetRecords = customers;
      }

      if (!targetRecords.length) {
        toast.info('No customer records to export.');
        return;
      }

      const rows = targetRecords.map((row, idx) => {
        const d = row.createdAt ? new Date(row.createdAt) : null;
        const sponsorText = row.sponsorId?.name
          ? `${row.sponsorId.name.replace(/\s*\([^)]*\)/g, '')}${row.sponsorId.sponsorCode ? ` (${row.sponsorId.sponsorCode})` : ''}`
          : 'Company (Direct)';
        const guardianText = row.fatherOrHusbandName
          ? `${row.relationType || 'Son of'} ${row.fatherOrHusbandName}`
          : '';

        const coCustomersText = Array.isArray(row.coCustomers) && row.coCustomers.length > 0
          ? row.coCustomers
              .map((c) => `${c.name}${c.mobile ? ` (${c.mobile})` : ''}`)
              .join(', ')
          : '';

        return {
          'S.No': idx + 1,
          'Customer ID': row.customerId || row.customerCode || 'N/A',
          'Customer Name': row.name || '',
          'Co-Customers': coCustomersText,
          'Mobile': row.mobile || '',
          'Email': row.email || '',
          'Gender': row.gender || '',
          'Age': row.age || '',
          'Guardian / Relation': guardianText,
          'PAN Card': row.panCard || '',
          'Aadhaar Card': row.aadhaarCard || '',
          'Assigned Sponsor': sponsorText,
          'Nominee Name': row.nomineeName || '',
          'Nominee Relation': row.nomineeRelation || '',
          'Current Address': row.currentAddress || row.address || '',
          'Permanent Address': row.permanentAddress || row.currentAddress || row.address || '',
          'Registered On': d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-IN') : '',
        };
      });

      rows.push({
        'S.No': 'TOTAL',
        'Customer ID': `${targetRecords.length} Customers`,
        'Customer Name': '',
        'Co-Customers': '',
        'Mobile': '',
        'Email': '',
        'Gender': '',
        'Age': '',
        'Guardian / Relation': '',
        'PAN Card': '',
        'Aadhaar Card': '',
        'Assigned Sponsor': '',
        'Nominee Name': '',
        'Nominee Relation': '',
        'Current Address': '',
        'Permanent Address': '',
        'Registered On': '',
      });

      const dateTag = new Date().toISOString().slice(0, 10);
      await exportJsonToExcel(rows, 'Plot Customers', `plot_customers_${scopeToExport}_${dateTag}.xlsx`);
      setExportModalOpen(false);
      toast.success(`Exported ${targetRecords.length} customer records to Excel`);
    } catch (err) {
      toast.error(err?.message || 'Failed to export customers');
    } finally {
      setExporting(false);
    }
  };

  const openViewModal = (user) => {
    setViewingUser(user);
    setShowViewModal(true);
  };

  const handleDeleteCustomer = async (customer) => {
    const proceed = await confirmDialog({
      title: 'Delete Customer?',
      text: `Are you sure you want to delete customer "${customer.name}"? This action cannot be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      isDanger: true,
    });
    if (!proceed) {
      return;
    }
    try {
      await request({
        url: `plots/customers/${customer._id}`,
        method: 'DELETE',
      });
      toast.success('Customer deleted successfully');
      fetchPlotCustomers();
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Failed to delete customer');
    }
  };

  // Find duplicates based on Aadhaar Card and download TXT report
  const handleDownloadDuplicateAadhaarReport = () => {
    if (!customers || customers.length === 0) {
      return toast.warn('No customer records available to check');
    }

    // Sort by createdAt ascending (or fallback to _id timestamp) so the first registered is the ORIGINAL
    const sorted = [...customers].sort((a, b) => {
      const timeA = new Date(a.createdAt || 0).getTime();
      const timeB = new Date(b.createdAt || 0).getTime();
      return timeA - timeB;
    });

    const normalizeAadhaar = (val) => (val ? String(val).replace(/\D/g, '').trim() : '');

    const groups = new Map();
    sorted.forEach((c) => {
      const clean = normalizeAadhaar(c.aadhaarCard);
      if (!clean) return;
      if (!groups.has(clean)) {
        groups.set(clean, []);
      }
      groups.get(clean).push(c);
    });

    const duplicateGroups = [];
    groups.forEach((list, aadhaar) => {
      if (list.length > 1) {
        duplicateGroups.push({ aadhaar, list });
      }
    });

    const now = new Date();
    const reportLines = [
      '================================================================================',
      '                     GOOD NATURE EMS - DUPLICATE CUSTOMER REPORT                ',
      '                         BASED ON SAME AADHAAR CARD NUMBER                      ',
      '================================================================================',
      `Generated On: ${now.toLocaleString('en-IN')}`,
      `Total Customers Scanned : ${customers.length}`,
      `Duplicate Aadhaar Groups : ${duplicateGroups.length}`,
      '================================================================================\n'
    ];

    if (duplicateGroups.length === 0) {
      reportLines.push('✓ No duplicate customers found with the same Aadhaar Card Number.');
      toast.info('No duplicate customers found with the same Aadhaar Card Number.');
    } else {
      let totalDuplicates = 0;
      duplicateGroups.forEach((group, idx) => {
        const { aadhaar, list } = group;
        const original = list[0];
        const duplicates = list.slice(1);
        totalDuplicates += duplicates.length;

        reportLines.push('--------------------------------------------------------------------------------');
        reportLines.push(`GROUP #${idx + 1} | AADHAAR CARD: "${aadhaar}" (Total Matching: ${list.length})`);
        reportLines.push('--------------------------------------------------------------------------------');

        const origCreated = original.createdAt ? new Date(original.createdAt).toLocaleString('en-IN') : 'N/A';
        const origSponsor = original.sponsorId?.name
          ? `${original.sponsorId.name}${original.sponsorId.sponsorCode ? ` (${original.sponsorId.sponsorCode})` : ''}`
          : 'Company (Direct)';

        reportLines.push('  [ORIGINAL ENTRY - 1st Registered]');
        reportLines.push(`    Customer ID    : ${original.customerId || original.customerCode || 'N/A'} (MongoDB _id: ${original._id})`);
        reportLines.push(`    Name           : ${original.name || 'N/A'}`);
        reportLines.push(`    Mobile         : ${original.mobile || 'N/A'}`);
        reportLines.push(`    Raw Aadhaar    : ${original.aadhaarCard || 'N/A'}`);
        reportLines.push(`    PAN Card       : ${original.panCard || 'N/A'}`);
        reportLines.push(`    Assigned BA/BP : ${origSponsor}`);
        reportLines.push(`    Created At     : ${origCreated}`);
        reportLines.push('');

        duplicates.forEach((dup, dupIdx) => {
          const dupCreated = dup.createdAt ? new Date(dup.createdAt).toLocaleString('en-IN') : 'N/A';
          const dupSponsor = dup.sponsorId?.name
            ? `${dup.sponsorId.name}${dup.sponsorId.sponsorCode ? ` (${dup.sponsorId.sponsorCode})` : ''}`
            : 'Company (Direct)';

          reportLines.push(`  [DUPLICATE #${dupIdx + 1} -> Duplicating Original: ${original.customerId || original._id}]`);
          reportLines.push(`    Customer ID    : ${dup.customerId || dup.customerCode || 'N/A'} (MongoDB _id: ${dup._id})`);
          reportLines.push(`    Name           : ${dup.name || 'N/A'}`);
          reportLines.push(`    Mobile         : ${dup.mobile || 'N/A'}`);
          reportLines.push(`    Raw Aadhaar    : ${dup.aadhaarCard || 'N/A'}`);
          reportLines.push(`    PAN Card       : ${dup.panCard || 'N/A'}`);
          reportLines.push(`    Assigned BA/BP : ${dupSponsor}`);
          reportLines.push(`    Created At     : ${dupCreated}`);
          reportLines.push('');
        });
        reportLines.push('');
      });

      reportLines.push('================================================================================');
      reportLines.push('SUMMARY:');
      reportLines.push(`  Unique Duplicate Aadhaar Groups  : ${duplicateGroups.length}`);
      reportLines.push(`  Total Redundant/Duplicate Records: ${totalDuplicates}`);
      reportLines.push('================================================================================\n');

      toast.success(`Found ${duplicateGroups.length} duplicate Aadhaar groups (${totalDuplicates} duplicate records)`);
    }

    // Trigger download of the .txt file in browser
    const blob = new Blob([reportLines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const dateStr = now.toISOString().slice(0, 10);
    link.download = `duplicate_customers_aadhaar_${dateStr}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const columns = [
    {
      name: 'S.No',
      selector: (row, idx) => idx + 1,
      width: '60px',
    },
    {
      name: 'Customer ID',
      selector: (row) => row.customerId || row.customerCode || 'N/A',
      sortable: true,
      width: '150px',
    },
    {
      name: 'Customer Name',
      selector: (row) => row.name,
      sortable: true,
      cell: (row) => (
        <div className="flex items-center gap-2.5 py-1">
          <div className="w-8 h-8 rounded-full overflow-hidden bg-slate-100 border border-slate-200 flex-shrink-0 flex items-center justify-center">
            {row.photo || row.profileImage ? (
              <img
                src={cloudinaryUrl(row.photo || row.profileImage, { format: 'webp', width: 80, height: 80, crop: 'fill' })}
                alt={row.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <User size={14} className="text-slate-400" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-slate-900 leading-tight">{row.name}</span>
              {Array.isArray(row.coCustomers) && row.coCustomers.length > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                  +{row.coCustomers.length} Co-Customer{row.coCustomers.length > 1 ? 's' : ''}
                </span>
              )}
            </div>
            {Array.isArray(row.coCustomers) && row.coCustomers.length > 0 && (
              <span className="text-[11px] text-slate-500 block mt-0.5 leading-snug">
                {row.coCustomers.map((c) => c.name).filter(Boolean).join(', ')}
              </span>
            )}
          </div>
        </div>
      ),
    },
    {
      name: 'Mobile',
      selector: (row) => row.mobile || 'N/A',
      sortable: true,
    },
    {
      name: 'Email',
      selector: (row) => row.email || 'N/A',
    },
    {
      name: 'Assigned Sponsor',
      selector: (row) => row.sponsorId?.name ? `${row.sponsorId.name}${row.sponsorId.sponsorCode ? ` (${row.sponsorId.sponsorCode})` : ''}` : 'Company (Direct)',
      sortable: true,
      cell: (row) => (
        <div className="py-1">
          {row.sponsorId?.name ? (
            <div className="flex flex-col">
              <span className="font-semibold text-slate-900 leading-snug">
                {row.sponsorId.name.replace(/\s*\([^)]*\)/g, '')}
              </span>
              {row.sponsorId.sponsorCode && (
                <span className="font-mono text-slate-500 text-[11px] leading-tight mt-0.5">
                  ({row.sponsorId.sponsorCode})
                </span>
              )}
            </div>
          ) : (
            <span className="text-slate-500 italic text-xs">Company (Direct)</span>
          )}
        </div>
      ),
    },
    {
      name: 'Actions',
      width: '120px',
      cell: (row) => (
        <div className="flex items-center gap-1.5 py-1">
          <button
            onClick={() => openViewModal(row)}
            className="p-1.5 text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition cursor-pointer"
            title="View Customer Details"
          >
            <Eye size={15} />
          </button>
          {canUpdate && (
            <button
              onClick={() => navigate(`/dashboard/plots/customers/edit/${row._id}`)}
              className="p-1.5 text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200/80 rounded-lg transition cursor-pointer"
              title="Edit Customer Information"
            >
              <Edit2 size={15} />
            </button>
          )}
          {canDelete && (
            <button
              onClick={() => handleDeleteCustomer(row)}
              className="p-1.5 text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200/80 rounded-lg transition cursor-pointer"
              title="Delete Customer"
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="p-6 bg-slate-50 min-h-screen">
      {/* Search & Action Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="relative w-full sm:w-96">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-slate-400">
            {loading && customers.length > 0 ? (
              <Loader2 size={14} className="animate-spin text-teal-600" />
            ) : (
              <Search size={14} />
            )}
          </span>
          <input
            type="text"
            placeholder="Search by ID (e.g. PC-24/11/2627/207), name, mobile..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-9 pl-8 pr-8 bg-white border border-slate-200 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 outline-none rounded-lg text-xs text-slate-600 placeholder:text-slate-400 shadow-2xs transition"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              title="Clear Search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={loading || customers.length === 0 || exporting}
            onClick={() => setExportModalOpen(true)}
            className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-white border border-slate-200 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {exporting ? (
              <Loader2 size={14} className="text-teal-700 animate-spin" />
            ) : (
              <FileSpreadsheet size={14} className="text-emerald-600" />
            )}
            {exporting ? 'Exporting...' : 'Export Excel'}
          </button>
          {import.meta.env.DEV && (
            <Button
              variant="outline"
              size="md"
              startIcon={Download}
              onClick={handleDownloadDuplicateAadhaarReport}
              className="border-slate-300 text-slate-700 hover:bg-slate-100"
            >
              Find Duplicate Aadhaar (.txt)
            </Button>
          )}
          {canCreate && (
            <Button
              variant="primary"
              size="md"
              startIcon={Plus}
              onClick={() => navigate('/dashboard/plots/customers/new')}
            >
              Add New Customer
            </Button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <DataTable
          columns={columns}
          data={customers}
          progressPending={loading}
          progressComponent={
            <PageLoader
              fullScreen={false}
              minHeight="min-h-[240px]"
              title="Loading Customers..."
              subtitle="Fetching registered plot customer records"
            />
          }
          customStyles={customStyles}
          pagination
          onChangePage={(page) => setCustomerPage(page)}
          onChangeRowsPerPage={(perPage) => {
            setCustomerRowsPerPage(perPage);
            setCustomerPage(1);
          }}
          responsive
          highlightOnHover
        />
      </div>

      {/* View Customer Details Modal */}
      <Modalbox
        open={showViewModal}
        onClose={() => setShowViewModal(false)}
        size="2xl"
        outside={false}
        title="Customer Profile & Details"
        subtitle={
          viewingUser
            ? `${viewingUser.name} • ${viewingUser.customerCode || viewingUser.customerId || 'No ID'}`
            : ''
        }
        footer={
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => setShowViewModal(false)}
          >
            Close
          </Button>
        }
      >
        {viewingUser && (
          <div className="space-y-4 text-xs">
            {/* Top Profile Card Banner */}
            <div className="p-4 bg-gradient-to-r from-teal-900 via-teal-800 to-slate-900 text-white rounded-2xl shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-16 h-16 rounded-2xl overflow-hidden bg-white/10 border-2 border-white/20 shrink-0 flex items-center justify-center backdrop-blur-xs shadow-inner">
                  {viewingUser.photo || viewingUser.profileImage ? (
                    <img
                      src={cloudinaryUrl(viewingUser.photo || viewingUser.profileImage, { format: 'webp', width: 140, height: 140, crop: 'fill' })}
                      alt={viewingUser.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User size={30} className="text-teal-200" />
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-white text-base tracking-tight">{viewingUser.name}</h3>
                    <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-[10px] font-bold px-2 py-0.5 rounded-full">
                      Active Customer
                    </span>
                  </div>
                  <p className="font-mono text-xs text-teal-200 mt-0.5 font-medium">
                    ID: {viewingUser.customerCode || viewingUser.customerId || 'N/A'}
                  </p>
                  <p className="text-[11px] text-teal-100/70 mt-0.5">
                    Registered: {new Date(viewingUser.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </p>
                </div>
              </div>

              {/* Sponsor Mapping Badge */}
              <div className="sm:text-right bg-white/10 border border-white/15 px-3.5 py-2 rounded-xl backdrop-blur-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-teal-200 block mb-0.5">
                  Assigned Sponsor
                </span>
                <span className="font-bold text-xs text-white">
                  {viewingUser.sponsorId?.name
                    ? viewingUser.sponsorId.name
                    : '🏢 Company (Direct)'}
                </span>
              </div>
            </div>

            {/* Personal & Contact Details */}
            <div className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-3">
              <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider border-b border-slate-100 pb-1.5">
                Personal & Contact Details
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">Phone Number</span>
                  <span className="font-semibold text-slate-800 font-mono">
                    {viewingUser.mobile || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">Email Address</span>
                  <span className="font-medium text-slate-700 truncate block" title={viewingUser.email || '—'}>
                    {viewingUser.email || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">Gender</span>
                  <span className="font-medium text-slate-700 capitalize">{viewingUser.gender || 'Male'}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">Age</span>
                  <span className="font-medium text-slate-700">{viewingUser.age ? `${viewingUser.age} yrs` : '—'}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">Guardian / Relation</span>
                  <span className="font-semibold text-slate-800">
                    {viewingUser.fatherOrHusbandName ? `${viewingUser.relationType || 'Son of'} ${viewingUser.fatherOrHusbandName}` : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">PAN Card</span>
                  <span className="font-mono font-bold text-slate-800 uppercase text-xs">
                    {viewingUser.panCard || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">Aadhaar Card</span>
                  <span className="font-mono font-bold text-slate-800 text-xs">
                    {viewingUser.aadhaarCard
                      ? String(viewingUser.aadhaarCard).replace(/\s+/g, '').replace(/(\d{4})(?=\d)/g, '$1 ')
                      : '—'}
                  </span>
                </div>
              </div>
            </div>

            {/* Nominee & Signature */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Nominee */}
              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Nominee Details
                </span>
                {viewingUser.nomineeName ? (
                  <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                    <p className="font-bold text-slate-800 text-xs">{viewingUser.nomineeName}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Relation: <strong className="text-slate-700">{viewingUser.nomineeRelation || 'Nominee'}</strong>
                      {viewingUser.nomineeAge ? ` • Age: ${viewingUser.nomineeAge} yrs` : ''}
                    </p>
                  </div>
                ) : (
                  <p className="text-slate-400 italic text-[11px]">No nominee registered</p>
                )}
              </div>

              {/* Digital Signature */}
              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1.5 flex flex-col justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Customer Signature
                </span>
                {viewingUser.signature ? (
                  <div className="h-14 bg-white border border-slate-200 rounded-lg p-1.5 flex items-center justify-center">
                    <img
                      src={cloudinaryUrl(viewingUser.signature, { format: 'webp', width: 200, height: 80, crop: 'fit' })}
                      alt="Signature"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                ) : (
                  <p className="text-slate-400 italic text-[11px] py-3">No digital signature uploaded</p>
                )}
              </div>
            </div>

            {/* Bank Account Details */}
            <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Bank Account Details
              </span>
              {viewingUser.accountNumber || viewingUser.bankName ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white p-2.5 rounded-lg border border-slate-200 text-xs">
                  <div>
                    <span className="text-[10px] text-slate-400 block font-semibold">Account Holder</span>
                    <span className="font-medium text-slate-800">{viewingUser.accountHolderName || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block font-semibold">Bank Name</span>
                    <span className="font-medium text-slate-800">{viewingUser.bankName || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block font-semibold">A/C Number</span>
                    <span className="font-mono font-medium text-slate-800">{viewingUser.accountNumber || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block font-semibold">IFSC Code</span>
                    <span className="font-mono font-medium text-slate-800">{viewingUser.ifscCode || '—'}</span>
                  </div>
                </div>
              ) : (
                <p className="text-slate-400 italic text-[11px]">No bank account details provided</p>
              )}
            </div>

            {/* Address Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Current / Temporary Address
                </span>
                <p className="font-medium text-slate-800 bg-white p-2.5 rounded-lg border border-slate-200 text-xs leading-relaxed">
                  {viewingUser.currentAddress || viewingUser.address || '—'}
                </p>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Permanent Address
                </span>
                <p className="font-medium text-slate-800 bg-white p-2.5 rounded-lg border border-slate-200 text-xs leading-relaxed">
                  {viewingUser.permanentAddress || viewingUser.currentAddress || viewingUser.address || '—'}
                </p>
              </div>
            </div>

            {/* Joint / Co-Customers */}
            {Array.isArray(viewingUser.coCustomers) && viewingUser.coCustomers.length > 0 && (
              <div className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-3">
                <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider border-b border-slate-100 pb-1.5">
                  Joint / Co-Customers ({viewingUser.coCustomers.length})
                </h4>
                <div className="space-y-3">
                  {viewingUser.coCustomers.map((co, cIdx) => (
                    <div key={cIdx} className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900 text-xs">
                          Co-Customer #{cIdx + 1}: {co.name}
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600">
                          {co.gender || 'Male'}{co.age ? ` • ${co.age} yrs` : ''}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                        <div>
                          <span className="text-[10px] text-slate-400 block font-semibold">Mobile</span>
                          <span className="font-mono font-semibold text-slate-800">{co.mobile || '—'}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block font-semibold">Guardian</span>
                          <span className="font-medium text-slate-800">
                            {co.fatherOrHusbandName ? `${co.relationType || 'Son of'} ${co.fatherOrHusbandName}` : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block font-semibold">PAN</span>
                          <span className="font-mono font-bold text-slate-800 uppercase">{co.panCard || '—'}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block font-semibold">Aadhaar</span>
                          <span className="font-mono font-bold text-slate-800">
                            {co.aadhaarCard
                              ? String(co.aadhaarCard).replace(/\s+/g, '').replace(/(\d{4})(?=\d)/g, '$1 ')
                              : '—'}
                          </span>
                        </div>
                      </div>
                      {(co.currentAddress || co.permanentAddress || co.nomineeName || co.accountNumber) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1.5 border-t border-slate-200/70 text-[11px]">
                          {co.currentAddress && (
                            <div>
                              <span className="text-[10px] text-slate-400 block font-semibold">Address</span>
                              <span className="text-slate-700">{co.currentAddress}</span>
                            </div>
                          )}
                          {(co.nomineeName || co.accountNumber) && (
                            <div className="space-y-0.5">
                              {co.nomineeName && (
                                <p className="text-slate-700">
                                  <strong className="text-slate-500">Nominee:</strong> {co.nomineeName}
                                  {co.nomineeRelation ? ` (${co.nomineeRelation})` : ''}
                                </p>
                              )}
                              {co.accountNumber && (
                                <p className="text-slate-700 font-mono">
                                  <strong className="text-slate-500 font-sans">Bank:</strong> {co.bankName || 'A/C'} • {co.accountNumber}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modalbox>

      <Modalbox
        open={exportModalOpen}
        onClose={() => !exporting && setExportModalOpen(false)}
        title="Export Customers to Excel"
        maxWidth="max-w-md"
      >
        <div className="space-y-3 text-xs text-slate-600">
          <p>Select which customer records you want to include in the Excel export:</p>
          <div className="space-y-2">
            {[
              {
                id: 'visible',
                title: 'Current Page (Visible Data)',
                desc: `Page ${customerPage} · ${visibleCustomers.length} ${visibleCustomers.length === 1 ? 'record' : 'records'}`,
                count: visibleCustomers.length,
              },
              {
                id: 'filtered',
                title: debouncedSearch ? 'Filtered Data (Search Results)' : 'All Listed Customers',
                desc: debouncedSearch
                  ? `Matching "${debouncedSearch}" · ${customers.length} ${customers.length === 1 ? 'record' : 'records'}`
                  : `Complete customer list · ${customers.length} ${customers.length === 1 ? 'record' : 'records'}`,
                count: customers.length,
              },
              ...(debouncedSearch
                ? [
                    {
                      id: 'all',
                      title: 'All Customers (Ignore Search)',
                      desc: 'Fetch & export complete customer directory',
                      count: null,
                    },
                  ]
                : []),
            ].map((opt) => {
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
                  {opt.count !== null && (
                    <span className="px-2 py-0.5 rounded-md font-mono font-bold text-[11px] bg-slate-100 text-slate-700">
                      {opt.count}
                    </span>
                  )}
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
              onClick={() => handleExportCustomersExcel(exportScope)}
            >
              {exporting ? 'Exporting...' : 'Export Excel'}
            </Button>
          </div>
        </div>
      </Modalbox>
    </div>
  );
};

export default PlotCustomers;
