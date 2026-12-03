import React, { useState } from 'react';
import {
  Building2,
  Plus,
  Trash2,
  Paperclip,
  UploadCloud,
  Compass,
  Layers,
  Users,
  ExternalLink,
  Eye,
  FileText,
  RefreshCw,
} from 'lucide-react';
import Modalbox from '../../../../components/custommodal/Modalbox';
import { SearchableSelect, DateInput, Input, Button, Select } from '../../../../components/ui';
import DocumentPreviewModal from './DocumentPreviewModal';
import BrokerCommissionSection from './BrokerCommissionSection';
import api from '../../../../api/axios';
import { toast } from '../../../../utils/toast';

const CreateAgreementModal = ({
  open,
  onClose,
  createForm,
  setCreateForm,
  createLoading,
  setCreateLoading,
  fetchAgreements,
  sellers = [],
  purchasers = [],
  projects = [],
  brokers = [],
  defaultBrokerStagesList = null,
  fetchSellers,
  fetchPurchasers,
  fetchProjects,
  fetchBrokers,
}) => {
  const [activeChaudhiIdx, setActiveChaudhiIdx] = useState(null);
  const [uploadingIdx, setUploadingIdx] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [quickProjectOpen, setQuickProjectOpen] = useState(false);
  const [quickProjectName, setQuickProjectName] = useState('');
  const [quickProjectCode, setQuickProjectCode] = useState('');
  const [quickProjectSubmitting, setQuickProjectSubmitting] = useState(false);

  const handleQuickCreateProject = async (e) => {
    e.preventDefault();
    if (!quickProjectName.trim()) {
      toast.error('Project Name is required');
      return;
    }
    try {
      setQuickProjectSubmitting(true);
      const res = await api.post('/plots/projects', {
        name: quickProjectName.trim(),
        code: quickProjectCode.trim().toUpperCase(),
      });
      const newProj = res.data?.data || res.data;
      toast.success(`Project "${newProj.name}" created!`);
      if (fetchProjects) await fetchProjects();
      setCreateForm((prev) => ({
        ...prev,
        projectId: newProj._id,
        projectName: newProj.name,
      }));
      setQuickProjectName('');
      setQuickProjectCode('');
      setQuickProjectOpen(false);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create Project');
    } finally {
      setQuickProjectSubmitting(false);
    }
  };

  // Auto-default purchaser from purchasers directory if not set
  React.useEffect(() => {
    if (open && Array.isArray(purchasers) && purchasers.length > 0) {
      const defaultP = purchasers.find((p) => p.isDefault) || purchasers[0];
      const curPurchasers = createForm.purchasers || [];
      if (defaultP && (curPurchasers.length === 0 || (!curPurchasers[0]?.name && !curPurchasers[0]?.purchaserId))) {
        setCreateForm((prev) => ({
          ...prev,
          purchasers: [
            {
              purchaserId: defaultP._id,
              name: defaultP.name || '',
              contact: defaultP.contact || defaultP.mobile || '',
              mobile: defaultP.mobile || defaultP.contact || '',
              aadhaarNumber: defaultP.aadhaarNumber || '',
              panNumber: defaultP.panNumber || '',
              address: defaultP.address || '',
            },
          ],
        }));
      }
    }
  }, [open, purchasers]);

  const handleSelectExistingFarmer = (idx, sellerId) => {
    const selectedSeller = (sellers || []).find((s) => s._id === sellerId);
    if (!selectedSeller) return;
    const updated = [...(createForm.farmers || [])];
    updated[idx] = {
      ...updated[idx],
      name: selectedSeller.name || '',
      guardianName: selectedSeller.guardianName || '',
      relation: selectedSeller.relation || 'Father',
      mobile: selectedSeller.mobile || '',
      aadhaarNumber: selectedSeller.aadhaarNumber || '',
      panNumber: selectedSeller.panNumber || '',
      address: selectedSeller.address || '',
    };
    setCreateForm({ ...createForm, farmers: updated });
    toast.success(`Loaded details for ${selectedSeller.name}`);
  };

  const handleSelectExistingPurchaser = (idx, purchaserId) => {
    const selectedPurchaser = (purchasers || []).find((p) => p._id === purchaserId);
    if (!selectedPurchaser) return;
    const updated = [...(createForm.purchasers || [])];
    updated[idx] = {
      ...updated[idx],
      name: selectedPurchaser.name || '',
      contact: selectedPurchaser.contact || '',
      mobile: selectedPurchaser.mobile || '',
      aadhaarNumber: selectedPurchaser.aadhaarNumber || '',
      panNumber: selectedPurchaser.panNumber || '',
    };
    setCreateForm({ ...createForm, purchasers: updated });
    toast.success(`Selected purchaser: ${selectedPurchaser.name}`);
  };

  // ─── PARCELS HANDLERS ──────────────────────────────────────────
  const handleParcelChange = (idx, field, val) => {
    const updated = [...(createForm.landParcels || [])];
    updated[idx] = { ...updated[idx], [field]: val };

    // Auto calculate parcel cost if dismil or rate changes
    if (field === 'araziDismil' || field === 'ratePerDismil') {
      const dismil = Number(field === 'araziDismil' ? val : updated[idx].araziDismil) || 0;
      const rate = Number(field === 'ratePerDismil' ? val : updated[idx].ratePerDismil) || 0;
      updated[idx].totalAmount = Math.round(dismil * rate);
      updated[idx].totalSqFt = Math.round(dismil * 435.6 * 100) / 100;
      updated[idx].ratePerSqFt = rate > 0 ? Math.round((rate / 435.6) * 100) / 100 : 0;
    }

    setCreateForm({ ...createForm, landParcels: updated });
  };

  const handleChaudhiChange = (idx, direction, val) => {
    const updated = [...(createForm.landParcels || [])];
    updated[idx] = {
      ...updated[idx],
      chaudhi: {
        ...(updated[idx].chaudhi || { north: '', south: '', east: '', west: '' }),
        [direction]: val,
      },
    };
    setCreateForm({ ...createForm, landParcels: updated });
  };

  const addParcelRow = () => {
    const defaultMauja = createForm.landParcels?.[0]?.mauja || '';
    const defaultThana = createForm.landParcels?.[0]?.thanaNumber || '';
    const defaultRate = createForm.landParcels?.[0]?.ratePerDismil || '';

    setCreateForm({
      ...createForm,
      landParcels: [
        ...(createForm.landParcels || []),
        {
          mauja: defaultMauja,
          thanaNumber: defaultThana,
          khataNumber: '',
          khesraNumber: '',
          jamabandiNumber: '',
          chaudhi: { north: '', south: '', east: '', west: '' },
          araziDismil: '',
          totalSqFt: 0,
          ratePerDismil: defaultRate,
          ratePerSqFt: 0,
          totalAmount: '',
          remarks: '',
        },
      ],
    });
  };

  const removeParcelRow = (idx) => {
    if ((createForm.landParcels || []).length <= 1) return;
    setCreateForm({
      ...createForm,
      landParcels: createForm.landParcels.filter((_, i) => i !== idx),
    });
  };

  // ─── FARMERS HANDLERS ──────────────────────────────────────────
  const handleFarmerChange = (idx, field, val) => {
    const updated = [...(createForm.farmers || [])];
    updated[idx] = { ...updated[idx], [field]: val };
    setCreateForm({ ...createForm, farmers: updated });
  };

  const addFarmerRow = () => {
    setCreateForm({
      ...createForm,
      farmers: [
        ...(createForm.farmers || []),
        {
          name: '',
          guardianName: '',
          relation: 'Father',
          mobile: '',
          aadhaarNumber: '',
          panNumber: '',
          sharePercent: 0,
          address: '',
        },
      ],
    });
  };

  const removeFarmerRow = (idx) => {
    if ((createForm.farmers || []).length <= 1) return;
    setCreateForm({
      ...createForm,
      farmers: createForm.farmers.filter((_, i) => i !== idx),
    });
  };

  // ─── PURCHASERS / BUYERS HANDLERS ────────────────────────────
  const handlePurchaserChange = (idx, field, val) => {
    const updated = [...(createForm.purchasers || [])];
    updated[idx] = { ...updated[idx], [field]: val };
    setCreateForm({ ...createForm, purchasers: updated });
  };

  const addPurchaserRow = () => {
    setCreateForm({
      ...createForm,
      purchasers: [
        ...(createForm.purchasers || []),
        {
          name: '',
          contact: '',
          aadhaarNumber: '',
        },
      ],
    });
  };

  const removePurchaserRow = (idx) => {
    if ((createForm.purchasers || []).length <= 1) return;
    setCreateForm({
      ...createForm,
      purchasers: createForm.purchasers.filter((_, i) => i !== idx),
    });
  };

  // ─── ATTACHMENTS HANDLERS ──────────────────────────────────────
  const handleAttachmentChange = (idx, field, val) => {
    const updated = [...(createForm.attachments || [])];
    updated[idx] = { ...updated[idx], [field]: val };
    setCreateForm({ ...createForm, attachments: updated });
  };

  const addAttachmentRow = () => {
    setCreateForm({
      ...createForm,
      attachments: [
        ...(createForm.attachments || []),
        {
          fileName: '',
          fileType: 'Agreement Scan',
          fileUrl: '',
          fileSize: 0,
          description: '',
        },
      ],
    });
  };

  const removeAttachmentRow = (idx) => {
    setCreateForm({
      ...createForm,
      attachments: (createForm.attachments || []).filter((_, i) => i !== idx),
    });
  };

  const handleFileUpload = async (idx, file) => {
    if (!file) return;

    // Security & format checks
    const allowedExts = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tiff', '.tif', '.avif'];
    const fileExt = '.' + (file.name.split('.').pop() || '').toLowerCase();
    if (!allowedExts.includes(fileExt)) {
      toast.error('Invalid file type! Only PDF documents and Images (JPG, PNG, WEBP, GIF, BMP, TIFF) are allowed.');
      return;
    }

    const MAX_SIZE = 20 * 1024 * 1024; // 20 MB
    if (file.size > MAX_SIZE) {
      toast.error('File size exceeds the 20MB limit. Please upload a smaller or compressed document.');
      return;
    }

    setUploadingIdx(idx);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await api.post('/plots/kisan-agreements/upload-document', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const data = res.data?.data || res.data;
      const updated = [...(createForm.attachments || [])];
      updated[idx] = {
        ...updated[idx],
        fileUrl: data.url || data.secure_url,
        fileName: updated[idx].fileName || file.name.replace(/\.[^/.]+$/, ''),
        fileSize: data.fileSize || file.size,
        format: data.format || fileExt.replace('.', ''),
      };
      setCreateForm({ ...createForm, attachments: updated });
      toast.success('Document uploaded successfully!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to upload document');
    } finally {
      setUploadingIdx(null);
    }
  };

  // ─── AGGREGATES CALCULATION ────────────────────────────────────
  const parcels = createForm.landParcels || [];
  const totalDismil = Math.round(parcels.reduce((sum, p) => sum + (Number(p.araziDismil) || 0), 0) * 1000) / 1000;
  const totalSqFt = Math.round(totalDismil * 435.6 * 100) / 100;
  const calculatedTotalCost = Math.round(parcels.reduce((sum, p) => sum + (Number(p.totalAmount) || 0), 0));
  const avgRatePerDismil = totalDismil > 0 ? Math.round(calculatedTotalCost / totalDismil) : 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (parcels.length === 0) {
      toast.error('Please add at least one land parcel.');
      return;
    }

    const validFarmers = (createForm.farmers || []).filter((f) => f && f.name && f.name.trim());
    if (validFarmers.length === 0) {
      toast.error('Please choose at least one Land Seller from the directory.');
      return;
    }

    const validPurchasers = (createForm.purchasers || []).filter((p) => p && p.name && p.name.trim());

    setCreateLoading(true);
    try {
      const payload = {
        ...createForm,
        farmers: validFarmers,
        purchasers: validPurchasers,
        araziDismil: totalDismil,
        totalSqFt,
        totalAgreementAmount: calculatedTotalCost,
        ratePerDismil: avgRatePerDismil,
      };
      await api.post('/plots/kisan-agreements', payload);
      toast.success('Kisan Land Agreement registered successfully!');
      onClose();
      fetchAgreements();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create agreement');
    } finally {
      setCreateLoading(false);
    }
  };

  return (
    <Modalbox
      open={open}
      onClose={onClose}
      outside={false}
      size="4xl"
      title="New Plot Purchase Agreement"
      subtitle="Record land & plot details, Chaudhi boundaries, Kisan owners, and upload document attachments."
      footer={
        <div className="flex items-center justify-between w-full">
          <div className="text-xs text-slate-500 font-medium">
            Total Agreed: <strong className="text-emerald-700 font-bold">₹{calculatedTotalCost.toLocaleString('en-IN')}</strong> for{' '}
            <strong className="text-teal-800 font-bold">{totalDismil} Dismil</strong> ({parcels.length} plots/land)
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={createLoading}
              disabled={createLoading || uploadingIdx !== null || parcels.length === 0}
              onClick={handleSubmit}
            >
              Save Plot Purchase Agreement
            </Button>
          </div>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-6">
          {/* Project & Agreement Details */}
          <div className="space-y-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80">
            {/* Project Selection / Creation */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
              <div className="flex-1">
                <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                  <Building2 size={13} className="text-teal-700" />
                  Select Project / Colony Name <span className="text-[10px] font-normal text-slate-500">(All plots & plot sales will be mapped under this project)</span>
                </label>
                <SearchableSelect
                  placeholder="-- Select Existing Project (or click + New Project) --"
                  searchPlaceholder="Search project by name or code..."
                  options={[
                    { value: '', label: '-- None / Standalone Land Purchase --' },
                    ...(projects || []).map((p) => ({
                      value: p._id,
                      label: p.code ? `${p.name} [${p.code}]` : p.name,
                      subLabel: p.location ? `Location: ${p.location}` : undefined,
                    })),
                  ]}
                  value={createForm.projectId || ''}
                  onChange={(val) => {
                    const selProj = (projects || []).find((p) => p._id === val);
                    setCreateForm({
                      ...createForm,
                      projectId: val || '',
                      projectName: selProj ? selProj.name : '',
                    });
                  }}
                  className="w-full"
                />
              </div>

              <button
                type="button"
                onClick={() => setQuickProjectOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-xl text-xs font-bold transition cursor-pointer self-end shrink-0 shadow-xs"
              >
                <Plus size={14} />
                <span>Create New Project</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1 items-start">
              <Input
                label="Agreement Number"
                required
                size="sm"
                placeholder="e.g. AGR001 or AGR-2627-001"
                className="uppercase font-bold text-teal-900 placeholder:font-normal"
                value={createForm.agreementNumber || ''}
                onChange={(e) => setCreateForm({ ...createForm, agreementNumber: e.target.value })}
              />

              <DateInput
                label="Agreement Date"
                size="sm"
                required
                value={createForm.agreementDate}
                onChange={(e) => setCreateForm({ ...createForm, agreementDate: e.target.value })}
              />

              <DateInput
                label="End / Expiry Date (Optional)"
                size="sm"
                min={createForm.agreementDate || undefined}
                value={createForm.agreementEndDate || ''}
                onChange={(e) => setCreateForm({ ...createForm, agreementEndDate: e.target.value })}
              />

              <Input
                label="General Remarks / Notes"
                size="sm"
                placeholder="Remarks / Notes..."
                value={createForm.remarks || ''}
                onChange={(e) => setCreateForm({ ...createForm, remarks: e.target.value })}
              />
            </div>
          </div>

          {/* ── SECTION 1: LAND SELLERS ── */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
              <div className="flex items-center gap-2">
                <Users className="text-teal-700" size={18} />
                <h4 className="text-xs md:text-sm font-bold text-slate-800 uppercase tracking-wider">
                  1. Land Seller Details ({(createForm.farmers || []).length}) *
                </h4>
              </div>
              <button
                type="button"
                onClick={addFarmerRow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer"
              >
                <Plus size={14} />
                <span>Add Another Land Seller</span>
              </button>
            </div>

            <div className="space-y-3">
              {(createForm.farmers || []).map((farmer, idx) => (
                <div key={idx} className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3 relative">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 bg-teal-700 text-white rounded-full flex items-center justify-center text-[10px] font-bold">
                        {idx + 1}
                      </span>
                      <span className="text-xs font-bold text-slate-800">Land Seller #{idx + 1}</span>
                    </div>

                    {(createForm.farmers || []).length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeFarmerRow(idx)}
                        className="text-rose-500 hover:bg-rose-50 px-2 py-1 rounded-lg text-xs font-bold cursor-pointer transition flex items-center gap-1"
                        title="Remove land seller"
                      >
                        <Trash2 size={14} />
                        <span>Remove Seller</span>
                      </button>
                    )}
                  </div>

                  {/* Search / Select Dropdown */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Choose Land Seller from Directory *
                    </label>
                    <SearchableSelect
                      placeholder="-- Search / Select Land Seller (Name, Mobile, Father, Village) --"
                      searchPlaceholder="Search by name, mobile, father, address..."
                      options={(sellers || []).map((s) => {
                        const coNames = Array.isArray(s.coSellers) ? s.coSellers.map((cs) => cs.name).filter(Boolean) : [];
                        const coMobiles = Array.isArray(s.coSellers) ? s.coSellers.map((cs) => cs.mobile).filter(Boolean) : [];
                        const allMobiles = [s.mobile, ...coMobiles].filter(Boolean).join(', ');
                        return {
                          value: s._id,
                          label: coNames.length > 0 ? `${s.name}, ${coNames.join(', ')}` : s.name,
                          subtitle: `${allMobiles}${s.guardianName ? ` • s/o ${s.guardianName}` : ''}${s.address ? ` • ${s.address}` : ''}`.trim(),
                        };
                      })}
                      value={
                        farmer.sellerId ||
                        (sellers.find((s) => s.name === farmer.name && (s.mobile === farmer.mobile || !farmer.mobile))?._id || '')
                      }
                      onChange={(val) => {
                        if (val) {
                          handleSelectExistingFarmer(idx, val);
                        }
                      }}
                      allowClear={false}
                      containerClassName="w-full"
                      className="text-xs h-9 border-teal-300 bg-white rounded-xl shadow-2xs"
                    />
                  </div>

                  {/* Display Selected Seller Details Card */}
                  {farmer.name ? (
                    <div className="p-3 bg-white border border-teal-200/70 rounded-xl shadow-2xs">
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 text-xs">
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-slate-400">Seller Full Name</span>
                          <span className="font-bold text-teal-900 text-xs block truncate" title={farmer.name}>
                            {farmer.name}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-slate-400">Guardian / Father</span>
                          <span className="font-semibold text-slate-700 text-xs block truncate" title={farmer.guardianName || '-'}>
                            {farmer.guardianName ? `${farmer.relation || 'Father'}: ${farmer.guardianName}` : '-'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-slate-400">Mobile Number</span>
                          <span className="font-semibold text-slate-700 text-xs block truncate">
                            {farmer.mobile || '-'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-slate-400">Aadhaar Number</span>
                          <span className="font-medium text-slate-700 text-xs block font-mono">
                            {farmer.aadhaarNumber || '-'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-slate-400">PAN Card</span>
                          <span className="font-medium text-slate-700 text-xs block font-mono uppercase">
                            {farmer.panNumber || '-'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-slate-400">Village Address</span>
                          <span className="font-medium text-slate-700 text-xs block truncate" title={farmer.address || '-'}>
                            {farmer.address || '-'}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 bg-amber-50/70 border border-dashed border-amber-200 rounded-xl text-[11px] text-amber-800 flex items-center gap-2">
                      <Users size={14} className="text-amber-600 shrink-0" />
                      <span>Select a land seller from the directory dropdown above to populate their details.</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* ── SECTION 2: LAND & PLOT DETAILS ── */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200/80 pb-2">
              <Layers size={16} className="text-teal-700" />
              <h4 className="text-xs font-bold text-teal-800 uppercase tracking-wider">
                2. Land & Plot Details (जमीन एवं खेसरा विवरण) *
              </h4>
            </div>

            {/* Land Detail Cards List */}
            <div className="space-y-4">
              {parcels.map((parcel, idx) => (
                <div
                  key={idx}
                  className="p-4 bg-slate-50/80 border border-slate-200/90 rounded-2xl space-y-3.5 relative hover:border-teal-300 transition shadow-2xs"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200/60">
                    <span className="text-xs font-black text-teal-900 flex items-center gap-2">
                      <span className="w-5 h-5 bg-teal-700 text-white rounded-full flex items-center justify-center text-[10px] font-bold">
                        {idx + 1}
                      </span>
                      <span>Land & Plot Detail #{idx + 1}</span>
                    </span>

                    {parcels.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeParcelRow(idx)}
                        className="text-rose-500 hover:bg-rose-50 px-2 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1"
                        title="Remove this land detail"
                      >
                        <Trash2 size={14} />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>

                  {/* Identification Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Thana Number</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="Thana No."
                        className="h-8 w-full bg-white border border-slate-300 focus:ring-2 focus:ring-teal-600 rounded-lg px-2 text-xs font-medium outline-none"
                        value={parcel.thanaNumber}
                        onChange={(e) => handleParcelChange(idx, 'thanaNumber', e.target.value.replace(/\D/g, ''))}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Mauja / Village *</label>
                      <input
                        type="text"
                        required
                        placeholder="Mauja / Village"
                        className="h-8 w-full bg-white border border-slate-300 focus:ring-2 focus:ring-teal-600 rounded-lg px-2 text-xs font-medium outline-none"
                        value={parcel.mauja}
                        onChange={(e) => handleParcelChange(idx, 'mauja', e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Jamabandi No.</label>
                      <input
                        type="text"
                        placeholder="Jamabandi No."
                        className="h-8 w-full bg-white border border-slate-300 focus:ring-2 focus:ring-teal-600 rounded-lg px-2 text-xs font-medium outline-none"
                        value={parcel.jamabandiNumber}
                        onChange={(e) => handleParcelChange(idx, 'jamabandiNumber', e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Khata Number *</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        required
                        placeholder="Khata No."
                        className="h-8 w-full bg-white border border-slate-300 focus:ring-2 focus:ring-teal-600 rounded-lg px-2 text-xs font-medium outline-none"
                        value={parcel.khataNumber}
                        onChange={(e) => handleParcelChange(idx, 'khataNumber', e.target.value.replace(/\D/g, ''))}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Khesra / Plot No *</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        required
                        placeholder="Khesra / Plot No."
                        className="h-8 w-full bg-white border border-slate-300 focus:ring-2 focus:ring-teal-600 rounded-lg px-2 text-xs font-bold text-teal-800 outline-none"
                        value={parcel.khesraNumber}
                        onChange={(e) => handleParcelChange(idx, 'khesraNumber', e.target.value.replace(/\D/g, ''))}
                      />
                    </div>


                  </div>

                  {/* Area & Pricing Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-white p-2.5 rounded-xl border border-slate-200">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                        Arazi Area (Dismil) *
                      </label>
                      <input
                        type="number"
                        step="any"
                        required
                        placeholder="0"
                        className="h-8 w-full bg-slate-50 border border-slate-300 focus:ring-2 focus:ring-teal-600 rounded-lg px-2 text-xs font-bold text-slate-900 outline-none"
                        value={parcel.araziDismil}
                        onChange={(e) => handleParcelChange(idx, 'araziDismil', e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                        Rate per Dismil (₹)
                      </label>
                      <input
                        type="number"
                        placeholder="0"
                        className="h-8 w-full bg-slate-50 border border-slate-300 focus:ring-2 focus:ring-teal-600 rounded-lg px-2 text-xs font-medium text-slate-800 outline-none"
                        value={parcel.ratePerDismil}
                        onChange={(e) => handleParcelChange(idx, 'ratePerDismil', e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                        Agreed Plot Cost (₹)
                      </label>
                      <input
                        type="number"
                        placeholder="0"
                        className="h-8 w-full bg-emerald-50/60 border border-emerald-300 focus:ring-2 focus:ring-emerald-600 rounded-lg px-2 text-xs font-bold text-emerald-800 outline-none"
                        value={parcel.totalAmount}
                        onChange={(e) => handleParcelChange(idx, 'totalAmount', e.target.value)}
                      />
                      <span className="text-[10px] text-emerald-700 font-medium mt-0.5 block">
                        ₹{Number(parcel.totalAmount || 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>

                  {/* Chaudhi Directional Boundaries (Visible by default) */}
                  <div className="p-3 bg-amber-50/70 border border-amber-200/80 rounded-xl space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-900">
                      <Compass size={14} className="text-amber-700" />
                      <span>Chaudhi Boundaries (चौहद्दी विवरण)</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">North (उत्तर)</label>
                        <input
                          type="text"
                          placeholder="North boundary / Plot details"
                          className="h-7 w-full bg-white border border-amber-200 rounded-md px-2 text-[11px] outline-none"
                          value={parcel.chaudhi?.north || ''}
                          onChange={(e) => handleChaudhiChange(idx, 'north', e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">South (दक्षिण)</label>
                        <input
                          type="text"
                          placeholder="South boundary / Owner"
                          className="h-7 w-full bg-white border border-amber-200 rounded-md px-2 text-[11px] outline-none"
                          value={parcel.chaudhi?.south || ''}
                          onChange={(e) => handleChaudhiChange(idx, 'south', e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">East (पूरब)</label>
                        <input
                          type="text"
                          placeholder="East boundary / Road / Canal"
                          className="h-7 w-full bg-white border border-amber-200 rounded-md px-2 text-[11px] outline-none"
                          value={parcel.chaudhi?.east || ''}
                          onChange={(e) => handleChaudhiChange(idx, 'east', e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">West (पश्चिम)</label>
                        <input
                          type="text"
                          placeholder="West boundary / Land"
                          className="h-7 w-full bg-white border border-amber-200 rounded-md px-2 text-[11px] outline-none"
                          value={parcel.chaudhi?.west || ''}
                          onChange={(e) => handleChaudhiChange(idx, 'west', e.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Add Land / Plot Row Button placed immediately after plot cards */}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={addParcelRow}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
              >
                <Plus size={14} />
                <span>Add Another Land / Plot Row</span>
              </button>
            </div>

            {/* Total Plots / Land Aggregate Banner */}
            <div className="bg-teal-50/70 p-3.5 rounded-2xl border border-teal-200/80">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="bg-white p-2.5 rounded-xl border border-teal-100 shadow-2xs">
                  <div className="text-[10px] uppercase font-bold text-slate-400">Total Plots / Land</div>
                  <div className="text-sm font-black text-slate-800 mt-0.5">{parcels.length} Detail(s)</div>
                </div>
                <div className="bg-white p-2.5 rounded-xl border border-teal-100 shadow-2xs">
                  <div className="text-[10px] uppercase font-bold text-teal-800">Total Arazi (Dismil)</div>
                  <div className="text-sm font-black text-teal-700 mt-0.5">
                    {totalDismil} <span className="text-[10px] font-semibold text-slate-400 font-normal">Dismil</span>
                  </div>
                </div>
                <div className="bg-white p-2.5 rounded-xl border border-emerald-200 shadow-2xs bg-emerald-50/50">
                  <div className="text-[10px] uppercase font-bold text-emerald-800">Total Agreement Cost</div>
                  <div className="text-sm font-black text-emerald-700 mt-0.5">
                    ₹{calculatedTotalCost.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ── SECTION 3: PURCHASERS / BUYERS (क्रेता / ख़रीदार) ── */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
              <div className="flex items-center gap-2">
                <Users className="text-teal-700" size={18} />
                <h4 className="text-xs md:text-sm font-bold text-slate-800 uppercase tracking-wider">
                  Purchaser / Buyer(s) Details ({(createForm.purchasers || []).length})
                </h4>
              </div>
              <button
                type="button"
                onClick={addPurchaserRow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer"
              >
                <Plus size={14} />
                <span>Add Another Buyer</span>
              </button>
            </div>

            <div className="space-y-3">
              {(createForm.purchasers || []).map((purchaser, idx) => (
                <div key={idx} className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3 relative">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 bg-blue-700 text-white rounded-full flex items-center justify-center text-[10px] font-bold">
                        {idx + 1}
                      </span>
                      <span className="text-xs font-bold text-slate-800">Purchaser / Buyer #{idx + 1}</span>
                    </div>

                    {(createForm.purchasers || []).length > 1 && (
                      <button
                        type="button"
                        onClick={() => removePurchaserRow(idx)}
                        className="text-rose-500 hover:bg-rose-50 px-2 py-1 rounded-lg text-xs font-bold cursor-pointer transition flex items-center gap-1"
                        title="Remove buyer"
                      >
                        <Trash2 size={14} />
                        <span>Remove Buyer</span>
                      </button>
                    )}
                  </div>

                  {/* Search / Select Dropdown */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Choose Purchaser / Buyer from Directory *
                    </label>
                    <SearchableSelect
                      placeholder="-- Search / Select Buyer (Company, Director, Mobile, PAN) --"
                      searchPlaceholder="Search buyer name, mobile, PAN, address..."
                      options={(purchasers || []).map((p) => ({
                        value: p._id,
                        label: `${p.name} ${p.isDefault ? '⭐ (Default)' : ''}`,
                        subtitle: `${p.contact || p.mobile || ''}${p.panNumber ? ` • PAN: ${p.panNumber}` : ''}${p.address ? ` • ${p.address}` : ''}`.trim(),
                      }))}
                      value={
                        purchaser.purchaserId ||
                        (purchasers.find((p) => p.name === purchaser.name && (p.contact === purchaser.contact || p.mobile === purchaser.mobile || !purchaser.contact))?._id || '')
                      }
                      onChange={(val) => {
                        if (val) {
                          handleSelectExistingPurchaser(idx, val);
                        }
                      }}
                      allowClear={false}
                      containerClassName="w-full"
                      className="text-xs h-9 border-blue-300 bg-white rounded-xl shadow-2xs"
                    />
                  </div>

                  {/* Display Selected Purchaser Details Card */}
                  {purchaser.name ? (
                    <div className="p-3 bg-white border border-blue-200/70 rounded-xl shadow-2xs">
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 text-xs">
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-slate-400">Buyer / Entity Name</span>
                          <span className="font-bold text-blue-900 text-xs block truncate" title={purchaser.name}>
                            {purchaser.name}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-slate-400">Contact / Branch</span>
                          <span className="font-semibold text-slate-700 text-xs block truncate" title={purchaser.contact || purchaser.mobile || '-'}>
                            {purchaser.contact || (purchaser.mobile ? `Mob: ${purchaser.mobile}` : '-')}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-slate-400">Aadhaar Number</span>
                          <span className="font-medium text-slate-700 text-xs block font-mono">
                            {purchaser.aadhaarNumber || '-'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-slate-400">PAN Card</span>
                          <span className="font-medium text-slate-700 text-xs block font-mono uppercase">
                            {purchaser.panNumber || '-'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-slate-400">Office Address</span>
                          <span className="font-medium text-slate-700 text-xs block truncate" title={purchaser.address || '-'}>
                            {purchaser.address || '-'}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 bg-blue-50/70 border border-dashed border-blue-200 rounded-xl text-[11px] text-blue-800 flex items-center gap-2">
                      <Users size={14} className="text-blue-600 shrink-0" />
                      <span>Select a buyer / company from the directory dropdown above to link their details.</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <BrokerCommissionSection
            brokerId={createForm.brokerId || ''}
            stages={createForm.brokerCommissionStages || []}
            defaultStages={defaultBrokerStagesList}
            totalAgreementAmount={calculatedTotalCost}
            brokers={brokers}
            fetchBrokers={fetchBrokers}
            onBrokerChange={(val) => setCreateForm((prev) => ({ ...prev, brokerId: val }))}
            onStagesChange={(nextStages) =>
              setCreateForm((prev) => ({ ...prev, brokerCommissionStages: nextStages }))
            }
          />

          {/* ── SECTION 4: MULTI-DOCUMENT ATTACHMENTS ── */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
              <div className="flex items-center gap-2">
                <Paperclip className="text-teal-700" size={18} />
                <h4 className="text-xs md:text-sm font-bold text-slate-800 uppercase tracking-wider">
                  Land Documents & Attachments ({(createForm.attachments || []).length})
                </h4>
              </div>
              <button
                type="button"
                onClick={addAttachmentRow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer"
              >
                <Plus size={14} />
                <span>Attach File / Document</span>
              </button>
            </div>

            {(createForm.attachments || []).length === 0 ? (
              <div className="p-4 bg-slate-50 border border-dashed border-slate-200 rounded-2xl text-center text-xs text-slate-400">
                No documents attached yet. Click "Attach File / Document" above to upload agreement scans, Khatiyan copies, maps, or affidavits.
              </div>
            ) : (
              <div className="space-y-2.5">
                {(createForm.attachments || []).map((att, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end relative"
                  >
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Document Title *</label>
                      <input
                        type="text"
                        required
                        placeholder="Agreement Scan / Khatiyan"
                        className="h-8 w-full bg-white border border-slate-300 rounded-lg px-2 text-xs font-semibold text-slate-800 outline-none"
                        value={att.fileName}
                        onChange={(e) => handleAttachmentChange(idx, 'fileName', e.target.value)}
                      />
                    </div>

                    <div>
                      <Select
                        label="Document Category"
                        labelClassName="!text-[10px] !font-bold !text-slate-600 !mb-0.5"
                        size="sm"
                        value={att.fileType || 'Agreement Scan'}
                        onChange={(e) => handleAttachmentChange(idx, 'fileType', e.target.value)}
                        options={[
                          { value: 'Agreement Scan', label: 'Agreement Scan' },
                          { value: 'Khatiyan (7/12)', label: 'Khatiyan (7/12)' },
                          { value: 'LPC / Mutation', label: 'LPC / Mutation' },
                          { value: 'Affidavit', label: 'Affidavit / शपथ पत्र' },
                          { value: 'Revenue Receipt', label: 'Revenue Receipt (लगान रसीद)' },
                          { value: 'Naksha / Map', label: 'Naksha / Land Map' },
                          { value: 'Other', label: 'Other Document' },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <label className="block text-[10px] font-bold text-slate-600">
                          Upload File (PDF / Image) *
                        </label>
                        {att.fileSize > 0 && (
                          <span className="text-[10px] text-slate-400 font-mono">
                            {(att.fileSize / (1024 * 1024)).toFixed(2)} MB
                          </span>
                        )}
                      </div>

                      {att.fileUrl ? (
                        <div className="flex items-center justify-between h-9 px-2 bg-emerald-50/90 border border-emerald-300 rounded-xl text-[11px] font-bold text-emerald-950 shadow-2xs">
                          <div className="flex items-center gap-1.5 truncate max-w-[120px]">
                            {att.fileUrl.toLowerCase().endsWith('.pdf') || att.format === 'pdf' ? (
                              <div className="w-6 h-6 rounded bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                                <FileText size={13} />
                              </div>
                            ) : (
                              <img
                                src={att.fileUrl}
                                alt="thumb"
                                className="w-6 h-6 rounded object-cover border border-emerald-200 shrink-0 bg-white"
                                onError={(e) => {
                                  e.target.style.display = 'none';
                                }}
                              />
                            )}
                            <span className="truncate text-xs font-bold" title={att.fileName}>
                              {att.fileName || 'Attached File'}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(att)}
                              className="px-2 py-1 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[10px] font-bold transition flex items-center gap-1 cursor-pointer shadow-2xs"
                              title="Preview Document"
                            >
                              <Eye size={11} />
                              <span>View</span>
                            </button>
                            <label
                              className="p-1 hover:bg-emerald-100 text-emerald-700 rounded-lg cursor-pointer transition"
                              title="Replace / Upload different file"
                            >
                              <RefreshCw size={12} className={uploadingIdx === idx ? 'animate-spin' : ''} />
                              <input
                                type="file"
                                className="hidden"
                                accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.tiff,image/*,application/pdf"
                                disabled={uploadingIdx === idx}
                                onChange={(e) => {
                                  if (e.target.files?.[0]) {
                                    handleFileUpload(idx, e.target.files[0]);
                                    e.target.value = '';
                                  }
                                }}
                              />
                            </label>
                            <a
                              href={att.fileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1 hover:bg-emerald-100 text-emerald-700 rounded-lg transition"
                              title="Open in new window"
                            >
                              <ExternalLink size={12} />
                            </a>
                          </div>
                        </div>
                      ) : (
                        <label className="flex items-center justify-center gap-1.5 h-9 bg-white border border-dashed border-teal-400 hover:bg-teal-50 text-teal-700 rounded-xl text-xs font-bold cursor-pointer transition shadow-2xs">
                          <UploadCloud size={14} className={uploadingIdx === idx ? 'animate-bounce' : ''} />
                          <span>{uploadingIdx === idx ? 'Uploading...' : 'Choose File (PDF / Image)'}</span>
                          <input
                            type="file"
                            className="hidden"
                            accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.tiff,image/*,application/pdf"
                            disabled={uploadingIdx === idx}
                            onChange={(e) => {
                              if (e.target.files?.[0]) {
                                handleFileUpload(idx, e.target.files[0]);
                                e.target.value = '';
                              }
                            }}
                          />
                        </label>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex-1">
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Note / Description</label>
                        <input
                          type="text"
                          placeholder="Optional remark"
                          className="h-8 w-full bg-white border border-slate-300 rounded-lg px-2 text-xs font-medium outline-none"
                          value={att.description || ''}
                          onChange={(e) => handleAttachmentChange(idx, 'description', e.target.value)}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => removeAttachmentRow(idx)}
                        className="text-rose-500 hover:bg-rose-50 p-1.5 rounded-lg text-xs font-bold transition cursor-pointer mb-0.5"
                        title="Remove attachment"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>

      {/* Quick Create Project Modal */}
      <Modalbox
        open={quickProjectOpen}
        onClose={() => setQuickProjectOpen(false)}
        title="Create New Project"
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleQuickCreateProject} className="space-y-4 pt-2">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Project Name *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Good Nature City Phase 1"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-teal-600 font-semibold text-slate-800"
              value={quickProjectName}
              onChange={(e) => setQuickProjectName(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Project Code <span className="text-[10px] text-slate-400 font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              placeholder="e.g. GNC-01"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-teal-600 uppercase font-bold text-teal-900"
              value={quickProjectCode}
              onChange={(e) => setQuickProjectCode(e.target.value)}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setQuickProjectOpen(false)}
              className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={quickProjectSubmitting}
              className="px-4 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer disabled:opacity-60"
            >
              {quickProjectSubmitting ? 'Creating...' : 'Create & Select'}
            </button>
          </div>
        </form>
      </Modalbox>

      {/* Interactive Document Preview Modal */}
      <DocumentPreviewModal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        doc={previewDoc}
      />
    </Modalbox>
  );
};

export default CreateAgreementModal;
