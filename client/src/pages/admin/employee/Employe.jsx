import { getEmployeeColumns, addemployee, employeedelette, employeeupdate } from "./employeehelper";
import Input from "../../../components/ui/Input";
import Select from "../../../components/ui/Select";
import Button from "../../../components/ui/Button";
import { useEffect, useRef, useState, useMemo } from 'react';
import {
  Search,
  UserPlus,
  FileSpreadsheet,
  X,
  AlertCircle,
  Loader2
} from "lucide-react";
import Modalbox from '../../../components/custommodal/Modalbox';
import { swal } from '../../../utils/confirmDialog';
import DataTable from '@/components/common/DataTable';
import { useNavigate } from "react-router-dom";
import EmployeeProfile from "./profile";
import { useDispatch, useSelector } from "react-redux";
import { setEmployees } from "../../../../store/userSlice";
import { toast } from "../../../utils/toast";
import useImageUpload from "../../../utils/imageresizer";
import CheckPermission from "../../../utils/CheckPermission";
import { useCustomStyles } from "../attandence/attandencehelper";
import WeeklyOffLedgerModal from "./WeeklyOffLedgerModal";
import EmployeeFormModal from "./EmployeeFormModal";
import { apiClient } from "../../../utils/apiClient";

const Employe = () => {
  const [openmodal, setopenmodal] = useState(false);
  const [isload, setisload] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [employeelist, setemployeelist] = useState([]);
  const [departmentlist, setdepartmentlist] = useState([]);
  const [openviewmodal, setopenviewmodal] = useState(false);
  const [passmodal, setpassmodal] = useState(false);
  const [openWOLedger, setOpenWOLedger] = useState(false);
  const [selectedWOEmployee, setSelectedWOEmployee] = useState(null);
  const [isupdate, setisupdate] = useState(false);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [employeePhoto, setEmployeePhoto] = useState(null);
  const [removeProfileImage, setRemoveProfileImage] = useState(false);
  const [viewEmployee, setviewEmployee] = useState(null);
  const [openSection, setOpenSection] = useState(null);
  const { handleImage } = useImageUpload();
  const dispatch = useDispatch();
  const { department, branch, employee, profile } = useSelector(e => e.user);

  const isRestrictedRole = profile?.role !== 'admin' && profile?.role !== 'superadmin' && profile?.role !== 'developer';

  const userAllowedBranchIds = useMemo(() => {
    if (!isRestrictedRole) return null; // Unrestricted admin/superadmin
    if (Array.isArray(profile?.branchIds) && profile.branchIds.length > 0) {
      return profile.branchIds.map(b => (typeof b === 'object' && b?._id) ? String(b._id) : String(b));
    }
    if (Array.isArray(branch) && branch.length > 0) {
      return branch.map(b => String(b._id || b));
    }
    return [];
  }, [isRestrictedRole, profile?.branchIds, branch]);

  const branchOptions = useMemo(() => {
    let allowedBranches = branch || [];
    if (isRestrictedRole && userAllowedBranchIds) {
      const allowedSet = new Set(userAllowedBranchIds);
      allowedBranches = (branch || []).filter(b => allowedSet.has(String(b._id || b)));
    }
    return [
      { value: 'all', label: 'All Branches' },
      ...allowedBranches.map((list) => ({
        value: list._id,
        label: list.name
      }))
    ];
  }, [branch, isRestrictedRole, userAllowedBranchIds]);

  const [pass, setpass] = useState({
    userid: '',
    pass: ''
  });
  const [filters, setFilters] = useState({
    searchText: '',
    branch: 'all',
    department: 'all'
  });

  const inputref = useRef(null);
  const navigate = useNavigate();

  const init = {
    employeeId: '',
    branchId: '',
    department: "",
    employeeName: "",
    empId: "",
    guardian: {
      relation: 'S/o',
      name: ''
    },
    email: "",
    designation: '',
    phone: '',
    address: '',
    gender: 'male',
    bloodGroup: '',
    status: true,
    dob: '',
    Emergencyphone: '',
    maritalStatus: true,
    salary: 0,
    acHolderName: "",
    bankName: '',
    bankbranch: '',
    acnumber: '',
    ifscCode: '',
    upi: '',
    adhaar: '',
    pan: '',
    deviceUserId: '',
    skills: [],
    achievements: [],
    education: [],
    overridedefaultPolicies: false,
    allowances: [],
    bonuses: [],
    deductions: [],
    allowSeeLedger: false,
    telegramId: ''
  };
  const [inp, setInp] = useState(init);

  useEffect(() => {
    fetchEmployees();
  }, []);

  const fetchEmployees = async () => {
    try {
      const data = await apiClient({ url: "getemployee" });
      const list = Array.isArray(data) ? data : (Array.isArray(data?.list) ? data.list : null);
      if (list) {
        dispatch(setEmployees(list));
      }
    } catch (err) {
      console.error("Error fetching employees:", err);
    }
  };

  useEffect(() => {
    setFilters((prev) => ({
      ...prev,
      department: 'all'
    }));
  }, [filters.branch]);

  useEffect(() => {
    if (department?.length > 0) {
      if (filters.branch === 'all') {
        if (isRestrictedRole && userAllowedBranchIds) {
          const allowedSet = new Set(userAllowedBranchIds);
          setdepartmentlist(department.filter((dep) => allowedSet.has(String(dep?.branchId?._id || dep?.branchId))));
        } else {
          setdepartmentlist(department);
        }
      } else {
        setdepartmentlist(department.filter((dep) => String(dep?.branchId?._id || dep?.branchId) === String(filters.branch)));
      }
    }
  }, [filters.branch, department, isRestrictedRole, userAllowedBranchIds]);

  const handleNestedChange = (e, type, index, field) => {
    const updated = [...inp[type]];
    updated[index][field] = e.target.value;
    setInp(prev => ({ ...prev, [type]: updated }));
  };

  const addItem = (type) => {
    const emptyItem = type === 'achievements'
      ? { title: '', description: '', date: '' }
      : { degree: '', institution: '', date: '' };

    setInp(prev => ({
      ...prev,
      [type]: [...prev[type], emptyItem],
    }));
  };

  const removeItem = (type, index) => {
    const updated = inp[type].filter((_, i) => i !== index);
    setInp(prev => ({ ...prev, [type]: updated }));
  };

  const canCreate = CheckPermission('employee', 2);
  const canEdit = CheckPermission('employee', 3);
  const canDelete = CheckPermission('employee', 4);

  const handleViewProfile = (id) => {
    setviewEmployee(id);
    setopenviewmodal(true);
  };

  const handleViewAttendance = (identifier) => {
    // If identifier is an ObjectId or already has unique ID, navigate directly with it
    if (typeof identifier === 'string' && identifier.match(/^[0-9a-fA-F]{24}$/)) {
      navigate(`/dashboard/performance/${identifier}`);
      return;
    }
    const slug = String(identifier)
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    navigate(`/dashboard/performance/${slug || identifier}`);
  };

  const handleViewWOLedger = (emp) => {
    setSelectedWOEmployee(emp);
    setOpenWOLedger(true);
  };

  const handleResetPassword = (userId) => {
    setpass(prev => ({ ...prev, userid: userId }));
    setpassmodal(true);
  };

  const handleChange = (e, name) => {
    setInp({
      ...inp, [name]: e.target.value
    });
  };

  const handleFilterChange = (key, value) => {
    setFilters(prev => ({
      ...prev,
      [key]: value
    }));
  };

  const handlePhotoChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error("Please select a valid image file (JPG, PNG, WebP)");
      if (inputref.current) inputref.current.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Image size must be under 10 MB");
      if (inputref.current) inputref.current.value = '';
      return;
    }
    setEmployeePhoto(file);
    setRemoveProfileImage(false);
    const reader = new FileReader();
    reader.onloadend = () => {
      setPhotoPreview(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const resetPhoto = () => {
    setPhotoPreview(null);
    setEmployeePhoto(null);
    setRemoveProfileImage(false);
    if (inputref.current) {
      inputref.current.value = '';
    }
  };

  const handleRemovePhoto = () => {
    setPhotoPreview(null);
    setEmployeePhoto(null);
    setRemoveProfileImage(true);
    if (inputref.current) {
      inputref.current.value = '';
    }
  };

  const adddepartcall = async (e) => {
    e.preventDefault();

    if (!inp.branchId) {
      toast.error("Please select a Branch");
      return;
    }
    if (!inp.department) {
      toast.error("Please select a Department");
      return;
    }
    if (!inp.employeeName || !String(inp.employeeName).trim()) {
      toast.error("Please enter Employee Full Name");
      return;
    }

    if (isupdate) {
      const formData = new FormData();
      Object.keys(inp).forEach(key => {
        if (key === 'profileimage') return;
        const value = inp[key];
        if (value === null || value === undefined) return;
        if (Array.isArray(value) || typeof value === 'object') {
          formData.append(key, JSON.stringify(value));
        } else {
          formData.append(key, value);
        }
      });

      if (employeePhoto) {
        const resizedfile = await handleImage(350, employeePhoto);
        formData.append('photo', resizedfile);
      } else if (removeProfileImage) {
        formData.append('removeProfileImage', 'true');
      }

      await employeeupdate({ formData, dispatch, setisload, setEmployeePhoto, setInp, setopenmodal, init, resetPhoto });
    } else {
      const formData = new FormData();
      Object.keys(inp).forEach(key => {
        const value = inp[key];
        if (Array.isArray(value) || typeof value === 'object') {
          formData.append(key, JSON.stringify(value));
        } else {
          formData.append(key, value);
        }
      });

      if (employeePhoto) {
        const resizedfile = await handleImage(350, employeePhoto);
        formData.append('photo', resizedfile);
      } else if (removeProfileImage) {
        formData.append('removeProfileImage', 'true');
      }

      await addemployee({ formData, dispatch, setisload, setInp, setopenmodal, init, resetPhoto });
    }
  };

  const updatePassword = async (e) => {
    e.preventDefault();
    if (!pass.userid || !pass.pass) {
      toast.error("User ID and new password are required");
      return;
    }
    try {
      const data = await apiClient({
        url: "updatepassword",
        method: "POST",
        body: {
          userid: pass.userid,
          pass: pass.pass
        }
      });

      setpass({
        userid: '',
        pass: ''
      });
      setpassmodal(false);
      toast.success(data.message || "Password updated successfully!", { autoClose: 1200 });
    } catch (error) {
      console.error('Error updating password:', error);
      toast.error(error.message || "Failed to update password");
    }
  };

  const edite = async (row) => {
    setisload(true);
    try {
      const emp = await apiClient({ url: `getemployee?empid=${row._id || row.id}` });
      if (!emp) throw new Error("Employee not found");

      setisupdate(true);
      const safeValue = (val) => (val === undefined || val === null || val === 'undefined') ? '' : val;

      setInp({
        employeeId: emp._id,
        branchId: safeValue(emp?.branchId?._id || emp?.branchId),
        department: safeValue(emp?.department?._id || emp?.department),
        employeeName: safeValue(emp?.userid?.name || emp?.rawname),
        email: safeValue(emp?.userid?.email || emp?.email),
        dob: emp?.dob ? emp.dob.split('T')[0] : '',
        salary: emp?.salary || 0,
        status: emp?.status ?? true,
        empId: emp?.empId ? Number(String(emp.empId).replace('EMP', '')) : '',
        guardian: {
          name: safeValue(emp?.guardian?.name),
          relation: safeValue(emp?.guardian?.relation) || 'S/o'
        },
        acHolderName: safeValue(emp?.acHolderName),
        bankName: safeValue(emp?.bankName),
        bankbranch: safeValue(emp?.bankbranch),
        acnumber: safeValue(emp?.acnumber),
        ifscCode: safeValue(emp?.ifscCode),
        upi: safeValue(emp?.upi),
        adhaar: safeValue(emp?.adhaar),
        pan: safeValue(emp?.pan),
        deviceUserId: safeValue(emp?.deviceUserId),
        designation: safeValue(emp?.designation),
        phone: safeValue(emp?.phone),
        address: safeValue(emp?.address),
        gender: safeValue(emp?.gender) || 'male',
        bloodGroup: safeValue(emp?.bloodGroup),
        Emergencyphone: safeValue(emp?.Emergencyphone),
        skills: emp?.skills || [],
        maritalStatus: emp?.maritalStatus ?? true,
        achievements: (emp?.achievements || []).map(ach => ({
          title: safeValue(ach.title),
          description: safeValue(ach.description),
          date: ach.date ? ach.date.split('T')[0] : ''
        })),
        education: (emp?.education || []).map(edu => ({
          degree: safeValue(edu.degree),
          institution: safeValue(edu.institution),
          date: edu.date ? edu.date.split('T')[0] : ''
        })),
        overridedefaultPolicies: emp?.overridedefaultPolicies || false,
        allowances: emp?.allowances || [],
        bonuses: emp?.bonuses || [],
        deductions: emp?.deductions || [],
        allowSeeLedger: emp?.allowSeeLedger || false,
        telegramId: safeValue(emp?.telegramId)
      });
      if (emp.profileimage) {
        setPhotoPreview(emp.profileimage);
      }
      setopenmodal(true);
    } catch (err) {
      console.error("Error loading employee details for editing:", err);
      toast.error(err.message || "Failed to load employee details");
    } finally {
      setisload(false);
    }
  };

  const deletee = (id) => {
    swal({
      title: 'Are you sure?',
      text: 'Once deleted, you will not be able to recover this',
      icon: 'warning',
      buttons: true,
      dangerMode: true,
    }).then(async (willDelete) => {
      if (willDelete) {
        employeedelette({ employeeId: id, setisload, dispatch });
      }
    });
  };

  const exportCSV = () => {
    if (isExporting) return;
    if (!filteredEmployees || filteredEmployees.length === 0) {
      toast.error("No employee records to export");
      return;
    }

    setIsExporting(true);
    try {
      const headers = [
        "S.No",
        "Employee ID",
        "Name",
        "Email",
        "Phone",
        "Branch",
        "Department",
        "Designation",
        "Base Salary",
        "Status"
      ];

      const escapeCSV = (val) => {
        if (val === null || val === undefined) return '""';
        const str = String(val).replace(/"/g, '""');
        return `"${str}"`;
      };

      const rows = filteredEmployees.map((e, idx) => {
        const empCode = e.empId ? `EMP${String(e.empId).replace('EMP', '').padStart(3, '0')}` : '—';
        const branchName = branch?.find(b => String(b._id) === String(e.branch))?.name || e.branch || '—';
        return [
          idx + 1,
          escapeCSV(empCode),
          escapeCSV(e.rawname),
          escapeCSV(e.email),
          escapeCSV(e.phone),
          escapeCSV(branchName),
          escapeCSV(e.department),
          escapeCSV(e.designation),
          escapeCSV(e.salary || 0),
          escapeCSV(e.status ? "Active" : "Inactive")
        ].join(",");
      });

      const csv = [headers.join(","), ...rows].join("\n");
      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Employee_Directory_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("Employee directory exported successfully!");
    } catch (err) {
      console.error("Export error:", err);
      toast.error("Failed to export CSV");
    } finally {
      setTimeout(() => setIsExporting(false), 500);
    }
  };

  useEffect(() => {
    if (!employee || employee.length === 0) {
      setemployeelist([]);
      return;
    }

    const data = employee.map((emp) => {
      const dept = typeof emp?.department === 'object' ? emp?.department?.department : (emp?.department || '—');
      const bId = (typeof emp?.branchId === 'object' && emp?.branchId?._id) ? emp?.branchId?._id : (emp?.branchId || emp?.branch || '');
      return {
        ...emp,
        id: emp._id,
        rawname: emp?.userid?.name || emp?.employeename || '',
        designation: emp?.designation || '',
        profileimage: emp?.profileimage,
        phone: emp?.phone || '—',
        email: emp?.userid?.email || '—',
        status: emp?.status,
        branch: String(bId),
        department: dept,
        departmentid: emp?.department?._id || emp?.department,
      };
    });

    setemployeelist(data);
  }, [employee]);

  const filteredEmployees = useMemo(() => {
    return employeelist.filter((emp) => {
      const name = emp.rawname?.toLowerCase() || '';
      const deptId = emp.departmentid || '';
      const empBranchId = String(emp.branch || '');

      const nameMatch = filters.searchText.trim() === '' || name.includes(filters.searchText.toLowerCase());
      const deptMatch = filters.department === 'all' || deptId === filters.department;

      let branchMatch = false;
      if (filters.branch === 'all') {
        branchMatch = userAllowedBranchIds ? userAllowedBranchIds.includes(empBranchId) : true;
      } else {
        branchMatch = empBranchId === String(filters.branch);
      }

      const assignedIds = Array.isArray(profile?.assignedEmployeeIds) ? profile.assignedEmployeeIds.map(String) : [];
      const empScopeMatch = (profile?.role !== 'superadmin' && profile?.role !== 'developer' && assignedIds.length > 0)
        ? assignedIds.includes(String(emp._id))
        : true;

      return nameMatch && deptMatch && branchMatch && empScopeMatch;
    });
  }, [employeelist, filters, userAllowedBranchIds, profile?.role, profile?.assignedEmployeeIds]);

  const columns = useMemo(() => getEmployeeColumns({
    canEdit,
    canDelete,
    onViewProfile: handleViewProfile,
    onViewAttendance: handleViewAttendance,
    onViewWOLedger: handleViewWOLedger,
    onEdit: edite,
    onResetPassword: handleResetPassword,
    onDelete: deletee,
  }), [canEdit, canDelete]);

  const customStyles = useCustomStyles();

  const handleResetFilters = () => {
    setFilters({
      searchText: '',
      branch: 'all',
      department: 'all'
    });
  };

  const isFiltered = filters.searchText || filters.branch !== 'all' || filters.department !== 'all';
  const toggleSection = (section) => {
    setOpenSection((prev) => (prev === section ? null : section));
  };

  return (
    <div className='p-4 md:p-6 max-w-7xl mx-auto space-y-5'>
      
      {/* Controls & Search Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-3.5 md:p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex-1 min-w-[200px]">
            <Input
              size="sm"
              startIcon={Search}
              placeholder="Search by Employee name..."
              value={filters.searchText}
              onChange={(e) => handleFilterChange("searchText", e.target.value)}
            />
          </div>

          <div className="w-full sm:w-44">
            <Select
              size="sm"
              value={filters.branch}
              onChange={(e) => handleFilterChange("branch", e.target.value)}
              options={branchOptions}
            />
          </div>

          <div className="w-full sm:w-44">
            <Select
              size="sm"
              disabled={filters.branch === "all"}
              value={filters.department}
              onChange={(e) => handleFilterChange("department", e.target.value)}
              options={[
                { value: 'all', label: 'All Departments' },
                ...(departmentlist || []).map((list) => ({
                  value: list._id,
                  label: list.department
                }))
              ]}
            />
          </div>

          {isFiltered && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-2.5 py-2 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg font-medium flex items-center gap-1 cursor-pointer transition"
            >
              <X size={13} /> Reset
            </button>
          )}

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={isExporting}
              onClick={exportCSV}
              className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-white border border-slate-200 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isExporting ? (
                <Loader2 size={14} className="text-teal-700 animate-spin" />
              ) : (
                <FileSpreadsheet size={14} className="text-emerald-600" />
              )}
              {isExporting ? "Exporting..." : "Export CSV"}
            </button>

            {canCreate && (
              <button
                type="button"
                onClick={() => {
                  setisupdate(false);
                  setInp(init);
                  resetPhoto();
                  setOpenSection(null);
                  setopenmodal(true);
                }}
                className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white font-semibold text-xs rounded-lg shadow-xs transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <UserPlus size={15} /> Add Employee
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Directory Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <DataTable
          columns={columns}
          data={filteredEmployees}
          pagination
          customStyles={customStyles}
          highlightOnHover
          paginationPerPage={20}
          paginationRowsPerPageOptions={[20, 50, 100, 300]}
          noDataComponent={
            <div className="flex items-center justify-center gap-2 py-10 text-center text-slate-500 text-xs font-medium">
              <AlertCircle size={16} className="text-amber-500" /> No Employee records found.
            </div>
          }
        />
      </div>

      {/* Extracted Modular Employee Form Modal */}
      <EmployeeFormModal
        open={openmodal}
        onClose={() => {
          setopenmodal(false);
          setisupdate(false);
          setInp(init);
          resetPhoto();
        }}
        isupdate={isupdate}
        inp={inp}
        setInp={setInp}
        handleChange={handleChange}
        handleNestedChange={handleNestedChange}
        addItem={addItem}
        removeItem={removeItem}
        photoPreview={photoPreview}
        handlePhotoChange={handlePhotoChange}
        handleRemovePhoto={handleRemovePhoto}
        inputref={inputref}
        openSection={openSection}
        toggleSection={toggleSection}
        branch={branch}
        department={department}
        profile={profile}
        adddepartcall={adddepartcall}
        isload={isload}
        init={init}
        resetPhoto={resetPhoto}
      />

      {/* View Profile Modal */}
      <Modalbox
        open={openviewmodal}
        onClose={() => setopenviewmodal(false)}
        title="Employee Profile"
        subtitle="Detailed personal, employment and document records"
        maxWidth="max-w-2xl"
      >
        <EmployeeProfile
          viewEmployee={viewEmployee}
          onClose={() => setopenviewmodal(false)}
        />
      </Modalbox>

      {/* Password Reset Modal */}
      <Modalbox open={passmodal} onClose={() => setpassmodal(false)}>
        <div className="w-[360px] max-w-[90vw] p-5 bg-white rounded-2xl">
          <form onSubmit={updatePassword} className="space-y-4">
            <h2 className="text-sm font-bold text-slate-800">Reset Employee Password</h2>
            <Input
              type="password"
              required
              value={pass.pass}
              onChange={(e) => setpass({ ...pass, pass: e.target.value })}
              label="New Password"
              placeholder="Enter new password"
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setpassmodal(false)}>Cancel</Button>
              <Button type="submit" variant="primary">Reset Password</Button>
            </div>
          </form>
        </div>
      </Modalbox>

      <WeeklyOffLedgerModal
        open={openWOLedger}
        onClose={() => setOpenWOLedger(false)}
        employee={selectedWOEmployee}
      />
    </div>
  );
};

export default Employe;

