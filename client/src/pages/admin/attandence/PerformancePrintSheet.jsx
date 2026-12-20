import React, { forwardRef } from 'react';
import dayjs from 'dayjs';
import { cloudinaryUrl } from '../../../utils/imageurlsetter';
import { formatShiftHours } from '../../../utils/shiftRateHelper';

const formatMinToHours = (mins) => {
  const value = Number(mins) || 0;
  if (value <= 0) return '0m';
  const h = Math.floor(value / 60);
  const m = value % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
};

const formatRupee = (amount) => {
  const num = Number(amount);
  const valid = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(valid);
};

const PerformancePrintSheet = forwardRef(
  (
    {
      company,
      employee,
      user,
      departmentName,
      periodLabel,
      hell,
      rows = [],
      includeDailyLog = true,
    },
    ref
  ) => {
    const companyLogo = company?.logo;
    const companyName =
      company?.fullname || company?.name || 'GOOD NATURE';
    const companyAddress = company?.address || '';
    const companyPhone = company?.contact || company?.phone || '';

    const empName = user?.name || employee?.name || 'N/A';
    const empId = employee?.empId || 'N/A';
    const designation = employee?.designation || 'N/A';
    const branchName =
      employee?.branchId?.name ||
      (typeof employee?.branchId === 'string' &&
      !employee.branchId.match(/^[0-9a-fA-F]{24}$/)
        ? employee.branchId
        : 'Head Office');

    const presentCount = hell?.present?.length || 0;
    const leaveCount = hell?.leave?.length || 0;
    const absentCount = hell?.absent?.length || 0;
    const totalDays = presentCount + leaveCount + absentCount;

    const presentPct = totalDays > 0 ? Math.round((presentCount / totalDays) * 100) : 0;
    const leavePct = totalDays > 0 ? Math.round((leaveCount / totalDays) * 100) : 0;
    const absentPct = totalDays > 0 ? Math.max(0, 100 - presentPct - leavePct) : 0;

    const breakdown = hell?.overtimeBreakdown || null;
    const otMin = Number(hell?.overtimemin || 0);
    const shortMin = Number(hell?.shorttimemin || 0);
    const woMin = Number(hell?.weeklyoffworkmin || 0);
    const netMins = otMin - shortMin;
    const netSalaryNum = Number(hell?.overtimesalary || 0);

    const sortedRows = [...rows].sort((a, b) => {
      const ta = a?.date ? new Date(a.date).getTime() : 0;
      const tb = b?.date ? new Date(b.date).getTime() : 0;
      return ta - tb;
    });

    const summaryMetrics = [
      { label: 'Total Days', value: String(totalDays), sub: 'Working Days', cls: 'text-slate-900' },
      { label: 'Present', value: `${presentCount} d`, sub: `${presentPct}%`, cls: 'text-emerald-700' },
      { label: 'Leaves', value: `${leaveCount} d`, sub: `${leavePct}%`, cls: 'text-amber-700' },
      { label: 'Absent', value: `${absentCount} d`, sub: `${absentPct}%`, cls: 'text-rose-700' },
      { label: 'Late In', value: String(hell?.latearrival?.length || 0), sub: 'times', cls: 'text-slate-800' },
      { label: 'Early Out', value: String(hell?.earlyLeave?.length || 0), sub: 'times', cls: 'text-slate-800' },
      { label: 'Early In', value: String(hell?.earlyarrival?.length || 0), sub: 'times', cls: 'text-slate-800' },
      { label: 'Late Out', value: String(hell?.lateleave?.length || 0), sub: 'times', cls: 'text-slate-800' },
    ];

    const leftInfoRows = [
      { label: 'Employee Name', value: empName },
      { label: 'Employee ID', value: empId },
      { label: 'Designation', value: designation },
      { label: 'Department', value: departmentName || 'N/A' },
    ];

    const rightInfoRows = [
      { label: 'Branch', value: branchName },
      { label: 'Report Period', value: periodLabel },
      { label: 'Generated On', value: dayjs().format('DD MMM YYYY, hh:mm A') },
      { label: 'Report Type', value: includeDailyLog ? 'Full Report' : 'Summary Only' },
    ];

    return (
      <div
        ref={ref}
        className="perf-print-area relative w-full max-w-[794px] mx-auto bg-white text-slate-900 font-sans p-7"
      >
        <style>{`
          @media print {
            @page {
              size: A4 portrait;
              margin: 8mm;
            }
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              background: #ffffff !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            .perf-print-area {
              width: 100% !important;
              max-width: 100% !important;
              padding: 2mm !important;
              margin: 0 !important;
              box-shadow: none !important;
              border: none !important;
            }
            .perf-print-area thead {
              display: table-header-group;
            }
            .perf-print-area tr {
              break-inside: avoid;
              page-break-inside: avoid;
            }
            .perf-keep-together {
              break-inside: avoid;
              page-break-inside: avoid;
            }
          }
        `}</style>

        {/* Subtle Watermark */}
        {companyLogo && (
          <div
            aria-hidden="true"
            style={{
              position: 'fixed',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              width: '280px',
              height: '280px',
              backgroundImage: `url(${cloudinaryUrl(companyLogo, { format: 'webp', width: 500 })})`,
              backgroundSize: 'contain',
              backgroundPosition: 'center',
              backgroundRepeat: 'no-repeat',
              opacity: 0.05,
              zIndex: 0,
              pointerEvents: 'none',
            }}
          />
        )}

        <div className="relative z-10 space-y-4">
          {/* Header / Letterhead */}
          <header className="flex justify-between items-center gap-4 border-b-2 border-teal-800 pb-3">
            <div className="flex items-center gap-3 min-w-0">
              {companyLogo && (
                <img
                  src={cloudinaryUrl(companyLogo, { format: 'webp', width: 120, height: 120 })}
                  alt={companyName}
                  className="w-12 h-12 object-contain shrink-0"
                />
              )}
              <div className="min-w-0">
                <h1 className="text-base font-bold text-slate-900 uppercase tracking-tight leading-snug">
                  {companyName}
                </h1>
                {companyAddress && (
                  <p className="text-[10px] text-slate-600 leading-snug max-w-md">
                    {companyAddress}
                  </p>
                )}
                {companyPhone && (
                  <p className="text-[10px] text-slate-500 tabular-nums">
                    Tel: {companyPhone}
                  </p>
                )}
              </div>
            </div>

            <div className="text-right shrink-0">
              <h2 className="text-xs font-extrabold text-teal-800 uppercase tracking-wider border-b border-slate-300 pb-0.5">
                Attendance Performance
              </h2>
              <p className="text-[11px] font-bold text-slate-700 uppercase mt-0.5">
                {periodLabel}
              </p>
            </div>
          </header>

          {/* Employee & Period Info */}
          <section className="perf-keep-together">
            <div className="grid grid-cols-2 border border-slate-300 rounded-sm overflow-hidden divide-x divide-slate-300">
              <div className="divide-y divide-slate-200">
                {leftInfoRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex justify-between items-center px-2.5 py-1.5 text-[11px] gap-2"
                  >
                    <span className="text-slate-500 font-medium shrink-0">{row.label}</span>
                    <span className="text-slate-900 font-semibold text-right capitalize truncate tabular-nums">
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
              <div className="divide-y divide-slate-200">
                {rightInfoRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex justify-between items-center px-2.5 py-1.5 text-[11px] gap-2"
                  >
                    <span className="text-slate-500 font-medium shrink-0">{row.label}</span>
                    <span className="text-slate-900 font-semibold text-right truncate tabular-nums">
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Attendance Summary Grid */}
          <section className="perf-keep-together">
            <h3 className="text-[10px] font-bold text-teal-800 uppercase tracking-wider mb-1">
              Attendance Summary
            </h3>
            <div className="grid grid-cols-8 border border-slate-300 rounded-sm overflow-hidden divide-x divide-slate-200">
              {summaryMetrics.map((m) => (
                <div key={m.label} className="text-center">
                  <div className="bg-teal-50/80 border-b border-slate-200 px-1 py-1 text-[9px] font-bold uppercase tracking-wide text-teal-900">
                    {m.label}
                  </div>
                  <div className={`py-1.5 px-1 text-xs font-bold tabular-nums leading-tight ${m.cls}`}>
                    {m.value}
                  </div>
                  <div className="pb-1 text-[9px] text-slate-500 tabular-nums">{m.sub}</div>
                </div>
              ))}
            </div>
          </section>

          {/* Overtime / Short Time / Weekly Off Summary */}
          <section className="perf-keep-together">
            <h3 className="text-[10px] font-bold text-teal-800 uppercase tracking-wider mb-1">
              Overtime, Short Time &amp; Weekly Off Summary
            </h3>
            <table className="w-full border border-slate-300 border-collapse text-[11px] tabular-nums">
              <thead>
                <tr className="bg-slate-100 text-slate-700 text-[9.5px] uppercase tracking-wider">
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left font-bold">Metric</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-center font-bold w-24">Records</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-right font-bold w-36">Total Duration</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-right font-bold w-32">Amount (INR)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-slate-200 px-2.5 py-1.5 font-medium text-slate-800">
                    Overtime (+)
                  </td>
                  <td className="border border-slate-200 px-2.5 py-1.5 text-center text-slate-700">
                    {hell?.overtime?.length || 0}
                  </td>
                  <td className="border border-slate-200 px-2.5 py-1.5 text-right font-semibold text-emerald-700">
                    {otMin > 0 ? `+${formatMinToHours(otMin)} (${otMin}m)` : '0m'}
                  </td>
                  <td className="border border-slate-200 px-2.5 py-1.5 text-right font-semibold text-emerald-700">
                    {breakdown ? `+${formatRupee(breakdown.overtimeAmount)}` : '—'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-200 px-2.5 py-1.5 font-medium text-slate-800">
                    Short Time / Undertime (−)
                  </td>
                  <td className="border border-slate-200 px-2.5 py-1.5 text-center text-slate-700">
                    {hell?.short?.length || 0}
                  </td>
                  <td className="border border-slate-200 px-2.5 py-1.5 text-right font-semibold text-rose-700">
                    {shortMin > 0 ? `−${formatMinToHours(shortMin)} (${shortMin}m)` : '0m'}
                  </td>
                  <td className="border border-slate-200 px-2.5 py-1.5 text-right font-semibold text-rose-700">
                    {breakdown ? `−${formatRupee(breakdown.shortTimeAmount)}` : '—'}
                  </td>
                </tr>
                <tr className="bg-slate-50/90 font-bold">
                  <td className="border border-slate-300 px-2.5 py-1.5 text-slate-900">
                    Net Balance (OT − Short Time)
                  </td>
                  <td className="border border-slate-300 px-2.5 py-1.5 text-center text-slate-500">
                    —
                  </td>
                  <td
                    className={`border border-slate-300 px-2.5 py-1.5 text-right ${
                      netMins >= 0 ? 'text-emerald-800' : 'text-rose-700'
                    }`}
                  >
                    {netMins === 0
                      ? '0m'
                      : `${netMins > 0 ? '+' : '−'}${formatMinToHours(Math.abs(netMins))} (${netMins}m)`}
                  </td>
                  <td
                    className={`border border-slate-300 px-2.5 py-1.5 text-right ${
                      netSalaryNum >= 0 ? 'text-emerald-800' : 'text-rose-700'
                    }`}
                  >
                    {hell?.overtimesalary !== null && hell?.overtimesalary !== undefined
                      ? `${netSalaryNum > 0 ? '+' : ''}${formatRupee(netSalaryNum)}`
                      : '—'}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-200 px-2.5 py-1.5 font-medium text-slate-800">
                    Weekly Off Work
                  </td>
                  <td className="border border-slate-200 px-2.5 py-1.5 text-center text-slate-700">
                    {hell?.weeklyoffwork?.length || 0}
                  </td>
                  <td className="border border-slate-200 px-2.5 py-1.5 text-right font-semibold text-slate-800">
                    {woMin > 0 ? `${formatMinToHours(woMin)} (${woMin}m)` : '0m'}
                  </td>
                  <td className="border border-slate-200 px-2.5 py-1.5 text-right text-slate-500 text-[10px]">
                    Paid separately
                  </td>
                </tr>
              </tbody>
            </table>

            {breakdown && (
              <div className="mt-1.5 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-sm text-[10px] text-slate-600 tabular-nums space-y-0.5">
                {breakdown.isMixedValuation && breakdown.buckets?.length > 1 ? (
                  <>
                    <div>
                      <strong className="text-slate-800">Rate Basis (Day-by-Day):</strong>{' '}
                      Salary {formatRupee(breakdown.salary)} / {breakdown.daysInMonth} days
                    </div>
                    <div>
                      {breakdown.buckets
                        .map(
                          (b) =>
                            `${formatShiftHours(b.fullDayMinutes)} shift (₹${b.perHourRate.toFixed(2)}/hr, ₹${b.perMinRate.toFixed(2)}/min): OT +${b.otMin}m, Short −${b.shortMin}m`
                        )
                        .join('  |  ')}
                    </div>
                  </>
                ) : (
                  <div>
                    <strong className="text-slate-800">Rate Basis:</strong>{' '}
                    Salary {formatRupee(breakdown.salary)} / {breakdown.daysInMonth} days ×{' '}
                    {formatShiftHours(breakdown.fullDayMinutes)}/day ({breakdown.fullDayMinutes}m) ={' '}
                    <strong className="text-slate-800">
                      ₹{breakdown.perHourRate.toFixed(2)}/hr (₹{breakdown.perMinRate.toFixed(2)}/min)
                    </strong>
                    {breakdown.ruleSource === 'snapshot' ? ' • Locked monthly shift snapshot' : ''}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Daily Attendance Log */}
          {includeDailyLog && (
          <section>
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-[10px] font-bold text-teal-800 uppercase tracking-wider">
                Daily Attendance Log ({sortedRows.length} records)
              </h3>
            </div>

            {sortedRows.length === 0 ? (
              <div className="border border-slate-200 rounded-sm py-6 text-center text-[11px] text-slate-500">
                No attendance records match the selected period/filters.
              </div>
            ) : (
              <table className="w-full border border-slate-300 border-collapse text-[10px] tabular-nums">
                <thead>
                  <tr className="bg-slate-800 text-white text-[9px] uppercase tracking-wider">
                    <th className="border border-slate-700 px-2 py-1.5 text-left font-bold w-24">Date</th>
                    <th className="border border-slate-700 px-1.5 py-1.5 text-center font-bold w-10">Day</th>
                    <th className="border border-slate-700 px-2 py-1.5 text-left font-bold w-28">Punch In</th>
                    <th className="border border-slate-700 px-2 py-1.5 text-left font-bold w-28">Punch Out</th>
                    <th className="border border-slate-700 px-2 py-1.5 text-center font-bold w-20">Status</th>
                    <th className="border border-slate-700 px-2 py-1.5 text-right font-bold w-16">Worked</th>
                    <th className="border border-slate-700 px-2 py-1.5 text-left font-bold w-28">OT / Short / WO</th>
                    <th className="border border-slate-700 px-2 py-1.5 text-left font-bold">Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.map((entry, idx) => {
                    const rowDate = entry.date ? dayjs(entry.date) : null;
                    const wm = Number(entry.workingMinutes || 0);
                    const isHoliday = entry.dayType === 'holiday';
                    const isWeekOff = entry.dayType === 'weekoff' || entry.isWeeklyOffDay;

                    let deltaLabel = '—';
                    let deltaCls = 'text-slate-400';
                    if (entry.isWeeklyOffWork) {
                      const wMin = entry.weeklyOffMinutes || wm;
                      deltaLabel = `WO ${formatMinToHours(wMin)}`;
                      deltaCls = 'text-slate-700 font-semibold';
                    } else if (isHoliday && wm > 0) {
                      deltaLabel = `OT +${formatMinToHours(wm)}`;
                      deltaCls = 'text-emerald-700 font-semibold';
                    } else if ((entry.overtimeMinutes || 0) > 0 && !isWeekOff) {
                      deltaLabel = `OT +${formatMinToHours(entry.overtimeMinutes)}`;
                      deltaCls = 'text-emerald-700 font-semibold';
                    } else if ((entry.shortMinutes || 0) > 0 && !isWeekOff && !isHoliday) {
                      deltaLabel = `Short −${formatMinToHours(entry.shortMinutes)}`;
                      deltaCls = 'text-rose-700 font-semibold';
                    }

                    const statusText = entry.status
                      ? entry.status.charAt(0).toUpperCase() + entry.status.slice(1)
                      : '—';

                    return (
                      <tr
                        key={entry._id || entry.dateKey || idx}
                        className={
                          isHoliday
                            ? 'bg-sky-50/70'
                            : isWeekOff
                              ? 'bg-slate-50/90'
                              : idx % 2 === 1
                                ? 'bg-slate-50/40'
                                : 'bg-white'
                        }
                      >
                        <td className="border border-slate-200 px-2 py-1 text-slate-800 whitespace-nowrap">
                          {rowDate ? rowDate.format('DD MMM YYYY') : '—'}
                        </td>
                        <td className="border border-slate-200 px-1.5 py-1 text-center text-slate-500">
                          {rowDate ? rowDate.format('ddd') : '—'}
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-slate-800 whitespace-nowrap">
                          {entry.punchIn ? (
                            <>
                              {dayjs(entry.punchIn).format('hh:mm A')}
                              {entry.punchInStatus === 'late' && (
                                <span className="ml-1 text-[8.5px] font-bold text-amber-700">(L)</span>
                              )}
                              {entry.punchInStatus === 'early' && (
                                <span className="ml-1 text-[8.5px] font-bold text-sky-700">(E)</span>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-slate-800 whitespace-nowrap">
                          {entry.punchOut ? (
                            <>
                              {dayjs(entry.punchOut).format('hh:mm A')}
                              {entry.punchOutStatus === 'early' && (
                                <span className="ml-1 text-[8.5px] font-bold text-amber-700">(E)</span>
                              )}
                              {entry.punchOutStatus === 'late' && (
                                <span className="ml-1 text-[8.5px] font-bold text-sky-700">(L)</span>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-center font-semibold text-slate-800 whitespace-nowrap">
                          {statusText}
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-right text-slate-800 whitespace-nowrap">
                          {wm > 0 ? formatMinToHours(wm) : '—'}
                        </td>
                        <td className={`border border-slate-200 px-2 py-1 whitespace-nowrap ${deltaCls}`}>
                          {deltaLabel}
                        </td>
                        <td className="border border-slate-200 px-2 py-1 text-slate-600">
                          {entry.remarks || (isHoliday ? 'Holiday' : isWeekOff ? 'Weekly Off' : '—')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
          )}

          {/* Footer / Signatures */}
          <footer className="perf-keep-together pt-6 flex items-end justify-between gap-8 text-[10px] text-slate-500">
            <div className="space-y-0.5">
              {includeDailyLog && <p>Note: In Punch columns, (L) = Late, (E) = Early.</p>}
              <p>Computer-generated report • {companyName}</p>
            </div>
            <div className="flex gap-10 shrink-0">
              <div className="text-center">
                <div className="w-28 border-t border-slate-400 pt-1 font-semibold text-slate-700">
                  Employee Signature
                </div>
              </div>
              <div className="text-center">
                <div className="w-28 border-t border-slate-400 pt-1 font-semibold text-slate-700">
                  Authorized Signatory
                </div>
              </div>
            </div>
          </footer>
        </div>
      </div>
    );
  }
);

PerformancePrintSheet.displayName = 'PerformancePrintSheet';

export default PerformancePrintSheet;
