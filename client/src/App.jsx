import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { Toaster, toast } from 'sonner';
import { useDispatch, useSelector } from 'react-redux';
import { useEffect, useState, Suspense, lazy } from 'react';
import { Fingerprint, User } from 'lucide-react';
import { FirstFetch } from '../store/userSlice';
import { empFirstFetch } from '../store/employee';
import { setlogin } from '../store/authSlice';

import ScrollToTop from './components/ScrollToTop';
import { swal } from './utils/confirmDialog';
import { isTokenValid, clearAuthSession, getRoleFromToken, MANAGEMENT_ROLES } from './utils/auth';
import ErrorBoundary from './components/ErrorBoundary';
import PageLoader from './components/common/PageLoader';
import StartupSplashLoader from './components/common/StartupSplashLoader';

// 🔹 Public Lazy Routes
const Login = lazy(() => import('./pages/Login'));
const Logout = lazy(() => import('./pages/logout'));
const Errorpage = lazy(() => import('./pages/error/Errorpage'));
const PasswordReset = lazy(() => import('./utils/PasswordReset'));

// 🚀 Role-Scoped Lazy Route Trees (True Code Splitting & Security Isolation)
const ManagementRoutes = lazy(() => import('./routes/ManagementRoutes'));
const SponsorRoutes = lazy(() => import('./routes/SponsorRoutes'));
const BrokerRoutes = lazy(() => import('./routes/BrokerRoutes'));
const EmployeeRoutes = lazy(() => import('./routes/EmployeeRoutes'));
const DeveloperRoutes = lazy(() => import('./routes/DeveloperRoutes'));

// Toggle between the animated StartupSplashLoader (true) and the previous PageLoader-only behavior (false)
const ENABLE_STARTUP_SPLASH = true;
const SPLASH_STORAGE_KEY = 'gf_startup_splash_last_shown_at';
const SPLASH_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const claimStartupSplashSlot = () => {
  if (!ENABLE_STARTUP_SPLASH) return false;
  try {
    const lastShown = Number(localStorage.getItem(SPLASH_STORAGE_KEY) || 0);
    const now = Date.now();
    if (lastShown && now - lastShown < SPLASH_COOLDOWN_MS) {
      return false;
    }
    localStorage.setItem(SPLASH_STORAGE_KEY, String(now));
    return true;
  } catch {
    return true;
  }
};

function App() {
  const dispatch = useDispatch();
  const [showStartupSplash] = useState(claimStartupSplashSlot);
  const { islogin } = useSelector((state) => state.auth);
  const user = useSelector((state) => state.user);
  const navigate = useNavigate();
  const primaryColor = useSelector((state) => state.user.primaryColor) || "#115e59";

  const effectiveRole = user?.profile?.role || getRoleFromToken();

  useEffect(() => {
    const token = localStorage.getItem('emstoken');
    if (token) {
      if (isTokenValid(token)) {
        if (!islogin) {
          dispatch(setlogin(true));
        }
      } else {
        // Token exists but is expired or invalid — purge immediately
        clearAuthSession(dispatch, false);
      }
    } else if (islogin) {
      // Redux thought we're logged in, but token is missing — purge immediately
      clearAuthSession(dispatch, false);
    }
  }, [islogin, dispatch]);

  useEffect(() => {
    document.documentElement.style.setProperty("--color-primary", primaryColor);
  }, [primaryColor]);

  useEffect(() => {
    const token = localStorage.getItem('emstoken');
    if (!islogin || !isTokenValid(token)) return;

    const role = effectiveRole;
    if (role === 'employee') {
      dispatch(empFirstFetch());
    } else if (role) {
      dispatch(FirstFetch());
    }
  }, [islogin, effectiveRole, dispatch]);

  useEffect(() => {
    const token = localStorage.getItem('emstoken');
    if (islogin && isTokenValid(token)) {
      jwtcheck();
    }
  }, [islogin]);

  const tokenErrors = {
    "jwt expired": ['Session Expired', 'Your session has expired. Please log in again.'],
    "Invalid Token": ['Invalid Token', 'You need to log in again.']
  };

  const jwtcheck = async () => {
    try {
      const token = localStorage.getItem('emstoken');
      if (!token || !isTokenValid(token)) {
        clearAuthSession(dispatch, false);
        return;
      }
      const responsee = await fetch(`${import.meta.env.VITE_API_ADDRESS}jwtcheck`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (responsee.status === 401) {
        clearAuthSession(dispatch, false);
        navigate('/login', { replace: true });
        return;
      }

      const data = await responsee.json();

      if (tokenErrors[data.message]) {
        const title = tokenErrors[data.message][0];
        const text = tokenErrors[data.message][1];
        clearAuthSession(dispatch, false);
        swal({
          title, text, icon: 'warning',
          button: {
            text: 'OK',
          },
        }).then(() => {
          navigate('/login', { replace: true });
        });
      }
    } catch (error) {
      console.log("Token check:", error);
    }
  };

  const hasValidAuth = islogin && isTokenValid(typeof window !== 'undefined' ? localStorage.getItem('emstoken') : null);

  useEffect(() => {
    let cancelled = false;
    let closeFn = null;

    if (hasValidAuth && user?.liveAttandence && ["superadmin", "admin", "manager", "demo"].includes(user?.profile?.role)) {
      Promise.all([import("./utils/sse"), import("./utils/sound")]).then(
        ([{ connectSSE, closeSSE }, { notificationSound }]) => {
          if (cancelled) return;
          closeFn = closeSSE;
          const formatTime = (dt) =>
            new Date(dt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });

          connectSSE((data) => {
            if (data.type === 'attendance_update') {
              const eventAction = data?.payload?.action || data?.payload?.type;
              const record = data?.payload?.data;
              const empName = record?.employeeId?.userid?.name || record?.name || 'Employee';
              const empAvatar = record?.employeeId?.profileimage || record?.employeeId?.userid?.profileImage || record?.profileimage || '';
              const isSoundEnabled = user?.notificationSoundEnabled ?? true;

              const avatarNode = empAvatar ? (
                <img
                  src={empAvatar}
                  alt={empName}
                  className="w-7 h-7 rounded-full object-cover border border-slate-200 shrink-0"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              ) : (
                <span className="w-7 h-7 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                  <User className="w-3.5 h-3.5 text-slate-500" />
                </span>
              );

              if (eventAction === 'checkin' || eventAction === 'punchIn') {
                if (isSoundEnabled) {
                  notificationSound.playSuccess();
                }
                toast.success(
                  <div className="flex items-center gap-2.5">
                    {avatarNode}
                    <span>
                      <span className="font-bold text-teal-800">
                        {empName}
                      </span>{" "}
                      has Punched In{record?.punchIn ? ` at ` : ''}
                      {record?.punchIn && (
                        <span className="text-teal-700">
                          {formatTime(record.punchIn)}
                        </span>
                      )}
                    </span>
                  </div>,
                  {
                    duration: 20000,
                    icon: <Fingerprint className="w-4 h-4 text-teal-600" />,
                  }
                );
              } else if (eventAction === 'checkOut' || eventAction === 'punchOut') {
                if (isSoundEnabled) {
                  notificationSound.playPunchOut();
                }
                toast.warning(
                  <div className="flex items-center gap-2.5">
                    {avatarNode}
                    <span>
                      <span className="font-bold text-amber-800">
                        {empName}
                      </span>{" "}
                      has Punched Out{record?.punchOut ? ` at ` : ''}
                      {record?.punchOut && (
                        <span className="text-amber-700">
                          {formatTime(record.punchOut)}
                        </span>
                      )}
                    </span>
                  </div>,
                  {
                    duration: 20000,
                    icon: <Fingerprint className="w-4 h-4 text-amber-600" />,
                  }
                );
              }
              window.dispatchEvent(new CustomEvent('attendance_updated', { detail: data.payload }));
            }
          });
        }
      );

      return () => {
        cancelled = true;
        if (closeFn) closeFn();
      };
    }
  }, [hasValidAuth, user?.liveAttandence, user?.notificationSoundEnabled, user?.profile?.role]);

  return (
    <>
      {showStartupSplash && <StartupSplashLoader />}
      <Toaster
        position="top-right"
        richColors
        closeButton
        expand={true}
        visibleToasts={6}
        gap={10}
        duration={5000}
        toastOptions={{
          style: {
            fontSize: '13px',
            padding: '12px 16px',
            borderRadius: '12px',
          },
        }}
      />
      <ScrollToTop />
      <ErrorBoundary>
        <Suspense fallback={<PageLoader fullScreen={true} />}>
          {hasValidAuth && !effectiveRole ? (
            <PageLoader fullScreen={true} />
          ) : (
            <Routes>
              {/* Public routes */}
              <Route path="/resetpassword/:token" element={<PasswordReset />} />

              <Route
                path="/login"
                element={hasValidAuth ? <Navigate to="/dashboard" replace /> : <Login />}
              />
              <Route
                path="/"
                element={!hasValidAuth ? <Navigate to="/login" replace /> : <Navigate to="/dashboard" replace />}
              />
              <Route path="/logout" element={<Logout />} />

              {/* Scoped Dashboard Sub-Router (Only downloads the chunk for the logged in role) */}
              <Route
                path="/dashboard/*"
                element={
                  !hasValidAuth ? (
                    <Navigate to="/login" replace />
                  ) : effectiveRole === 'sponsor' ? (
                    <SponsorRoutes />
                  ) : effectiveRole === 'broker' ? (
                    <BrokerRoutes />
                  ) : effectiveRole === 'employee' ? (
                    <EmployeeRoutes />
                  ) : effectiveRole === 'developer' ? (
                    <DeveloperRoutes />
                  ) : MANAGEMENT_ROLES.includes(effectiveRole) ? (
                    <ManagementRoutes />
                  ) : (
                    <Errorpage />
                  )
                }
              />

              {/* Fallback */}
              <Route
                path="*"
                element={!hasValidAuth ? <Navigate to="/login" replace /> : <Errorpage />}
              />
            </Routes>
          )}
        </Suspense>
      </ErrorBoundary>
    </>
  );
}

export default App;
