import React, { lazy } from 'react';
import { Routes, Route } from 'react-router-dom';
import ProtectedRoutes from '../utils/protectedRoute';

const BrokerDashboard = lazy(() => import('../pages/plots/purchase/BrokerDashboard'));
const AdminManagerProfile = lazy(() => import('../pages/profile/adminManagerProfile'));
const Errorpage = lazy(() => import('../pages/error/Errorpage'));

const BrokerRoutes = () => (
  <Routes>
    <Route element={<ProtectedRoutes allowedRoles={['broker']} />}>
      <Route index element={<BrokerDashboard />} />
      <Route path="broker-dashboard" element={<BrokerDashboard />} />
      <Route path="profile" element={<AdminManagerProfile />} />
      <Route path="*" element={<Errorpage />} />
    </Route>
  </Routes>
);

export default BrokerRoutes;
