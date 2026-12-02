import React, { useState } from 'react';
import {
  UserCheck,
  Plus,
  Search,
  Edit2,
  Trash2,
  Phone,
  Mail,
  CreditCard,
  MapPin,
  RefreshCw,
  Eye,
  Building,
} from 'lucide-react';
import {
  Modalbox,
  Input,
  Button,
  GuardianInput,
  PhoneInput,
  AadhaarInput,
  PanInput,
} from '../../../../components/ui';
import { confirmDialog } from '../../../../utils/confirmDialog';
import api from '../../../../api/axios';
import { toast } from '../../../../utils/toast';
import { usePermission } from '../../../../utils/CheckPermission';

const BrokersTable = ({
  brokers = [],
  loading = false,
  fetchBrokers,
}) => {
  const canCreate = usePermission(['brokers_master', 'plot_purchase', 'plot_inventory'], 2);
  const canUpdate = usePermission(['brokers_master', 'plot_purchase', 'plot_inventory'], 3);
  const canDelete = usePermission(['brokers_master', 'plot_purchase', 'plot_inventory'], 4);

  const [searchTerm, setSearchTerm] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBroker, setEditingBroker] = useState(null);
  const [viewingBroker, setViewingBroker] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const initialForm = {
    name: '',
    relation: 'S/o',
    guardianName: '',
    mobile: '',
    email: '',
    aadhaarNumber: '',
    panNumber: '',
    address: '',
    bankDetails: {
      bankName: '',
      accountNumber: '',
      ifscCode: '',
      branch: '',
    },
    remarks: '',
  };

  const [form, setForm] = useState(initialForm);

  const handleOpenAdd = () => {
    setEditingBroker(null);
    setForm(initialForm);
    setModalOpen(true);
  };

  const handleOpenEdit = (b) => {
    setEditingBroker(b);
    setForm({
      name: b.name || '',
      relation: b.relation || 'S/o',
      guardianName: b.guardianName || '',
      mobile: b.mobile || '',
      email: b.email || '',
      aadhaarNumber: b.aadhaarNumber || '',
      panNumber: b.panNumber || '',
      address: b.address || '',
      bankDetails: {
        bankName: b.bankDetails?.bankName || '',
        accountNumber: b.bankDetails?.accountNumber || '',
        ifscCode: b.bankDetails?.ifscCode || '',
        branch: b.bankDetails?.branch || '',
      },
      remarks: b.remarks || '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error('Broker name is required');
      return;
    }

    try {
      setSubmitting(true);
      if (editingBroker) {
        await api.put(`/plots/brokers/${editingBroker._id}`, form);
        toast.success('Broker updated successfully');
      } else {
        await api.post('/plots/brokers', form);
        toast.success('Broker added successfully');
      }
      setModalOpen(false);
      if (fetchBrokers) fetchBrokers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save Broker');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (b) => {
    const ok = await confirmDialog({
      title: 'Delete Broker?',
      text: `Are you sure you want to delete ${b.name}${b.brokerId ? ` (${b.brokerId})` : ''}?`,
      isDanger: true,
    });
    if (!ok) return;

    try {
      await api.delete(`/plots/brokers/${b._id}`);
      toast.success('Broker deleted successfully');
      if (fetchBrokers) fetchBrokers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete Broker');
    }
  };

  const filtered = brokers.filter((b) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      (b.brokerId || '').toLowerCase().includes(term) ||
      (b.name || '').toLowerCase().includes(term) ||
      (b.guardianName || '').toLowerCase().includes(term) ||
      (b.mobile || '').toLowerCase().includes(term) ||
      (b.email || '').toLowerCase().includes(term) ||
      (b.aadhaarNumber || '').toLowerCase().includes(term) ||
      (b.panNumber || '').toLowerCase().includes(term) ||
      (b.address || '').toLowerCase().includes(term)
    );
  });

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
          <input
            type="text"
            placeholder="Search Brokers by ID, Name, Mobile, Aadhaar, PAN..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-teal-600 font-medium"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchBrokers}
            className="p-2 text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer border border-slate-200"
            title="Refresh list"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
            >
              <Plus size={15} />
              <span>Add New Broker</span>
            </button>
          )}
        </div>
      </div>

      {/* Brokers Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            <RefreshCw className="animate-spin mx-auto mb-2 text-teal-600" size={24} />
            Loading Brokers directory...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-slate-400 space-y-3">
            <UserCheck className="mx-auto text-slate-300" size={40} />
            <p className="text-xs font-semibold text-slate-600">No Brokers found</p>
            <p className="text-[11px] text-slate-400">
              Add land brokers with their contact, Aadhaar, PAN, guardian & address details.
            </p>
            {canCreate && (
              <button
                type="button"
                onClick={handleOpenAdd}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-50 text-teal-700 font-bold text-xs rounded-xl border border-teal-200/60 hover:bg-teal-100 transition cursor-pointer"
              >
                <Plus size={13} />
                <span>Add New Broker</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200 text-[11px] uppercase tracking-wider">
                  <th className="p-3.5 pl-5">#</th>
                  <th className="p-3.5">Broker ID</th>
                  <th className="p-3.5">Broker Name & Address</th>
                  <th className="p-3.5">Guardian</th>
                  <th className="p-3.5">Contact</th>
                  <th className="p-3.5">Aadhaar & PAN</th>
                  <th className="p-3.5 text-right pr-5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((b, idx) => (
                  <tr key={b._id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="p-3.5 pl-5 font-mono text-slate-400 text-[11px]">
                      {idx + 1}
                    </td>
                    <td className="p-3.5 whitespace-nowrap">
                      <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                        {b.brokerId || 'N/A'}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <div className="font-bold text-slate-900">{b.name}</div>
                      {b.address ? (
                        <div className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5 max-w-xs truncate" title={b.address}>
                          <MapPin size={11} className="shrink-0" />
                          <span className="truncate">{b.address}</span>
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-400 font-medium mt-0.5">-</div>
                      )}
                    </td>
                    <td className="p-3.5 font-medium text-slate-700">
                      {b.guardianName ? `${b.relation || 'S/o'} ${b.guardianName}` : <span className="text-slate-400 font-medium">-</span>}
                    </td>
                    <td className="p-3.5">
                      <div className="space-y-0.5">
                        {b.mobile ? (
                          <div className="flex items-center gap-1 font-mono font-semibold text-slate-800">
                            <Phone size={12} className="text-slate-500" />
                            <span>{b.mobile}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400 font-medium">-</span>
                        )}
                        {b.email && (
                          <div className="flex items-center gap-1 text-[11px] text-slate-500">
                            <Mail size={11} className="text-slate-400" />
                            <span>{b.email}</span>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="p-3.5">
                      <div className="space-y-0.5">
                        {b.aadhaarNumber && (
                          <div className="text-[11px] font-mono text-slate-700 flex items-center gap-1">
                            <CreditCard size={11} className="text-slate-500" />
                            <span>{b.aadhaarNumber}</span>
                          </div>
                        )}
                        {b.panNumber && (
                          <div className="text-[10px] font-mono font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded inline-block">
                            PAN: {b.panNumber}
                          </div>
                        )}
                        {!b.aadhaarNumber && !b.panNumber && (
                          <span className="text-slate-400 font-medium">-</span>
                        )}
                      </div>
                    </td>
                    <td className="p-3.5 pr-5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingBroker(b)}
                          className="p-1.5 text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition cursor-pointer"
                          title="View Broker Details"
                        >
                          <Eye size={15} />
                        </button>
                        {canUpdate && (
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(b)}
                            className="p-1.5 text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200/80 rounded-lg transition cursor-pointer"
                            title="Edit Broker"
                          >
                            <Edit2 size={15} />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDelete(b)}
                            className="p-1.5 text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200/80 rounded-lg transition cursor-pointer"
                            title="Delete Broker"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Broker Modal */}
      <Modalbox
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingBroker ? `Edit Broker (${editingBroker.brokerId || ''})` : 'Add New Broker'}
        subtitle="A unique Broker ID (e.g. BRK-001) is automatically generated on creation."
        icon={<UserCheck size={20} />}
        maxWidth="max-w-2xl"
        footer={
          <div className="flex items-center justify-end gap-2.5 w-full">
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
              form="land-broker-form"
              variant="primary"
              size="sm"
              loading={submitting}
              disabled={submitting}
            >
              {editingBroker ? 'Update Broker' : 'Save Broker'}
            </Button>
          </div>
        }
      >
        <form id="land-broker-form" onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Broker Full Name"
              required
              placeholder="Enter broker full name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />

            <GuardianInput
              label="Guardian Name"
              relation={form.relation || 'S/o'}
              onRelationChange={(rel) => setForm({ ...form, relation: rel })}
              value={form.guardianName || ''}
              onChange={(e) => setForm({ ...form, guardianName: e.target.value })}
              placeholder="Father / Husband name"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 tracking-wide flex items-center gap-1 mb-1">
                Mobile Number
              </label>
              <PhoneInput
                placeholder="10 digit mobile number"
                className="h-9 text-xs font-medium"
                value={form.mobile}
                onChange={(e) => setForm({ ...form, mobile: e.target.value })}
              />
            </div>

            <Input
              label="Email Address"
              type="email"
              placeholder="broker@example.com"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 tracking-wide flex items-center gap-1 mb-1">
                Aadhaar Number
              </label>
              <AadhaarInput
                placeholder="12 digit Aadhaar No."
                className="h-9 text-xs font-medium"
                value={form.aadhaarNumber}
                onChange={(e) => setForm({ ...form, aadhaarNumber: e.target.value })}
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 tracking-wide flex items-center gap-1 mb-1">
                PAN Card
              </label>
              <PanInput
                placeholder="10 character PAN No."
                className="h-9 text-xs"
                value={form.panNumber}
                onChange={(e) => setForm({ ...form, panNumber: e.target.value })}
              />
            </div>
          </div>

          <Input
            label="Full Address"
            placeholder="Village / Street, City, State, PIN"
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
          />

          <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
            <div className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
              <Building size={13} className="text-teal-700" />
              <span>Bank Account Details (Optional)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Input
                label="Bank Name"
                size="sm"
                placeholder="Bank Name (e.g. SBI, HDFC)"
                value={form.bankDetails?.bankName || ''}
                onChange={(e) =>
                  setForm({ ...form, bankDetails: { ...form.bankDetails, bankName: e.target.value } })
                }
              />
              <Input
                label="Account Number"
                size="sm"
                placeholder="Account Number"
                className="font-mono"
                value={form.bankDetails?.accountNumber || ''}
                onChange={(e) =>
                  setForm({ ...form, bankDetails: { ...form.bankDetails, accountNumber: e.target.value } })
                }
              />
              <Input
                label="IFSC Code"
                size="sm"
                placeholder="IFSC Code"
                className="font-mono uppercase"
                value={form.bankDetails?.ifscCode || ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    bankDetails: { ...form.bankDetails, ifscCode: e.target.value.toUpperCase() },
                  })
                }
              />
              <Input
                label="Branch"
                size="sm"
                placeholder="Branch Location"
                value={form.bankDetails?.branch || ''}
                onChange={(e) =>
                  setForm({ ...form, bankDetails: { ...form.bankDetails, branch: e.target.value } })
                }
              />
            </div>
          </div>

          <Input
            label="Remarks (Optional)"
            placeholder="Additional notes..."
            value={form.remarks}
            onChange={(e) => setForm({ ...form, remarks: e.target.value })}
          />
        </form>
      </Modalbox>

      {/* View Broker Details Modal */}
      <Modalbox
        open={Boolean(viewingBroker)}
        onClose={() => setViewingBroker(null)}
        title="Broker Details"
        subtitle={viewingBroker ? `Broker ID: ${viewingBroker.brokerId || viewingBroker._id}` : ''}
        icon={<UserCheck size={20} />}
        maxWidth="max-w-lg"
        footer={
          <div className="flex justify-end w-full">
            <Button type="button" variant="outline" size="sm" onClick={() => setViewingBroker(null)}>
              Close
            </Button>
          </div>
        }
      >
        {viewingBroker && (
          <div className="space-y-3 text-xs">
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900 text-sm">{viewingBroker.name}</span>
                <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                  {viewingBroker.brokerId || 'N/A'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Guardian</span>
                  <span className="text-slate-800 font-medium">
                    {viewingBroker.guardianName
                      ? `${viewingBroker.relation || 'S/o'} ${viewingBroker.guardianName}`
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Mobile</span>
                  <span className="text-slate-800 font-mono font-semibold">
                    {viewingBroker.mobile || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Aadhaar</span>
                  <span className="text-slate-800 font-mono">{viewingBroker.aadhaarNumber || '—'}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">PAN</span>
                  <span className="text-slate-800 font-mono uppercase">{viewingBroker.panNumber || '—'}</span>
                </div>
              </div>
              {viewingBroker.email && (
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Email</span>
                  <span className="text-slate-800">{viewingBroker.email}</span>
                </div>
              )}
              {viewingBroker.address && (
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Address</span>
                  <span className="text-slate-800">{viewingBroker.address}</span>
                </div>
              )}
              {viewingBroker.bankDetails?.accountNumber && (
                <div className="pt-1 border-t border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Bank Account</span>
                  <span className="text-slate-800 font-mono">
                    {viewingBroker.bankDetails.bankName || 'Bank'} • {viewingBroker.bankDetails.accountNumber}
                    {viewingBroker.bankDetails.ifscCode ? ` (${viewingBroker.bankDetails.ifscCode})` : ''}
                  </span>
                </div>
              )}
              {viewingBroker.remarks && (
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Remarks</span>
                  <span className="text-slate-700">{viewingBroker.remarks}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </Modalbox>
    </div>
  );
};

export default BrokersTable;
