import React, { useMemo } from "react";
import {
    Calendar,
    CheckCircle,
    Briefcase,
    UserX,
    Clock,
    Minimize2,
    LogIn,
    LogOut,
    ArrowLeftCircle,
    ArrowRightCircle,
    CalendarDays,
    TrendingUp,
} from "lucide-react";

const EmployeeProfileCard = ({ employee, user, hell, onCardClick, activeFilters = {} }) => {
    const employepic = 'https://res.cloudinary.com/dusxlxlvm/image/upload/v1753113610/ems/assets/employee_fi3g5p.webp';

    const total = useMemo(() =>
        (hell?.present?.length || 0) + (hell?.absent?.length || 0) + (hell?.leave?.length || 0),
        [hell]);

    const perc = useMemo(() => {
        if (!total || total === 0) {
            return { present: 0, leave: 0, absent: 0 };
        }
        const p = Math.round((hell?.present?.length / total) * 100);
        const l = Math.round((hell?.leave?.length / total) * 100);
        const a = Math.max(0, 100 - p - l);
        return { present: p, leave: l, absent: a };
    }, [hell, total]);

    const formatMinToHours = (mins) => {
        if (!mins || mins <= 0) return "";
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        if (h > 0 && m > 0) return `${h}h ${m}m`;
        if (h > 0) return `${h}h`;
        return `${mins}m`;
    };

    // SVG Donut Chart Calculation with Present (Teal), Leaves (Amber), and Absent (Rose) segments
    const donutRadius = 78;
    const circumference = 2 * Math.PI * donutRadius;
    const presentDash = total > 0 ? (hell?.present?.length / total) * circumference : 0;
    const leaveDash = total > 0 ? (hell?.leave?.length / total) * circumference : 0;
    const absentDash = total > 0 ? (hell?.absent?.length / total) * circumference : 0;

    const StatCard = ({ icon: Icon, label, value, subValue, tag, colorConfig, hoverPopover, onClick, isActive }) => {
        const { bg, iconBg, iconColor, border, valueColor } = colorConfig;
        const interactiveCls = onClick
            ? 'cursor-pointer hover:border-slate-300 hover:bg-slate-50/70 active:scale-[0.99]'
            : '';
        const activeCls = isActive ? 'ring-2 ring-teal-600/80 border-teal-500 bg-teal-50/20' : `${bg} ${border}`;

        return (
            <div
                role={onClick ? 'button' : undefined}
                tabIndex={onClick ? 0 : undefined}
                onClick={onClick}
                onKeyDown={
                    onClick
                        ? (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  onClick();
                              }
                          }
                        : undefined
                }
                className={`relative flex items-center justify-between p-3.5 rounded-xl border transition-all duration-150 group ${activeCls} ${interactiveCls}`}
            >
                <div className="flex items-center gap-3 min-w-0">
                    <div className={`p-2 rounded-lg border ${iconBg} ${iconColor} shrink-0`}>
                        <Icon size={16} strokeWidth={2} />
                    </div>
                    <div className="flex flex-col min-w-0">
                        <span className="text-xs font-semibold text-slate-600 truncate">{label}</span>
                        {subValue && (
                            <span className="text-[11px] font-medium text-slate-500 truncate mt-0.5 tabular-nums">
                                {subValue}
                            </span>
                        )}
                    </div>
                </div>

                <div className="flex flex-col items-end shrink-0 pl-2">
                    <span className={`text-base font-bold ${valueColor} tracking-tight tabular-nums`}>
                        {value}
                    </span>
                    {tag && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200/80 mt-0.5 tabular-nums">
                            {tag}
                        </span>
                    )}
                </div>

                {hoverPopover}
            </div>
        );
    };

    const neutralCard = {
        bg: "bg-white",
        iconBg: "bg-slate-100 border-slate-200/80",
        iconColor: "text-slate-600",
        border: "border-slate-200/80",
        valueColor: "text-slate-900",
    };

    const colors = {
        total: neutralCard,
        present: {
            bg: "bg-white",
            iconBg: "bg-emerald-50 border-emerald-200/80",
            iconColor: "text-emerald-700",
            border: "border-slate-200/80",
            valueColor: "text-emerald-950",
        },
        leave: {
            bg: "bg-white",
            iconBg: "bg-amber-50 border-amber-200/80",
            iconColor: "text-amber-700",
            border: "border-slate-200/80",
            valueColor: "text-amber-950",
        },
        absent: {
            bg: "bg-white",
            iconBg: "bg-rose-50 border-rose-200/80",
            iconColor: "text-rose-700",
            border: "border-slate-200/80",
            valueColor: "text-rose-950",
        },
        overtime: {
            bg: "bg-white",
            iconBg: "bg-teal-50 border-teal-200/80",
            iconColor: "text-teal-700",
            border: "border-slate-200/80",
            valueColor: "text-teal-950",
        },
        short: {
            bg: "bg-white",
            iconBg: "bg-rose-50 border-rose-200/80",
            iconColor: "text-rose-700",
            border: "border-slate-200/80",
            valueColor: "text-rose-950",
        },
        weeklyoff: neutralCard,
        lateArrival: {
            bg: "bg-white",
            iconBg: "bg-amber-50 border-amber-200/80",
            iconColor: "text-amber-700",
            border: "border-slate-200/80",
            valueColor: "text-slate-900",
        },
        earlyExit: {
            bg: "bg-white",
            iconBg: "bg-amber-50 border-amber-200/80",
            iconColor: "text-amber-700",
            border: "border-slate-200/80",
            valueColor: "text-slate-900",
        },
        earlyArrival: neutralCard,
        lateExit: neutralCard,
    };

    return (
        <div className="w-full rounded-2xl bg-white border border-slate-200 shadow-sm p-5 md:p-6 transition-all">
            <div className="flex flex-col lg:flex-row items-center gap-6 lg:gap-8">
                {/* Left: Interactive Donut Chart & Profile Hub */}
                <div className="flex flex-col items-center justify-center shrink-0 w-full lg:w-72 p-4 rounded-2xl bg-gradient-to-b from-slate-50/90 to-teal-50/30 border border-slate-100 text-center">
                    <div className="relative flex items-center justify-center mb-3">
                        <svg className="w-48 h-48 transform -rotate-90">
                            {/* Background Track Circle */}
                            <circle
                                cx="96"
                                cy="96"
                                r={donutRadius}
                                className="text-slate-100"
                                strokeWidth="6"
                                stroke="currentColor"
                                fill="transparent"
                            />

                            {/* Absent Arc (Rose / Red) */}
                            {absentDash > 0 && (
                                <circle
                                    cx="96"
                                    cy="96"
                                    r={donutRadius}
                                    className="text-rose-500 transition-all duration-700 ease-out"
                                    strokeWidth="6"
                                    strokeDasharray={circumference}
                                    strokeDashoffset={circumference - (presentDash + leaveDash + absentDash)}
                                    stroke="currentColor"
                                    fill="transparent"
                                />
                            )}

                            {/* Leave Arc (Amber / Yellow) */}
                            {leaveDash > 0 && (
                                <circle
                                    cx="96"
                                    cy="96"
                                    r={donutRadius}
                                    className="text-amber-500 transition-all duration-700 ease-out"
                                    strokeWidth="6"
                                    strokeDasharray={circumference}
                                    strokeDashoffset={circumference - (presentDash + leaveDash)}
                                    stroke="currentColor"
                                    fill="transparent"
                                />
                            )}

                            {/* Present Arc (Teal / Emerald) */}
                            {presentDash > 0 && (
                                <circle
                                    cx="96"
                                    cy="96"
                                    r={donutRadius}
                                    className="text-teal-600 transition-all duration-700 ease-out"
                                    strokeWidth="6"
                                    strokeDasharray={circumference}
                                    strokeDashoffset={circumference - presentDash}
                                    strokeLinecap="round"
                                    stroke="currentColor"
                                    fill="transparent"
                                />
                            )}
                        </svg>

                        {/* Bigger Profile Avatar Inside Donut */}
                        <div className="absolute w-[138px] h-[138px] rounded-full overflow-hidden border-2 border-white shadow-md bg-white">
                            <img
                                src={employee?.profileimage || employepic}
                                alt={employee?.name || user?.name || "Employee"}
                                className="w-full h-full object-cover"
                            />
                        </div>
                    </div>

                    {/* Attendance Score Badge & Ratio Legend */}
                    <div className="flex flex-col items-center gap-1.5 mb-1">
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-teal-700 text-white font-extrabold text-xs shadow-xs">
                            <TrendingUp size={13} className="text-teal-200" />
                            <span>{perc.present}% Present</span>
                        </div>

                        {total > 0 && (
                            <div className="flex items-center gap-2 text-[10px] font-bold text-slate-500">
                                <span className="flex items-center gap-1 text-teal-700">
                                    <span className="w-1.5 h-1.5 rounded-full bg-teal-600 inline-block" />
                                    {perc.present}%
                                </span>
                                <span className="text-slate-300">•</span>
                                <span className="flex items-center gap-1 text-amber-700">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block" />
                                    {perc.leave}%
                                </span>
                                <span className="text-slate-300">•</span>
                                <span className="flex items-center gap-1 text-rose-700">
                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500 inline-block" />
                                    {perc.absent}%
                                </span>
                            </div>
                        )}
                    </div>

                    <p className="font-bold text-sm text-slate-800 leading-snug mt-1">
                        {user?.name || employee?.name || 'Employee Profile'}
                    </p>
                    <p className="text-[11px] font-medium text-slate-500">
                        {employee?.designation ? `${employee.designation} • ` : ''}
                        {employee?.branchId?.name || (typeof employee?.branchId === 'string' ? employee.branchId : 'Head Office')}
                    </p>
                </div>

                {/* Right: Metrics Grid */}
                <div className="flex-1 w-full">
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                        <StatCard
                            icon={Calendar}
                            label="Total Days"
                            value={total}
                            tag="Working Days"
                            colorConfig={colors.total}
                            onClick={onCardClick ? () => onCardClick('all') : undefined}
                        />
                        <StatCard
                            icon={CheckCircle}
                            label="Present"
                            value={`${hell?.present?.length || 0} Days`}
                            tag={perc.present ? `${perc.present}% Rate` : "0%"}
                            colorConfig={colors.present}
                            isActive={activeFilters.status === 'present'}
                            onClick={onCardClick ? () => onCardClick('status', 'present') : undefined}
                        />
                        <StatCard
                            icon={Briefcase}
                            label="Leaves"
                            value={`${hell?.leave?.length || 0} Days`}
                            tag={perc.leave ? `${perc.leave}%` : "0%"}
                            colorConfig={colors.leave}
                            isActive={activeFilters.status === 'leave'}
                            onClick={onCardClick ? () => onCardClick('status', 'leave') : undefined}
                        />
                        <StatCard
                            icon={UserX}
                            label="Absent"
                            value={`${hell?.absent?.length || 0} Days`}
                            tag={perc.absent ? `${perc.absent}%` : "0%"}
                            colorConfig={colors.absent}
                            isActive={activeFilters.status === 'absent'}
                            onClick={onCardClick ? () => onCardClick('status', 'absent') : undefined}
                        />
                        <StatCard
                            icon={Clock}
                            label="Overtime"
                            value={`${hell?.overtime?.length || 0} Rec`}
                            subValue={hell?.overtimemin > 0 ? `OT: ${formatMinToHours(hell.overtimemin)} ${hell?.overtimesalary ? `| ₹${hell.overtimesalary}` : ''}` : "0 min"}
                            colorConfig={colors.overtime}
                            isActive={activeFilters.time === 'overtime'}
                            onClick={onCardClick ? () => onCardClick('time', 'overtime') : undefined}
                            hoverPopover={hell?.overtimeBreakdown && (
                                <div className="opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-150 pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-full mb-2 w-72 bg-white border border-slate-200 rounded-xl shadow-lg p-3.5 z-30 text-left">
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                                            Net OT Breakdown
                                        </span>
                                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                            OT − Short Time
                                        </span>
                                    </div>

                                    <div className="space-y-1 text-[11px] tabular-nums">
                                        <div className="flex items-center justify-between">
                                            <span className="text-slate-500">Overtime (+):</span>
                                            <span className="font-semibold text-emerald-700">
                                                +{formatMinToHours(hell.overtimeBreakdown.overtimeMin) || '0m'} ({hell.overtimeBreakdown.overtimeMin}m)
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span className="text-slate-500">Short Time (−):</span>
                                            <span className="font-semibold text-orange-600">
                                                −{formatMinToHours(hell.overtimeBreakdown.shortTimeMin) || '0m'} ({hell.overtimeBreakdown.shortTimeMin}m)
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between border-t border-slate-100 pt-1 font-bold">
                                            <span className="text-slate-700">Net Time:</span>
                                            <span className={hell.overtimeBreakdown.netMins >= 0 ? 'text-emerald-800' : 'text-rose-700'}>
                                                {hell.overtimeBreakdown.netMins >= 0 ? '+' : '−'}
                                                {formatMinToHours(Math.abs(hell.overtimeBreakdown.netMins)) || '0m'} ({hell.overtimeBreakdown.netMins}m)
                                            </span>
                                        </div>
                                    </div>

                                    <div className="mt-2.5 p-2 rounded-lg bg-slate-50 border border-slate-200/70 space-y-1 text-[10px] tabular-nums text-slate-600">
                                        {hell.overtimeBreakdown.isMixedValuation && hell.overtimeBreakdown.buckets?.length > 1 ? (
                                            <>
                                                <div className="flex items-center justify-between">
                                                    <span>Salary ({hell.overtimeBreakdown.daysInMonth}d, Day-by-Day):</span>
                                                    <span className="font-bold text-slate-800">₹{hell.overtimeBreakdown.salary.toLocaleString('en-IN')}</span>
                                                </div>
                                                <div className="space-y-0.5 pt-1 border-t border-slate-200/70">
                                                    {hell.overtimeBreakdown.buckets.map((b) => (
                                                        <div key={b.fullDayMinutes} className="flex items-center justify-between text-[9.5px]">
                                                            <span className="text-slate-600">
                                                                {(b.fullDayMinutes / 60).toFixed(1).replace(/\.0$/, '')}h (₹{b.perMinRate.toFixed(2)}/m):
                                                            </span>
                                                            <span className="font-semibold text-slate-800">
                                                                {b.otMin > 0 ? `+${b.otMin}m` : ''}
                                                                {b.otMin > 0 && b.shortMin > 0 ? ' / ' : ''}
                                                                {b.shortMin > 0 ? `−${b.shortMin}m` : ''}
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                                <div className="flex items-center justify-between pt-1 border-t border-slate-200/70 text-[9.5px]">
                                                    <span className="text-slate-500">OT ₹ / Short ₹:</span>
                                                    <span className="font-bold text-slate-800">
                                                        +₹{(hell.overtimeBreakdown.overtimeAmount || 0).toFixed(2)} / −₹{(hell.overtimeBreakdown.shortTimeAmount || 0).toFixed(2)}
                                                    </span>
                                                </div>
                                            </>
                                        ) : (
                                            <>
                                                <div className="flex items-center justify-between">
                                                    <span>Salary ({hell.overtimeBreakdown.daysInMonth}d × {(hell.overtimeBreakdown.fullDayMinutes / 60).toFixed(1).replace(/\.0$/, '')}h):</span>
                                                    <span className="font-bold text-slate-800">₹{hell.overtimeBreakdown.salary.toLocaleString('en-IN')}</span>
                                                </div>
                                                <div className="flex items-center justify-between">
                                                    <span>Calculated Rate:</span>
                                                    <span className="font-bold text-slate-800">
                                                        ₹{hell.overtimeBreakdown.perHourRate.toFixed(2)}/hr (₹{hell.overtimeBreakdown.perMinRate.toFixed(2)}/min)
                                                    </span>
                                                </div>
                                            </>
                                        )}
                                        {hell.overtimeBreakdown.hasMixedShiftRules && hell.overtimeBreakdown.shiftRuleBreakdown?.length > 1 && (
                                            <div className="pt-1 border-t border-slate-200/70 text-[9px] text-amber-700">
                                                Mixed shifts:{' '}
                                                {hell.overtimeBreakdown.shiftRuleBreakdown
                                                    .map((s) => `${(s.fullDayMinutes / 60).toFixed(1).replace(/\.0$/, '')}h (${s.days}d)`)
                                                    .join(', ')}
                                            </div>
                                        )}
                                    </div>

                                    <div className="mt-2 pt-1.5 border-t border-slate-100 flex items-center justify-between text-xs tabular-nums">
                                        <span className="font-bold text-slate-700">Net Payout:</span>
                                        <span className={`font-black ${Number(hell?.overtimesalary) >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                            ₹{hell?.overtimesalary || '0.00'}
                                        </span>
                                    </div>
                                </div>
                            )}
                        />
                        <StatCard
                            icon={Minimize2}
                            label="Short Time"
                            value={`${hell?.short?.length || 0} Rec`}
                            subValue={hell?.shorttimemin > 0 ? `Short: ${formatMinToHours(hell.shorttimemin)}` : "0 min"}
                            colorConfig={colors.short}
                            isActive={activeFilters.time === 'short'}
                            onClick={onCardClick ? () => onCardClick('time', 'short') : undefined}
                        />
                        <StatCard
                            icon={CalendarDays}
                            label="Weekly Off Work"
                            value={`${hell?.weeklyoffwork?.length || 0} Days`}
                            subValue={hell?.weeklyoffworkmin > 0 ? formatMinToHours(hell.weeklyoffworkmin) : "0 min"}
                            colorConfig={colors.weeklyoff}
                            isActive={activeFilters.status === 'weekly off'}
                            onClick={onCardClick ? () => onCardClick('status', 'weekly off') : undefined}
                        />
                        <StatCard
                            icon={LogIn}
                            label="Late Arrival"
                            value={hell?.latearrival?.length || 0}
                            colorConfig={colors.lateArrival}
                            isActive={activeFilters.type === 'latearrival'}
                            onClick={onCardClick ? () => onCardClick('type', 'latearrival') : undefined}
                        />
                        <StatCard
                            icon={LogOut}
                            label="Early Exit"
                            value={hell?.earlyLeave?.length || 0}
                            colorConfig={colors.earlyExit}
                            isActive={activeFilters.type === 'earlyLeave'}
                            onClick={onCardClick ? () => onCardClick('type', 'earlyLeave') : undefined}
                        />
                        <StatCard
                            icon={ArrowLeftCircle}
                            label="Early Arrival"
                            value={hell?.earlyarrival?.length || 0}
                            colorConfig={colors.earlyArrival}
                            isActive={activeFilters.type === 'earlyarrival'}
                            onClick={onCardClick ? () => onCardClick('type', 'earlyarrival') : undefined}
                        />
                        <StatCard
                            icon={ArrowRightCircle}
                            label="Late Exit"
                            value={hell?.lateleave?.length || 0}
                            colorConfig={colors.lateExit}
                            isActive={activeFilters.type === 'lateleave'}
                            onClick={onCardClick ? () => onCardClick('type', 'lateleave') : undefined}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
};

export default EmployeeProfileCard;
