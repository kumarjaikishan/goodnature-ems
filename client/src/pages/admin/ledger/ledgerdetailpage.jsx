import { useEffect, useState } from 'react';
import { useParams, useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { apiClient } from '../../../utils/apiClient';
import DataTable from '@/components/common/DataTable';
import DateInput from '@/components/ui/DateInput';
import { toast } from '../../../utils/toast';
import dayjs from 'dayjs';
import { getLedgerColumns } from './ledgerhelper';
import { hasPermission } from '../../../utils/CheckPermission';
import Modalbox from '../../../components/custommodal/Modalbox';
import { useCustomStyles } from '../attandence/attandencehelper';
import { cloudinaryUrl } from '../../../utils/imageurlsetter';
import { useSelector } from 'react-redux';
import {
    RotateCcw, Download, ArrowLeft, Plus, CreditCard, ShieldCheck
} from 'lucide-react';
import { swal } from '../../../utils/confirmDialog';
import PayLedgerModal from './PayLedgerModal';
import Button from '@/components/ui/Button';

const LedgerDetailPage = () => {
    const { id: ledgerId } = useParams();
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const location = useLocation();
    const fallbackSponsorEntries = location.state?.sponsorEntries || null;
    const [loading, setLoading] = useState(false);
    const [payModalOpen, setPayModalOpen] = useState(false);

    const { employee } = useSelector((state) => state.user);

    const ledgerName = searchParams.get('name') || 'Account Ledger';
    const profile = decodeURIComponent(searchParams.get("profileimage") || '');
    const empId = searchParams.get('empid');
    const ledgerType = searchParams.get('ledgertype') || 'employee';

    const [entries, setEntries] = useState([]);
    const [filtered, setFiltered] = useState([]);

    const [filterYear, setFilterYear] = useState('all');
    const [filterMonth, setFilterMonth] = useState('all');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');

    const [totalDebit, setTotalDebit] = useState(0);
    const [totalCredit, setTotalCredit] = useState(0);
    const [totalBalance, setTotalBalance] = useState(0);

    const init = {
        date: dayjs().format('YYYY-MM-DD'),
        particular: "",
        debit: "",
        credit: ""
    };
    const [open, setOpen] = useState(false);
    const [editIndex, setEditIndex] = useState(null);
    const [entry, setEntry] = useState(init);
    const [savingEntry, setSavingEntry] = useState(false);

    useEffect(() => {
        fetchEnteries();
    }, [ledgerId]);

    useEffect(() => {
        if (!entries) return;

        const filteredData = entries.filter(e => {
            const d = dayjs(e.date);
            const yearMatch = filterYear !== 'all' ? d.year() === Number(filterYear) : true;
            const monthMatch = filterMonth !== "all" ? (d.month() + 1) === Number(filterMonth) : true;
            
            let dateRangeMatch = true;
            if (startDate && endDate) {
                const dateStr = d.format('YYYY-MM-DD');
                dateRangeMatch = dateStr >= startDate && dateStr <= endDate;
            } else if (startDate) {
                const dateStr = d.format('YYYY-MM-DD');
                dateRangeMatch = dateStr >= startDate;
            } else if (endDate) {
                const dateStr = d.format('YYYY-MM-DD');
                dateRangeMatch = dateStr <= endDate;
            }

            return yearMatch && monthMatch && dateRangeMatch;
        });

        setFiltered(filteredData);

        const debit = filteredData.reduce((sum, e) => sum + (e.debit || 0), 0);
        const credit = filteredData.reduce((sum, e) => sum + (e.credit || 0), 0);
        const balance = credit - debit;

        setTotalDebit(debit);
        setTotalCredit(credit);
        setTotalBalance(balance);
    }, [entries, filterYear, filterMonth, startDate, endDate]);

    const fetchEnteries = async () => {
        if (Array.isArray(fallbackSponsorEntries)) {
            setEntries(fallbackSponsorEntries);
            return;
        }
        setLoading(true);
        try {
            if (employee?.role === 'sponsor' && ['branch_partner', 'partner', 'associate'].includes(ledgerType)) {
                const targetSponsorId = employee?.id || employee?._id || ledgerId;
                const spRes = await apiClient({ url: `plots/sponsors/${targetSponsorId}/ledger` });
                const mapped = (spRes.data?.transactions || []).map((tx, idx) => ({
                    _id: tx.id || tx._id || `tx-${idx}`,
                    date: tx.date,
                    particular: tx.particular || tx.description || tx.roleLabel || 'Commission Entry',
                    credit: Number(tx.credit || 0),
                    debit: Number(tx.debit || 0),
                    balance: Number(tx.balance || 0),
                    entryType: tx.category === 'COMMISSION_FIXED' || tx.category === 'INCENTIVE' ? 'AUTO_COMMISSION' : tx.type,
                }));
                setEntries(mapped);
                return;
            }
            const data = await apiClient({
                url: `entries/${ledgerId}`
            });
            setEntries(data.entries || []);
        } catch (err) {
            console.error('Error fetching entries:', err);
            if (['branch_partner', 'partner', 'associate'].includes(ledgerType)) {
                try {
                    const targetSponsorId = employee?.id || employee?._id || ledgerId;
                    const spRes = await apiClient({ url: `plots/sponsors/${targetSponsorId}/ledger` });
                    const mapped = (spRes.data?.transactions || []).map((tx, idx) => ({
                        _id: tx.id || tx._id || `tx-${idx}`,
                        date: tx.date,
                        particular: tx.particular || tx.description || tx.roleLabel || 'Commission Entry',
                        credit: Number(tx.credit || 0),
                        debit: Number(tx.debit || 0),
                        balance: Number(tx.balance || 0),
                        entryType: tx.category === 'COMMISSION_FIXED' || tx.category === 'INCENTIVE' ? 'AUTO_COMMISSION' : tx.type,
                    }));
                    setEntries(mapped);
                } catch (spErr) {
                    console.error('Fallback sponsor ledger fetch failed:', spErr);
                }
            }
        } finally {
            setLoading(false);
        }
    };

    const resetFilters = () => {
        setFilterYear('all');
        setFilterMonth('all');
        setStartDate('');
        setEndDate('');
    };

    const handleDeleteEntry = async (idx) => {
        if (!canDeleteEntry) {
            toast.error("Permission denied: You are not authorized to delete transaction entries");
            return;
        }
        swal({
            title: `Are you sure you want to delete this entry?`,
            text: 'Once deleted, this transaction cannot be recovered.',
            icon: "warning",
            buttons: true,
            dangerMode: true,
        }).then(async (proceed) => {
            if (proceed) {
                try {
                    const data = await apiClient({
                        url: `ledgerentry/${idx}`,
                        method: "DELETE"
                    });
                    toast.success(data.message || 'Entry deleted successfully');
                    fetchEnteries();
                } catch (err) {
                    console.error('Error deleting entry:', err);
                    const errMsg = err.message || err.payload?.message || 'Failed to delete transaction entry';
                    toast.error(errMsg);
                }
            }
        });
    };

    const exportCSV = () => {
        const headers = ["S.No", "Date", "Particular", "Credit", "Debit", "Balance"];
        const rows = filtered.map((e, idx) => [
            idx + 1,
            dayjs(e.date).format('YYYY-MM-DD'),
            `"${(e.particular || '').replace(/"/g, '""')}"`,
            e.credit || 0,
            e.debit || 0,
            e.balance || 0
        ]);
        const csv = [headers, ...rows].map(r => r.join(",")).join("\n");
        const blob = new Blob([csv], { type: "text/csv" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${ledgerName.replace(/\s+/g, '_')}_ledger.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const saveEntry = async (e) => {
        if (e) e.preventDefault();
        if (savingEntry) return;

        if (editIndex && !canEditEntry) {
            toast.error("Permission denied: You are not authorized to update transaction entries");
            return;
        }
        if (!editIndex && !canCreateEntry) {
            toast.error("Permission denied: You are not authorized to create transaction entries");
            return;
        }
        if (!entry.particular || entry.particular.trim() === '') {
            toast.warn("Particular field can't be blank");
            return;
        }

        const debitStr = entry.debit?.toString().trim();
        const creditStr = entry.credit?.toString().trim();

        if (debitStr === '' && creditStr === '') {
            toast.warn("At least one value needed: Debit or Credit");
            return;
        }

        const debit = parseFloat(debitStr || 0);
        const credit = parseFloat(creditStr || 0);

        if (debit && credit) {
            toast.warn("Only one of Debit or Credit is allowed");
            return;
        }

        try {
            setSavingEntry(true);
            const payload = {
                ...entry,
                date: new Date(entry.date),
                ledgerId: ledgerId,
                debit: debit || 0,
                credit: credit || 0
            };

            const data = await apiClient({
                url: editIndex ? `ledgerentry/${editIndex}` : "ledgerentry",
                method: editIndex ? "PUT" : "POST",
                body: payload
            });

            toast.success(data.message || 'Entry saved successfully');
            setEditIndex(null);
            setOpen(false);
            setEntry(init);
            fetchEnteries();
        } catch (error) {
            console.error('Error saving entry:', error);
            const errMsg = error.message || error.payload?.message || 'Failed to save transaction entry';
            toast.error(errMsg);
        } finally {
            setSavingEntry(false);
        }
    };

    const handleEditEntry = (entryItem) => {
        if (!canEditEntry) {
            toast.error("Permission denied: You are not authorized to edit this transaction entry");
            return;
        }
        const formattedDate = new Date(entryItem.date).toISOString().split("T")[0];
        setEntry({
            date: formattedDate,
            particular: entryItem.particular || '',
            debit: entryItem.debit > 0 ? entryItem.debit.toString() : "",
            credit: entryItem.credit > 0 ? entryItem.credit.toString() : ""
        });
        setEditIndex(entryItem._id);
        setOpen(true);
    };

    const { user: authUser } = useSelector((state) => state.auth || {});
    const currentUser = useSelector((state) => state.user?.profile || state.user || {});
    const userProfile = useSelector((state) => state.user?.profile || state.auth?.user || state.user);
    const isSponsorUser = currentUser?.role === 'sponsor' || authUser?.role === 'sponsor';
    const isSuperAdmin = ['superadmin', 'grant', 'developer'].includes(userProfile?.role?.toLowerCase());

    const getLedgerPermissionResource = (type, id, name = '') => {
        const lowerName = (name || '').toLowerCase();
        if (type === 'user_cash' || type === 'cash' || lowerName.includes('cash ledger') || lowerName.includes('(cash)')) return 'cash_ledger';
        if (type === 'bank' || lowerName.includes('bank account') || lowerName.includes('(bank)')) return 'bank_ledger';
        if (type === 'employee') return 'employee_ledger';
        if (type === 'kisan') return 'kisan_ledger';
        if (type === 'branch_partner' || (id && (id.startsWith('BR-') || id.startsWith('BRP-')))) return 'branch_ledger';
        if (type === 'associate' || (id && id.startsWith('BA-'))) return 'associate_ledger';
        if (type === 'partner' || (id && id.startsWith('BP-'))) return 'partner_ledger';
        if (type === 'sponsor') {
            if (id && id.startsWith('BA-')) return 'associate_ledger';
            if (id && id.startsWith('BP-')) return 'partner_ledger';
            if (id && (id.startsWith('BR-') || id.startsWith('BRP-'))) return 'branch_ledger';
            return ['associate_ledger', 'partner_ledger', 'branch_ledger'];
        }
        return 'ledger';
    };

    const checkLedgerActionPermission = (actionNum) => {
        if (isSuperAdmin) return true;
        // 1. Direct ledger_entry permission
        if (hasPermission(userProfile, 'ledger_entry', actionNum)) return true;
        // 2. Master ledger overview permission
        if (hasPermission(userProfile, 'ledger', actionNum)) return true;
        // 3. Specific ledger module permission (e.g. cash_ledger, bank_ledger, associate_ledger, etc.)
        const specificResource = getLedgerPermissionResource(ledgerType, empId, ledgerName);
        return hasPermission(userProfile, specificResource, actionNum);
    };

    const canCreateEntry = checkLedgerActionPermission(2);
    const canEditEntry = checkLedgerActionPermission(3);
    const canDeleteEntry = checkLedgerActionPermission(4);

    return (
        <div className="p-4 sm:p-6 bg-slate-50 min-h-screen space-y-5 max-w-7xl mx-auto">
            {/* ── Top Header & Profile Banner ── */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div className="flex items-center gap-4">
                    {profile && profile !== 'null' && profile !== 'undefined' ? (
                        <img
                            src={cloudinaryUrl(profile, { format: "webp", width: 100, height: 100 })}
                            alt={ledgerName}
                            className="w-[52px] h-[52px] rounded-full object-cover border border-slate-200"
                        />
                    ) : (
                        <div className="w-[52px] h-[52px] rounded-full bg-teal-700 text-white flex items-center justify-center text-lg font-bold border border-slate-200">
                            {ledgerName.charAt(0).toUpperCase()}
                        </div>
                    )}

                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h1 className="text-xl font-bold text-slate-800 tracking-tight">
                                {ledgerName}
                            </h1>
                            <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                (ledgerType === 'branch_partner' || empId?.startsWith('BR-') || empId?.startsWith('BRP-'))
                                    ? 'bg-purple-50 text-purple-800 border-purple-200'
                                    : (ledgerType === 'associate' || empId?.startsWith('BA-'))
                                    ? 'bg-blue-50 text-blue-800 border-blue-200'
                                    : (ledgerType === 'partner' || empId?.startsWith('BP-') || ledgerType === 'sponsor')
                                    ? 'bg-teal-50 text-teal-800 border-teal-200'
                                    : ledgerType === 'employee'
                                    ? 'bg-teal-50 text-teal-800 border-teal-200'
                                    : ledgerType === 'kisan'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}>
                                {(ledgerType === 'branch_partner' || empId?.startsWith('BR-') || empId?.startsWith('BRP-'))
                                    ? 'Branch Partner'
                                    : (ledgerType === 'associate' || empId?.startsWith('BA-'))
                                    ? 'Business Associate'
                                    : (ledgerType === 'partner' || empId?.startsWith('BP-') || ledgerType === 'sponsor')
                                    ? 'Business Partner'
                                    : ledgerType === 'employee'
                                    ? 'Employee'
                                    : ledgerType === 'kisan'
                                    ? 'Seller'
                                    : ledgerType === 'user_cash' || ledgerType === 'cash'
                                    ? 'Cash Account'
                                    : ledgerType === 'bank'
                                    ? 'Bank Account'
                                    : 'General Ledger'}
                            </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 mt-1 font-medium">
                            {empId && empId !== 'null' && (
                                <span className="flex items-center gap-1 font-mono">
                                    <ShieldCheck size={14} className="text-slate-400" />
                                    ID: <strong className="text-slate-700">{empId}</strong>
                                </span>
                            )}
                            <span>Total Transactions: <strong className="text-slate-700 font-semibold">{filtered.length}</strong></span>
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-2.5 w-full md:w-auto flex-wrap">
                    {!isSponsorUser && (
                        <>
                            <button
                                onClick={() => navigate(-1)}
                                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                            >
                                <ArrowLeft size={15} /> Back
                            </button>
                            <button
                                onClick={() => setPayModalOpen(true)}
                                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                            >
                                <CreditCard size={15} /> Pay / Issue Voucher
                            </button>
                            {canCreateEntry && (
                                <button
                                    onClick={() => { setOpen(true); setEditIndex(null); setEntry(init); }}
                                    className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                                >
                                    <Plus size={15} /> Add Entry
                                </button>
                            )}
                        </>
                    )}
                    <button
                        onClick={exportCSV}
                        className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                    >
                        <Download size={15} /> Export CSV
                    </button>
                </div>
            </div>

            {/* ── Summary Financial Metrics Cards (Classic Style) ── */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {/* Total Credit */}
                <div className="bg-teal-50/60 border border-teal-300 border-dashed rounded-xl px-5 py-3.5 text-center shadow-2xs">
                    <p className="text-xs font-semibold text-slate-600">Total Credit</p>
                    <div className="my-2 border-t border-teal-200" />
                    <p className="text-xl font-bold text-emerald-700 font-mono">
                        {totalCredit.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ₹
                    </p>
                </div>

                {/* Total Debit */}
                <div className="bg-teal-50/60 border border-teal-300 border-dashed rounded-xl px-5 py-3.5 text-center shadow-2xs">
                    <p className="text-xs font-semibold text-slate-600">Total Debit</p>
                    <div className="my-2 border-t border-teal-200" />
                    <p className="text-xl font-bold text-rose-700 font-mono">
                        {totalDebit.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ₹
                    </p>
                </div>

                {/* Net Balance */}
                <div className="bg-teal-50/60 border border-teal-300 border-dashed rounded-xl px-5 py-3.5 text-center shadow-2xs">
                    <p className="text-xs font-semibold text-slate-600">Net Balance</p>
                    <div className="my-2 border-t border-teal-200" />
                    <p className={`text-xl font-bold font-mono ${totalBalance < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                        {totalBalance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₹
                    </p>
                </div>
            </div>

            {/* ── Filter Toolbar ── */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3.5 w-full sm:w-auto">
                    {/* Year Filter */}
                    <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-600 whitespace-nowrap">Year:</span>
                        <select
                            value={filterYear}
                            onChange={(e) => setFilterYear(e.target.value)}
                            className="h-9 px-3 bg-white border border-slate-300 focus:border-teal-600 focus:ring-2 focus:ring-teal-100 outline-none rounded-lg text-xs font-medium text-slate-800 transition cursor-pointer"
                        >
                            <option value="all">All Years</option>
                            {[...new Set(entries.map((e) => dayjs(e.date).year()))].map((y) => (
                                <option key={y} value={y}>{y}</option>
                            ))}
                        </select>
                    </div>

                    {/* Month Filter */}
                    <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-600 whitespace-nowrap">Month:</span>
                        <select
                            value={filterMonth}
                            onChange={(e) => setFilterMonth(e.target.value)}
                            className="h-9 px-3 bg-white border border-slate-300 focus:border-teal-600 focus:ring-2 focus:ring-teal-100 outline-none rounded-lg text-xs font-medium text-slate-800 transition cursor-pointer"
                        >
                            <option value="all">All Months</option>
                            {Array.from({ length: 12 }, (_, i) => (
                                <option key={i} value={i + 1}>{dayjs().month(i).format("MMMM")}</option>
                            ))}
                        </select>
                    </div>

                    {/* Date Range: From */}
                    <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-600 whitespace-nowrap">From:</span>
                        <div className="w-36">
                            <DateInput
                                size="md"
                                placeholder="Select date"
                                className="text-xs"
                                value={startDate}
                                onChange={(e) => {
                                    const val = e?.target?.value !== undefined ? e.target.value : e;
                                    setStartDate(val);
                                }}
                            />
                        </div>
                    </div>

                    {/* Date Range: To */}
                    <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-600 whitespace-nowrap">To:</span>
                        <div className="w-36">
                            <DateInput
                                size="md"
                                placeholder="Select date"
                                className="text-xs"
                                value={endDate}
                                onChange={(e) => {
                                    const val = e?.target?.value !== undefined ? e.target.value : e;
                                    setEndDate(val);
                                }}
                            />
                        </div>
                    </div>

                    {(filterYear !== 'all' || filterMonth !== 'all' || startDate || endDate) && (
                        <button
                            onClick={resetFilters}
                            className="h-9 px-3 text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200/60 rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                        >
                            <RotateCcw size={13} /> Reset
                        </button>
                    )}
                </div>
            </div>

            {/* ── Transaction Entries Table ── */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
                <DataTable
                    columns={getLedgerColumns(handleEditEntry, handleDeleteEntry, employee, navigate, isSponsorUser, { canEdit: canEditEntry, canDelete: canDeleteEntry })}
                    data={filtered || []}
                    progressPending={loading}
                    pagination
                    customStyles={useCustomStyles()}
                    highlightOnHover
                    noDataComponent={
                        <div className="p-12 text-center text-slate-400 text-xs italic font-medium">
                            No ledger transactions found matching the filter criteria.
                        </div>
                    }
                    paginationPerPage={15}
                    paginationRowsPerPageOptions={[10, 15, 25, 50, 100]}
                    paginationComponentOptions={{
                        rowsPerPageText: 'Rows per page:',
                    }}
                />
            </div>

            {/* ── Modal - Add/Edit Transaction Entry ── */}
            <Modalbox
                open={open}
                onClose={() => {
                    if (savingEntry) return;
                    setOpen(false);
                    setEditIndex(null);
                }}
                size="md"
                outside={false}
                title={editIndex !== null ? "Edit Transaction Entry" : "Add Transaction Entry"}
                subtitle="Record a debit or credit entry in this account ledger."
                footer={
                    <div className="flex items-center justify-end gap-2 w-full">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={savingEntry}
                            onClick={() => { setOpen(false); setEntry(init); setEditIndex(null); }}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            loading={savingEntry}
                            disabled={savingEntry}
                            onClick={saveEntry}
                        >
                            {editIndex !== null ? "Update Entry" : "Save Entry"}
                        </Button>
                    </div>
                }
            >
                <form onSubmit={saveEntry} className="flex flex-col gap-3.5 pt-1">
                    <DateInput
                        label="Transaction Date"
                        size="sm"
                        value={entry.date || ''}
                        onChange={(e) => {
                            const val = e?.target?.value !== undefined ? e.target.value : e;
                            setEntry({ ...entry, date: val });
                        }}
                        required
                    />

                    <div className="flex flex-col gap-1">
                        <label className="text-xs font-semibold text-slate-700">Particular / Description <span className="text-red-500 font-bold">*</span></label>
                        <textarea
                            rows={2}
                            className="w-full p-2.5 bg-white border border-slate-300 focus:ring-2 focus:ring-teal-600 outline-none rounded-xl text-xs font-medium text-slate-800 resize-none"
                            placeholder="Enter transaction details or notes..."
                            value={entry.particular || ''}
                            onChange={(e) => setEntry({ ...entry, particular: e.target.value })}
                            required
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                            <label className="text-xs font-semibold text-rose-700">Debit Amount (₹)</label>
                            <input
                                type="number"
                                step="any"
                                placeholder="0.00"
                                className="h-9 px-3 bg-white border border-slate-300 focus:ring-2 focus:ring-rose-500 outline-none rounded-xl text-xs font-mono font-bold text-rose-700"
                                value={entry.debit || ''}
                                onChange={(e) => setEntry({ ...entry, debit: e.target.value, credit: "" })}
                            />
                        </div>

                        <div className="flex flex-col gap-1">
                            <label className="text-xs font-semibold text-emerald-700">Credit Amount (₹)</label>
                            <input
                                type="number"
                                step="any"
                                placeholder="0.00"
                                className="h-9 px-3 bg-white border border-slate-300 focus:ring-2 focus:ring-emerald-500 outline-none rounded-xl text-xs font-mono font-bold text-emerald-700"
                                value={entry.credit || ''}
                                onChange={(e) => setEntry({ ...entry, credit: e.target.value, debit: "" })}
                            />
                        </div>
                    </div>
                </form>
            </Modalbox>

            {/* Pay Ledger / Issue Voucher Modal */}
            <PayLedgerModal
                open={payModalOpen}
                onClose={() => setPayModalOpen(false)}
                ledger={{
                    _id: ledgerId,
                    name: ledgerName,
                    netBalance: totalBalance,
                    empId: empId,
                    profileImage: profile,
                    ledgerType: ledgerType
                }}
                onSuccess={() => fetchEnteries()}
            />
        </div>
    );
};

export default LedgerDetailPage;



