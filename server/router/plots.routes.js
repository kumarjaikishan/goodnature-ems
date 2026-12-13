const router = require('express').Router();
const authmiddlewre = require('../middleware/auth_middleware');
const authorizeRoles = require('../middleware/Role_middleware');
const checkPermission = require('../middleware/checkpermission');
const upload = require('../middleware/multer_middleware');
const ctrl = require('../controllers/plots.controller');
const Branch = require('../models/branch');

router.use(authmiddlewre);
// Only staff roles, sponsors, and brokers (for self-portal) can touch the plots module
router.use(authorizeRoles('superadmin', 'admin', 'manager', 'demo', 'grant', 'sponsor', 'broker'));

// ── Media Upload (Photos, Signatures, etc.) ──
router.post('/upload-media', upload.single('file'), ctrl.uploadMedia);

// ── Rate Config (part of inventory setup & billing rate calculation) ──
router.get('/rate-config', (req, res, next) => {
  // Rate config is required for billing (downpayment/EMI collection) as well as booking, products, and inventory
  const role = req.user?.role;
  const allowedStaffRoles = [
    'superadmin', 'grant', 'developer', 'sponsor', 'admin', 'manager',
    'accountant', 'cashier', 'operator', 'sales', 'auditor', 'staff', 'other'
  ];
  if (allowedStaffRoles.includes(role)) {
    return next();
  }
  const perms = req.user?.permissions instanceof Map ? Object.fromEntries(req.user.permissions) : (req.user?.permissions || {});
  const hasAccess = ['plot_collection', 'plot_booking', 'investment_booking', 'plot_inventory', 'cash_ledger', 'voucher', 'ledger'].some(resName => Array.isArray(perms[resName]) && perms[resName].includes(1));
  if (hasAccess) {
    return next();
  }
  return checkPermission('plot_inventory', 1)(req, res, next);
}, ctrl.getRateConfig);
router.put('/rate-config', checkPermission('plot_inventory', 3), ctrl.updateRateConfig);

// ── Commission Policy Config (Quarterly Target & Fixed Slabs) ──
router.get('/commission-policy', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    return next();
  }
  return checkPermission(['plot_inventory', 'plot_sponsor', 'associate', 'partner'], 1)(req, res, next);
}, ctrl.getCommissionPolicy);
router.put('/commission-policy', checkPermission('plot_inventory', 3), ctrl.updateCommissionPolicy);

// ── Series Master (inventory setup) ──
router.post('/series', checkPermission('plot_inventory', 2), ctrl.createSeries);
router.get('/series', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    req.query.unhiddenOnly = 'true';
    return next();
  }
  return checkPermission(['plot_inventory', 'plot_booking'], 1)(req, res, next);
}, ctrl.getSeriesList);
router.get('/series/:id', checkPermission(['plot_inventory', 'plot_booking'], 1), ctrl.getSeriesById);
router.put('/series/:id', checkPermission('plot_inventory', 3), ctrl.updateSeries);
router.delete('/series/:id', checkPermission('plot_inventory', 4), ctrl.deleteSeries);

// ── Sponsors ──
router.get('/sponsors', async (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    const userId = req.user.id || req.user._id;
    const isExplicitBRP = Boolean(req.user.isBranchPartner) || Boolean(req.user.sponsorCode && (req.user.sponsorCode.startsWith('BRP-') || req.user.sponsorCode.startsWith('BR-')));

    let bpBranches = await Branch.find({
      $or: [
        { branchPartnerId: userId },
        { branchPartnerIds: userId },
        ...(isExplicitBRP && req.user.branchIds?.length > 0 ? [{ _id: { $in: req.user.branchIds } }] : [])
      ]
    }).select('_id').lean();

    const isBranchPartner = isExplicitBRP || bpBranches.length > 0;

    if (isBranchPartner) {
      const branchIds = bpBranches.map(b => b._id.toString());
      if (branchIds.length > 0 && !req.query.branchId) {
        req.query.branchId = branchIds.length === 1 ? branchIds[0] : branchIds.join(',');
      }
      if (!req.query.parentSponsorId) {
        delete req.query.parentSponsorId;
      }
    } else {
      req.query.parentSponsorId = userId;
    }
    return next();
  }
  return checkPermission(['branch_partner', 'associate', 'partner', 'plot_sponsor'], 1)(req, res, next);
}, ctrl.getSponsors);
router.get('/sponsors/:id/dashboard', (req, res, next) => {
  // If the logged-in user is a sponsor requesting their own dashboard, bypass staff permission
  if (req.user?.role === 'sponsor' && String(req.user.id || req.user._id) === String(req.params.id)) {
    return next();
  }
  return checkPermission(['branch_partner', 'associate', 'partner', 'plot_sponsor'], 1)(req, res, next);
}, ctrl.getSponsorDashboardStats);
router.get('/sponsors/:id/ledger', (req, res, next) => {
  // If the logged-in user is a sponsor requesting their own ledger, bypass staff permission
  if (req.user?.role === 'sponsor' && String(req.user.id || req.user._id) === String(req.params.id)) {
    return next();
  }
  return checkPermission(['branch_partner', 'associate', 'partner', 'plot_sponsor'], 1)(req, res, next);
}, ctrl.getSponsorLedger);
router.get('/sponsors/:id/business-report', (req, res, next) => {
  // If the logged-in user is a sponsor requesting their own report, bypass staff permission
  if (req.user?.role === 'sponsor' && String(req.user.id || req.user._id) === String(req.params.id)) {
    return next();
  }
  return checkPermission(['branch_partner', 'associate', 'partner', 'plot_sponsor'], 1)(req, res, next);
}, ctrl.getSponsorBusinessReport);
router.post('/sponsors', (req, res, next) => {
  // If creating an associate (sponsorId present and not 'direct'), check 'associate' permission, else 'partner'
  const isBranchPartner = req.body?.roleType === 'branch_partner' || req.body?.isBranchPartner === true;
  const isAssociate = !isBranchPartner && req.body?.sponsorId && req.body.sponsorId !== 'direct';
  const targetResource = isBranchPartner
    ? ['branch_partner', 'plot_sponsor']
    : (isAssociate ? ['associate', 'plot_sponsor'] : ['partner', 'plot_sponsor']);
  return checkPermission(targetResource, 2)(req, res, next);
}, ctrl.createSponsor);
router.put('/sponsors/:id', (req, res, next) => {
  const isBranchPartner = req.body?.roleType === 'branch_partner' || req.body?.isBranchPartner === true;
  const isAssociate = !isBranchPartner && req.body?.sponsorId && req.body.sponsorId !== 'direct';
  const targetResource = isBranchPartner
    ? ['branch_partner', 'plot_sponsor']
    : (isAssociate ? ['associate', 'plot_sponsor'] : ['partner', 'plot_sponsor']);
  return checkPermission(targetResource, 3)(req, res, next);
}, ctrl.updateSponsor);
router.delete('/sponsors/:id', checkPermission(['branch_partner', 'associate', 'partner', 'plot_sponsor'], 4), ctrl.deleteSponsor);
router.patch('/sponsors/:id/toggle-block', checkPermission(['branch_partner', 'associate', 'partner', 'plot_sponsor'], 3), ctrl.toggleSponsorBlock);
router.post('/sponsors/:id/reset-password', checkPermission(['branch_partner', 'associate', 'partner', 'plot_sponsor'], 3), ctrl.resetSponsorPassword);

// ── Customers ──
router.get('/customers', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    req.query.sponsorId = req.user.id || req.user._id;
    return next();
  }
  return checkPermission(['plot_customer', 'plot_booking', 'investment_booking'], 1)(req, res, next);
}, ctrl.getCustomers);
router.get('/customers/:id', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    return next();
  }
  return checkPermission('plot_customer', 1)(req, res, next);
}, ctrl.getCustomerById);
router.post('/customers', checkPermission('plot_customer', 2), ctrl.createCustomer);
router.put('/customers/:id', checkPermission('plot_customer', 3), ctrl.updateCustomer);
router.delete('/customers/:id', checkPermission('plot_customer', 4), ctrl.deleteCustomer);

// ── Bookings & Holds ──
router.post('/bookings', checkPermission('plot_booking', 2), ctrl.createBookingOrHold);
router.get('/bookings/list', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    req.query.sponsorId = req.user.id || req.user._id;
    return next();
  }
  return checkPermission('plot_booking', 1)(req, res, next);
}, ctrl.getBookings);
router.get('/bookings/:id', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    return next();
  }
  return checkPermission('plot_booking', 1)(req, res, next);
}, ctrl.getBookingById);
router.get('/bookings/:id/ledger', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    return next();
  }
  return checkPermission('plot_booking', 1)(req, res, next);
}, ctrl.getBookingLedger);
router.put('/bookings/:id', checkPermission('plot_booking', 3), ctrl.updateBooking);
router.put('/bookings/:id/legal-records', checkPermission('plot_booking', 3), ctrl.updateBookingLegalRecords);
router.post('/bookings/:id/generate-agreement', (req, res, next) => {
  if (['superadmin', 'grant', 'developer'].includes(req.user?.role)) return next();
  const perms = req.user?.permissions instanceof Map
    ? Object.fromEntries(req.user.permissions)
    : (req.user?.permissions || {});
  const plotPerms = perms.plot_booking || perms.plot_booking_report || [];
  if (Array.isArray(plotPerms) && (plotPerms.includes(1) || plotPerms.includes(2) || plotPerms.includes(3))) {
    return next();
  }
  return checkPermission('plot_booking', 3)(req, res, next);
}, ctrl.generateBookingAgreement);
router.put('/bookings/:id/approve', checkPermission('plot_booking', 3), ctrl.approveBooking);
router.put('/bookings/:id/reject', checkPermission('plot_booking', 3), ctrl.rejectBooking);
router.delete('/bookings/:id', (req, res, next) => {
  if (req.user?.role !== 'superadmin') {
    return res.status(403).json({ success: false, message: 'Access denied: Only Superadmin can delete bookings' });
  }
  next();
}, ctrl.deleteBooking);

// ── Installments & Collections ("take collection") ──
router.get('/bookings/:bookingId/installments', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    return next();
  }
  return checkPermission('plot_collection', 1)(req, res, next);
}, ctrl.getInstallments);
router.get('/bookings/:bookingId/payouts', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    return next();
  }
  return checkPermission('plot_payout', 1)(req, res, next);
}, ctrl.getPayoutSchedules);
router.post('/bookings/:bookingId/collect', checkPermission('plot_collection', 2), ctrl.collectInstallment);

// ── Receipts (part of collections) ──
router.get('/receipts/list', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    return next();
  }
  return checkPermission('plot_collection', 1)(req, res, next);
}, ctrl.getReceipts);
router.get('/receipts/:id', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    return next();
  }
  return checkPermission('plot_collection', 1)(req, res, next);
}, ctrl.getReceiptById);
router.put('/receipts/:id', checkPermission('plot_collection', 3), ctrl.updateReceipt);
router.delete('/receipts/:id', checkPermission('plot_collection', 4), ctrl.deleteReceipt);
router.put('/receipts/:id/approve', checkPermission('plot_collection', 3), ctrl.approveReceipt);
router.put('/receipts/:id/reject', checkPermission('plot_collection', 3), ctrl.rejectReceipt);

// ── Dashboard & Reports ──
router.get('/dashboard/stats', checkPermission('plot_reports', 1), ctrl.getDashboardStats);
router.get('/reports/:type', checkPermission(['plot_reports', 'plot_booking'], 1), ctrl.getReportsData);

// ── Commission Closings ──
router.get('/closings/preview', checkPermission('plot_incentive', 1), ctrl.previewPlotClosing);
router.post('/closings', checkPermission('plot_incentive', 2), ctrl.createPlotClosing);
router.get('/closings', checkPermission('plot_incentive', 1), ctrl.getPlotClosings);
router.get('/closings/:id', checkPermission('plot_incentive', 1), ctrl.getPlotClosingById);
router.put('/closings/:id', checkPermission('plot_incentive', 3), ctrl.updatePlotClosing);
router.delete('/closings/:id', checkPermission('plot_incentive', 4), ctrl.deletePlotClosing);

// ── Kisan Land Agreements & Land Stock Pooling (Plot Purchase) ──
router.post('/kisan-agreements/upload-document', upload.single('file'), ctrl.uploadLandDocument);
router.post('/kisan-agreements', checkPermission(['plot_purchase', 'plot_inventory'], 2), ctrl.createKisanAgreement);
router.get('/kisan-agreements', checkPermission(['plot_purchase', 'plot_inventory'], 1), ctrl.getKisanAgreements);
router.get('/kisan-agreements/purchase-sale-report', checkPermission(['plot_purchase', 'plot_inventory'], 1), ctrl.getPurchaseAndSaleAreaReport);
router.get('/kisan-agreements/sources', checkPermission(['plot_purchase', 'plot_inventory', 'investment_booking', 'plot_booking'], 1), ctrl.getAvailableLandStockSources);
router.get('/kisan-agreements/:id', checkPermission(['plot_purchase', 'plot_inventory'], 1), ctrl.getKisanAgreementById);
router.put('/kisan-agreements/:id', checkPermission(['plot_purchase', 'plot_inventory'], 3), ctrl.updateKisanAgreement);
router.delete('/kisan-agreements/:id', checkPermission(['plot_purchase', 'plot_inventory'], 4), ctrl.deleteKisanAgreement);
router.post('/kisan-agreements/:id/deeds', checkPermission(['plot_purchase', 'plot_inventory'], 2), ctrl.addRegistryDeed);
router.put('/kisan-agreements/:agreementId/deeds/:deedId', checkPermission(['plot_purchase', 'plot_inventory'], 3), ctrl.updateRegistryDeed);
router.delete('/kisan-agreements/:agreementId/deeds/:deedId', checkPermission(['plot_purchase', 'plot_inventory'], 4), ctrl.deleteRegistryDeed);

// ── Kisan Payments (Disbursements / Payments to Farmers) ──
router.post('/kisan-agreements/:id/payments', checkPermission(['kisan_ledger', 'plot_purchase'], 2), ctrl.recordKisanPayment);

// ── Kisan / Land Seller Directory Master ──
router.get('/kisan-sellers', checkPermission(['kisan_seller', 'plot_purchase', 'kisan_ledger', 'plot_inventory'], 1), ctrl.getKisanSellers);
router.post('/kisan-sellers', checkPermission(['kisan_seller', 'plot_purchase', 'kisan_ledger'], 2), ctrl.createKisanSeller);
router.put('/kisan-sellers/:id', checkPermission(['kisan_seller', 'plot_purchase', 'kisan_ledger'], 3), ctrl.updateKisanSeller);
router.delete('/kisan-sellers/:id', checkPermission(['kisan_seller', 'plot_purchase', 'kisan_ledger'], 4), ctrl.deleteKisanSeller);

// ── Purchaser / Buyer Directory Master ──
router.get('/purchasers', checkPermission(['purchasers_master', 'plot_purchase', 'plot_inventory'], 1), ctrl.getPurchasers);
router.post('/purchasers', checkPermission(['purchasers_master', 'plot_purchase', 'plot_inventory'], 2), ctrl.createPurchaser);
router.put('/purchasers/:id', checkPermission(['purchasers_master', 'plot_purchase', 'plot_inventory'], 3), ctrl.updatePurchaser);
router.put('/purchasers/:id/set-default', checkPermission(['purchasers_master', 'plot_purchase', 'plot_inventory'], 3), ctrl.setDefaultPurchaser);
router.delete('/purchasers/:id', checkPermission(['purchasers_master', 'plot_purchase', 'plot_inventory'], 4), ctrl.deletePurchaser);

// ── Broker Directory Master ──
router.get('/brokers/commission-template', checkPermission(['brokers_master', 'plot_purchase', 'plot_inventory'], 1), ctrl.getBrokerCommissionTemplate);
router.put('/brokers/commission-template', checkPermission(['brokers_master', 'plot_purchase', 'plot_inventory'], 3), ctrl.saveBrokerCommissionTemplate);
router.get('/brokers', checkPermission(['brokers_master', 'plot_purchase', 'plot_inventory'], 1), ctrl.getBrokers);
router.post('/brokers', checkPermission(['brokers_master', 'plot_purchase', 'plot_inventory'], 2), ctrl.createBroker);
router.put('/brokers/:id', checkPermission(['brokers_master', 'plot_purchase', 'plot_inventory'], 3), ctrl.updateBroker);
router.delete('/brokers/:id', checkPermission(['brokers_master', 'plot_purchase', 'plot_inventory'], 4), ctrl.deleteBroker);
router.post('/brokers/:id/reset-password', checkPermission(['brokers_master', 'plot_purchase', 'plot_inventory'], 3), ctrl.resetBrokerPassword);
router.get('/broker-portal/me', authorizeRoles('broker'), ctrl.getBrokerPortalDashboard);
router.post('/kisan-agreements/:id/broker-commission/:stageId/credit', checkPermission(['plot_purchase', 'broker_ledger', 'brokers_master'], 2), ctrl.creditBrokerCommissionStage);

// ── Project Master Directory ──
router.get('/projects', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    req.query.unhiddenOnly = 'true';
    return next();
  }
  return checkPermission(['plot_purchase', 'plot_inventory', 'investment_booking', 'plot_booking'], 1)(req, res, next);
}, ctrl.getProjects);
router.get('/projects/:id', checkPermission(['plot_purchase', 'plot_inventory'], 1), ctrl.getProjectById);
router.post('/projects', checkPermission(['plot_purchase', 'plot_inventory'], 2), ctrl.createProject);
router.put('/projects/:id', checkPermission(['plot_purchase', 'plot_inventory'], 3), ctrl.updateProject);
router.delete('/projects/:id', checkPermission(['plot_purchase', 'plot_inventory'], 4), ctrl.deleteProject);

// ── Booking Restructuring, Customer Refund & Revisions ──
router.post('/bookings/:id/restructure', checkPermission('plot_booking', 3), ctrl.restructureBooking);
router.post('/bookings/:id/refund', checkPermission('plot_booking', 3), ctrl.processCustomerRefund);
router.post('/bookings/:id/refund-payments', checkPermission('plot_booking', 3), ctrl.addRefundPartPayment);
router.get('/bookings/:id/commissions', checkPermission('plot_booking', 1), ctrl.getBookingCommissions);
router.get('/bookings/:id/revisions', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    return next();
  }
  return checkPermission('plot_booking', 1)(req, res, next);
}, ctrl.getBookingRevisions);
router.put('/bookings/revisions/:revisionId/narration', checkPermission('plot_booking', 3), ctrl.updateBookingRevisionNarration);

// ── Plot Products & Fractional Units (Master & Sales) ──
router.get('/products/tenures', checkPermission(['plot_inventory', 'investment_booking'], 1), ctrl.getAvailableProductTenures);
router.get('/products', checkPermission(['plot_inventory', 'investment_booking'], 1), ctrl.getPlotProducts);
router.post('/products', checkPermission('plot_inventory', 2), ctrl.createPlotProduct);
router.get('/products/:id', checkPermission(['plot_inventory', 'investment_booking'], 1), ctrl.getPlotProductById);
router.put('/products/:id', checkPermission('plot_inventory', 3), ctrl.updatePlotProduct);
router.delete('/products/:id', checkPermission('plot_inventory', 4), ctrl.deletePlotProduct);

// ── Product Sales / Bookings & Installment Collections ──
router.get('/product-bookings', checkPermission('investment_booking', 1), ctrl.getProductBookings);
router.post('/product-bookings', checkPermission('investment_booking', 2), ctrl.createProductBooking);
router.get('/product-bookings/:id', checkPermission('investment_booking', 1), ctrl.getProductBookingById);
router.put('/product-bookings/:id', checkPermission('investment_booking', 3), ctrl.updateProductBooking);
router.post('/product-bookings/:id/generate-agreement', (req, res, next) => {
  if (['superadmin', 'grant', 'developer'].includes(req.user?.role)) return next();
  const perms = req.user?.permissions instanceof Map
    ? Object.fromEntries(req.user.permissions)
    : (req.user?.permissions || {});
  const invPerms = perms.investment_booking || [];
  if (Array.isArray(invPerms) && (invPerms.includes(1) || invPerms.includes(2) || invPerms.includes(3))) {
    return next();
  }
  return checkPermission('investment_booking', 3)(req, res, next);
}, ctrl.generateProductAgreementDate);
router.delete('/product-bookings/:id', checkPermission('investment_booking', 4), ctrl.deleteProductBooking);
router.post('/product-bookings/:id/collections', checkPermission(['investment_booking', 'plot_collection'], 2), ctrl.collectProductInstallment);
router.get('/product-bookings/:id/ledger', checkPermission('investment_booking', 1), ctrl.getProductCustomerLedger);
router.get('/product-bookings/:id/commissions', checkPermission('investment_booking', 1), ctrl.getBookingCommissions);
router.post('/product-bookings/:id/refund', checkPermission('investment_booking', 3), ctrl.cancelProductBookingAndRefund);
router.post('/product-bookings/:id/refund-payments', checkPermission('investment_booking', 3), ctrl.addProductRefundPartPayment);
router.get('/product-collections', checkPermission(['plot_collection', 'investment_booking'], 1), ctrl.getProductCollections);
router.delete('/product-collections/:bookingId/:receiptNumber', checkPermission(['plot_collection', 'investment_booking'], 4), ctrl.deleteProductCollection);
router.put('/product-collections/:bookingId/:receiptNumber/approve', checkPermission(['plot_collection', 'investment_booking'], 3), ctrl.approveProductCollection);
router.put('/product-collections/:bookingId/:receiptNumber/reject', checkPermission(['plot_collection', 'investment_booking'], 3), ctrl.rejectProductCollection);

// ── Plots Inventory (Wildcard /:id placed AFTER specific routes) ──
router.get('/', (req, res, next) => {
  if (req.user?.role === 'sponsor') {
    req.query.unhiddenOnly = 'true';
    return next();
  }
  return checkPermission(['plot_inventory', 'plot_booking'], 1)(req, res, next);
}, ctrl.getPlots);
router.post('/', checkPermission('plot_inventory', 2), ctrl.createPlot);
router.get('/:id', checkPermission(['plot_inventory', 'plot_booking'], 1), ctrl.getPlotById);
router.put('/:id', checkPermission('plot_inventory', 3), ctrl.updatePlot);

module.exports = router;
