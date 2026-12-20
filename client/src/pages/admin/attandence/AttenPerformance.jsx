import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useReactToPrint } from 'react-to-print';
import { apiClient } from '../../../utils/apiClient';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import isSameOrBefore from 'dayjs/plugin/isSameOrBefore';
import DataTable from '@/components/common/DataTable';
import PageLoader from '@/components/common/PageLoader';
import DateInput from '@/components/ui/DateInput';
import Select from '@/components/ui/Select';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import Modal from '@/components/ui/Modal';
import { useSelector } from 'react-redux';
import { RotateCcw, Clock, Info, MessageSquareWarning, User, Printer, FileText, FileSpreadsheet } from 'lucide-react';
import EmployeeProfileCard from '../../../components/performanceCard';
import PerformancePrintSheet from './PerformancePrintSheet';
import { useCustomStyles } from './attandencehelper';
import { swal } from '../../../utils/confirmDialog';
import { calculateDayByDayOTShort } from '../../../utils/shiftRateHelper';
import { cloudinaryUrl } from '../../../utils/imageurlsetter';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(isSameOrBefore);

const initialHell = {
    present: [],
    absent: [],
    leave: [],
    holiday: [],
    short: [],
    overtime: [],
    weeklyoffwork: [],
    latearrival: [],
    earlyarrival: [],
    earlyLeave: [],
    lateleave: [],
    shorttimemin: 0,
    overtimemin: 0,
    weeklyoffworkmin: 0,
    overtimesalary: 0,
    overtimeBreakdown: null,
};

const AttenPerformance = () => {
    const { userid } = useParams();
    const navigate = useNavigate();
    const printRef = useRef(null);
    const [searchParams, setSearchParams] = useSearchParams();
    const customStyles = useCustomStyles();
    const { company, employee: reduxEmployees, profile, branch: reduxBranches } = useSelector((state) => state.user);

    const [user, setuser] = useState(null);
    const [employee, setemployee] = useState({});
    const [attandence, setattandence] = useState([]);
    const [periodRules, setPeriodRules] = useState(null);
    const [loading, setLoading] = useState(false);
    const [employeeList, setEmployeeList] = useState([]);
    const [branchList, setBranchList] = useState([]);
    const [selectedBranch, setSelectedBranch] = useState('all');

    const queryMonth = searchParams.get('month');
    const queryYear = searchParams.get('year');

    const [selectedYear, setSelectedYear] = useState(queryYear ? parseInt(queryYear, 10) : dayjs().year());
    const [selectedMonth, setSelectedMonth] = useState(queryMonth ? parseInt(queryMonth, 10) : dayjs().month() + 1);
    const [statusFilter, setStatusFilter] = useState('all');
    const [typeFilter, setTypeFilter] = useState('all');
    const [timeFilter, setTimeFilter] = useState('all');
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [showPrintModal, setShowPrintModal] = useState(false);
    const [includeDailyLog, setIncludeDailyLog] = useState(true);
    const [pendingPrint, setPendingPrint] = useState(false);

    const currentYear = dayjs().year();
    const yearOptions = useMemo(
        () => Array.from({ length: 8 }, (_, i) => currentYear + 1 - i),
        [currentYear]
    );
    const monthOptions = useMemo(
        () =>
            Array.from({ length: 12 }, (_, i) => ({
                label: dayjs().month(i).format('MMMM'),
                value: i + 1,
            })),
        []
    );

    // Fetch branches if not available in Redux
    useEffect(() => {
        if (reduxBranches && reduxBranches.length > 0) {
            setBranchList(reduxBranches);
        } else {
            apiClient({ url: 'branchlist' })
                .then((res) => {
                    const list = res.list || res.branches || res.data || (Array.isArray(res) ? res : []);
                    setBranchList(list);
                })
                .catch((err) => {
                    console.error('Failed to load branches:', err);
                });
        }
    }, [reduxBranches]);

    // Fetch employee list for selector
    useEffect(() => {
        if (reduxEmployees && reduxEmployees.length > 0) {
            setEmployeeList((reduxEmployees || []).filter((e) => {
                const assignedIds = Array.isArray(profile?.assignedEmployeeIds) ? profile.assignedEmployeeIds.map(String) : [];
                return (profile?.role !== 'superadmin' && profile?.role !== 'developer' && assignedIds.length > 0)
                    ? assignedIds.includes(String(e._id || e.id))
                    : true;
            }));
        } else {
            apiClient({ url: 'getemployee' })
                .then((res) => {
                    const list = res.list || res.employees || res.data || (Array.isArray(res) ? res : []);
                    setEmployeeList(list.filter((e) => {
                        const assignedIds = Array.isArray(profile?.assignedEmployeeIds) ? profile.assignedEmployeeIds.map(String) : [];
                        return (profile?.role !== 'superadmin' && profile?.role !== 'developer' && assignedIds.length > 0)
                            ? assignedIds.includes(String(e._id || e.id))
                            : true;
                    }));
                })
                .catch((err) => {
                    console.error('Failed to load employee list:', err);
                });
        }
    }, [reduxEmployees, profile?.role, profile?.assignedEmployeeIds]);

    // Slug helper
    const toSlug = (text = '') => {
        return String(text)
            .toLowerCase()
            .trim()
            .replace(/[^\w\s-]/g, '')
            .replace(/[\s_-]+/g, '-')
            .replace(/^-+|-+$/g, '');
    };

    // Branch options for Select dropdown
    const branchDropdownOptions = useMemo(() => {
        const base = [{ label: 'All Branches', value: 'all' }];
        if (Array.isArray(branchList)) {
            branchList.forEach((b) => {
                base.push({
                    label: b.name || b.branchName || 'Branch',
                    value: String(b._id || b.id),
                });
            });
        }
        return base;
    }, [branchList]);

    // Filter employee list by selected branch
    const filteredEmployeeList = useMemo(() => {
        const assignedIds = Array.isArray(profile?.assignedEmployeeIds)
            ? profile.assignedEmployeeIds.map(String)
            : [];
        const hasEmpRestriction = profile?.role !== 'superadmin' && profile?.role !== 'developer' && assignedIds.length > 0;

        return employeeList.filter((emp) => {
            if (hasEmpRestriction && !assignedIds.includes(String(emp._id || emp.id))) {
                return false;
            }
            if (selectedBranch === 'all') return true;
            const empBranchId = emp?.branchId?._id || emp?.branchId?.id || emp?.branchId;
            return String(empBranchId) === String(selectedBranch);
        });
    }, [employeeList, selectedBranch, profile?.role, profile?.assignedEmployeeIds]);

    // Format filtered employee options for SearchableSelect
    // Value MUST be unique (empId, userid._id, or _id) to prevent employees with the same name from colliding
    const employeeOptions = useMemo(() => {
        return filteredEmployeeList.map((emp) => {
            const empName = emp?.userid?.name || emp?.name || 'Unnamed';
            const uniqueId = String(emp?.empId || emp?.userid?._id || emp?._id || '');
            const branchName = emp?.branchId?.name || (typeof emp?.branchId === 'string' && !emp.branchId.match(/^[0-9a-fA-F]{24}$/) ? emp.branchId : '');
            const desig = emp?.designation || '';
            const sub = [desig, branchName].filter(Boolean).join(' • ');

            return {
                label: empName,
                value: uniqueId,
                empId: emp?.empId || '',
                rawUserId: String(emp?.userid?._id || emp?.userid || ''),
                rawEmpDocId: String(emp?._id || ''),
                nameSlug: toSlug(empName),
                profileimage: emp?.profileimage || '',
                subtitle: sub ? `(${sub})` : '',
            };
        });
    }, [filteredEmployeeList]);

    // Match the employee currently in URL against the full employeeList
    const matchedEmployeeInUrl = useMemo(() => {
        if (!userid || !employeeList.length) return null;
        return employeeList.find((emp) => {
            const empName = emp?.userid?.name || emp?.name || '';
            const rawId = String(emp?.userid?._id || emp?.userid || emp?._id || '');
            const empDocId = String(emp?._id || '');
            const empIdCode = String(emp?.empId || '');
            const slug = toSlug(empName);

            // Exact ID matches take highest precedence
            if (rawId === userid || empDocId === userid || empIdCode.toLowerCase() === userid.toLowerCase()) {
                return true;
            }
            // Fallback for legacy slug match
            return slug === userid;
        });
    }, [userid, employeeList]);

    // Auto-sync selectedBranch if URL employee has a branch
    useEffect(() => {
        if (matchedEmployeeInUrl && selectedBranch === 'all') {
            const bId = matchedEmployeeInUrl?.branchId?._id || matchedEmployeeInUrl?.branchId?.id || matchedEmployeeInUrl?.branchId;
            if (bId && typeof bId === 'string' && bId.match(/^[0-9a-fA-F]{24}$/)) {
                setSelectedBranch(bId);
            }
        }
    }, [matchedEmployeeInUrl, selectedBranch]);

    const handleEmployeeChange = (newVal) => {
        if (!newVal) {
            navigate('/dashboard/performance');
            return;
        }
        const currentParams = new URLSearchParams(searchParams);
        const searchString = currentParams.toString() ? `?${currentParams.toString()}` : '';
        navigate(`/dashboard/performance/${newVal}${searchString}`);
    };

    // Selected value for SearchableSelect: strictly resolves to the single unique value of the matched employee
    const selectedEmployeeValue = useMemo(() => {
        if (!userid) return '';
        if (matchedEmployeeInUrl) {
            const uniqueVal = String(matchedEmployeeInUrl?.empId || matchedEmployeeInUrl?.userid?._id || matchedEmployeeInUrl?._id || '');
            const foundInOptions = employeeOptions.find(opt => opt.value === uniqueVal);
            return foundInOptions ? foundInOptions.value : uniqueVal;
        }
        return userid;
    }, [employeeOptions, matchedEmployeeInUrl, userid]);

    const setting = useMemo(() => {
        if (!company) return null;

        if (employee?.branchId?.defaultsetting === false) {
            return {
                attendanceRules: employee?.branchId?.setting?.attendanceRules,
                workingMinutes: employee?.branchId?.setting?.workingMinutes,
                weeklyOffs: employee?.branchId?.setting?.weeklyOffs || [],
            };
        }

        return {
            attendanceRules: company?.attendanceRules,
            workingMinutes: company?.workingMinutes,
            weeklyOffs: company?.weeklyOffs || [],
        };
    }, [company, employee]);

    useEffect(() => {
        const next = new URLSearchParams(searchParams);
        next.set('year', String(selectedYear));
        next.set('month', String(selectedMonth));
        if (next.toString() !== searchParams.toString()) {
            setSearchParams(next, { replace: true });
        }
    }, [selectedYear, selectedMonth, searchParams, setSearchParams]);

    useEffect(() => {
        if (!userid) {
            setemployee({});
            setuser(null);
            setattandence([]);
            setPeriodRules(null);
            setLoading(false);
            return;
        }

        let ignore = false;

        const fetchPerformanceData = async () => {
            try {
                setLoading(true);
                setPeriodRules(null);
                // If we resolved an exact employee document from employeeList, pass its exact ID so backend never ambiguously regexes
                const resolvedUserId = matchedEmployeeInUrl
                    ? (matchedEmployeeInUrl.userid?._id || matchedEmployeeInUrl._id || matchedEmployeeInUrl.empId || userid)
                    : userid;
                const params = { userid: resolvedUserId };
                if (selectedMonth !== 'all') params.month = selectedMonth;
                if (selectedYear !== 'all') params.year = selectedYear;

                const result = await apiClient({
                    url: 'employeeAttandence',
                    params,
                });

                if (ignore) return;
                setemployee(result?.employee || {});
                setuser(result?.user || null);
                setattandence(result?.attandence || []);
                setPeriodRules(result?.periodRules || null);
            } catch (err) {
                if (ignore) return;
                console.error('Failed to fetch performance data:', err);
                if (err?.status === 403) {
                    swal({
                        title: 'Access Denied',
                        text: err?.payload?.message || 'You are not authorized to access this data.',
                        icon: 'warning',
                    });
                    navigate('/');
                }
            } finally {
                if (!ignore) {
                    setLoading(false);
                }
            }
        };

        fetchPerformanceData();

        return () => {
            ignore = true;
        };
    }, [userid, selectedMonth, selectedYear, navigate]);

    const weeklyOffsList = useMemo(() => {
        if (!setting?.weeklyOffs) return [];
        return setting.weeklyOffs;
    }, [setting]);

    const normalizedAttendance = useMemo(() => {
        if (!attandence?.length) return [];

        return attandence.map((entry) => {
            const dateObj = dayjs.utc(entry.date);
            const dateKey = dateObj.format('YYYY-MM-DD');
            const dayOfWeek = dateObj.day();

            const isPresent = entry.status === 'present' || entry.status === 'half day';
            const isWeeklyOffDay = weeklyOffsList.includes(dayOfWeek) || entry.dayType === 'weekoff' || (entry.weeklyOffMinutes && entry.weeklyOffMinutes > 0) || (entry.remarks && entry.remarks.includes("weekly off"));
            const isHolidayDay = entry.dayType === 'holiday';

            const isWeeklyOffWork = (isPresent || entry.status === 'weekly off' || (entry.workingMinutes > 0)) && isWeeklyOffDay && (entry.workingMinutes > 0 || (entry.weeklyOffMinutes && entry.weeklyOffMinutes > 0));

            const isOvertime = isPresent && !isWeeklyOffDay && (
                isHolidayDay ? (entry.workingMinutes > 0) : ((entry.overtimeMinutes || 0) > 0)
            );

            return {
                ...entry,
                dateObj,
                dateKey,
                isWeeklyOffDay,
                isWeeklyOffWork,
                isShort: isPresent && !isHolidayDay && !isWeeklyOffDay && (entry.shortMinutes || 0) > 0,
                isOvertime,
                isEarlyArrival: entry.punchInStatus === 'early',
                isLateArrival: entry.punchInStatus === 'late',
                isEarlyLeave: entry.punchOutStatus === 'early',
                isLateLeave: entry.punchOutStatus === 'late',
            };
        });
    }, [attandence, weeklyOffsList]);

    const periodFilteredAttendance = useMemo(() => {
        return normalizedAttendance.filter((entry) => {
            const matchYear = selectedYear === 'all' || entry.dateObj.year() === selectedYear;
            const matchMonth = selectedMonth === 'all' || (entry.dateObj.month() + 1) === selectedMonth;
            return matchYear && matchMonth;
        });
    }, [normalizedAttendance, selectedYear, selectedMonth]);

    const hell = useMemo(() => {
        if (!periodFilteredAttendance.length) return initialHell;

        const present = [];
        const absent = [];
        const leave = [];
        const holiday = [];
        const short = [];
        const overtime = [];
        const weeklyoffwork = [];
        const latearrival = [];
        const earlyarrival = [];
        const earlyLeave = [];
        const lateleave = [];

        let shorttimemin = 0;
        let overtimemin = 0;
        let weeklyoffworkmin = 0;
        const rateEntries = [];

        periodFilteredAttendance.forEach((entry) => {
            switch (entry.status) {
                case 'present':
                case 'half day':
                    present.push(entry.dateKey);
                    break;
                case 'absent':
                    absent.push(entry.dateKey);
                    break;
                case 'leave':
                    leave.push(entry.dateKey);
                    break;
                case 'holiday':
                    holiday.push(entry.dateKey);
                    break;
                default:
                    break;
            }

            if (entry.isEarlyArrival) earlyarrival.push(entry.dateKey);
            if (entry.isLateArrival) latearrival.push(entry.dateKey);
            if (entry.isEarlyLeave) earlyLeave.push(entry.dateKey);
            if (entry.isLateLeave) lateleave.push(entry.dateKey);

            if (entry.isWeeklyOffWork) {
                const wMin = entry.weeklyOffMinutes || entry.workingMinutes || 0;
                if (wMin > 0) {
                    weeklyoffwork.push(entry.dateKey);
                    weeklyoffworkmin += wMin;
                }
            } else if (entry.status === 'present' || entry.status === 'half day') {
                let dayOt = 0;
                let dayShort = 0;

                if (entry.dayType === 'holiday' && entry.workingMinutes > 0) {
                    overtime.push(entry.dateKey);
                    dayOt = entry.workingMinutes;
                    overtimemin += dayOt;
                } else {
                    if ((entry.shortMinutes || 0) > 0) {
                        short.push(entry.dateKey);
                        dayShort = entry.shortMinutes || 0;
                        shorttimemin += dayShort;
                    }
                    if ((entry.overtimeMinutes || 0) > 0 && !entry.isWeeklyOffDay) {
                        overtime.push(entry.dateKey);
                        dayOt = entry.overtimeMinutes || 0;
                        overtimemin += dayOt;
                    }
                }

                if (dayOt > 0 || dayShort > 0) {
                    rateEntries.push({
                        date: entry.date,
                        fullDayMinutes: entry.fullDayMinutes,
                        otMinutes: dayOt,
                        shortMinutes: dayShort,
                    });
                }
            }
        });

        const salary = Number(employee?.salary || 0);
        const fallbackFullDayMinutes =
            Number(periodRules?.fullDayMinutes) > 0
                ? Number(periodRules.fullDayMinutes)
                : Number(setting?.workingMinutes?.fullDay || 480);
        const daysInMonth =
            selectedMonth === 'all' || selectedYear === 'all'
                ? 0
                : dayjs(new Date(Number(selectedYear), Number(selectedMonth) - 1, 1)).daysInMonth();

        const perDayRate = (salary > 0 && daysInMonth > 0) ? (salary / daysInMonth) : 0;
        const valuation =
            selectedMonth !== 'all' && salary > 0 && daysInMonth > 0 && fallbackFullDayMinutes > 0
                ? calculateDayByDayOTShort({
                    entries: rateEntries,
                    perDayRate,
                    fallbackFullDayMinutes,
                })
                : null;

        const overtimesalary = valuation ? valuation.netRounded.toFixed(2) : null;

        return {
            present,
            absent,
            leave,
            holiday,
            short,
            overtime,
            weeklyoffwork,
            shorttimemin,
            overtimemin,
            weeklyoffworkmin,
            latearrival,
            earlyarrival,
            earlyLeave,
            lateleave,
            overtimesalary,
            overtimeBreakdown: valuation
                ? {
                    salary,
                    daysInMonth,
                    fullDayMinutes: valuation.fullDayMinutes,
                    ruleSource: periodRules?.source || 'live',
                    hasMixedShiftRules: Boolean(valuation.isMixedValuation || periodRules?.hasMixedShiftRules),
                    isMixedValuation: valuation.isMixedValuation,
                    shiftRuleBreakdown: periodRules?.shiftRuleBreakdown || [],
                    buckets: valuation.buckets,
                    overtimeMin: overtimemin,
                    shortTimeMin: shorttimemin,
                    overtimeAmount: valuation.totalOtAmount,
                    shortTimeAmount: valuation.totalShortAmount,
                    netAmount: valuation.netAmount,
                    netMins: valuation.netMins,
                    perMinRate: valuation.perMinRate,
                    perHourRate: valuation.perHourRate,
                }
                : null,
        };
    }, [periodFilteredAttendance, setting, periodRules, employee?.salary, selectedMonth, selectedYear]);

    const filteredData = useMemo(() => {
        const from = fromDate ? dayjs(fromDate).startOf('day') : null;
        const to = toDate ? dayjs(toDate).endOf('day') : null;

        return periodFilteredAttendance.filter((entry) => {
            if (from && entry.dateObj.isBefore(from)) return false;
            if (to && entry.dateObj.isAfter(to)) return false;
            if (statusFilter !== 'all' && entry.status !== statusFilter) return false;

            if (typeFilter !== 'all') {
                const typeMatch =
                    (typeFilter === 'earlyLeave' && entry.isEarlyLeave) ||
                    (typeFilter === 'lateleave' && entry.isLateLeave) ||
                    (typeFilter === 'earlyarrival' && entry.isEarlyArrival) ||
                    (typeFilter === 'latearrival' && entry.isLateArrival);

                if (!typeMatch) return false;
            }

            if (timeFilter !== 'all') {
                const timeMatch =
                    (timeFilter === 'short' && entry.isShort) ||
                    (timeFilter === 'overtime' && entry.isOvertime);

                if (!timeMatch) return false;
            }

            return true;
        });
    }, [periodFilteredAttendance, fromDate, toDate, statusFilter, typeFilter, timeFilter]);

    const handleCardClick = (filterKind, value) => {
        if (filterKind === 'all') {
            setStatusFilter('all');
            setTypeFilter('all');
            setTimeFilter('all');
            return;
        }
        if (filterKind === 'status') {
            setStatusFilter((prev) => (prev === value ? 'all' : value));
        } else if (filterKind === 'type') {
            setTypeFilter((prev) => (prev === value ? 'all' : value));
        } else if (filterKind === 'time') {
            setTimeFilter((prev) => (prev === value ? 'all' : value));
        }
    };

    const resetFilters = () => {
        setSelectedYear(dayjs().year());
        setSelectedMonth(dayjs().month() + 1);
        setStatusFilter('all');
        setTypeFilter('all');
        setTimeFilter('all');
        setFromDate('');
        setToDate('');
    };

    const periodLabel = useMemo(() => {
        if (selectedMonth === 'all') {
            return selectedYear === 'all' ? 'All Periods' : `All Months ${selectedYear}`;
        }
        const monthName = dayjs().month(Number(selectedMonth) - 1).format('MMMM');
        return selectedYear === 'all' ? monthName : `${monthName} ${selectedYear}`;
    }, [selectedMonth, selectedYear]);

    const resolvedDepartmentName = useMemo(() => {
        return (
            matchedEmployeeInUrl?.department?.department ||
            (typeof employee?.department === 'object' ? employee?.department?.department : '') ||
            'N/A'
        );
    }, [matchedEmployeeInUrl, employee?.department]);

    const safeFileSegment = (val = '') =>
        String(val).trim().replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '');

    const handlePrint = useReactToPrint({
        contentRef: printRef,
        documentTitle: `Performance_${safeFileSegment(employee?.empId || userid)}_${safeFileSegment(user?.name || employee?.name || 'Employee')}_${safeFileSegment(periodLabel)}_${includeDailyLog ? 'Full' : 'Summary'}`,
    });

    const triggerPrintChoice = (withDailyLog) => {
        setIncludeDailyLog(withDailyLog);
        setShowPrintModal(false);
        setPendingPrint(true);
    };

    useEffect(() => {
        if (!pendingPrint) return;
        setPendingPrint(false);
        handlePrint();
    }, [pendingPrint, includeDailyLog, handlePrint]);

    return (
        <div className="p-3 md:p-5 space-y-4">

            {/* Top Toolbar / Header & Controls */}
            <div className="p-4 rounded-2xl border border-slate-200 shadow-sm bg-white space-y-3">
                {/* Row 1: Title & Primary Action */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                        <h1 className="text-base font-extrabold text-slate-800 tracking-tight">
                            Attendance Performance Overview
                        </h1>
                        <p className="text-xs text-slate-500 font-medium">
                            Detailed attendance analytics, punch logs, overtime &amp; deduction breakdown
                        </p>
                    </div>

                    {userid && (
                        <button
                            type="button"
                            onClick={() => setShowPrintModal(true)}
                            disabled={loading || !employee?._id}
                            title="Print report"
                            className="h-9 px-4 rounded-lg border border-teal-700/30 bg-teal-700 text-white hover:bg-teal-800 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer shrink-0 self-start sm:self-auto"
                        >
                            <Printer size={14} />
                            <span>Print</span>
                        </button>
                    )}
                </div>

                {/* Row 2: Filter / Picker Controls */}
                <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-slate-100">
                    {/* Branch Filter Dropdown */}
                    <div className="w-full sm:w-48">
                        <Select
                            size="md"
                            value={selectedBranch}
                            onChange={(e) => {
                                setSelectedBranch(e.target.value);
                            }}
                            options={branchDropdownOptions}
                            placeholder="Select Branch"
                        />
                    </div>

                    {/* Employee Selector */}
                    <div className="w-full sm:flex-1 sm:min-w-[220px] sm:max-w-sm">
                        <SearchableSelect
                            size="md"
                            placeholder="Choose Employee..."
                            searchPlaceholder="Search employee..."
                            value={selectedEmployeeValue}
                            options={employeeOptions}
                            allowClear={true}
                            onChange={(val) => handleEmployeeChange(val)}
                            renderOption={(opt, isSelected) => (
                                <div className="flex items-center gap-2.5 min-w-0">
                                    {opt.profileimage ? (
                                        <img
                                            src={cloudinaryUrl(opt.profileimage, { format: 'webp', width: 64, height: 64 })}
                                            alt={opt.label}
                                            className={`w-7 h-7 rounded-full object-cover shrink-0 border ${
                                                isSelected ? 'border-white/40' : 'border-slate-200'
                                            }`}
                                        />
                                    ) : (
                                        <div
                                            className={`w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-[11px] font-bold border ${
                                                isSelected
                                                    ? 'bg-white/20 text-white border-white/30'
                                                    : 'bg-teal-50 text-teal-700 border-teal-200/80'
                                            }`}
                                        >
                                            {(opt.label || 'E').charAt(0).toUpperCase()}
                                        </div>
                                    )}
                                    <div className="flex flex-col min-w-0">
                                        <span className="truncate font-medium leading-tight">{opt.label}</span>
                                        {opt.subtitle && (
                                            <span className={`text-[10px] truncate leading-tight ${isSelected ? 'text-teal-100' : 'text-slate-400'}`}>
                                                {opt.subtitle}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            )}
                        />
                    </div>

                    <div className="w-[calc(50%-5px)] sm:w-28">
                        <Select
                            size="md"
                            value={selectedYear}
                            onChange={(e) => setSelectedYear(Number(e.target.value))}
                            options={yearOptions.map((y) => ({ label: String(y), value: y }))}
                        />
                    </div>

                    <div className="w-[calc(50%-5px)] sm:w-36">
                        <Select
                            size="md"
                            value={selectedMonth}
                            onChange={(e) => setSelectedMonth(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                            options={[
                                { label: 'All Months', value: 'all' },
                                ...monthOptions.map((m) => ({ label: m.label, value: m.value }))
                            ]}
                        />
                    </div>
                </div>
            </div>

            {!userid ? (
                /* Empty state when no employee is selected */
                <div className="p-12 md:p-16 rounded-2xl border border-dashed border-slate-300 bg-white shadow-xs flex flex-col items-center justify-center text-center space-y-4">
                    <div className="w-16 h-16 rounded-2xl bg-teal-50 border border-teal-100 flex items-center justify-center text-teal-700 shadow-xs">
                        <User size={32} />
                    </div>
                    <div className="max-w-md space-y-1">
                        <h3 className="text-base font-bold text-slate-800">
                            Please Choose an Employee
                        </h3>
                        <p className="text-xs text-slate-500 leading-relaxed">
                            Select an employee from the dropdown above to view their attendance analytics, punch logs, overtime, and deduction breakdown. You can also filter employees by branch.
                        </p>
                    </div>
                </div>
            ) : loading ? (
                <div className="py-12 flex justify-center bg-white rounded-2xl border border-slate-200 shadow-xs">
                    <PageLoader title="Loading performance data..." subtitle="Fetching attendance & overtime summary" />
                </div>
            ) : (
                <>
                    <EmployeeProfileCard
                        employee={employee}
                        user={user}
                        attandence={periodFilteredAttendance}
                        hell={hell}
                        onCardClick={handleCardClick}
                        activeFilters={{ status: statusFilter, type: typeFilter, time: timeFilter }}
                    />

                    {/* Filter Bar */}
                    <div className="p-4 print:hidden grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 rounded-2xl border border-slate-200 shadow-sm bg-white items-end">
                        <div className="flex flex-col">
                            <Select
                                label="TYPE"
                                labelClassName="text-[11px] font-bold text-slate-500 uppercase tracking-wider select-none leading-none mb-1"
                                size="md"
                                value={typeFilter}
                                onChange={(e) => setTypeFilter(e.target.value)}
                                options={[
                                    { label: 'All Types', value: 'all' },
                                    { label: 'Early Leave', value: 'earlyLeave' },
                                    { label: 'Late Leave', value: 'lateleave' },
                                    { label: 'Early Arrival', value: 'earlyarrival' },
                                    { label: 'Late Arrival', value: 'latearrival' }
                                ]}
                            />
                        </div>

                        <div className="flex flex-col">
                            <Select
                                label="STATUS"
                                labelClassName="text-[11px] font-bold text-slate-500 uppercase tracking-wider select-none leading-none mb-1"
                                size="md"
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                options={[
                                    { label: 'All Statuses', value: 'all' },
                                    { label: 'Present', value: 'present' },
                                    { label: 'Leave', value: 'leave' },
                                    { label: 'Absent', value: 'absent' },
                                    { label: 'Weekly off', value: 'weekly off' },
                                    { label: 'Holiday', value: 'holiday' },
                                    { label: 'Half Day', value: 'half day' }
                                ]}
                            />
                        </div>

                        <div className="flex flex-col">
                            <Select
                                label="OVER/SHORT"
                                labelClassName="text-[11px] font-bold text-slate-500 uppercase tracking-wider select-none leading-none mb-1"
                                size="md"
                                value={timeFilter}
                                onChange={(e) => setTimeFilter(e.target.value)}
                                options={[
                                    { label: 'All', value: 'all' },
                                    { label: 'Overtime', value: 'overtime' },
                                    { label: 'Short Time', value: 'short' }
                                ]}
                            />
                        </div>

                        <div className="flex flex-col">
                            <DateInput
                                label="FROM DATE"
                                labelClassName="text-[11px] font-bold text-slate-500 uppercase tracking-wider select-none leading-none mb-1"
                                size="md"
                                value={fromDate}
                                onChange={(e) => {
                                    const val = e?.target?.value !== undefined ? e.target.value : e;
                                    setFromDate(val);
                                }}
                            />
                        </div>

                        <div className="flex flex-col">
                            <DateInput
                                label="TO DATE"
                                labelClassName="text-[11px] font-bold text-slate-500 uppercase tracking-wider select-none leading-none mb-1"
                                size="md"
                                value={toDate}
                                onChange={(e) => {
                                    const val = e?.target?.value !== undefined ? e.target.value : e;
                                    setToDate(val);
                                }}
                            />
                        </div>

                        <div className="flex flex-col">
                            <button
                                type="button"
                                onClick={resetFilters}
                                className="w-full h-9 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 hover:border-slate-400 font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer shadow-xs"
                            >
                                <RotateCcw size={14} /> Reset
                            </button>
                        </div>
                    </div>

                    {/* Table View */}
                    <div className="print:hidden rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                        <DataTable
                            columns={COLUMNS}
                            data={filteredData}
                            pagination
                            customStyles={customStyles}
                            conditionalRowStyles={conditionalRowStyles}
                            highlightOnHover
                            noDataComponent={
                                <div className="flex flex-col items-center justify-center gap-2 py-8 text-center text-slate-500 text-xs font-medium mx-auto">
                                    <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                                        <MessageSquareWarning size={20} />
                                    </div>
                                    <span>No records found matching your criteria.</span>
                                </div>
                            }
                        />
                    </div>

                    {/* Print Mode Choice Modal */}
                    <Modal
                        open={showPrintModal}
                        onClose={() => setShowPrintModal(false)}
                        title="Print Report"
                        subtitle={`${user?.name || employee?.name || 'Employee'} • ${periodLabel}`}
                        icon={<Printer size={18} />}
                        maxWidth="max-w-md"
                    >
                        <div className="space-y-2.5">
                            <p className="text-xs text-slate-600 mb-3">
                                Choose what you want to include in the printable report:
                            </p>

                            <button
                                type="button"
                                onClick={() => triggerPrintChoice(false)}
                                className="w-full text-left p-3.5 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-teal-50/40 active:scale-[0.99] transition-all flex items-start gap-3 cursor-pointer"
                            >
                                <div className="p-2 rounded-md bg-teal-50 text-teal-700 border border-teal-200/80 shrink-0">
                                    <FileText size={16} />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-sm font-semibold text-slate-900">Stats Summary Only</p>
                                    <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                                        Employee details, attendance summary, OT / short-time / weekly off breakdown, rate basis &amp; signatures.
                                    </p>
                                </div>
                            </button>

                            <button
                                type="button"
                                onClick={() => triggerPrintChoice(true)}
                                className="w-full text-left p-3.5 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-teal-50/40 active:scale-[0.99] transition-all flex items-start gap-3 cursor-pointer"
                            >
                                <div className="p-2 rounded-md bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                                    <FileSpreadsheet size={16} />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-sm font-semibold text-slate-900">Whole Report (Stats + Daily Log)</p>
                                    <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                                        Everything in the summary plus the complete daily attendance table ({filteredData.length} records).
                                    </p>
                                </div>
                            </button>
                        </div>
                    </Modal>

                    {/* Hidden A4 Printable Report (Print / Save as PDF) */}
                    <div className="hidden">
                        <PerformancePrintSheet
                            ref={printRef}
                            company={company}
                            employee={employee}
                            user={user}
                            departmentName={resolvedDepartmentName}
                            periodLabel={periodLabel}
                            hell={hell}
                            rows={filteredData}
                            includeDailyLog={includeDailyLog}
                        />
                    </div>
                </>
            )}
        </div>
    );
};

export default AttenPerformance;

const minutesinhours = (mins) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h == 0) {
        return `${m}m`
    }
    return `${h}h ${m}m`;
};

const conditionalRowStyles = [
    {
        when: (row) => row.dayType === 'holiday',
        style: {
            backgroundColor: 'rgba(59, 130, 246, 0.08)', // Light blue for holiday
        },
    },
    {
        when: (row) => row.dayType === 'weekoff',
        style: {
            backgroundColor: 'rgba(147, 51, 234, 0.08)', // Light purple for weekoff
        },
    },
];

const COLUMNS = [
    {
        name: 'Date',
        selector: (row) => (row.date ? new Date(row.date).getTime() : 0),
        cell: (row) => dayjs(row.date).format('DD MMM, YYYY'),
        sortable: true,
        style: {
            minWidth: '100px',
        },
    },
    {
        name: 'Punch In',
        style: {
            minWidth: '140px',
        },
        selector: (row) => row.punchIn,
        cell: (emp) => {
            if (!emp.punchIn) return <span className="text-slate-400">—</span>;

            return (
                <span className="flex items-center gap-1.5 tabular-nums text-slate-800">
                    <Clock size={14} className="text-slate-400 shrink-0" />
                    <span>{dayjs(emp.punchIn).format('hh:mm A')}</span>

                    {emp.punchInStatus === 'early' && (
                        <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200/80 text-[11px] font-semibold">Early</span>
                    )}
                    {emp.punchInStatus === 'late' && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200/80 text-[11px] font-semibold">Late</span>
                    )}
                </span>
            );
        },
    },
    {
        name: 'Punch Out',
        style: {
            minWidth: '140px',
        },
        selector: (row) => row.punchOut,
        cell: (emp) => {
            if (!emp.punchOut) return <span className="text-slate-400">—</span>;
            return (
                <span className="flex items-center gap-1.5 tabular-nums text-slate-800">
                    <Clock size={14} className="text-slate-400 shrink-0" />
                    <span>{dayjs(emp.punchOut).format('hh:mm A')}</span>
                    {emp.punchOutStatus === 'early' && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200/80 text-[11px] font-semibold">Early</span>
                    )}
                    {emp.punchOutStatus === 'late' && (
                        <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200/80 text-[11px] font-semibold">Late</span>
                    )}
                </span>
            );
        },
    },
    {
        name: 'Status',
        selector: (emp) => emp.status,
        cell: (emp) => {
            const { status, leave } = emp;
            const labelMap = {
                present: 'Present',
                absent: 'Absent',
                leave: 'Leave',
                holiday: 'Holiday',
                'half day': 'Half Day',
                'weekly off': 'Weekly Off',
            };
            const colorMap = {
                absent: 'bg-rose-50 text-rose-700 border-rose-200/80',
                leave: 'bg-amber-50 text-amber-700 border-amber-200/80',
                present: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
                holiday: 'bg-sky-50 text-sky-700 border-sky-200/80',
                'half day': 'bg-amber-50 text-amber-700 border-amber-200/80',
            };
            const classes = colorMap[status] || 'bg-slate-100 text-slate-700 border-slate-200';
            const label = labelMap[status] || (status ? status.charAt(0).toUpperCase() + status.slice(1) : '—');

            return (
                <div className="flex items-center gap-1.5">
                    <span className={`${classes} border px-2 py-0.5 rounded-md text-[11px] font-semibold`}>{label}</span>
                    {leave && leave?.reason && (
                        <span title={leave?.reason} className="text-sky-600 cursor-help">
                            <Info size={14} />
                        </span>
                    )}
                </div>
            );
        },
        style: {
            minWidth: '120px',
        },
    },
    {
        name: 'Working Hours',
        style: {
            minWidth: '190px',
        },
        selector: (emp) => emp.workingMinutes,
        cell: (emp) => {
            const wm = emp.workingMinutes;

            if (!wm) {
                return (
                    <p className="text-[11px] font-medium">
                        {emp.dayType === 'holiday' ? (
                            <span className="text-sky-700 bg-sky-50 px-2 py-0.5 rounded-md border border-sky-200/80 font-semibold">Holiday</span>
                        ) : (emp.dayType === 'weekoff' || emp.isWeeklyOffDay) ? (
                            <span className="text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200 font-semibold">Weekly Off</span>
                        ) : <span className="text-slate-400">—</span>}
                    </p>
                );
            }
            return (
                <div className="flex flex-col gap-1 py-0.5">
                    <div className="flex items-center gap-2 tabular-nums">
                        <span className="font-semibold text-slate-800 w-[56px]">{minutesinhours(wm)}</span>
                        {emp.isWeeklyOffWork ? (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold">
                                WO Work {minutesinhours(emp.weeklyOffMinutes || wm)}
                            </span>
                        ) : (
                            <>
                                {emp.shortMinutes > 0 && !emp.isWeeklyOffDay && emp.dayType !== 'holiday' && (
                                    <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200/80 text-[11px] font-semibold">
                                        Short {minutesinhours(emp.shortMinutes)}
                                    </span>
                                )}
                                {(emp.overtimeMinutes > 0 || emp.dayType === 'holiday') && !emp.isWeeklyOffDay && (
                                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[11px] font-semibold">
                                        Overtime {minutesinhours(emp.overtimeMinutes || wm)}
                                    </span>
                                )}
                            </>
                        )}
                    </div>
                    {(emp.dayType === 'holiday' || emp.dayType === 'weekoff' || emp.isWeeklyOffDay) && (
                        <p className="text-[11px] font-medium">
                            {emp.dayType === 'holiday' ? (
                                <span className="text-sky-700 bg-sky-50 px-2 py-0.5 rounded-md border border-sky-200/80 font-semibold">Holiday</span>
                            ) : (
                                <span className="text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200 font-semibold">Weekly Off</span>
                            )}
                        </p>
                    )}
                </div>
            );
        },
    },
    {
        name: 'Remarks',
        selector: (emp) => emp.remarks,
        cell: (emp) => emp.remarks ? <span className="text-xs text-slate-600">{emp.remarks}</span> : <span className="text-slate-400">—</span>,
    },
];
