import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  UserCheck,
  Wallet,
  TrendingUp,
  CreditCard,
  FileText,
  KeyRound,
  RefreshCw,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import api from '../../../api/axios';
import { toast } from '../../../utils/toast';
import PageLoader from '../../../components/common/PageLoader';
import { Button } from '../../../components/ui';

const BrokerDashboard = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);

  const fetchPortalData = async () => {
    try {
      setLoading(true);
      const res = await api.get('/plots/broker-portal/me');
      setData(res.data?.data || res.data || null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load Broker dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPortalData();
  }, []);

  if (loading) {
    return (
      <div className="p-6 bg-slate-50 min-h-screen">
        <PageLoader
          fullScreen={false}
          minHeight="min-h-[300px]"
          title="Loading Broker Portal..."
          subtitle="Fetching your agreements, stage commissions, and ledger statement"
        />
      </div>
    );
  }

  const broker = data?.broker || {};
  const summary = data?.summary || {};
  const agreements = Array.isArray(data?.agreements) ? data.agreements : [];
  const entries = Array.isArray(data?.entries) ? data.entries : [];

  return (
    <div className="p-4 md:p-6 bg-slate-50 min-h-screen space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
            <UserCheck size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg md:text-xl font-bold text-slate-900">{broker.name || 'Broker'}</h1>
              {broker.brokerId && (
                <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                  {broker.brokerId}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {broker.mobile ? `Mobile: ${broker.mobile}` : ''}
              {broker.mobile && broker.address ? ' • ' : ''}
              {broker.address || 'Land Broker Portal'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            startIcon={RefreshCw}
            onClick={fetchPortalData}
          >
            Refresh
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            startIcon={KeyRound}
            onClick={() => navigate('/dashboard/profile')}
          >
            Change Password
          </Button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">Commission Earned</span>
            <TrendingUp size={15} className="text-emerald-600" />
          </div>
          <p className="text-xl font-bold font-mono text-emerald-700 mt-1.5">
            ₹{(summary.totalCredit || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Total credited to ledger</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">Total Paid</span>
            <CreditCard size={15} className="text-rose-600" />
          </div>
          <p className="text-xl font-bold font-mono text-rose-700 mt-1.5">
            ₹{(summary.totalDebit || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Disbursed / debited</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">Net Payable Balance</span>
            <Wallet size={15} className="text-teal-700" />
          </div>
          <p className="text-xl font-bold font-mono text-slate-900 mt-1.5">
            ₹{(summary.netBalance || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Current ledger balance</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-[11px] font-bold uppercase tracking-wider">Plot Purchases</span>
            <FileText size={15} className="text-slate-600" />
          </div>
          <p className="text-xl font-bold font-mono text-slate-900 mt-1.5">
            {summary.agreementsCount || 0}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Assigned agreements</p>
        </div>
      </div>

      {/* Assigned Plot Purchases & Stage Commissions */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
            Assigned Plot Purchase Agreements & Commission Stages
          </h2>
        </div>
        {agreements.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No Plot Purchase agreements are assigned to your Broker ID yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-[11px] uppercase tracking-wider">
                  <th className="p-3.5">Agreement #</th>
                  <th className="p-3.5">Project / Mauja</th>
                  <th className="p-3.5">Deal Value</th>
                  <th className="p-3.5">Commission Stages</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agreements.map((agr) => {
                  const dealAmt = Number(agr.totalAgreementAmount || 0);
                  const stages = Array.isArray(agr.brokerCommissionStages)
                    ? agr.brokerCommissionStages
                    : [];
                  return (
                    <tr key={agr._id} className="hover:bg-slate-50/60">
                      <td className="p-3.5 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900">#{agr.agreementNumber}</div>
                        <div className="text-[11px] text-slate-400">
                          {agr.agreementDate
                            ? new Date(agr.agreementDate).toLocaleDateString('en-IN')
                            : '—'}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="font-semibold text-slate-800">{agr.projectName || '—'}</div>
                        <div className="text-[11px] text-slate-500">
                          {agr.mauja || ''} {agr.araziDismil ? `• ${agr.araziDismil} Dismil` : ''}
                        </div>
                      </td>
                      <td className="p-3.5 font-mono font-bold text-slate-800 whitespace-nowrap">
                        ₹{dealAmt.toLocaleString('en-IN')}
                      </td>
                      <td className="p-3.5">
                        <div className="flex flex-wrap gap-1.5">
                          {stages.map((st, sIdx) => {
                            const isCredited = st.status === 'CREDITED';
                            const val = Number(st.value || 0);
                            const amt = isCredited
                              ? Number(st.amount || 0)
                              : st.commissionType === 'AMOUNT'
                              ? val
                              : Math.round(dealAmt * (val / 100) * 100) / 100;
                            return (
                              <span
                                key={st._id || sIdx}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium ${
                                  isCredited
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-slate-50 text-slate-700 border-slate-200'
                                }`}
                              >
                                {isCredited ? (
                                  <CheckCircle2 size={11} className="text-emerald-600 shrink-0" />
                                ) : (
                                  <Clock size={11} className="text-slate-400 shrink-0" />
                                )}
                                <span>{st.stageName || `Stage ${st.stageNumber}`}:</span>
                                <strong className="font-mono">₹{amt.toLocaleString('en-IN')}</strong>
                              </span>
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Broker Ledger Statement */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
            My Ledger Statement ({entries.length})
          </h2>
        </div>
        {entries.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No ledger transactions recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200 text-[11px] uppercase tracking-wider">
                  <th className="p-3.5">Date</th>
                  <th className="p-3.5">Particular</th>
                  <th className="p-3.5 text-right">Credit (₹)</th>
                  <th className="p-3.5 text-right">Debit (₹)</th>
                  <th className="p-3.5 text-right">Balance (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entries.map((e) => (
                  <tr key={e._id} className="hover:bg-slate-50/60">
                    <td className="p-3.5 whitespace-nowrap text-slate-600">
                      {e.date ? new Date(e.date).toLocaleDateString('en-IN') : '—'}
                    </td>
                    <td className="p-3.5 text-slate-800">{e.particular || '—'}</td>
                    <td className="p-3.5 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">
                      {Number(e.credit) > 0 ? `+₹${Number(e.credit).toLocaleString('en-IN')}` : '-'}
                    </td>
                    <td className="p-3.5 text-right font-mono font-semibold text-rose-700 whitespace-nowrap">
                      {Number(e.debit) > 0 ? `-₹${Number(e.debit).toLocaleString('en-IN')}` : '-'}
                    </td>
                    <td className="p-3.5 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                      ₹{Number(e.balance || 0).toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default BrokerDashboard;
