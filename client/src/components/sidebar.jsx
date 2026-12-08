import React, { useEffect, useState, useCallback } from "react";
import { NavLink, useNavigate, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { clearAuthSession } from "../utils/auth";
import { setSidebar } from "../../store/userSlice";
import { ChevronDown, ChevronRight } from "lucide-react";
import { getSidebarMenuConfig, OPERATIONAL_ROLES } from "./sidebar/sidebarMenuConfig";
import { cloudinaryUrl } from "../utils/imageurlsetter";
import { confirmDialog } from "../utils/confirmDialog";
import { apiClient } from "../utils/apiClient";
import { hasPermission } from "../utils/CheckPermission";

const Sidebar = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { company: adminCompany, profile: adminProfile } = useSelector((state) => state.user);
  const { companysetting: empCompany, profile: empProfile } = useSelector((state) => state.employee);

  const user = useSelector((state) => state.user);
  const role = user?.profile?.role;
  const profile = role === 'employee' ? empProfile : adminProfile;
  const company = role === 'employee' ? empCompany : adminCompany;
  const sidebarOpen = Boolean(user?.sidebar);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 600 : false
  );

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 600);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const closeMobileSidebar = useCallback(() => {
    if (isMobile) dispatch(setSidebar(false));
  }, [isMobile, dispatch]);

  const [openSubmenu, setOpenSubmenu] = useState(null); // for expanded sidebar
  const [hoveredMenu, setHoveredMenu] = useState(null); // for collapsed sidebar
  const [anchorEl, setAnchorEl] = useState(null);
  const [pendingApprovals, setPendingApprovals] = useState({
    voucher: 0,
    downpayment: 0,
    emi: 0,
    productCollection: 0,
    fundTransfer: 0,
    accountTotal: 0,
    total: 0
  });

  // Fetch pending approvals count (Vouchers, Downpayment, EMI, Fund Transfers)
  const fetchPendingApprovals = useCallback(async () => {
    try {
      const token = localStorage.getItem("emstoken");
      if (!token || !profile || !OPERATIONAL_ROLES.includes(role)) return;
      const res = await apiClient({ url: "approvals/pending-stats" });
      if (res && typeof res.total === "number") {
        setPendingApprovals({
          voucher: res.voucher || 0,
          downpayment: res.downpayment || 0,
          emi: res.emi || 0,
          productCollection: res.productCollection || 0,
          fundTransfer: res.fundTransfer || 0,
          accountTotal: res.accountTotal || 0,
          total: res.total || 0,
        });
      }
    } catch {
      // Silently fail on background badge check
    }
  }, [profile, role]);

  useEffect(() => {
    fetchPendingApprovals();
    const handleCustomUpdate = () => fetchPendingApprovals();
    window.addEventListener('ems-refresh-approvals', handleCustomUpdate);
    return () => window.removeEventListener('ems-refresh-approvals', handleCustomUpdate);
  }, [fetchPendingApprovals, location.pathname]);

  const getGroupPendingCount = (groupMenu) => {
    if (groupMenu === "Account") return pendingApprovals.accountTotal || 0;
    if (groupMenu === "Ledger") return pendingApprovals.fundTransfer || 0;
    return 0;
  };

  const getChildPendingCount = (childLink) => {
    if (childLink === "/dashboard/vouchers") return pendingApprovals.voucher || 0;
    if (childLink === "/dashboard/plots/collections/downpayment") return pendingApprovals.downpayment || 0;
    if (childLink === "/dashboard/plots/collections/emi") return pendingApprovals.emi || 0;
    if (childLink === "/dashboard/plots/collections/products/downpayment") return pendingApprovals.productDownpayment || pendingApprovals.productCollection || 0;
    if (childLink === "/dashboard/plots/collections/products/emi") return pendingApprovals.productEmi || pendingApprovals.productCollection || 0;
    if (childLink === "/dashboard/plots/collections/products") return pendingApprovals.productCollection || 0;
    if (childLink === "/dashboard/ledger/transfers") return pendingApprovals.fundTransfer || 0;
    return 0;
  };

  const menu = getSidebarMenuConfig({ role, company, user });

  const handleLogout = async () => {
    await confirmDialog({
      title: "Are you sure you want to logout?",
      text: "You will be signed out of your current session.",
      confirmText: "Logout",
      cancelText: "Cancel",
      loadingText: "Logging out...",
      isDanger: true,
      onConfirm: async () => {
        // Visual feedback to cleanly display the loader & button state
        await new Promise((r) => setTimeout(r, 400));
        clearAuthSession(dispatch, false);
        navigate("/login", { replace: true });
      },
    });
  };

  const showText = isMobile ? true : sidebarOpen;

  // Helper to determine if a sub-item should be active for current path
  const isSubmenuItemActive = useCallback((childLink) => {
    if (!childLink) return false;
    const currentPath = location.pathname;
    if (currentPath === childLink) return true;

    // Special routing associations:
    // Ledger detail routing association: /dashboard/ledger/:id with query params
    if (currentPath.startsWith('/dashboard/ledger/')) {
      const searchParams = new URLSearchParams(location.search);
      const ledgerType = (searchParams.get('ledgertype') || '').toLowerCase();
      const empId = (searchParams.get('empid') || '').toUpperCase();

      if (childLink === '/dashboard/ledger/branch-partners') {
        if (ledgerType === 'branch_partner' || ledgerType === 'branch' || empId.startsWith('BRP-') || empId.startsWith('BR-')) {
          return true;
        }
      }
      if (childLink === '/dashboard/ledger/business-partners') {
        if (ledgerType === 'partner' || (empId.startsWith('BP-') && ledgerType !== 'branch_partner')) {
          return true;
        }
      }
      if (childLink === '/dashboard/ledger/business-associates') {
        if (ledgerType === 'associate' || empId.startsWith('BA-') || empId.startsWith('A/')) {
          return true;
        }
      }
      if (childLink === '/dashboard/ledger/employees') {
        if (ledgerType === 'employee' || empId.startsWith('EMP') || empId.startsWith('E-')) {
          return true;
        }
      }
      if (childLink === '/dashboard/ledger/sellers') {
        if (ledgerType === 'seller' || ledgerType === 'kisan') {
          return true;
        }
      }
      if (childLink === '/dashboard/ledger/banks') {
        if (ledgerType === 'bank') {
          return true;
        }
      }
      if (childLink === '/dashboard/ledger/cash-accounts') {
        if (ledgerType === 'cash' || ledgerType === 'user_cash') {
          return true;
        }
      }
    }

    // Investment Booking sub-item should be active on investment-booking and its new/edit routes
    if (childLink === '/dashboard/plots/investment-booking') {
      if (
        currentPath.startsWith('/dashboard/plots/investment-booking') ||
        currentPath === '/dashboard/plots/product-sales' ||
        currentPath === '/dashboard/plots/products/book' ||
        currentPath.startsWith('/dashboard/plots/products/edit')
      ) {
        return true;
      }
    }

    // Plot Products should NOT be active on /dashboard/plots/investment-booking or /dashboard/plots/products/book
    if (childLink === '/dashboard/plots/products') {
      if (
        currentPath.startsWith('/dashboard/plots/investment-booking') ||
        currentPath === '/dashboard/plots/product-sales' ||
        currentPath === '/dashboard/plots/products/book' ||
        currentPath.startsWith('/dashboard/plots/products/edit')
      ) {
        return false;
      }
      return currentPath === '/dashboard/plots/products';
    }

    // Plot Booking sub-item associations
    if (childLink === '/dashboard/plots/booking') {
      if (currentPath.startsWith('/dashboard/plots/booking') || currentPath === '/dashboard/plots/addbooking') {
        return true;
      }
    }

    if (childLink !== '/dashboard' && (currentPath === childLink || (!currentPath.startsWith('/dashboard/ledger/') && currentPath.startsWith(childLink + '/')))) {
      return true;
    }
    return false;
  }, [location.pathname, location.search]);

  // Auto-expand parent submenu if current route matches any child link
  useEffect(() => {
    let activeMenuKey = null;
    menu.forEach((section) => {
      const allowedItems = section.items.filter((item) => item.roles.includes(role));
      allowedItems.forEach((item) => {
        if (item.children) {
          const hasActiveChild = item.children.some((child) => isSubmenuItemActive(child.link));
          if (hasActiveChild) {
            activeMenuKey = item.menu;
          }
        }
      });
    });

    if (activeMenuKey) {
      setOpenSubmenu(activeMenuKey);
    }
  }, [location.pathname, location.search, role, isSubmenuItemActive]);

  useEffect(() => {
    setHoveredMenu(null);
    setAnchorEl(null);
  }, [showText]);

  return (
    <div className="w-full h-full scrollbar-hide overflow-y-auto px-1.5 md:px-2 py-2">
      {/* Brand Header */}
      <div className="h-[60px] flex items-center gap-3 px-1 mb-2 border-b border-slate-100">
        <span className="shrink-0">
          <div className="w-9 h-9 md:h-10 md:w-10 flex items-center justify-center bg-transparent">
            <img
              data-brand-logo="true"
              className="w-full h-full object-contain bg-transparent mix-blend-multiply"
              src="/logo.webp"
              alt="Company Logo"
              onError={(e) => {
                e.currentTarget.src = "/logo.webp";
              }}
            />
          </div>
        </span>
        {showText && (
          <div className="min-w-0 flex items-center">
            <img
              src="/name_and_tagline.webp"
              alt="Goodfeel"
              className="h-12 max-w-[140px] object-contain"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
                if (e.currentTarget.nextSibling) {
                  e.currentTarget.nextSibling.style.display = 'block';
                }
              }}
            />
            <h2 className="hidden capitalize font-bold text-sm text-slate-800 truncate tracking-tight">
              {company?.name || "Goodfeel"}
            </h2>
          </div>
        )}
      </div>

      {/* Navigation Sections */}
      {menu.map((section, sIndex) => {
        const filteredItems = section.items.filter((item) => {
          if (!item.roles.includes(role)) return false;
          if (item.children) {
            const visibleChildren = item.children.filter((child) => {
              if (!child.roles.includes(role)) return false;
              if (child.resource) {
                const allowed = Array.isArray(child.resource)
                  ? child.resource.some(r => hasPermission(profile, r, 1))
                  : hasPermission(profile, child.resource, 1);
                if (!allowed) return false;
              }
              return true;
            });
            return visibleChildren.length > 0;
          }
          if (item.resource && role !== 'developer' && !hasPermission(profile, item.resource, 1)) return false;
          return true;
        });
        if (!filteredItems.length) return null;

        return (
          <div key={sIndex} className="mb-3">
            {showText && section.title && (
              <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                {section.title}
              </div>
            )}

            <div className="space-y-1">
              {filteredItems.map((item) => {
                const menuId = item.menu;
                const isOpen = showText
                  ? openSubmenu === menuId
                  : hoveredMenu === menuId;

                if (item.children) {
                  const isChildActive = item.children.some((child) => isSubmenuItemActive(child.link));

                  const groupPendingCount = getGroupPendingCount(item.menu);
                  const hasPendingInGroup = groupPendingCount > 0;

                  return (
                    <div
                      key={item.menu}
                      className="relative"
                      onMouseEnter={(e) => {
                        if (!showText) {
                          setHoveredMenu(menuId);
                          setAnchorEl(e.currentTarget);
                        }
                      }}
                      onMouseLeave={() => {
                        if (!showText) {
                          setHoveredMenu(null);
                          setAnchorEl(null);
                        }
                      }}
                    >
                      {/* Parent Group Button */}
                      <button
                        onClick={() => {
                          if (showText) setOpenSubmenu(openSubmenu === menuId ? null : menuId);
                        }}
                        className={`relative flex w-full items-center rounded-xl font-medium text-xs transition-all cursor-pointer ${showText
                          ? "justify-between px-3 py-2 text-slate-700 hover:text-teal-900 hover:bg-teal-50/80"
                          : "justify-center h-10 w-full text-slate-600 hover:text-teal-800 hover:bg-teal-50"
                          } ${isChildActive
                            ? "bg-teal-50/90 text-teal-900 font-semibold border border-teal-200/80"
                            : isOpen && showText
                              ? "bg-teal-50/50 text-teal-900 font-semibold"
                              : ""
                          }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span className={`relative text-[17px] transition-colors ${isChildActive ? "text-teal-700" : isOpen ? "text-teal-600" : "text-slate-500"}`}>
                            {item.icon}
                            {!showText && hasPendingInGroup && (
                              <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500 border-2 border-white"></span>
                              </span>
                            )}
                          </span>
                          {showText && <span className="truncate">{item.menu}</span>}
                        </div>
                        {showText && (
                          <div className="flex items-center gap-1.5">
                            {hasPendingInGroup && (
                              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 text-[10px] font-bold text-amber-900 bg-amber-100 border border-amber-300/80 rounded-full shadow-2xs">
                                {groupPendingCount}
                              </span>
                            )}
                            <span className={`${isChildActive ? "text-teal-700" : "text-slate-400"}`}>
                              {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </span>
                          </div>
                        )}
                      </button>

                      {/* Expanded Submenu (Open Sidebar) */}
                      {showText && (
                        <div
                          className="relative ml-5 pl-3 mt-1.5 space-y-1 border-l-2 border-slate-200 overflow-hidden transition-all duration-200"
                          style={{ maxHeight: isOpen ? `${item.children.length * 48}px` : "0px" }}
                        >
                          {item.children.map((child) => {
                            if (!child.roles.includes(role)) return null;
                            if (child.resource) {
                              const allowed = Array.isArray(child.resource)
                                ? child.resource.some(r => hasPermission(profile, r, 1))
                                : hasPermission(profile, child.resource, 1);
                              if (!allowed) return null;
                            }
                            const childPending = getChildPendingCount(child.link);
                            const isItemActive = isSubmenuItemActive(child.link);
                            return (
                              <div key={child.menu} className="relative flex items-center">
                                {/* Tree horizontal branch connector line */}
                                <span className="absolute -left-3 top-1/2 -translate-y-1/2 w-2.5 h-[2px] bg-slate-200 pointer-events-none" />

                                <NavLink
                                  to={child.link}
                                  onClick={() => { setOpenSubmenu(menuId); closeMobileSidebar(); }}
                                  className={() =>
                                    `w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded-lg transition-all ${isItemActive
                                      ? "bg-teal-700 text-white font-semibold shadow-xs"
                                      : "text-slate-600 hover:text-teal-800 hover:bg-teal-50 font-medium"
                                    }`
                                  }
                                >
                                  {() => (
                                    <>
                                      <span className="truncate">{child.menu}</span>
                                      {childPending > 0 && (
                                        <span className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 text-[10px] font-bold rounded-full transition-colors ${isItemActive
                                          ? 'bg-amber-400 text-teal-950 shadow-2xs font-extrabold'
                                          : 'bg-amber-100 text-amber-900 border border-amber-300/80 shadow-2xs'
                                          }`}>
                                          {childPending}
                                        </span>
                                      )}
                                    </>
                                  )}
                                </NavLink>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Collapsed Flyout Popover */}
                      {!showText && isOpen && (
                        <div
                          onMouseEnter={() => setHoveredMenu(menuId)}
                          onMouseLeave={() => setHoveredMenu(null)}
                          className="absolute left-full top-0 ml-2 z-50 bg-white rounded-xl shadow-xl border border-slate-200 min-w-[200px] py-1.5 animate-in fade-in zoom-in-95 duration-100"
                        >
                          <div className="flex items-center justify-between px-3 py-1.5 text-[10px] font-extrabold text-teal-800 uppercase tracking-wider border-b border-slate-100 bg-teal-50/50">
                            <span>{item.menu}</span>
                            {hasPendingInGroup && (
                              <span className="px-1.5 py-0.5 text-[9px] font-bold text-amber-900 bg-amber-100 border border-amber-300 rounded-full">
                                {groupPendingCount} Pending
                              </span>
                            )}
                          </div>
                          <div className="p-1 space-y-0.5">
                            {item.children.map((child) => {
                              if (!child.roles.includes(role)) return null;
                              if (child.resource) {
                                const allowed = Array.isArray(child.resource)
                                  ? child.resource.some(r => hasPermission(profile, r, 1))
                                  : hasPermission(profile, child.resource, 1);
                                if (!allowed) return null;
                              }
                              const childPending = getChildPendingCount(child.link);
                              const isFlyoutItemActive = isSubmenuItemActive(child.link);
                              return (
                                <NavLink
                                  to={child.link}
                                  key={child.menu}
                                  onClick={() => setHoveredMenu(null)}
                                  className={() =>
                                    `flex items-center justify-between px-3 py-1.5 text-xs rounded-lg whitespace-nowrap transition font-medium ${isFlyoutItemActive
                                      ? "bg-teal-700 text-white font-semibold shadow-xs"
                                      : "text-slate-700 hover:text-teal-900 hover:bg-teal-50"
                                    }`
                                  }
                                >
                                  {() => (
                                    <>
                                      <span>{child.menu}</span>
                                      {childPending > 0 && (
                                        <span className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 text-[10px] font-bold rounded-full ${isFlyoutItemActive ? 'bg-amber-400 text-teal-950' : 'bg-amber-100 text-amber-900 border border-amber-300/80'
                                          }`}>
                                          {childPending}
                                        </span>
                                      )}
                                    </>
                                  )}
                                </NavLink>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                }

                // Single Navigation Item or Logout Button
                return item.isLogout ? (
                  <button
                    key={item.menu}
                    onClick={handleLogout}
                    className={`flex cursor-pointer w-full items-center rounded-xl text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors ${showText ? "justify-start gap-2.5 px-3 py-2" : "justify-center h-10 w-full"
                      }`}
                  >
                    <span className="text-[17px] text-rose-500">{item.icon}</span>
                    {showText && <span>{item.menu}</span>}
                  </button>
                ) : (
                  <NavLink
                    to={item.link}
                    end={item.link === "/dashboard"}
                    key={item.link}
                    onClick={() => { setOpenSubmenu(null); closeMobileSidebar(); }}
                    className={({ isActive }) =>
                      `flex items-center rounded-xl text-xs transition-all ${showText ? "justify-start gap-2.5 px-3 py-2" : "justify-center h-10 w-full"
                      } ${isActive
                        ? "bg-teal-700 text-white font-semibold shadow-xs"
                        : "text-slate-700 hover:text-teal-900 hover:bg-teal-50 font-medium"
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span className={`text-[17px] ${isActive ? "text-white" : "text-slate-500"}`}>
                          {item.icon}
                        </span>
                        {showText && <span className="truncate">{item.menu}</span>}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default Sidebar;
