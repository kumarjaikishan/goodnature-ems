import React, { useState, useEffect } from 'react';
import {
  Users,
  Plus,
  Search,
  Edit2,
  Eye,
  Trash2,
  Phone,
  CreditCard,
  MapPin,
  RefreshCw,
  Building,
} from 'lucide-react';
import { Modalbox, Input, Button, PhoneInput, AadhaarInput, PanInput, GuardianInput } from '../../../../components/ui';
import { confirmDialog } from '../../../../utils/confirmDialog';
import api from '../../../../api/axios';
import { toast } from '../../../../utils/toast';
import usePermission from '../../../../utils/CheckPermission';
import TablePagination from '../../../../components/common/TablePagination';

const KisanSellersTable = ({
  sellers = [],
  loading = false,
  fetchSellers,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [modalOpen, setModalOpen] = useState(false);
  const [viewingSeller, setViewingSeller] = useState(null);
  const [editingSeller, setEditingSeller] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const canAddSeller = usePermission(['kisan_seller', 'kisan_ledger', 'plot_purchase'], 2);
  const canEditSeller = usePermission(['kisan_seller', 'kisan_ledger', 'plot_purchase'], 3);
  const canDeleteSeller = usePermission(['kisan_seller', 'kisan_ledger', 'plot_purchase'], 4);

  const createEmptyMember = () => ({
    name: '',
    guardianName: '',
    relation: 'S/o',
    mobile: '',
    aadhaarNumber: '',
    panNumber: '',
    bankDetails: {
      bankName: '',
      accountNumber: '',
      ifscCode: '',
      branch: '',
    },
  });

  const initialForm = {
    sellers: [createEmptyMember()],
    address: '',
    remarks: '',
  };

  const [form, setForm] = useState(initialForm);

  const handleOpenAdd = () => {
    setEditingSeller(null);
    setForm(initialForm);
    setModalOpen(true);
  };

  const handleOpenEdit = (seller) => {
    setEditingSeller(seller);
    const primaryMember = {
      name: seller.name || '',
      guardianName: seller.guardianName || '',
      relation: seller.relation || 'S/o',
      mobile: seller.mobile || '',
      aadhaarNumber: seller.aadhaarNumber || '',
      panNumber: seller.panNumber || '',
      bankDetails: {
        bankName: seller.bankDetails?.bankName || '',
        accountNumber: seller.bankDetails?.accountNumber || '',
        ifscCode: seller.bankDetails?.ifscCode || '',
        branch: seller.bankDetails?.branch || '',
      },
    };
    const extraMembers = Array.isArray(seller.coSellers)
      ? seller.coSellers.map((cs) => ({
        name: cs.name || '',
        guardianName: cs.guardianName || '',
        relation: cs.relation || 'S/o',
        mobile: cs.mobile || '',
        aadhaarNumber: cs.aadhaarNumber || '',
        panNumber: cs.panNumber || '',
        bankDetails: {
          bankName: cs.bankDetails?.bankName || '',
          accountNumber: cs.bankDetails?.accountNumber || '',
          ifscCode: cs.bankDetails?.ifscCode || '',
          branch: cs.bankDetails?.branch || '',
        },
      }))
      : [];
    setForm({
      sellers: [primaryMember, ...extraMembers],
      address: seller.address || '',
      remarks: seller.remarks || '',
    });
    setModalOpen(true);
  };

  const updateMemberField = (idx, field, value) => {
    setForm((prev) => {
      const next = [...prev.sellers];
      next[idx] = { ...next[idx], [field]: value };
      return { ...prev, sellers: next };
    });
  };

  const updateMemberBankField = (idx, bankField, value) => {
    setForm((prev) => {
      const next = [...prev.sellers];
      next[idx] = {
        ...next[idx],
        bankDetails: { ...(next[idx].bankDetails || {}), [bankField]: value },
      };
      return { ...prev, sellers: next };
    });
  };

  const handleAddSellerRow = () => {
    setForm((prev) => ({
      ...prev,
      sellers: [...prev.sellers, createEmptyMember()],
    }));
  };

  const handleRemoveSellerRow = (idx) => {
    setForm((prev) => {
      if (prev.sellers.length <= 1) return prev;
      return {
        ...prev,
        sellers: prev.sellers.filter((_, i) => i !== idx),
      };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validSellers = (form.sellers || []).filter((s) => s.name && s.name.trim());
    if (validSellers.length === 0) {
      toast.error('At least one Farmer / Seller name is required');
      return;
    }
    if (validSellers.length !== form.sellers.length) {
      toast.error('Please enter a name for every added seller row or remove empty rows');
      return;
    }

    const payload = {
      sellers: validSellers,
      address: form.address,
      remarks: form.remarks,
    };

    try {
      setSubmitting(true);
      if (editingSeller) {
        await api.put(`/plots/kisan-sellers/${editingSeller._id}`, payload);
        toast.success('Kisan / Seller updated successfully');
      } else {
        await api.post('/plots/kisan-sellers', payload);
        toast.success(
          validSellers.length > 1
            ? `${validSellers.length} joint sellers saved under one Seller ID`
            : 'Kisan / Seller added successfully'
        );
      }
      setModalOpen(false);
      if (fetchSellers) fetchSellers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save Kisan / Seller');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (seller) => {
    const ok = await confirmDialog({
      title: 'Delete Land Seller?',
      text: `Are you sure you want to delete ${seller.name}? This action cannot be undone.`,
      isDanger: true,
    });
    if (!ok) return;

    try {
      await api.delete(`/plots/kisan-sellers/${seller._id}`);
      toast.success('Land Seller deleted successfully');
      if (fetchSellers) fetchSellers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete Land Seller');
    }
  };

  const filtered = sellers.filter((s) => {
    if (!debouncedSearch.trim()) return true;
    const term = debouncedSearch.toLowerCase();
    const coMatch = Array.isArray(s.coSellers) && s.coSellers.some((cs) =>
      (cs.name || '').toLowerCase().includes(term) ||
      (cs.mobile || '').toLowerCase().includes(term) ||
      (cs.aadhaarNumber || '').toLowerCase().includes(term) ||
      (cs.panNumber || '').toLowerCase().includes(term) ||
      (cs.guardianName || '').toLowerCase().includes(term)
    );
    return (
      coMatch ||
      (s.name || '').toLowerCase().includes(term) ||
      (s.mobile || '').toLowerCase().includes(term) ||
      (s.aadhaarNumber || '').toLowerCase().includes(term) ||
      (s.panNumber || '').toLowerCase().includes(term) ||
      (s.guardianName || '').toLowerCase().includes(term) ||
      (s.address || '').toLowerCase().includes(term)
    );
  });

  const paginatedSellers = filtered.slice(
    (currentPage - 1) * rowsPerPage,
    currentPage * rowsPerPage
  );

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
          <input
            type="text"
            placeholder="Search Land Seller by Name, Mobile, Aadhaar, PAN..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-teal-600 font-medium"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchSellers}
            className="p-2 text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer border border-slate-200"
            title="Refresh list"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
          {canAddSeller && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
            >
              <Plus size={15} />
              <span>Add Land Seller</span>
            </button>
          )}
        </div>
      </div>

      {/* Land Sellers Table / Cards */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            <RefreshCw className="animate-spin mx-auto mb-2 text-teal-600" size={24} />
            Loading Land Sellers directory...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-slate-400 space-y-3">
            <Users className="mx-auto text-slate-300" size={40} />
            <p className="text-xs font-semibold text-slate-600">No Land Sellers found</p>
            <p className="text-[11px] text-slate-400">
              Add your first Land Seller to easily select them during plot purchase agreements.
            </p>
            {canAddSeller && (
              <button
                type="button"
                onClick={handleOpenAdd}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-50 text-teal-700 font-bold text-xs rounded-xl border border-teal-200/60 hover:bg-teal-100 transition cursor-pointer"
              >
                <Plus size={13} />
                <span>Add Land Seller</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 text-[11px] uppercase tracking-wider">
                  <th className="p-3.5 pl-5">#</th>
                  <th className="p-3.5">Land Seller Info</th>
                  <th className="p-3.5">Guardian / Father</th>
                  <th className="p-3.5">Contact / Mobile</th>
                  <th className="p-3.5">Aadhaar & PAN</th>
                  <th className="p-3.5">Village / Address</th>
                  <th className="p-3.5 text-right pr-5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedSellers.map((seller, idx) => (
                  <tr key={seller._id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="p-3.5 pl-5 font-mono text-slate-400 text-[11px]">
                      {(currentPage - 1) * rowsPerPage + idx + 1}
                    </td>
                    <td className="p-3.5">
                      <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                        <Users size={14} className="text-teal-700 shrink-0" />
                        <span>{seller.name}</span>
                        {Array.isArray(seller.coSellers) && seller.coSellers.length > 0 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                            +{seller.coSellers.length} Co-Seller{seller.coSellers.length > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                      {Array.isArray(seller.coSellers) && seller.coSellers.length > 0 && (
                        <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                          {seller.coSellers.map((cs) => cs.name).filter(Boolean).join(', ')}
                        </div>
                      )}
                      {seller.bankDetails?.accountNumber && (
                        <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                          <Building size={11} />
                          <span>{seller.bankDetails.bankName || 'Bank'}: {seller.bankDetails.accountNumber}</span>
                        </div>
                      )}
                    </td>
                    <td className="p-3.5 font-medium text-slate-700">
                      {seller.guardianName ? (
                        <span>
                          {seller.guardianName}{' '}
                          <span className="text-[10px] text-slate-400">({seller.relation || 'Father'})</span>
                        </span>
                      ) : (
                        <span className="text-slate-300">-</span>
                      )}
                    </td>
                    <td className="p-3.5">
                      {seller.mobile ? (
                        <div className="flex items-center gap-1 font-mono font-semibold text-slate-800">
                          <Phone size={12} className="text-emerald-600" />
                          <span>{seller.mobile}</span>
                        </div>
                      ) : (
                        <span className="text-slate-300">-</span>
                      )}
                    </td>
                    <td className="p-3.5">
                      <div className="space-y-0.5">
                        {seller.aadhaarNumber && (
                          <div className="text-[11px] font-mono text-slate-700 flex items-center gap-1">
                            <CreditCard size={11} className="text-teal-600" />
                            <span>{seller.aadhaarNumber}</span>
                          </div>
                        )}
                        {seller.panNumber && (
                          <div className="text-[10px] font-mono font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded inline-block">
                            PAN: {seller.panNumber}
                          </div>
                        )}
                        {!seller.aadhaarNumber && !seller.panNumber && (
                          <span className="text-slate-300">-</span>
                        )}
                      </div>
                    </td>
                    <td className="p-3.5">
                      {seller.address ? (
                        <div className="flex items-center gap-1 text-slate-600 max-w-xs truncate" title={seller.address}>
                          <MapPin size={12} className="text-rose-500 shrink-0" />
                          <span className="truncate">{seller.address}</span>
                        </div>
                      ) : (
                        <span className="text-slate-300">-</span>
                      )}
                    </td>
                    <td className="p-3.5 pr-5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setViewingSeller(seller)}
                          className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded-lg transition cursor-pointer"
                          title="View Seller Details"
                        >
                          <Eye size={14} />
                        </button>
                        {canEditSeller && (
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(seller)}
                            className="p-1.5 text-slate-600 hover:text-teal-700 hover:bg-teal-50 rounded-lg transition cursor-pointer"
                            title="Edit Kisan"
                          >
                            <Edit2 size={14} />
                          </button>
                        )}
                        {canDeleteSeller && (
                          <button
                            type="button"
                            onClick={() => handleDelete(seller)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                            title="Delete Kisan"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                        {!canEditSeller && !canDeleteSeller && (
                          <span className="text-slate-300 text-xs px-2">-</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && filtered.length > 0 && (
          <TablePagination
            currentPage={currentPage}
            totalItems={filtered.length}
            rowsPerPage={rowsPerPage}
            onPageChange={setCurrentPage}
            onRowsPerPageChange={setRowsPerPage}
          />
        )}
      </div>

      {/* Add / Edit Modal */}
      <Modalbox
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingSeller ? 'Edit Land Seller Details' : 'Add New Land Seller(s)'}
        subtitle="Add single or multiple joint sellers under one Seller ID for Plot Purchase agreements."
        icon={<Users size={20} />}
        maxWidth="max-w-3xl"
        footer={
          <div className="flex items-center justify-between gap-2.5 w-full">
            <Button
              type="button"
              variant="outline"
              size="sm"
              startIcon={<Plus size={14} />}
              onClick={handleAddSellerRow}
            >
              Add Another Seller
            </Button>
            <div className="flex items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form="kisan-seller-form"
                variant="primary"
                size="sm"
                loading={submitting}
                disabled={submitting}
              >
                {editingSeller ? 'Update Kisan / Seller' : `Save ${(form.sellers || []).length > 1 ? `(${form.sellers.length} Sellers)` : 'Kisan / Seller'}`}
              </Button>
            </div>
          </div>
        }
      >
        <form id="kisan-seller-form" onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-4">
            {(form.sellers || []).map((member, idx) => (
              <div
                key={idx}
                className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-3 shadow-2xs"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      Seller #{idx + 1}
                    </span>
                    {idx === 0 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                        Primary
                      </span>
                    )}
                  </div>
                  {form.sellers.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveSellerRow(idx)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:text-rose-800 hover:bg-rose-50 px-2 py-1 rounded-lg transition cursor-pointer"
                    >
                      <Trash2 size={13} />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Input
                      label="Seller Full Name"
                      required
                      placeholder="Seller Full Name"
                      value={member.name}
                      onChange={(e) => updateMemberField(idx, 'name', e.target.value)}
                    />
                  </div>

                  <div>
                    <GuardianInput
                      label="Guardian Name"
                      relation={member.relation || 'S/o'}
                      onRelationChange={(rel) => updateMemberField(idx, 'relation', rel)}
                      value={member.guardianName || ''}
                      onChange={(e) => updateMemberField(idx, 'guardianName', e.target.value)}
                      placeholder="Guardian Name"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 tracking-wide flex items-center gap-1 mb-1">
                      Mobile Number
                    </label>
                    <PhoneInput
                      placeholder="Mobile Number"
                      className="h-9 text-xs font-medium"
                      value={member.mobile}
                      onChange={(e) => updateMemberField(idx, 'mobile', e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-700 tracking-wide flex items-center gap-1 mb-1">
                      Aadhaar Number
                    </label>
                    <AadhaarInput
                      placeholder="12 digit Aadhaar No."
                      className="h-9 text-xs font-medium"
                      value={member.aadhaarNumber}
                      onChange={(e) => updateMemberField(idx, 'aadhaarNumber', e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-700 tracking-wide flex items-center gap-1 mb-1">
                      PAN Card
                    </label>
                    <PanInput
                      placeholder="10 character PAN No."
                      className="h-9 text-xs"
                      value={member.panNumber}
                      onChange={(e) => updateMemberField(idx, 'panNumber', e.target.value)}
                    />
                  </div>
                </div>

                {/* Individual Bank Details */}
                <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
                  <div className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                    <Building size={13} className="text-teal-700" />
                    <span>Bank Account Details (Optional)</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <Input
                      label="Bank Name"
                      size="sm"
                      placeholder="Bank Name (e.g. SBI, PNB)"
                      value={member.bankDetails?.bankName || ''}
                      onChange={(e) => updateMemberBankField(idx, 'bankName', e.target.value)}
                    />
                    <Input
                      label="Account Number"
                      size="sm"
                      placeholder="Account Number"
                      className="font-mono"
                      value={member.bankDetails?.accountNumber || ''}
                      onChange={(e) => updateMemberBankField(idx, 'accountNumber', e.target.value)}
                    />
                    <Input
                      label="IFSC Code"
                      size="sm"
                      placeholder="IFSC Code"
                      className="font-mono uppercase"
                      value={member.bankDetails?.ifscCode || ''}
                      onChange={(e) => updateMemberBankField(idx, 'ifscCode', e.target.value.toUpperCase())}
                    />
                    <Input
                      label="Branch"
                      size="sm"
                      placeholder="Branch Location"
                      value={member.bankDetails?.branch || ''}
                      onChange={(e) => updateMemberBankField(idx, 'branch', e.target.value)}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div>
            <Input
              label="Address (Shared / Village)"
              placeholder="Enter Address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>
        </form>
      </Modalbox>

      {/* View Seller Details Modal */}
      <Modalbox
        open={Boolean(viewingSeller)}
        onClose={() => setViewingSeller(null)}
        title="Land Seller Details"
        subtitle={viewingSeller ? `Seller ID: ${viewingSeller._id}` : ''}
        icon={<Users size={20} />}
        maxWidth="max-w-3xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setViewingSeller(null)}
            >
              Close
            </Button>
          </div>
        }
      >
        {viewingSeller && (() => {
          const allMembers = [
            {
              name: viewingSeller.name,
              guardianName: viewingSeller.guardianName,
              relation: viewingSeller.relation,
              mobile: viewingSeller.mobile,
              aadhaarNumber: viewingSeller.aadhaarNumber,
              panNumber: viewingSeller.panNumber,
              bankDetails: viewingSeller.bankDetails,
            },
            ...(Array.isArray(viewingSeller.coSellers) ? viewingSeller.coSellers : []),
          ];
          return (
            <div className="space-y-4 text-xs">
              {viewingSeller.address && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-2 text-slate-700">
                  <MapPin size={14} className="text-rose-500 shrink-0" />
                  <span><strong className="text-slate-900">Address:</strong> {viewingSeller.address}</span>
                </div>
              )}

              <div className="space-y-3">
                {allMembers.map((m, idx) => (
                  <div key={idx} className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-2.5">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm">{m.name || '-'}</span>
                        {idx === 0 ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                            Seller #1 (Primary)
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                            Seller #{idx + 1}
                          </span>
                        )}
                      </div>
                      {m.guardianName && (
                        <span className="text-slate-600">
                          {m.relation || 'S/o'} <strong className="text-slate-800">{m.guardianName}</strong>
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                      <div>
                        <span className="text-slate-400 block">Mobile</span>
                        <span className="font-mono font-semibold text-slate-800">{m.mobile || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Aadhaar</span>
                        <span className="font-mono font-semibold text-slate-800">{m.aadhaarNumber || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">PAN</span>
                        <span className="font-mono font-semibold text-slate-800">{m.panNumber || '-'}</span>
                      </div>
                    </div>

                    {(m.bankDetails?.bankName || m.bankDetails?.accountNumber || m.bankDetails?.ifscCode || m.bankDetails?.branch) && (
                      <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-lg grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                        <div>
                          <span className="text-slate-400 block">Bank</span>
                          <span className="font-semibold text-slate-800">{m.bankDetails.bankName || '-'}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Account No.</span>
                          <span className="font-mono font-semibold text-slate-800">{m.bankDetails.accountNumber || '-'}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">IFSC</span>
                          <span className="font-mono font-semibold text-slate-800">{m.bankDetails.ifscCode || '-'}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Branch</span>
                          <span className="font-semibold text-slate-800">{m.bankDetails.branch || '-'}</span>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </Modalbox>
    </div>
  );
};

export default KisanSellersTable;
