import React, { useEffect, useMemo, useState } from 'react';
import { Search, RefreshCw, FileSpreadsheet, X } from 'lucide-react';
import api from '@/api/axios';
import { toast } from '@/utils/toast';
import DataTable from '@/components/common/DataTable';

const MODE_META = {
  ALL: {
    title: 'All Plot Report',
    subtitle: 'All plot purchase agreements assigned to your Broker ID.',
    emptyText: 'No plot purchase agreements are assigned to your Broker ID yet.',
  },
  AGREEMENT: {
    title: 'My Plot Agreement',
    subtitle: 'Assigned plot purchases where the Agreement stage has been completed/credited.',
    emptyText: 'No plot purchases with a completed Agreement stage found.',
  },
  POSITION: {
    title: 'My Plot Position',
    subtitle: 'Assigned plot purchases where the Position stage has been completed/credited.',
    emptyText: 'No plot purchases with a completed Position stage found.',
  },
  REGISTRY: {
    title: 'My Plot Registry',
    subtitle: 'Assigned plot purchases with a completed Registration stage or active registry deed.',
    emptyText: 'No plot purchases with Registry completed found.',
  },
  MUTATION: {
    title: 'My Plot Mutation',
    subtitle: 'Assigned plot purchases where the Mutation stage has been completed/credited.',
    emptyText: 'No plot purchases with a completed Mutation stage found.',
  },
};

const hasCompletedStage = (agr, regex) =>
  Array.isArray(agr?.brokerCommissionStages) &&
  agr.brokerCommissionStages.some(
    (st) => st.status === 'CREDITED' && regex.test(String(st.stageName || ''))
  );

const formatDate = (val) => {
  if (!val) return '-';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatMoney = (val) => `₹${(Number(val) || 0).toLocaleString('en-IN')}`;

const BrokerPlotsReportPage = ({ mode = 'ALL' }) => {
  const [loading, setLoading] = useState(true);
  const [agreements, setAgreements] = useState([]);
  const [search, setSearch] = useState('');

  const meta = MODE_META[mode] || MODE_META.ALL;

  const fetchAgreements = async () => {
    try {
      setLoading(true);
      const res = await api.get('/plots/broker-portal/me');
      const payload = res.data?.data || res.data || {};
      setAgreements(Array.isArray(payload.agreements) ? payload.agreements : []);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load plot report');
      setAgreements([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAgreements();
  }, [mode]);

  const stageFiltered = useMemo(() => {
    if (mode === 'ALL') return agreements;
    if (mode === 'AGREEMENT') {
      return agreements.filter((a) => hasCompletedStage(a, /agreement/i));
    }
    if (mode === 'POSITION') {
      return agreements.filter((a) => hasCompletedStage(a, /position/i));
    }
    if (mode === 'REGISTRY') {
      return agreements.filter(
        (a) =>
          hasCompletedStage(a, /registr|registry/i) ||
          (Array.isArray(a.registryDeeds) && a.registryDeeds.some((d) => d.status !== 'CANCELLED'))
      );
    }
    if (mode === 'MUTATION') {
      return agreements.filter((a) => hasCompletedStage(a, /mutation/i));
    }
    return agreements;
  }, [agreements, mode]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return stageFiltered;
    return stageFiltered.filter((a) =>
      [a.agreementNumber, a.projectName, a.maujaDisplay, a.khataDisplay, a.khasraDisplay].some((v) =>
        String(v || '').toLowerCase().includes(q)
      )
    );
  }, [stageFiltered, search]);

  const columns = useMemo(
    () => [
      {
        name: 'Date',
        selector: (row) => (row.agreementDate ? new Date(row.agreementDate).getTime() : 0),
        cell: (row) => (
          <span className="text-xs text-slate-700 whitespace-nowrap">{formatDate(row.agreementDate)}</span>
        ),
        sortable: true,
        width: '115px',
      },
      {
        name: 'Agreement No',
        selector: (row) => row.agreementNumber || '-',
        cell: (row) => (
          <span className="text-xs font-mono font-bold text-teal-800 whitespace-nowrap">
            {row.agreementNumber || '-'}
          </span>
        ),
        sortable: true,
        minWidth: '130px',
      },
      {
        name: 'Agreement End Date',
        selector: (row) => (row.agreementEndDate ? new Date(row.agreementEndDate).getTime() : 0),
        cell: (row) => (
          <span className="text-xs text-slate-700 whitespace-nowrap">{formatDate(row.agreementEndDate)}</span>
        ),
        sortable: true,
        width: '145px',
      },
      {
        name: 'Mauja Name & No',
        selector: (row) => row.maujaDisplay || '-',
        cell: (row) => (
          <span className="text-xs font-medium text-slate-800">{row.maujaDisplay || '-'}</span>
        ),
        sortable: true,
        minWidth: '150px',
      },
      {
        name: 'Khata No',
        selector: (row) => row.khataDisplay || '-',
        cell: (row) => (
          <span className="text-xs font-mono text-slate-700">{row.khataDisplay || '-'}</span>
        ),
        sortable: true,
        width: '100px',
      },
      {
        name: 'Khasra No',
        selector: (row) => row.khasraDisplay || '-',
        cell: (row) => (
          <span className="text-xs font-mono text-slate-700">{row.khasraDisplay || '-'}</span>
        ),
        sortable: true,
        width: '105px',
      },
      {
        name: 'Area in Dismil',
        selector: (row) => Number(row.araziDismil) || 0,
        cell: (row) => (
          <span className="text-xs font-mono font-semibold text-slate-900">
            {Number(row.araziDismil || 0).toFixed(2)}
          </span>
        ),
        sortable: true,
        width: '120px',
      },
      {
        name: 'Property Value',
        selector: (row) => Number(row.totalAgreementAmount) || 0,
        cell: (row) => (
          <span className="text-xs font-mono font-semibold text-slate-900 whitespace-nowrap">
            {formatMoney(row.totalAgreementAmount)}
          </span>
        ),
        sortable: true,
        minWidth: '130px',
      },
      {
        name: 'Paid Payment',
        selector: (row) => Number(row.totalPaid) || 0,
        cell: (row) => (
          <span className="text-xs font-mono font-semibold text-emerald-700 whitespace-nowrap">
            {formatMoney(row.totalPaid)}
          </span>
        ),
        sortable: true,
        minWidth: '125px',
      },
      {
        name: 'Balance Payment',
        selector: (row) => Number(row.balanceDue) || 0,
        cell: (row) => (
          <span className="text-xs font-mono font-bold text-rose-700 whitespace-nowrap">
            {formatMoney(row.balanceDue)}
          </span>
        ),
        sortable: true,
        minWidth: '135px',
      },
    ],
    []
  );

  const handleExportCSV = () => {
    if (filteredRows.length === 0) {
      toast.info('No records available to export');
      return;
    }
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'DATE',
      'AGREEMENT NO',
      'AGREEMENT END DATE',
      'MAUJA NAME AND NO',
      'KHATA NO',
      'KHASRA NO',
      'AREA IN DISMIL',
      'PROPERTY VALUE',
      'PAID PAYMENT',
      'BALANCE PAYMENT',
    ];
    const body = filteredRows.map((r) =>
      [
        esc(formatDate(r.agreementDate)),
        esc(r.agreementNumber || '-'),
        esc(formatDate(r.agreementEndDate)),
        esc(r.maujaDisplay || '-'),
        esc(r.khataDisplay || '-'),
        esc(r.khasraDisplay || '-'),
        Number(r.araziDismil || 0).toFixed(2),
        Number(r.totalAgreementAmount || 0),
        Number(r.totalPaid || 0),
        Number(r.balanceDue || 0),
      ].join(',')
    );
    const csv = [headers.join(','), ...body].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${meta.title.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredRows.length} records to CSV`);
  };

  return (
    <div className="p-4 md:p-6 bg-slate-50 min-h-screen space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 p-3.5 rounded-2xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">{meta.title}</h2>
          <p className="text-xs text-slate-500">{meta.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search agreement #, mauja, khata..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 pl-8 pr-7 bg-white border border-slate-200 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 outline-none rounded-lg text-xs text-slate-700"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={fetchAgreements}
            disabled={loading}
            className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-white border border-slate-200 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-60"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin text-teal-700' : 'text-slate-500'} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            disabled={loading || filteredRows.length === 0}
            className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-white border border-slate-200 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <FileSpreadsheet size={14} className="text-emerald-600" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Common DataTable */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <DataTable
          columns={columns}
          data={filteredRows}
          progressPending={loading}
          pagination
          paginationPerPage={15}
          paginationRowsPerPageOptions={[15, 25, 50, 100]}
          highlightOnHover
          noDataMessage={meta.emptyText}
        />
      </div>
    </div>
  );
};

export default BrokerPlotsReportPage;
