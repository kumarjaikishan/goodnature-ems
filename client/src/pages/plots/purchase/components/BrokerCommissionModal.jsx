import React, { useState } from 'react';
import { UserCheck, CheckCircle2, Clock, Edit3 } from 'lucide-react';
import { Modalbox, Button } from '../../../../components/ui';
import { confirmDialog } from '../../../../utils/confirmDialog';
import api from '../../../../api/axios';
import { toast } from '../../../../utils/toast';
import usePermission from '../../../../utils/CheckPermission';

const BrokerCommissionModal = ({
  open,
  onClose,
  agreement,
  onCredited,
  onOpenEditAgreement,
}) => {
  const [creditingStageId, setCreditingStageId] = useState(null);
  const canCredit = usePermission(['plot_purchase', 'broker_ledger', 'brokers_master'], 2);

  if (!agreement) return null;

  const dealAmt = Number(agreement.totalAgreementAmount || 0);
  const stages = Array.isArray(agreement.brokerCommissionStages)
    ? agreement.brokerCommissionStages
    : [];

  const totalPlanned = stages.reduce((sum, s) => {
    const val = Number(s.value || 0);
    const amt =
      s.status === 'CREDITED'
        ? Number(s.amount || 0)
        : s.commissionType === 'AMOUNT'
        ? val
        : Math.round(dealAmt * (val / 100) * 100) / 100;
    return sum + amt;
  }, 0);

  const totalCredited = stages
    .filter((s) => s.status === 'CREDITED')
    .reduce((sum, s) => sum + Number(s.amount || 0), 0);

  const handleCreditStage = async (stage) => {
    const val = Number(stage.value || 0);
    const amt =
      stage.commissionType === 'AMOUNT'
        ? val
        : Math.round(dealAmt * (val / 100) * 100) / 100;

    if (!amt || amt <= 0) {
      toast.error('Stage commission amount must be greater than ₹0.');
      return;
    }

    const ok = await confirmDialog({
      title: `Credit ${stage.stageName || `Stage ${stage.stageNumber}`}?`,
      text: `This will credit ₹${amt.toLocaleString('en-IN')} into ${agreement.brokerName || 'Broker'}'s ledger (${agreement.brokerCode || ''}) for Agreement #${agreement.agreementNumber}.`,
      confirmText: 'Yes, Credit to Ledger',
      cancelText: 'Cancel',
      isDanger: false,
    });
    if (!ok) return;

    const stageKey = stage._id || stage.stageNumber;
    try {
      setCreditingStageId(stageKey);
      const res = await api.post(
        `/plots/kisan-agreements/${agreement._id}/broker-commission/${stageKey}/credit`
      );
      toast.success(
        res.data?.message ||
          `${stage.stageName || `Stage ${stage.stageNumber}`} (₹${amt.toLocaleString('en-IN')}) credited to Broker ledger`
      );
      if (onCredited) await onCredited(res.data?.data?.agreement || null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to credit stage commission');
    } finally {
      setCreditingStageId(null);
    }
  };

  return (
    <Modalbox
      open={open}
      onClose={onClose}
      title="Broker Commission Stages"
      subtitle={`Agreement #${agreement.agreementNumber} • Deal Value: ₹${dealAmt.toLocaleString('en-IN')}`}
      icon={<UserCheck size={20} />}
      maxWidth="max-w-2xl"
      footer={
        <div className="flex items-center justify-between gap-2 w-full">
          <div>
            {onOpenEditAgreement && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                startIcon={Edit3}
                onClick={() => {
                  onClose();
                  onOpenEditAgreement(agreement);
                }}
              >
                Edit Broker / Stages
              </Button>
            )}
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      {!agreement.brokerId ? (
        <div className="p-6 text-center space-y-3 text-xs text-slate-500">
          <UserCheck className="mx-auto text-slate-300" size={36} />
          <p className="font-semibold text-slate-700">No Broker attached to this Plot Purchase</p>
          <p>Click &quot;Edit Broker / Stages&quot; below to attach a broker and set the 4 commission stages.</p>
        </div>
      ) : (
        <div className="space-y-4 text-xs">
          {/* Summary Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Attached Broker</span>
              <span className="font-bold text-slate-900">{agreement.brokerName}</span>
              {agreement.brokerCode && (
                <span className="ml-1.5 font-mono text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                  {agreement.brokerCode}
                </span>
              )}
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Planned</span>
              <span className="font-mono font-bold text-slate-800 text-sm">
                ₹{totalPlanned.toLocaleString('en-IN')}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Credited to Ledger</span>
              <span className="font-mono font-bold text-emerald-700 text-sm">
                ₹{totalCredited.toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          {/* Stages List */}
          <div className="space-y-2.5">
            {stages.map((stage, idx) => {
              const isCredited = stage.status === 'CREDITED';
              const val = Number(stage.value || 0);
              const stageAmt = isCredited
                ? Number(stage.amount || 0)
                : stage.commissionType === 'AMOUNT'
                ? val
                : Math.round(dealAmt * (val / 100) * 100) / 100;
              const stageKey = stage._id || stage.stageNumber;
              const isLoadingThis = creditingStageId === stageKey;

              return (
                <div
                  key={stageKey || idx}
                  className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    isCredited
                      ? 'bg-emerald-50/50 border-emerald-200'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">
                        {stage.stageName || `Stage ${stage.stageNumber || idx + 1}`}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                        {stage.commissionType === 'AMOUNT' ? `Fixed ₹${val.toLocaleString('en-IN')}` : `${val}% of Deal`}
                      </span>
                    </div>
                    {isCredited && stage.creditedAt && (
                      <p className="text-[11px] text-emerald-700">
                        Credited on {new Date(stage.creditedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 justify-between sm:justify-end">
                    <span className="font-mono font-bold text-sm text-slate-900">
                      ₹{stageAmt.toLocaleString('en-IN')}
                    </span>

                    {isCredited ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                        <CheckCircle2 size={13} />
                        Credited
                      </span>
                    ) : canCredit ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        loading={isLoadingThis}
                        disabled={Boolean(creditingStageId) || stageAmt <= 0}
                        onClick={() => handleCreditStage(stage)}
                      >
                        Credit to Ledger
                      </Button>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 text-slate-600 font-semibold text-[11px]">
                        <Clock size={12} />
                        Pending
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Modalbox>
  );
};

export default BrokerCommissionModal;
