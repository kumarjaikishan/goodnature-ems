import React, { useState, useEffect, useMemo } from 'react';
import { Search, FileSpreadsheet, RefreshCw, X, Eye } from 'lucide-react';
import * as XLSX from 'xlsx';
import api from '@/api/axios';
import { toast } from '@/utils/toast';
import { Select } from '@/components/ui/Select';
import DataTable from '@/components/common/DataTable';
import Modalbox from '@/components/custommodal/Modalbox';

const PurchaseSaleAreaReportTab = ({ projects = [] }) => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [maujaFilter, setMaujaFilter] = useState('ALL');
  const [thanaFilter, setThanaFilter] = useState('ALL');
  const [khataFilter, setKhataFilter] = useState('ALL');
  const [khasraFilter, setKhasraFilter] = useState('ALL');
  const [selectedRow, setSelectedRow] = useState(null);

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

  const groupedRows = useMemo(() => {
    const map = new Map();
    for (const r of filteredRows) {
      const key = [
        r.projectName || '',
        r.thanaNo || '',
        r.maujaName || '',
        r.khataNo || '',
        r.khasraNo || '',
        r.purchaseAgreementDeedNo || '',
      ].join('|');

      const saleAmt = Number(r.saleArea) || 0;
      const hasAlloc =
        (r.customerName && r.customerName !== '-') ||
        (r.saleDeedNo && r.saleDeedNo !== '-') ||
        saleAmt > 0;

      if (!map.has(key)) {
        const purchaseArea = Number(r.purchaseArea) || 0;
        map.set(key, {
          ...r,
          purchaseArea,
          saleArea: saleAmt,
          balanceArea: Math.max(0, Math.round((purchaseArea - saleAmt) * 100) / 100),
          allocations: hasAlloc ? [r] : [],
        });
      } else {
        const existing = map.get(key);
        existing.saleArea = Math.round((existing.saleArea + saleAmt) * 100) / 100;
        existing.balanceArea = Math.max(
          0,
          Math.round((existing.purchaseArea - existing.saleArea) * 100) / 100
        );
        if (hasAlloc) {
          existing.allocations.push(r);
        }
      }
    }
    return Array.from(map.values()).map((row, idx) => ({ ...row, sn: idx + 1 }));
  }, [filteredRows]);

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
        name: 'Sale Area (Dismil)',
        selector: (row) => Number(row.saleArea) || 0,
        cell: (row) => (
          <span className="text-xs font-mono font-semibold text-rose-700">
            {formatArea(row.saleArea)}
          </span>
        ),
        sortable: true,
        width: '140px',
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
      {
        name: 'Action',
        center: true,
        width: '85px',
        cell: (row) => (
          <button
            type="button"
            onClick={() => setSelectedRow(row)}
            title="View Customers & Sale Deeds"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-teal-50 text-teal-700 hover:bg-teal-100 hover:text-teal-900 border border-teal-200 transition cursor-pointer"
          >
            <Eye size={15} />
          </button>
        ),
      },
    ],
    []
  );

  const totals = useMemo(() => {
    return groupedRows.reduce(
      (acc, r) => ({
        purchase: acc.purchase + (Number(r.purchaseArea) || 0),
        sale: acc.sale + (Number(r.saleArea) || 0),
        balance: acc.balance + (Number(r.balanceArea) || 0),
      }),
      { purchase: 0, sale: 0, balance: 0 }
    );
  }, [groupedRows]);

  const modalAllocations = useMemo(() => {
    if (!selectedRow) return [];
    if (Array.isArray(selectedRow.allocations)) {
      return selectedRow.allocations;
    }
    const agrKey = String(selectedRow.purchaseAgreementDeedNo || '').trim();
    const matching =
      agrKey && agrKey !== '-'
        ? rows.filter((r) => String(r.purchaseAgreementDeedNo || '').trim() === agrKey)
        : [selectedRow];
    return matching.filter(
      (r) =>
        (r.customerName && r.customerName !== '-') ||
        (r.saleDeedNo && r.saleDeedNo !== '-') ||
        Number(r.saleArea) > 0
    );
  }, [selectedRow, rows]);

  const handleExportExcel = () => {
    if (groupedRows.length === 0) {
      toast.info('No records available to export');
      return;
    }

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

    const aoa = [['PURCHASE AND SALE AREA REPORT'], headers];
    const merges = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }];
    const mergeCols = [0, 1, 2, 3, 4, 5, 6, 7, 11];
    const roundNum = (n) => Math.round((Number(n) || 0) * 100) / 100;

    groupedRows.forEach((group, groupIdx) => {
      const allocs =
        Array.isArray(group.allocations) && group.allocations.length > 0
          ? group.allocations
          : [{ customerName: '-', saleDeedNo: '-', saleArea: 0 }];
      const startRow = aoa.length;
      const span = allocs.length;

      allocs.forEach((alloc, i) => {
        const isFirst = i === 0;
        aoa.push([
          isFirst ? groupIdx + 1 : null,
          isFirst ? group.projectName || '-' : null,
          isFirst ? group.thanaNo || '-' : null,
          isFirst ? group.maujaName || '-' : null,
          isFirst ? group.khataNo || '-' : null,
          isFirst ? group.khasraNo || '-' : null,
          isFirst ? group.purchaseAgreementDeedNo || '-' : null,
          isFirst ? roundNum(group.purchaseArea) : null,
          alloc.customerName || '-',
          alloc.saleDeedNo || '-',
          roundNum(alloc.saleArea),
          isFirst ? roundNum(group.balanceArea) : null,
        ]);
      });

      if (span > 1) {
        for (const col of mergeCols) {
          merges.push({
            s: { r: startRow, c: col },
            e: { r: startRow + span - 1, c: col },
          });
        }
      }
    });

    const totalRowIndex = aoa.length;
    aoa.push([
      'TOTAL',
      null,
      null,
      null,
      null,
      null,
      null,
      roundNum(totals.purchase),
      null,
      null,
      roundNum(totals.sale),
      roundNum(totals.balance),
    ]);
    merges.push({ s: { r: totalRowIndex, c: 0 }, e: { r: totalRowIndex, c: 6 } });

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!merges'] = merges;
    ws['!cols'] = [
      { wch: 6 },
      { wch: 22 },
      { wch: 11 },
      { wch: 16 },
      { wch: 11 },
      { wch: 12 },
      { wch: 26 },
      { wch: 22 },
      { wch: 24 },
      { wch: 20 },
      { wch: 18 },
      { wch: 22 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Area Report');
    XLSX.writeFile(wb, `Purchase_And_Sale_Area_Report_${new Date().toISOString().split('T')[0]}.xlsx`);
    toast.success(`Exported ${groupedRows.length} agreements to Excel`);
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
            onClick={handleExportExcel}
            disabled={loading || groupedRows.length === 0}
            className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-white border border-slate-200 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <FileSpreadsheet size={14} className="text-emerald-600" />
            Export Excel
          </button>
        </div>
      </div>

      {/* Report DataTable */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs">
          <span className="font-bold text-slate-600 uppercase tracking-wider">
            Summary ({groupedRows.length} {groupedRows.length === 1 ? 'record' : 'records'})
          </span>
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-slate-700">
              Total Purchase: <strong className="font-mono text-slate-900">{formatArea(totals.purchase)} Dismil</strong>
            </span>
            <span className="text-slate-700">
              Total Sale: <strong className="font-mono text-rose-700">{formatArea(totals.sale)} Dismil</strong>
            </span>
            <span className="text-slate-700">
              Total Balance: <strong className="font-mono text-emerald-700">{formatArea(totals.balance)} Dismil</strong>
            </span>
          </div>
        </div>
        <DataTable
          columns={columns}
          data={groupedRows}
          progressPending={loading}
          pagination
          paginationPerPage={15}
          paginationRowsPerPageOptions={[15, 25, 50, 100]}
          highlightOnHover
          noDataMessage="No purchase/sale area records found."
        />
      </div>

      {/* Agreement Customers & Sale Deeds Modal */}
      <Modalbox
        open={Boolean(selectedRow)}
        onClose={() => setSelectedRow(null)}
        title={`Agreement Details — ${selectedRow?.purchaseAgreementDeedNo || '-'}`}
        maxWidth="max-w-3xl"
      >
        {selectedRow && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs">
              <div>
                <span className="text-slate-500 block">Project</span>
                <span className="font-bold text-slate-900">{selectedRow.projectName || '-'}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Mauja / Thana</span>
                <span className="font-bold text-slate-900">
                  {selectedRow.maujaName || '-'} / {selectedRow.thanaNo || '-'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Khata / Khasra</span>
                <span className="font-bold font-mono text-slate-900">
                  {selectedRow.khataNo || '-'} / {selectedRow.khasraNo || '-'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Purchase Area</span>
                <span className="font-bold font-mono text-teal-800">
                  {formatArea(selectedRow.purchaseArea)} Dismil
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Total Customers / Deeds</span>
                <span className="font-bold text-slate-900">{modalAllocations.length}</span>
              </div>
            </div>

            {modalAllocations.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                No customer or sale deed allocated to this agreement yet.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-teal-900 text-white">
                      <th className="py-2.5 px-3 font-bold">S.N</th>
                      <th className="py-2.5 px-3 font-bold">Customer Name</th>
                      <th className="py-2.5 px-3 font-bold">Sale Deed No</th>
                      <th className="py-2.5 px-3 font-bold text-right">Sale Area (Dismil)</th>
                      <th className="py-2.5 px-3 font-bold text-right">Balance Area (Dismil)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {modalAllocations.map((item, i) => (
                      <tr key={`${item.saleDeedNo}-${i}`} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-semibold text-slate-600">{i + 1}</td>
                        <td className="py-2 px-3 font-semibold text-slate-900">{item.customerName || '-'}</td>
                        <td className="py-2 px-3 font-mono text-slate-700">{item.saleDeedNo || '-'}</td>
                        <td className="py-2 px-3 font-mono font-semibold text-rose-700 text-right">
                          {formatArea(item.saleArea)}
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-emerald-700 text-right">
                          {formatArea(item.balanceArea)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modalbox>
    </div>
  );
};

export default PurchaseSaleAreaReportTab;
