import React, { useState, useEffect, useMemo } from 'react';
import { Search, FileSpreadsheet, RefreshCw, X } from 'lucide-react';
import api from '@/api/axios';
import { toast } from '@/utils/toast';
import { Select } from '@/components/ui/Select';
import DataTable from '@/components/common/DataTable';

const PurchaseSaleAreaReportTab = ({ projects = [] }) => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [maujaFilter, setMaujaFilter] = useState('ALL');
  const [thanaFilter, setThanaFilter] = useState('ALL');
  const [khataFilter, setKhataFilter] = useState('ALL');
  const [khasraFilter, setKhasraFilter] = useState('ALL');

  const fetchReport = async () => {
    setLoading(true);
    try {
      const params = {};
      if (projectFilter && projectFilter !== 'ALL') {
        params.projectId = projectFilter;
      }
      const res = await api.get('/plots/kisan-agreements/purchase-sale-report', { params });
      setRows(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err) {
      console.error('Error loading Purchase & Sale Area Report:', err);
      toast.error('Failed to load Purchase and Sale Area Report');
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [projectFilter]);

  const { maujaOptions, thanaOptions, khataOptions, khasraOptions } = useMemo(() => {
    const uniq = (arr) =>
      [...new Set(arr.map((v) => String(v || '').trim()).filter((v) => v && v !== '-'))].sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true })
      );
    return {
      maujaOptions: uniq(rows.map((r) => r.maujaName)),
      thanaOptions: uniq(rows.map((r) => r.thanaNo)),
      khataOptions: uniq(rows.map((r) => r.khataNo)),
      khasraOptions: uniq(rows.map((r) => r.khasraNo)),
    };
  }, [rows]);

  const hasActiveFilters =
    search.trim() !== '' ||
    projectFilter !== 'ALL' ||
    maujaFilter !== 'ALL' ||
    thanaFilter !== 'ALL' ||
    khataFilter !== 'ALL' ||
    khasraFilter !== 'ALL';

  const handleResetFilters = () => {
    setSearch('');
    setProjectFilter('ALL');
    setMaujaFilter('ALL');
    setThanaFilter('ALL');
    setKhataFilter('ALL');
    setKhasraFilter('ALL');
  };

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (maujaFilter !== 'ALL' && String(r.maujaName || '').trim() !== maujaFilter) return false;
      if (thanaFilter !== 'ALL' && String(r.thanaNo || '').trim() !== thanaFilter) return false;
      if (khataFilter !== 'ALL' && String(r.khataNo || '').trim() !== khataFilter) return false;
      if (khasraFilter !== 'ALL' && String(r.khasraNo || '').trim() !== khasraFilter) return false;
      if (!q) return true;
      return [
        r.projectName,
        r.thanaNo,
        r.maujaName,
        r.khataNo,
        r.khasraNo,
        r.purchaseAgreementDeedNo,
        r.customerName,
        r.saleDeedNo,
      ].some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [rows, search, maujaFilter, thanaFilter, khataFilter, khasraFilter]);

  const formatArea = (val) => {
    const num = Number(val);
    if (isNaN(num)) return '0.00';
    return num.toFixed(2);
  };

  const columns = useMemo(
    () => [
      {
        name: 'S.N',
        selector: (row, idx) => idx + 1,
        cell: (row, idx) => (
          <span className="text-xs font-semibold text-slate-600">{row.sn || idx + 1}</span>
        ),
        width: '65px',
      },
      {
        name: 'Project Name',
        selector: (row) => row.projectName || '-',
        cell: (row) => (
          <span className="text-xs font-semibold text-slate-800 whitespace-nowrap">
            {row.projectName || '-'}
          </span>
        ),
        sortable: true,
        minWidth: '150px',
      },
      {
        name: 'Thana No',
        selector: (row) => row.thanaNo || '-',
        cell: (row) => (
          <span className="text-xs text-slate-700 font-mono">{row.thanaNo || '-'}</span>
        ),
        sortable: true,
        width: '100px',
      },
      {
        name: 'Mauja Name',
        selector: (row) => row.maujaName || '-',
        cell: (row) => (
          <span className="text-xs font-medium text-slate-800 whitespace-nowrap">
            {row.maujaName || '-'}
          </span>
        ),
        sortable: true,
        minWidth: '120px',
      },
      {
        name: 'Khata No',
        selector: (row) => row.khataNo || '-',
        cell: (row) => (
          <span className="text-xs text-slate-700 font-mono">{row.khataNo || '-'}</span>
        ),
        sortable: true,
        width: '100px',
      },
      {
        name: 'Khasra No',
        selector: (row) => row.khasraNo || '-',
        cell: (row) => (
          <span className="text-xs text-slate-700 font-mono">{row.khasraNo || '-'}</span>
        ),
        sortable: true,
        width: '105px',
      },
      {
        name: 'Purchase Agreement / Deed No',
        selector: (row) => row.purchaseAgreementDeedNo || '-',
        cell: (row) => (
          <span className="text-xs font-mono font-bold text-teal-800 whitespace-nowrap">
            {row.purchaseAgreementDeedNo || '-'}
          </span>
        ),
        sortable: true,
        minWidth: '185px',
      },
      {
        name: 'Purchase Area (Dismil)',
        selector: (row) => Number(row.purchaseArea) || 0,
        cell: (row) => (
          <span className="text-xs font-mono font-semibold text-slate-900">
            {formatArea(row.purchaseArea)}
          </span>
        ),
        sortable: true,
        width: '155px',
      },
      {
        name: 'Customer Name',
        selector: (row) => row.customerName || '-',
        cell: (row) => (
          <span className="text-xs font-semibold text-slate-800 whitespace-nowrap">
            {row.customerName || '-'}
          </span>
        ),
        sortable: true,
        minWidth: '150px',
      },
      {
        name: 'Sale Deed No',
        selector: (row) => row.saleDeedNo || '-',
        cell: (row) => (
          <span className="text-xs font-mono text-slate-700 whitespace-nowrap">
            {row.saleDeedNo || '-'}
          </span>
        ),
        sortable: true,
        minWidth: '155px',
      },
      {
        name: 'Sale Area (Dismil)',
        selector: (row) => Number(row.saleArea) || 0,
        cell: (row) => (
          <span className="text-xs font-mono font-semibold text-rose-700">
            {formatArea(row.saleArea)}
          </span>
        ),
        sortable: true,
        width: '135px',
      },
      {
        name: 'Balance Area (Dismil)',
        selector: (row) => Number(row.balanceArea) || 0,
        cell: (row) => (
          <span className="text-xs font-mono font-bold text-emerald-700">
            {formatArea(row.balanceArea)}
          </span>
        ),
        sortable: true,
        width: '150px',
      },
    ],
    []
  );

  const handleExportCSV = () => {
    if (filteredRows.length === 0) {
      toast.info('No records available to export');
      return;
    }

    const escapeCSV = (val) => {
      const str = String(val ?? '').replace(/"/g, '""');
      return `"${str}"`;
    };

    const headers = [
      'S.N',
      'PROJECT NAME',
      'THANA NO',
      'MAUJA NAME',
      'KHATA NO',
      'KHASRA NO',
      'PURCHASE AGREEMENT/DEED NO',
      'PURCHASE AREA (DISMIL)',
      'CUSTOMER NAME',
      'SALE DEED NO',
      'SALE AREA (DISMIL)',
      'BALANCE AREA (DISMIL)',
    ];

    const csvRows = filteredRows.map((r, idx) =>
      [
        idx + 1,
        escapeCSV(r.projectName || '-'),
        escapeCSV(r.thanaNo || '-'),
        escapeCSV(r.maujaName || '-'),
        escapeCSV(r.khataNo || '-'),
        escapeCSV(r.khasraNo || '-'),
        escapeCSV(r.purchaseAgreementDeedNo || '-'),
        formatArea(r.purchaseArea),
        escapeCSV(r.customerName || '-'),
        escapeCSV(r.saleDeedNo || '-'),
        formatArea(r.saleArea),
        formatArea(r.balanceArea),
      ].join(',')
    );

    const csvContent = ['PURCHASE AND SALE AREA REPORT', headers.join(','), ...csvRows].join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Purchase_And_Sale_Area_Report_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredRows.length} rows to CSV`);
  };

  return (
    <div className="space-y-4">
      {/* Filter & Export Bar */}
      <div className="bg-white border border-slate-200 p-3 rounded-2xl shadow-xs flex flex-col lg:flex-row gap-2.5 lg:items-center justify-between">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="relative w-full sm:w-52 lg:flex-1 lg:min-w-[180px] lg:max-w-[260px]">
            <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search project, mauja, khata, deed..."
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

          <div className="w-[calc(50%-4px)] sm:w-36">
            <Select
              size="md"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="!text-xs"
            >
              <option value="ALL">All Projects</option>
              {projects.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-[calc(50%-4px)] sm:w-28">
            <Select
              size="md"
              value={maujaFilter}
              onChange={(e) => setMaujaFilter(e.target.value)}
              className="!text-xs"
            >
              <option value="ALL">All Mauja</option>
              {maujaOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-[calc(33.33%-5px)] sm:w-28">
            <Select
              size="md"
              value={thanaFilter}
              onChange={(e) => setThanaFilter(e.target.value)}
              className="!text-xs"
            >
              <option value="ALL">All Thana</option>
              {thanaOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-[calc(33.33%-5px)] sm:w-28">
            <Select
              size="md"
              value={khataFilter}
              onChange={(e) => setKhataFilter(e.target.value)}
              className="!text-xs"
            >
              <option value="ALL">All Khata</option>
              {khataOptions.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-[calc(33.33%-5px)] sm:w-28">
            <Select
              size="md"
              value={khasraFilter}
              onChange={(e) => setKhasraFilter(e.target.value)}
              className="!text-xs"
            >
              <option value="ALL">All Khesra</option>
              {khasraOptions.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </Select>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-2.5 py-2 text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer flex items-center gap-1 shrink-0"
            >
              <X size={13} /> Reset
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 self-end lg:self-auto shrink-0">
          <button
            type="button"
            onClick={fetchReport}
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

      {/* Report DataTable */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <DataTable
          columns={columns}
          data={filteredRows}
          progressPending={loading}
          pagination
          paginationPerPage={15}
          paginationRowsPerPageOptions={[15, 25, 50, 100]}
          highlightOnHover
          noDataMessage="No purchase/sale area records found."
        />
      </div>
    </div>
  );
};

export default PurchaseSaleAreaReportTab;
