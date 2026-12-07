import React, { useEffect, useMemo, useState } from 'react';
import { Search, RefreshCw, FileSpreadsheet, TrendingUp, CreditCard, Wallet, X } from 'lucide-react';
import api from '@/api/axios';
import { toast } from '@/utils/toast';
import DataTable from '@/components/common/DataTable';

const formatDate = (val) => {
  if (!val) return '-';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const BrokerCommissionLedgerPage = () => {
  const [loading, setLoading] = useState(true);
  const [entries, setEntries] = useState([]);
  const [summary, setSummary] = useState({ totalCredit: 0, totalDebit: 0, netBalance: 0 });
  const [search, setSearch] = useState('');

  const fetchLedger = async () => {
    try {
      setLoading(true);
      const res = await api.get('/plots/broker-portal/me');
      const payload = res.data?.data || res.data || {};
      setEntries(Array.isArray(payload.entries) ? payload.entries : []);
      setSummary(payload.summary || { totalCredit: 0, totalDebit: 0, netBalance: 0 });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load Commission Ledger');
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLedger();
  }, []);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) =>
      [e.agreementNumber, e.particular, e.remarks].some((v) =>
        String(v || '').toLowerCase().includes(q)
      )
    );
  }, [entries, search]);

  const columns = useMemo(
    () => [
      {
        name: 'Date',
        selector: (row) => (row.date ? new Date(row.date).getTime() : 0),
        cell: (row) => (
          <span className="text-xs text-slate-700 whitespace-nowrap">{formatDate(row.date)}</span>
        ),
        sortable: true,
        width: '120px',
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
        width: '140px',
      },
      {
        name: 'Remark',
        selector: (row) => row.particular || row.remarks || '-',
        cell: (row) => (
          <span className="text-xs text-slate-800">{row.particular || row.remarks || '-'}</span>
        ),
        sortable: true,
        grow: 2,
      },
      {
        name: 'Credit',
        selector: (row) => Number(row.credit) || 0,
        cell: (row) =>
          Number(row.credit) > 0 ? (
            <span className="text-xs font-mono font-bold text-emerald-700 whitespace-nowrap">
              +₹{Number(row.credit).toLocaleString('en-IN')}
            </span>
          ) : (
            <span className="text-xs text-slate-400">-</span>
          ),
        sortable: true,
        width: '130px',
      },
      {
        name: 'Debit',
        selector: (row) => Number(row.debit) || 0,
        cell: (row) =>
          Number(row.debit) > 0 ? (
            <span className="text-xs font-mono font-bold text-rose-700 whitespace-nowrap">
              -₹{Number(row.debit).toLocaleString('en-IN')}
            </span>
          ) : (
            <span className="text-xs text-slate-400">-</span>
          ),
        sortable: true,
        width: '130px',
      },
    ],
    []
  );

  const handleExportCSV = () => {
    if (filteredEntries.length === 0) {
      toast.info('No ledger entries to export');
      return;
    }
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['DATE', 'AGREEMENT NO', 'REMARK', 'CREDIT', 'DEBIT'];
    const body = filteredEntries.map((e) =>
      [
        esc(formatDate(e.date)),
        esc(e.agreementNumber || '-'),
        esc(e.particular || e.remarks || '-'),
        Number(e.credit || 0),
        Number(e.debit || 0),
      ].join(',')
    );
    const csv = [headers.join(','), ...body].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Broker_Commission_Ledger_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredEntries.length} ledger rows to CSV`);
  };

  return (
    <div className="p-4 md:p-6 bg-slate-50 min-h-screen space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">Total Credit</span>
            <TrendingUp size={15} className="text-emerald-600" />
          </div>
          <p className="text-xl font-bold font-mono text-emerald-700 mt-1.5">
            ₹{(summary.totalCredit || 0).toLocaleString('en-IN')}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">Total Debit</span>
            <CreditCard size={15} className="text-rose-600" />
          </div>
          <p className="text-xl font-bold font-mono text-rose-700 mt-1.5">
            ₹{(summary.totalDebit || 0).toLocaleString('en-IN')}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">Net Balance</span>
            <Wallet size={15} className="text-teal-700" />
          </div>
          <p className="text-xl font-bold font-mono text-slate-900 mt-1.5">
            ₹{(summary.netBalance || 0).toLocaleString('en-IN')}
          </p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 p-3.5 rounded-2xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder="Search by agreement # or remark..."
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

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <button
            type="button"
            onClick={fetchLedger}
            disabled={loading}
            className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-white border border-slate-200 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-60"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin text-teal-700' : 'text-slate-500'} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            disabled={loading || filteredEntries.length === 0}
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
          data={filteredEntries}
          progressPending={loading}
          pagination
          paginationPerPage={15}
          paginationRowsPerPageOptions={[15, 25, 50, 100]}
          highlightOnHover
          noDataMessage="No commission ledger transactions recorded yet."
        />
      </div>
    </div>
  );
};

export default BrokerCommissionLedgerPage;
