import React, { lazy } from 'react';
import { Routes, Route } from 'react-router-dom';
import ProtectedRoutes from '../utils/protectedRoute';

const BrokerDashboard = lazy(() => import('../pages/plots/purchase/BrokerDashboard'));
const BrokerPlotsReportPage = lazy(() => import('../pages/plots/purchase/BrokerPlotsReportPage'));
const BrokerCommissionLedgerPage = lazy(() => import('../pages/plots/purchase/BrokerCommissionLedgerPage'));
const AdminManagerProfile = lazy(() => import('../pages/profile/adminManagerProfile'));
const Errorpage = lazy(() => import('../pages/error/Errorpage'));

const BrokerRoutes = () => (
  <Routes>
    <Route element={<ProtectedRoutes allowedRoles={['broker']} />}>
      <Route index element={<BrokerDashboard />} />
      <Route path="broker-dashboard" element={<BrokerDashboard />} />
      <Route path="broker-plots" element={<BrokerPlotsReportPage mode="ALL" />} />
      <Route path="broker-agreements" element={<BrokerPlotsReportPage mode="AGREEMENT" />} />
      <Route path="broker-position" element={<BrokerPlotsReportPage mode="POSITION" />} />
      <Route path="broker-registry" element={<BrokerPlotsReportPage mode="REGISTRY" />} />
      <Route path="broker-mutation" element={<BrokerPlotsReportPage mode="MUTATION" />} />
      <Route path="broker-ledger" element={<BrokerCommissionLedgerPage />} />
      <Route path="profile" element={<AdminManagerProfile />} />
      <Route path="*" element={<Errorpage />} />
    </Route>
  </Routes>
);

export default BrokerRoutes;
