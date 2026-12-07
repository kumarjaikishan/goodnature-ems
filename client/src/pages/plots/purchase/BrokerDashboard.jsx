import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  FileText,
  ClipboardCheck,
  ShieldCheck,
  Wallet,
  KeyRound,
} from 'lucide-react';
import api from '../../../api/axios';
import { toast } from '../../../utils/toast';
import PageLoader from '../../../components/common/PageLoader';

const BrokerDashboard = () => {
  const navigate = useNavigate();
  const userState = useSelector((state) => state.user);
  const loggedInProfile = userState?.profile || userState || {};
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
          subtitle="Fetching your broker profile"
        />
      </div>
    );
  }

  const broker = data?.broker || {};
  const brokerPhoto =
    broker.profileImage ||
    broker.photo ||
    loggedInProfile.profileImage ||
    loggedInProfile.photo ||
    loggedInProfile.image ||
    '';

  return (
    <div className="w-full p-4 md:p-8 bg-slate-50 min-h-[calc(100vh-64px)] flex flex-col justify-center items-center">
      <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-2xl p-6 sm:p-12 shadow-sm flex flex-col items-center text-center relative">
        <button
          type="button"
          onClick={() => navigate('/dashboard/profile')}
          className="sm:absolute sm:top-5 sm:right-5 mb-4 sm:mb-0 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
        >
          <KeyRound size={13} className="text-teal-700" />
          Change Password
        </button>

        {/* Profile Avatar / Photo (with Goodfeel logo fallback) */}
        <div className="w-28 h-28 sm:w-32 sm:h-32 mb-6 rounded-full p-1 bg-white border-2 border-teal-600/30 shadow-md flex items-center justify-center overflow-hidden">
          {brokerPhoto ? (
            <img
              src={brokerPhoto}
              alt={broker.name || 'Broker'}
              className="w-full h-full object-cover rounded-full"
              onError={(e) => {
                e.currentTarget.src = '/logo.webp';
              }}
            />
          ) : (
            <img
              src="/logo.webp"
              alt="Goodfeel Logo"
              className="w-full h-full object-contain p-2"
              onError={(e) => {
                e.currentTarget.src = '/favicon.png';
              }}
            />
          )}
        </div>

        {/* Line 1: Welcome To (small) */}
        <span className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-slate-500 mb-1">
          Welcome To
        </span>

        {/* Line 2: Name (big) */}
        <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
          {broker.name || loggedInProfile.name || 'Broker'}
        </h1>

        {/* Line 3: ID and beside it the Role/Designation */}
        <div className="mt-2.5 inline-flex flex-wrap items-center justify-center gap-2 text-xs">
          {broker.brokerId && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-700 font-mono font-medium">
              <ShieldCheck size={13} className="text-teal-700" />
              <span>ID: <strong className="text-slate-900 font-bold">{broker.brokerId}</strong></span>
            </div>
          )}
          <span className="px-2.5 py-1 rounded-md bg-teal-50 border border-teal-200 text-teal-800 font-bold">
            Land Broker
          </span>
        </div>

        <p className="text-sm text-slate-500 max-w-md mt-3 font-medium">
          Welcome to your official Goodfeel Land Broker portal. Access your plot reports, agreement stages, and commission ledger below.
        </p>

        {/* Direct Action Shortcuts */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 w-full max-w-2xl mt-8">
          <button
            type="button"
            onClick={() => navigate('/dashboard/broker-plots')}
            className="p-3.5 bg-teal-50 hover:bg-teal-100/80 text-teal-900 rounded-xl border border-teal-200 transition font-bold text-xs flex flex-col items-center gap-2 cursor-pointer shadow-2xs"
          >
            <div className="p-2 rounded-lg bg-teal-700 text-white">
              <FileText size={18} />
            </div>
            <span>All Plot Report</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/dashboard/broker-agreements')}
            className="p-3.5 bg-slate-50 hover:bg-slate-100 text-slate-800 rounded-xl border border-slate-200 transition font-bold text-xs flex flex-col items-center gap-2 cursor-pointer shadow-2xs"
          >
            <div className="p-2 rounded-lg bg-slate-700 text-white">
              <ClipboardCheck size={18} />
            </div>
            <span>My Plot Agreement</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/dashboard/broker-registry')}
            className="p-3.5 bg-amber-50 hover:bg-amber-100/80 text-amber-900 rounded-xl border border-amber-200 transition font-bold text-xs flex flex-col items-center gap-2 cursor-pointer shadow-2xs"
          >
            <div className="p-2 rounded-lg bg-amber-600 text-white">
              <ShieldCheck size={18} />
            </div>
            <span>My Plot Registry</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/dashboard/broker-ledger')}
            className="p-3.5 bg-emerald-50 hover:bg-emerald-100/80 text-emerald-900 rounded-xl border border-emerald-200 transition font-bold text-xs flex flex-col items-center gap-2 cursor-pointer shadow-2xs"
          >
            <div className="p-2 rounded-lg bg-emerald-700 text-white">
              <Wallet size={18} />
            </div>
            <span>Commission Ledger</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default BrokerDashboard;
