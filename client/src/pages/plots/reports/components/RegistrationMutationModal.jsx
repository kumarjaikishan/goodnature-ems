import React, { useEffect, useState } from 'react';
import { FileCheck2, Landmark, MapPin, Loader2, CheckCircle2 } from 'lucide-react';
import Modalbox from '@/components/custommodal/Modalbox';
import Button from '@/components/ui/Button';
import DateInput from '@/components/ui/DateInput';
import api from '@/api/axios';
import { toast } from '@/utils/toast';
import { getBookingPlotNumbers } from '@/utils/plotBookingHelpers';

const toDateInput = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const TABS = [
  { id: 'registration', label: 'Registry / Kewala', sub: 'निबंधन', icon: FileCheck2 },
  { id: 'mutation', label: 'Mutation (Dakhil-Kharij)', sub: 'दाखिल-खारिज', icon: Landmark },
  { id: 'possession', label: 'Possession & Position', sub: 'दखल-कब्ज़ा', icon: MapPin },
];

const inputCls =
  'w-full px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600 transition';
const labelCls = 'block text-[11px] font-semibold text-slate-600 mb-1';

const RegistrationMutationModal = ({ open, onClose, booking, initialTab = 'registration', onSuccess }) => {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [saving, setSaving] = useState(false);

  const [reg, setReg] = useState({
    status: 'NOT_REGISTERED',
    deedNumber: '',
    deedDate: '',
    registryOffice: '',
    executantName: '',
    remarks: '',
  });

  const [mut, setMut] = useState({
    status: 'NOT_APPLIED',
    caseNumber: '',
    appliedDate: '',
    mutatedDate: '',
    circleOffice: '',
    halkaName: '',
    thanaNumber: '',
    khataNumber: '',
    khesraNumber: '',
    newJamabandiNumber: '',
    bhagNumber: '',
    pageNumber: '',
    correctionSlipNo: '',
    currentStage: '',
    remarks: '',
  });

  const [pos, setPos] = useState({
    status: 'NOT_HANDED_OVER',
    possessionDate: '',
    boundaries: { north: '', south: '', east: '', west: '' },
    remarks: '',
  });

  useEffect(() => {
    if (!open || !booking) return;
    setActiveTab(initialTab || 'registration');

    const r = booking.registration || {};
    const m = booking.mutation || {};
    const p = booking.possession || {};

    const firstLand = Array.isArray(booking.landSourcing) && booking.landSourcing.length > 0
      ? booking.landSourcing[0]
      : {};
    const allMauza = Array.isArray(booking.landSourcing)
      ? Array.from(new Set(booking.landSourcing.map((l) => l.mauja || l.agreementId?.mauja).filter(Boolean))).join(', ')
      : '';
    const allThana = Array.isArray(booking.landSourcing)
      ? Array.from(new Set(booking.landSourcing.map((l) => l.thanaNumber || l.agreementId?.thanaNumber).filter(Boolean))).join(', ')
      : '';
    const allKhata = Array.isArray(booking.landSourcing)
      ? Array.from(new Set(booking.landSourcing.map((l) => l.khataNumber || l.agreementId?.khataNumber).filter(Boolean))).join(', ')
      : '';
    const allKhesra = Array.isArray(booking.landSourcing)
      ? Array.from(new Set(booking.landSourcing.map((l) => l.khesraNumber || l.agreementId?.khesraNumber).filter(Boolean))).join(', ')
      : '';

    const plotBoundaries = booking.plotId?.boundaries || {};

    setReg({
      status: r.status || 'NOT_REGISTERED',
      deedNumber: r.deedNumber || '',
      deedDate: toDateInput(r.deedDate),
      registryOffice: r.registryOffice || '',
      executantName: r.executantName || '',
      remarks: r.remarks || '',
    });

    setMut({
      status: m.status || 'NOT_APPLIED',
      caseNumber: m.caseNumber || '',
      appliedDate: toDateInput(m.appliedDate),
      mutatedDate: toDateInput(m.mutatedDate),
      circleOffice: m.circleOffice || '',
      halkaName: m.halkaName || allMauza || firstLand.mauja || '',
      thanaNumber: m.thanaNumber || allThana || firstLand.thanaNumber || '',
      khataNumber: m.khataNumber || allKhata || firstLand.khataNumber || '',
      khesraNumber: m.khesraNumber || allKhesra || firstLand.khesraNumber || '',
      newJamabandiNumber: m.newJamabandiNumber || '',
      bhagNumber: m.bhagNumber || '',
      pageNumber: m.pageNumber || '',
      correctionSlipNo: m.correctionSlipNo || '',
      currentStage: m.currentStage || '',
      remarks: m.remarks || '',
    });

    setPos({
      status: p.status || 'NOT_HANDED_OVER',
      possessionDate: toDateInput(p.possessionDate),
      boundaries: {
        north: p.boundaries?.north || plotBoundaries.north || '',
        south: p.boundaries?.south || plotBoundaries.south || '',
        east: p.boundaries?.east || plotBoundaries.east || '',
        west: p.boundaries?.west || plotBoundaries.west || '',
      },
      remarks: p.remarks || '',
    });
  }, [open, booking, initialTab]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!booking?._id) return;

    if (reg.status === 'REGISTERED' && !reg.deedNumber.trim()) {
      setActiveTab('registration');
      toast.warning('Please enter Deed / Kewala Number when Registration Status is Registered.');
      return;
    }
    if (['APPLIED_PENDING', 'OBJECTION', 'MUTATED'].includes(mut.status) && !mut.caseNumber.trim()) {
      setActiveTab('mutation');
      toast.warning('Please enter the Mutation Case Number (वाद संख्या).');
      return;
    }

    try {
      setSaving(true);
      const res = await api.put(`/plots/bookings/${booking._id}/legal-records`, {
        registration: reg,
        mutation: mut,
        possession: pos,
      });
      toast.success('Registration, Mutation & Possession details saved!');
      onSuccess?.(res.data?.data || res.data);
      onClose?.();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save legal & possession details');
    } finally {
      setSaving(false);
    }
  };

  if (!booking) return null;
  const plotLabel = getBookingPlotNumbers(booking, booking.plotId?.plotNumber || 'N/A');

  return (
    <Modalbox
      open={open}
      onClose={() => !saving && onClose?.()}
      title="Registry, Mutation & Land Position (Bihar)"
      subtitle={`Booking #${booking.bookingNumber || '-'} • Plot ${plotLabel} • ${booking.customerId?.name || booking.customerName || '-'}`}
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleSave} className="space-y-4">
        {/* Clean Tab Bar */}
        <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-white text-teal-800 shadow-xs border border-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                }`}
              >
                <Icon size={14} className={active ? 'text-teal-700' : 'text-slate-400'} />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* ── TAB 1: REGISTRATION (KEWALA / NIBANDHAN) ── */}
        {activeTab === 'registration' && (
          <div className="space-y-3 bg-slate-50/70 p-4 rounded-xl border border-slate-200/80">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Registration Status</label>
                <select
                  value={reg.status}
                  onChange={(e) => setReg((prev) => ({ ...prev, status: e.target.value }))}
                  className={inputCls}
                >
                  <option value="NOT_REGISTERED">Not Registered</option>
                  <option value="IN_PROGRESS">In Progress / Applied</option>
                  <option value="REGISTERED">Registered (Kewala Done)</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Deed / Kewala No. (दस्तावेज़ सं.)</label>
                <input
                  type="text"
                  value={reg.deedNumber}
                  onChange={(e) => setReg((prev) => ({ ...prev, deedNumber: e.target.value.toUpperCase() }))}
                  placeholder="e.g. 14582"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Registration Date (निबंधन तिथि)</label>
                <DateInput
                  value={reg.deedDate}
                  onChange={(e) => setReg((prev) => ({ ...prev, deedDate: e.target.value }))}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Registry / Sub-Registrar Office (निबंधन कार्यालय)</label>
                <input
                  type="text"
                  value={reg.registryOffice}
                  onChange={(e) => setReg((prev) => ({ ...prev, registryOffice: e.target.value }))}
                  placeholder="e.g. SRO Rajgir / DSRO Bihar Sharif"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Seller / Executant (विक्रेता)</label>
                <input
                  type="text"
                  value={reg.executantName}
                  onChange={(e) => setReg((prev) => ({ ...prev, executantName: e.target.value }))}
                  placeholder="Company / Director / Land Owner Name"
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className={labelCls}>Registry Remarks</label>
              <textarea
                rows={2}
                value={reg.remarks}
                onChange={(e) => setReg((prev) => ({ ...prev, remarks: e.target.value }))}
                placeholder="Any note regarding registry / deed execution..."
                className={inputCls}
              />
            </div>
          </div>
        )}

        {/* ── TAB 2: MUTATION (DAKHIL-KHARIJ / BIHAR BHUMI) ── */}
        {activeTab === 'mutation' && (
          <div className="space-y-3 bg-slate-50/70 p-4 rounded-xl border border-slate-200/80">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Mutation Status (दाखिल-खारिज स्थिति)</label>
                <select
                  value={mut.status}
                  onChange={(e) => setMut((prev) => ({ ...prev, status: e.target.value }))}
                  className={inputCls}
                >
                  <option value="NOT_APPLIED">Not Applied</option>
                  <option value="APPLIED_PENDING">Applied / Pending</option>
                  <option value="OBJECTION">Objection (आपत्ति)</option>
                  <option value="MUTATED">Mutated / Approved (स्वीकृत)</option>
                  <option value="REJECTED">Rejected (अस्वीकृत)</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Mutation Case No. (वाद संख्या)</label>
                <input
                  type="text"
                  value={mut.caseNumber}
                  onChange={(e) => setMut((prev) => ({ ...prev, caseNumber: e.target.value.toUpperCase() }))}
                  placeholder="e.g. 2418/2026-27"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Applied Date (आवेदन तिथि)</label>
                <DateInput
                  value={mut.appliedDate}
                  onChange={(e) => setMut((prev) => ({ ...prev, appliedDate: e.target.value }))}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Anchal / Circle Office (अंचल)</label>
                <input
                  type="text"
                  value={mut.circleOffice}
                  onChange={(e) => setMut((prev) => ({ ...prev, circleOffice: e.target.value }))}
                  placeholder="e.g. Rajgir / Bihar Sharif"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Halka / Mauza (हल्का / मौजा)</label>
                <input
                  type="text"
                  value={mut.halkaName}
                  onChange={(e) => setMut((prev) => ({ ...prev, halkaName: e.target.value }))}
                  placeholder="e.g. Samsera"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Current Officer Stage (वर्तमान स्तर)</label>
                <select
                  value={mut.currentStage}
                  onChange={(e) => setMut((prev) => ({ ...prev, currentStage: e.target.value }))}
                  className={inputCls}
                >
                  <option value="">Select Stage</option>
                  <option value="Online Submitted">Online Submitted (Bihar Bhumi)</option>
                  <option value="Halka Karamchari">Pending at Halka Karamchari</option>
                  <option value="Circle Inspector (CI)">Pending at Circle Inspector (CI)</option>
                  <option value="Circle Officer (CO)">Pending at Circle Officer (CO)</option>
                  <option value="Completed / Correction Slip">Completed (Correction Slip Issued)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Thana No. (थाना सं.)</label>
                <input
                  type="text"
                  value={mut.thanaNumber}
                  onChange={(e) => setMut((prev) => ({ ...prev, thanaNumber: e.target.value }))}
                  placeholder="e.g. 482"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Khata No. (खाता सं.)</label>
                <input
                  type="text"
                  value={mut.khataNumber}
                  onChange={(e) => setMut((prev) => ({ ...prev, khataNumber: e.target.value }))}
                  placeholder="e.g. 56"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Khesra No. (खेसरा सं.)</label>
                <input
                  type="text"
                  value={mut.khesraNumber}
                  onChange={(e) => setMut((prev) => ({ ...prev, khesraNumber: e.target.value }))}
                  placeholder="e.g. 358"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className={labelCls}>New Jamabandi No.</label>
                <input
                  type="text"
                  value={mut.newJamabandiNumber}
                  onChange={(e) => setMut((prev) => ({ ...prev, newJamabandiNumber: e.target.value }))}
                  placeholder="नई जमाबंदी सं."
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Bhag No. (भाग सं.)</label>
                <input
                  type="text"
                  value={mut.bhagNumber}
                  onChange={(e) => setMut((prev) => ({ ...prev, bhagNumber: e.target.value }))}
                  placeholder="Reg-II Bhag"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Page No. (पृष्ठ सं.)</label>
                <input
                  type="text"
                  value={mut.pageNumber}
                  onChange={(e) => setMut((prev) => ({ ...prev, pageNumber: e.target.value }))}
                  placeholder="Reg-II Page"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Mutated / Order Date</label>
                <DateInput
                  value={mut.mutatedDate}
                  onChange={(e) => setMut((prev) => ({ ...prev, mutatedDate: e.target.value }))}
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className={labelCls}>Correction Slip / Revenue Receipt No. (शुद्धि पत्र / रसीद सं.)</label>
              <input
                type="text"
                value={mut.correctionSlipNo}
                onChange={(e) => setMut((prev) => ({ ...prev, correctionSlipNo: e.target.value }))}
                placeholder="e.g. CS-2026-9910"
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Mutation Remarks / Objection Reason</label>
              <textarea
                rows={2}
                value={mut.remarks}
                onChange={(e) => setMut((prev) => ({ ...prev, remarks: e.target.value }))}
                placeholder="Halka report note, objection details, or CO order remarks..."
                className={inputCls}
              />
            </div>
          </div>
        )}

        {/* ── TAB 3: POSSESSION & SITE POSITION (DAKHAL-KABZA & CHAUHADDI) ── */}
        {activeTab === 'possession' && (
          <div className="space-y-3 bg-slate-50/70 p-4 rounded-xl border border-slate-200/80">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Possession Status (दखल-कब्ज़ा)</label>
                <select
                  value={pos.status}
                  onChange={(e) => setPos((prev) => ({ ...prev, status: e.target.value }))}
                  className={inputCls}
                >
                  <option value="NOT_HANDED_OVER">Not Handed Over</option>
                  <option value="DEMARCATION_DONE">Demarcation / Paimaish Done</option>
                  <option value="HANDED_OVER">Physical Possession Given</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Possession Date (दखल तिथि)</label>
                <DateInput
                  value={pos.possessionDate}
                  onChange={(e) => setPos((prev) => ({ ...prev, possessionDate: e.target.value }))}
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className={labelCls}>Actual Sold Land Chauhaddi / Boundaries (वास्तविक चौहद्दी)</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <input
                  type="text"
                  value={pos.boundaries.north}
                  onChange={(e) =>
                    setPos((prev) => ({ ...prev, boundaries: { ...prev.boundaries, north: e.target.value } }))
                  }
                  placeholder="North (उत्तर)"
                  className={inputCls}
                />
                <input
                  type="text"
                  value={pos.boundaries.south}
                  onChange={(e) =>
                    setPos((prev) => ({ ...prev, boundaries: { ...prev.boundaries, south: e.target.value } }))
                  }
                  placeholder="South (दक्षिण)"
                  className={inputCls}
                />
                <input
                  type="text"
                  value={pos.boundaries.east}
                  onChange={(e) =>
                    setPos((prev) => ({ ...prev, boundaries: { ...prev.boundaries, east: e.target.value } }))
                  }
                  placeholder="East (पूरब)"
                  className={inputCls}
                />
                <input
                  type="text"
                  value={pos.boundaries.west}
                  onChange={(e) =>
                    setPos((prev) => ({ ...prev, boundaries: { ...prev.boundaries, west: e.target.value } }))
                  }
                  placeholder="West (पश्चिम)"
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className={labelCls}>Possession &amp; Site Position Notes</label>
              <textarea
                rows={2}
                value={pos.remarks}
                onChange={(e) => setPos((prev) => ({ ...prev, remarks: e.target.value }))}
                placeholder="Physical handover details, amin / surveyor note..."
                className={inputCls}
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? (
              <span className="flex items-center gap-1.5">
                <Loader2 size={14} className="animate-spin" /> Saving...
              </span>
            ) : (
              <span className="flex items-center gap-1.5">
                <CheckCircle2 size={14} /> Save Legal &amp; Position Records
              </span>
            )}
          </Button>
        </div>
      </form>
    </Modalbox>
  );
};

export default RegistrationMutationModal;
