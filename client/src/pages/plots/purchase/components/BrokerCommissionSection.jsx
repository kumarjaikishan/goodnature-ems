import React from 'react';
import { UserCheck, RefreshCw, Lock, CheckCircle2 } from 'lucide-react';
import { SearchableSelect, Input, Select } from '../../../../components/ui';

export const DEFAULT_BROKER_STAGE_NAMES = ['Agreement', 'Position', 'Booking', 'Registration', 'Mutation'];

export const defaultBrokerStages = () =>
  DEFAULT_BROKER_STAGE_NAMES.map((stageName, idx) => ({
    stageNumber: idx + 1,
    stageName,
    commissionType: 'PERCENT',
    value: '',
    status: 'PENDING',
  }));

const BrokerCommissionSection = ({
  brokerId = '',
  stages = [],
  defaultStages = null,
  totalAgreementAmount = 0,
  brokers = [],
  fetchBrokers,
  onBrokerChange,
  onStagesChange,
}) => {
  const hasAnyCredited = (stages || []).some((s) => s.status === 'CREDITED');
  const dealAmt = Math.max(0, Number(totalAgreementAmount) || 0);

  const fallbackStages =
    Array.isArray(defaultStages) && defaultStages.length > 0
      ? defaultStages.map((s, idx) => ({
          stageNumber: s.stageNumber || idx + 1,
          stageName: s.stageName || `Stage ${idx + 1}`,
          commissionType: s.commissionType === 'AMOUNT' ? 'AMOUNT' : 'PERCENT',
          value: s.value ?? '',
          status: 'PENDING',
        }))
      : defaultBrokerStages();

  const normalizedStages =
    Array.isArray(stages) && stages.length > 0 ? stages : fallbackStages;

  const totalPlanned = normalizedStages.reduce((sum, s) => {
    const val = Math.max(0, Number(s.value) || 0);
    const amt =
      s.commissionType === 'AMOUNT'
        ? val
        : Math.round(dealAmt * (val / 100) * 100) / 100;
    return sum + amt;
  }, 0);

  const handleStageField = (idx, field, val) => {
    const next = normalizedStages.map((s, i) => {
      if (i !== idx || s.status === 'CREDITED') return s;
      return { ...s, [field]: val };
    });
    onStagesChange(next);
  };

  const handleApplyDefaultTemplate = () => {
    const credited = normalizedStages.filter((s) => s.status === 'CREDITED');
    const creditedNames = new Set(
      credited.map((s) => String(s.stageName || '').trim().toLowerCase())
    );
    const pendingFromTpl = fallbackStages
      .filter((s) => !creditedNames.has(String(s.stageName || '').trim().toLowerCase()))
      .map((s) => ({ ...s, status: 'PENDING' }));
    const merged = [...credited, ...pendingFromTpl].map((s, idx) => ({
      ...s,
      stageNumber: idx + 1,
    }));
    onStagesChange(merged);
  };

  return (
    <div className="p-4 bg-slate-50/70 border border-slate-200 rounded-2xl space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
        <div>
          <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
            <UserCheck size={15} className="text-teal-700" />
            <span>Broker & Stage-Wise Commission Plan (Optional)</span>
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Fixed on this Plot Purchase only — stages are credited to the Broker&apos;s ledger only when you explicitly click Credit.
          </p>
        </div>
        {brokerId && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleApplyDefaultTemplate}
              className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-semibold cursor-pointer transition"
              title="Apply latest default stages & percentages from Brokers master"
            >
              Load Default Stages
            </button>
            <div className="text-right">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Planned</span>
              <span className="font-mono font-bold text-xs text-slate-800">
                ₹{totalPlanned.toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Broker Picker */}
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <SearchableSelect
            label="Attach Broker"
            placeholder="Select Broker (or leave empty)..."
            disabled={hasAnyCredited}
            options={[
              { value: '', label: 'No Broker' },
              ...brokers.map((b) => ({
                value: b._id,
                label: `${b.name}${b.brokerId ? ` (${b.brokerId})` : ''}`,
                subtitle: b.mobile ? `Mob: ${b.mobile}` : b.address || '',
              })),
            ]}
            value={brokerId || ''}
            onChange={(val) => {
              onBrokerChange(val || '');
              if (val && (!Array.isArray(stages) || stages.length === 0)) {
                onStagesChange(fallbackStages);
              }
            }}
          />
        </div>
        {fetchBrokers && (
          <button
            type="button"
            onClick={fetchBrokers}
            className="h-9 px-2.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-600 cursor-pointer transition"
            title="Refresh Brokers list"
          >
            <RefreshCw size={14} />
          </button>
        )}
      </div>

      {hasAnyCredited && (
        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1.5">
          <Lock size={12} className="shrink-0" />
          Broker cannot be changed because one or more commission stages have already been credited.
        </p>
      )}

      {/* 4 Stages Grid */}
      {brokerId && (
        <div className="space-y-2 pt-1">
          {normalizedStages.map((stage, idx) => {
            const isCredited = stage.status === 'CREDITED';
            const val = Math.max(0, Number(stage.value) || 0);
            const calcAmt = isCredited
              ? Number(stage.amount || 0)
              : stage.commissionType === 'AMOUNT'
              ? val
              : Math.round(dealAmt * (val / 100) * 100) / 100;

            return (
              <div
                key={stage.stageNumber || idx}
                className={`grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-xl border text-xs ${
                  isCredited
                    ? 'bg-emerald-50/50 border-emerald-200'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div className="sm:col-span-4">
                  <Input
                    size="sm"
                    disabled={isCredited}
                    placeholder={`Stage ${idx + 1}`}
                    value={stage.stageName ?? `Stage ${idx + 1}`}
                    onChange={(e) => handleStageField(idx, 'stageName', e.target.value)}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Select
                    size="sm"
                    disabled={isCredited}
                    value={stage.commissionType || 'PERCENT'}
                    onChange={(e) => handleStageField(idx, 'commissionType', e.target.value)}
                    options={[
                      { value: 'PERCENT', label: '% of Deal' },
                      { value: 'AMOUNT', label: '₹ Fixed' },
                    ]}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Input
                    size="sm"
                    type="number"
                    min="0"
                    step="any"
                    disabled={isCredited}
                    placeholder={stage.commissionType === 'AMOUNT' ? '₹ Amount' : '%'}
                    value={stage.value ?? ''}
                    onChange={(e) => handleStageField(idx, 'value', e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="sm:col-span-2 text-right">
                  {isCredited ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                      <CheckCircle2 size={11} />
                      ₹{calcAmt.toLocaleString('en-IN')}
                    </span>
                  ) : (
                    <span className="font-mono font-bold text-slate-700 text-xs">
                      ₹{calcAmt.toLocaleString('en-IN')}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default BrokerCommissionSection;
