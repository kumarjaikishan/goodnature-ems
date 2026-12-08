import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  ArrowLeft,
} from 'lucide-react';
import api from '../../../api/axios';
import PageLoader from '../../../components/common/PageLoader';
import { toast } from '../../../utils/toast';

// Subcomponents from ./components/
import { BookingProgressBar } from './components/BookingProgressBar';
import { StepCustomer } from './components/StepCustomer';
import { StepPlot } from './components/StepPlot';
import { StepTermsAndPayment } from './components/StepTermsAndPayment';
import { BookingSummarySidebar } from './components/BookingSummarySidebar';
import { BookingConfirmationModal } from './components/BookingConfirmationModal';

export default function PlotBooking() {
  const navigate = useNavigate();

  // Wizard state
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);

  // Master Data
  const [seriesList, setSeriesList] = useState([]);
  const [plots, setPlots] = useState([]);
  const [projects, setProjects] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [rateConfig, setRateConfig] = useState(null);
  const [availableLandSources, setAvailableLandSources] = useState([]);

  // Customer search & selection
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);

  // Plot selection & Premium Heads toggles (supports single or multiple plots)
  const [selectedPlots, setSelectedPlots] = useState([]);
  const [selectedPremiumHeads, setSelectedPremiumHeads] = useState([]); // [{ name, extraPercent, active: boolean }]

  const selectedPlot = useMemo(() => {
    if (selectedPlots.length === 0) return null;
    if (selectedPlots.length === 1) return selectedPlots[0];
    const totalSize = selectedPlots.reduce((sum, p) => sum + Number(p.plotSize || p.area || 0), 0);
    return {
      ...selectedPlots[0],
      plotNumber: selectedPlots.map((p) => p.plotNumber).filter(Boolean).join(', '),
      plotSize: totalSize,
      area: totalSize,
      plotType: selectedPlots.some((p) => p.plotType === 'CORNER') ? 'CORNER' : 'NORMAL',
      selectedCount: selectedPlots.length,
    };
  }, [selectedPlots]);

  // Land stock sourcing allocations: [{ sourceType, agreementId, agreementNumber, deedId, deedNumber, allocatedSqFt }]
  const [landSourcing, setLandSourcing] = useState([]);

  // Discount & Govt Rate settings
  const [discountType, setDiscountType] = useState('RUPEE'); // 'RUPEE', 'PERCENT', or 'SQFT_RATE'
  const [discountVal, setDiscountVal] = useState('');
  const [govtRate, setGovtRate] = useState('100'); // default 100 / sqft

  // Editable dynamic rates & Payment Plan Mode
  const [paymentPlanMode, setPaymentPlanMode] = useState('EMI'); // 'EMI' or 'ONE_TIME'
  const [customSqFtRate, setCustomSqFtRate] = useState(1000);
  const [dpType, setDpType] = useState('SQFT_RATE'); // 'SQFT_RATE', 'PERCENT', or 'FLAT'
  const [dpVal, setDpVal] = useState(500);
  const [emiFrequency, setEmiFrequency] = useState('MONTHLY'); // 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY'
  const [installmentCount, setInstallmentCount] = useState(1);

  // Form State
  const [form, setForm] = useState({
    customerId: '',
    plotId: '',
    plotIds: [],
    projectId: '',
    projectName: '',
    bookingDate: new Date().toISOString().split('T')[0],
    tenureMonths: 1,
    bookingType: 'BOOKING',
    downpaymentDays: 90,
    downpaymentMonths: 3,
    oneTimeDays: 90,
    oneTimeMonths: 3,
    paymentMode: 'cash',
    transactionReference: '',
    sponsorId: '',
    notes: '',
    planName: '',
    promoterCommissionPercent: undefined,
    developerCommissionPercent: undefined,
    bpCommissionPercent: undefined,
    branchCommissionPercent: undefined,
    rdMaturityPercent: 0,
    fdMaturityPercent: 0,
    annualInterestRate: 10.5,
  });

  // Fetch initial data
  useEffect(() => {
    fetchInitialData();
  }, []);

  const fetchInitialData = async () => {
    try {
      setLoading(true);
      const [seriesRes, plotsRes, ratesRes, landSourcesRes, projectsRes] = await Promise.all([
        api.get('/plots/series'),
        api.get('/plots?limit=5000&unhiddenOnly=true'),
        api.get('/plots/rate-config').catch(() => ({ data: { data: null } })),
        api.get('/plots/kisan-agreements/sources').catch(() => ({ data: { data: [] } })),
        api.get('/plots/projects?unhiddenOnly=true').catch(() => ({ data: { data: [] } })),
      ]);

      const seriesData = seriesRes.data?.data || seriesRes.data || [];
      const plotsData = plotsRes.data?.data || plotsRes.data || [];
      const configData = ratesRes.data?.data || ratesRes.data || null;
      const landSourcesData = landSourcesRes.data?.data || landSourcesRes.data || [];
      const projectsList = Array.isArray(projectsRes.data?.data)
        ? projectsRes.data.data
        : Array.isArray(projectsRes.data)
        ? projectsRes.data
        : [];
      const addBookingProjects = projectsList.filter((p) => Boolean(p.showInAddBooking));

      setSeriesList(seriesData);
      setPlots(plotsData);
      setRateConfig(configData);
      setAvailableLandSources(landSourcesData);
      setProjects(addBookingProjects);

      const defaultBaseRate = Number(configData?.baseSqFtRate) || 1000;
      setCustomSqFtRate(defaultBaseRate);
      setDpType('SQFT_RATE');
      setDpVal(500);
    } catch (err) {
      console.error('Error loading booking data:', err);
      toast.error('Failed to load plot inventory and rate configurations');
    } finally {
      setLoading(false);
    }
  };

  // Customer search & recent customers loading
  const [isSearchingCustomers, setIsSearchingCustomers] = useState(false);

  // Search or fetch available customers
  useEffect(() => {
    // If user has chosen a customer and query equals that customer's name/ID, no need to query
    if (
      selectedCustomer &&
      (searchQuery.trim().toLowerCase() === selectedCustomer.name?.trim().toLowerCase() ||
        searchQuery.trim() === (selectedCustomer.customerCode || selectedCustomer.customerId || ''))
    ) {
      return;
    }

    const timer = setTimeout(() => {
      setIsSearchingCustomers(true);
      const trimmed = searchQuery.trim();
      const params = { limit: 15 };
      if (trimmed.length > 0) {
        params.search = trimmed;
      }

      api.get('/plots/customers', { params })
        .then((res) => {
          const raw = res.data?.data ?? res.data?.customers ?? res.data ?? [];
          const list = Array.isArray(raw) ? raw : (raw?.customers || []);
          setSearchResults(list);
        })
        .catch(() => setSearchResults([]))
        .finally(() => setIsSearchingCustomers(false));
    }, searchQuery ? 250 : 0);

    return () => clearTimeout(timer);
  }, [searchQuery, selectedCustomer]);

  // Customer Selection Handler
  const selectCustomer = (cust) => {
    setSelectedCustomer(cust);
    setSearchQuery(cust.name);
    setSearchResults([]);
    const sId = cust.sponsorId?._id || cust.sponsorId || '';
    setForm((f) => ({ ...f, customerId: cust._id, sponsorId: sId }));
  };

  const buildCombinedPremiumHeads = (plotsArr) => {
    const headMap = new Map();
    for (const pl of plotsArr) {
      if (Array.isArray(pl.premiumHeads) && pl.premiumHeads.length > 0) {
        pl.premiumHeads.forEach((h) => {
          if (h?.name && !headMap.has(h.name)) {
            headMap.set(h.name, { name: h.name, extraPercent: Number(h.extraPercent) || 0, active: true });
          }
        });
      } else if (pl.plotType === 'CORNER' && !headMap.has('Corner Plot')) {
        headMap.set('Corner Plot', { name: 'Corner Plot', extraPercent: rateConfig?.cornerExtraPercent || 20, active: true });
      }
    }
    return Array.from(headMap.values());
  };

  // Multi-Plot Selection Toggle Handler
  const handlePlotSelect = (plotId) => {
    const p = plots.find((item) => item._id === plotId);
    if (!p) return;

    if (p.status === 'BOOKED' || p.status === 'REGISTERED' || p.status === 'SOLD') {
      toast.error(`Plot #${p.plotNumber} is already ${p.status.toLowerCase()}`);
      return;
    }

    const s = seriesList.find((s) => s._id === (p.seriesId?._id || p.seriesId));
    const finalProjectId = p.projectId?._id || p.projectId || s?.projectId?._id || s?.projectId || selectedProjectId || '';
    const finalProjectName = p.projectName || s?.projectName || projects.find((prj) => String(prj._id) === String(finalProjectId))?.name || '';
    const enrichedPlot = {
      ...p,
      projectId: finalProjectId,
      projectName: finalProjectName,
    };

    const alreadySelected = selectedPlots.some((item) => item._id === plotId);
    const nextPlots = alreadySelected
      ? selectedPlots.filter((item) => item._id !== plotId)
      : [...selectedPlots, enrichedPlot];

    setSelectedPlots(nextPlots);
    setForm((f) => ({
      ...f,
      plotId: nextPlots[0]?._id || '',
      plotIds: nextPlots.map((item) => item._id),
      projectId: nextPlots[0]?.projectId || finalProjectId,
      projectName: nextPlots[0]?.projectName || finalProjectName,
    }));
    setSelectedPremiumHeads(buildCombinedPremiumHeads(nextPlots));
  };

  const handleProjectFilterChange = (projId) => {
    setSelectedProjectId(projId);
    if (projId) {
      const remaining = selectedPlots.filter((pl) => {
        const plotProjId = pl.projectId?._id || pl.projectId;
        const s = seriesList.find((series) => series._id === (pl.seriesId?._id || pl.seriesId));
        const resolvedPlotProj = plotProjId || s?.projectId?._id || s?.projectId;
        return !resolvedPlotProj || String(resolvedPlotProj) === String(projId);
      });
      if (remaining.length !== selectedPlots.length) {
        setSelectedPlots(remaining);
        setSelectedPremiumHeads(buildCombinedPremiumHeads(remaining));
        setForm((f) => ({
          ...f,
          plotId: remaining[0]?._id || '',
          plotIds: remaining.map((item) => item._id),
          projectId: projId,
          projectName: projects.find((prj) => String(prj._id) === String(projId))?.name || '',
        }));
      }
    }
  };

  const togglePremiumHead = (index) => {
    setSelectedPremiumHeads((prev) =>
      prev.map((head, i) => (i === index ? { ...head, active: !head.active } : head))
    );
  };

  // Slabs fallback
  const slabs = useMemo(() => {
    if (rateConfig?.rateSlabs?.length > 0) {
      return rateConfig.rateSlabs;
    }
    return [
      { tenureMonths: 0, plotRate: 1000, downpaymentRate: 1000, emiRate: 0 },
      { tenureMonths: 6, plotRate: 1100, downpaymentRate: 500, emiRate: 600 },
      { tenureMonths: 12, plotRate: 1200, downpaymentRate: 500, emiRate: 700 },
      { tenureMonths: 18, plotRate: 1300, downpaymentRate: 500, emiRate: 800 },
      { tenureMonths: 24, plotRate: 1400, downpaymentRate: 500, emiRate: 900 },
      { tenureMonths: 30, plotRate: 1500, downpaymentRate: 500, emiRate: 1000 },
      { tenureMonths: 36, plotRate: 1600, downpaymentRate: 500, emiRate: 1100 },
      { tenureMonths: 48, plotRate: 1800, downpaymentRate: 500, emiRate: 1300 },
      { tenureMonths: 60, plotRate: 2000, downpaymentRate: 500, emiRate: 1500 },
    ];
  }, [rateConfig]);

  const currentSlab = useMemo(() => {
    return slabs.find((s) => Number(s.tenureMonths) === Number(form.tenureMonths)) || slabs[0];
  }, [slabs, form.tenureMonths]);

  // Derived financial & rate calculations
  const totalPremiumExtra = useMemo(() => {
    return selectedPremiumHeads
      .filter((h) => h.active)
      .reduce((sum, h) => sum + (Number(h.extraPercent) || 0), 0);
  }, [selectedPremiumHeads]);

  const isCorner = selectedPlot?.plotType === 'CORNER';
  const cornerExtra = totalPremiumExtra;
  const plotArea = selectedPlot ? (selectedPlot.plotSize || selectedPlot.area || 0) : 0;

  const baseRate = Number(customSqFtRate) || 1000;
  const effectiveSqFtRate = totalPremiumExtra > 0
    ? Math.round(baseRate * (1 + totalPremiumExtra / 100) * 100) / 100
    : baseRate;

  // Base calculated plot value before EMI tenure adjustment
  const baseCalculatedPlotValue = Math.round(plotArea * effectiveSqFtRate);

  // EMI Tenure Slabs Adjustment (Lookup from rateConfig.emiTenureAdjustments)
  const freqMultiplier = useMemo(() => {
    switch (emiFrequency) {
      case 'QUARTERLY': return 3;
      case 'HALF_YEARLY': return 6;
      case 'YEARLY': return 12;
      default: return 1;
    }
  }, [emiFrequency]);

  const totalTenureMonths = paymentPlanMode === 'ONE_TIME' ? 0 : (Number(installmentCount) || 1) * freqMultiplier;

  const emiTenureAdjustment = useMemo(() => {
    if (!rateConfig?.emiTenureAdjustments?.length) {
      return { percent: 0, action: 'NONE', amount: 0 };
    }
    const matched = rateConfig.emiTenureAdjustments.find((s) => Number(s.tenureMonths) === Number(totalTenureMonths));
    if (!matched || !Number(matched.percentage)) {
      return { percent: 0, action: 'NONE', amount: 0 };
    }
    const percent = Number(matched.percentage) || 0;
    const action = matched.action === 'DEDUCT' ? 'DEDUCT' : 'ADD';
    const amount = Math.round((baseCalculatedPlotValue * percent) / 100);
    return { percent, action, amount };
  }, [paymentPlanMode, totalTenureMonths, rateConfig?.emiTenureAdjustments, baseCalculatedPlotValue]);

  const calculatedPlotValue = useMemo(() => {
    if (emiTenureAdjustment.action === 'ADD') {
      return baseCalculatedPlotValue + emiTenureAdjustment.amount;
    }
    if (emiTenureAdjustment.action === 'DEDUCT') {
      return Math.max(0, baseCalculatedPlotValue - emiTenureAdjustment.amount);
    }
    return baseCalculatedPlotValue;
  }, [baseCalculatedPlotValue, emiTenureAdjustment]);

  // Discount calculation
  const calculatedDiscount = useMemo(() => {
    const num = parseFloat(discountVal) || 0;
    if (num <= 0 || !selectedPlot) return 0;
    if (discountType === 'PERCENT') {
      return Math.round((calculatedPlotValue * num) / 100);
    }
    if (discountType === 'SQFT_RATE') {
      return Math.round(plotArea * num);
    }
    return Math.round(num); // Flat rupee
  }, [discountVal, discountType, calculatedPlotValue, selectedPlot, plotArea]);

  const netContractValue = Math.max(0, calculatedPlotValue - calculatedDiscount);

  // Downpayment calculation (Flat vs ₹/Sq.Ft. vs %)
  const downpaymentAmt = useMemo(() => {
    const num = parseFloat(dpVal) || 0;
    if (num <= 0 || !selectedPlot) return 0;
    if (dpType === 'FLAT') {
      return Math.min(netContractValue, Math.round(num));
    }
    if (dpType === 'PERCENT') {
      return Math.min(netContractValue, Math.round((netContractValue * num) / 100));
    }
    // SQFT_RATE
    return Math.min(netContractValue, Math.round(plotArea * num));
  }, [dpVal, dpType, netContractValue, plotArea, selectedPlot]);

  const customDpRate = useMemo(() => {
    if (plotArea <= 0) return 0;
    return Math.round((downpaymentAmt / plotArea) * 100) / 100;
  }, [downpaymentAmt, plotArea]);

  const emiPrincipalAmt = Math.max(0, netContractValue - downpaymentAmt);
  const isOneTime = emiPrincipalAmt === 0;

  // totalTenureMonths and freqMultiplier defined above with tenure adjustment

  const emiPerInstallmentAmt = useMemo(() => {
    if (isOneTime || !installmentCount || Number(installmentCount) <= 0) return 0;
    return Math.round(emiPrincipalAmt / Number(installmentCount));
  }, [isOneTime, installmentCount, emiPrincipalAmt]);

  const emiRatePerSqFt = useMemo(() => {
    if (isOneTime || plotArea <= 0) return 0;
    return Math.round((emiPrincipalAmt / plotArea) * 100) / 100;
  }, [isOneTime, plotArea, emiPrincipalAmt]);

  const emiMonthlyAmt = emiPerInstallmentAmt;

  // Dynamic Due Date Helper
  const getDynamicDueHelper = (bookingDateStr, daysVal) => {
    const d = bookingDateStr ? new Date(bookingDateStr) : new Date();
    d.setDate(d.getDate() + Number(daysVal || 90));
    return `Payment due on or before ${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} (${daysVal || 90} days).`;
  };

  // Step Navigation
  const nextStep = () => {
    if (step === 1 && !selectedCustomer) {
      toast.error('Please search and select a customer first');
      return;
    }
    if (step === 2 && !selectedPlot) {
      toast.error('Please choose an available plot first');
      return;
    }
    setStep((prev) => prev + 1);
  };

  const prevStep = () => {
    setStep((prev) => prev - 1);
  };

  // Submit Handler: Opens the Review & Confirmation Modal
  const handleSubmit = (e) => {
    if (e) e.preventDefault();

    if (!selectedCustomer) {
      toast.error('Please select a customer');
      setStep(1);
      return;
    }
    if (!selectedPlot) {
      toast.error('Please select a plot');
      setStep(2);
      return;
    }

    if (customSqFtRate <= 0) {
      toast.error('Please enter a valid plot rate per sq.ft.');
      return;
    }

    if (downpaymentAmt <= 0) {
      toast.error('Please enter a valid downpayment amount');
      return;
    }

    if (!form.planName) {
      toast.error('Please select a Scheme Plan to determine tenure and hierarchy commissions');
      return;
    }

    if (!isOneTime && (!installmentCount || Number(installmentCount) <= 0)) {
      toast.error('Please enter a valid number of installments');
      return;
    }

    // Validate Land Sourcing Allocation
    if (landSourcing.length === 0 || landSourcing.some((s) => !s.agreementId)) {
      toast.error('Please choose Khata, Khesra, and Agreement for all land stock allocation rows.');
      return;
    }
    const totalAllocatedArea = landSourcing.reduce((sum, s) => sum + (Number(s.allocatedSqFt) || 0), 0);
    if (Math.abs(totalAllocatedArea - plotArea) > 0.5) {
      toast.error(
        `Land stock area allocation (${totalAllocatedArea} sqft) must match plot area (${plotArea} sqft) exactly.`
      );
      return;
    }

    // Open Pre-Booking Confirmation Modal
    setIsConfirmModalOpen(true);
  };

  // Final confirmation action inside modal
  const handleFinalBookingConfirm = async () => {
    try {
      setSubmitLoading(true);

      const payload = {
        customerId: selectedCustomer._id,
        plotId: selectedPlots[0]?._id || selectedPlot._id,
        plotIds: selectedPlots.length > 0 ? selectedPlots.map((p) => p._id) : [selectedPlot._id],
        projectId: form.projectId || selectedPlot.projectId?._id || selectedPlot.projectId || null,
        projectName: form.projectName || selectedPlot.projectName || '',
        bookingType: form.bookingType || 'BOOKING',
        bookingDate: form.bookingDate,
        scheme: isOneTime ? 'FULL_PAYMENT' : 'MONTHLY_INSTALLMENT',
        tenureMonths: totalTenureMonths,
        emiFrequency: emiFrequency,
        installmentCount: isOneTime ? 0 : Number(installmentCount || 1),
        discount: calculatedDiscount,
        discountType: discountType,
        discountValue: Number(discountVal) || 0,
        govtRate: Number(govtRate) || 100,

        // Dynamic Rates & Financials
        customSqFtRate: Number(customSqFtRate) || 1000,
        basePlotRate: Number(customSqFtRate) || 1000,
        customDownpaymentRate: Number(customDpRate) || 0,
        downpaymentRate: Number(customDpRate) || 0,
        downpaymentAmount: downpaymentAmt,
        emiRate: emiRatePerSqFt,
        emiMonthlyAmount: emiPerInstallmentAmt,

        bookingAmount: downpaymentAmt,
        totalPlotAmount: netContractValue,
        downpaymentDays: Number(form.downpaymentDays || 90),
        oneTimeDays: Number(form.downpaymentDays || form.oneTimeDays || 90),
        paymentMode: form.paymentMode || 'cash',
        transactionReference: form.transactionReference || '',
        sponsorId: form.sponsorId || selectedCustomer.sponsorId?._id || undefined,
        notes: form.notes || '',
        planName: form.planName || '',
        promoterCommissionPercent: form.promoterCommissionPercent !== undefined ? Number(form.promoterCommissionPercent) : undefined,
        developerCommissionPercent: form.developerCommissionPercent !== undefined ? Number(form.developerCommissionPercent) : undefined,
        bpCommissionPercent: form.bpCommissionPercent !== undefined ? Number(form.bpCommissionPercent) : undefined,
        branchCommissionPercent: form.branchCommissionPercent !== undefined ? Number(form.branchCommissionPercent) : undefined,
        downpaymentPromoterCommissionPercent: form.downpaymentPromoterCommissionPercent !== undefined ? Number(form.downpaymentPromoterCommissionPercent) : undefined,
        emiPromoterCommissionPercent: form.emiPromoterCommissionPercent !== undefined ? Number(form.emiPromoterCommissionPercent) : undefined,
        downpaymentBpCommissionPercent: form.downpaymentBpCommissionPercent !== undefined ? Number(form.downpaymentBpCommissionPercent) : undefined,
        emiBpCommissionPercent: form.emiBpCommissionPercent !== undefined ? Number(form.emiBpCommissionPercent) : undefined,
        downpaymentBranchCommissionPercent: form.downpaymentBranchCommissionPercent !== undefined ? Number(form.downpaymentBranchCommissionPercent) : undefined,
        emiBranchCommissionPercent: form.emiBranchCommissionPercent !== undefined ? Number(form.emiBranchCommissionPercent) : undefined,
        rdMaturityPercent: form.rdMaturityPercent !== undefined ? Number(form.rdMaturityPercent) : 0,
        fdMaturityPercent: form.fdMaturityPercent !== undefined ? Number(form.fdMaturityPercent) : 0,
        annualInterestRate: form.annualInterestRate !== undefined ? Number(form.annualInterestRate) : 0,
        emiTenureAdjustmentPercent: emiTenureAdjustment.percent,
        emiTenureAdjustmentAction: emiTenureAdjustment.action,
        emiTenureAdjustmentAmount: emiTenureAdjustment.amount,
        landSourcing: landSourcing,
        appliedPremiumHeads: selectedPremiumHeads
          .filter((h) => h.active)
          .map((h) => ({ name: h.name, extraPercent: h.extraPercent })),
      };

      const res = await api.post('/plots/bookings', payload);
      toast.success('Plot booking submitted successfully in PENDING status!');

      setIsConfirmModalOpen(false);

      const bookingId = res.data?.data?.booking?._id || res.data?.data?._id || res.data?.booking?._id || '';
      if (bookingId) {
        navigate(`/dashboard/plots/booking/${bookingId}`);
      } else {
        navigate('/dashboard/plots/booking');
      }
    } catch (err) {
      console.error('Plot booking submission error:', err);
      toast.error(err.response?.data?.message || 'Failed to submit plot booking');
    } finally {
      setSubmitLoading(false);
    }
  };

  if (loading) {
    return <PageLoader />;
  }

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/dashboard/plots/booking')}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer"
              title="Back to Bookings"
            >
              <ArrowLeft size={18} />
            </button>
            <h1 className="text-xl font-black text-slate-900 flex items-center gap-2 tracking-tight">
              <Building2 className="text-teal-700" size={24} />
              Plot Booking
            </h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Book a plot with dynamic rates, discount, downpayment and land stock sourcing.
          </p>
        </div>
      </div>

      {/* Step Indicator Top Bar */}
      <BookingProgressBar step={step} setStep={setStep} />

      {/* Main Grid: Left 2 Cols Form, Right 1 Col Live Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        {/* Left 2 Cols: Step Forms */}
        <div className="lg:col-span-2">
          {/* Step 1: Customer Selection */}
          {step === 1 && (
            <StepCustomer
              nextStep={nextStep}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              searchResults={searchResults}
              setSearchResults={setSearchResults}
              selectedCustomer={selectedCustomer}
              setSelectedCustomer={setSelectedCustomer}
              selectCustomer={selectCustomer}
              form={form}
              setForm={setForm}
              isSearchingCustomers={isSearchingCustomers}
            />
          )}

          {/* Step 2: Plot Selection & Inventory Visualizer */}
          {step === 2 && (
            <StepPlot
              nextStep={nextStep}
              prevStep={prevStep}
              selectedPlot={selectedPlot}
              selectedPlots={selectedPlots}
              plots={plots}
              seriesList={seriesList}
              projects={projects}
              selectedProjectId={selectedProjectId}
              setSelectedProjectId={handleProjectFilterChange}
              handlePlotSelect={handlePlotSelect}
              form={form}
              rateConfig={rateConfig}
            />
          )}

          {/* Step 3: Terms, Rates, Downpayment & Land Sourcing */}
          {step === 3 && (
            <StepTermsAndPayment
              handleSubmit={handleSubmit}
              prevStep={prevStep}
              submitLoading={submitLoading}
              form={form}
              setForm={setForm}
              discountType={discountType}
              setDiscountType={setDiscountType}
              discountVal={discountVal}
              setDiscountVal={setDiscountVal}
              calculatedDiscount={calculatedDiscount}
              govtRate={govtRate}
              setGovtRate={setGovtRate}
              isOneTime={isOneTime}
              paymentPlanMode={paymentPlanMode}
              setPaymentPlanMode={setPaymentPlanMode}
              netContractValue={netContractValue}
              downpaymentAmt={downpaymentAmt}
              dpType={dpType}
              setDpType={setDpType}
              dpVal={dpVal}
              setDpVal={setDpVal}
              customDpRate={customDpRate}
              remainingBalance={emiPrincipalAmt}
              emiFrequency={emiFrequency}
        emiTenureAdjustment={emiTenureAdjustment}
              setEmiFrequency={setEmiFrequency}
              installmentCount={installmentCount}
              setInstallmentCount={setInstallmentCount}
              totalTenureMonths={totalTenureMonths}
              emiPerInstallmentAmt={emiPerInstallmentAmt}
              getDynamicDueHelper={getDynamicDueHelper}
              plotArea={plotArea}
              availableLandSources={availableLandSources}
              landSourcing={landSourcing}
              setLandSourcing={setLandSourcing}
              customSqFtRate={customSqFtRate}
              setCustomSqFtRate={setCustomSqFtRate}
              effectiveSqFtRate={effectiveSqFtRate}
              calculatedPlotValue={calculatedPlotValue}
              selectedPlot={selectedPlot}
              projects={projects}
              selectedPremiumHeads={selectedPremiumHeads}
        
              togglePremiumHead={togglePremiumHead}
              totalPremiumExtra={totalPremiumExtra}
              schemeSlabs={rateConfig?.schemeSlabs || []}
              emiTenureAdjustment={emiTenureAdjustment}
            />
          )}

        </div>

        {/* Right 1 Col: Booking Summary Sidebar */}
        <BookingSummarySidebar
          step={step}
          selectedCustomer={selectedCustomer}
          selectedPlot={selectedPlot}
          baseRate={baseRate}
          isCorner={isCorner}
          cornerExtra={cornerExtra}
          effectiveRate={effectiveSqFtRate}
          calculatedPlotValue={calculatedPlotValue}
          isOneTime={isOneTime}
          form={form}
          calculatedDiscount={calculatedDiscount}
          netContractValue={netContractValue}
          downpaymentAmt={downpaymentAmt}
          emiPrincipalAmt={emiPrincipalAmt}
          emiMonthlyAmt={emiPerInstallmentAmt}
          emiRatePerSqFt={emiRatePerSqFt}
          customDpRate={customDpRate}
          emiFrequency={emiFrequency}
          installmentCount={installmentCount}
          totalTenureMonths={totalTenureMonths}
          selectedPremiumHeads={selectedPremiumHeads}
          emiTenureAdjustment={emiTenureAdjustment}
        />

      </div>

      {/* Pre-Booking Review & Confirmation Modal */}
      <BookingConfirmationModal
        isOpen={isConfirmModalOpen}
        onClose={() => setIsConfirmModalOpen(false)}
        onConfirm={handleFinalBookingConfirm}
        submitLoading={submitLoading}
        selectedCustomer={selectedCustomer}
        selectedPlot={selectedPlot}
        seriesList={seriesList}
        customSqFtRate={customSqFtRate}
        effectiveSqFtRate={effectiveSqFtRate}
        baseCalculatedPlotValue={baseCalculatedPlotValue}
        calculatedPlotValue={calculatedPlotValue}
        calculatedDiscount={calculatedDiscount}
        discountType={discountType}
        discountVal={discountVal}
        netContractValue={netContractValue}
        paymentPlanMode={paymentPlanMode}
        downpaymentAmt={downpaymentAmt}
        customDpRate={customDpRate}
        remainingBalance={emiPrincipalAmt}
        emiFrequency={emiFrequency}
        installmentCount={installmentCount}
        totalTenureMonths={totalTenureMonths}
        emiPerInstallmentAmt={emiPerInstallmentAmt}
        form={form}
        landSourcing={landSourcing}
        selectedPremiumHeads={selectedPremiumHeads}
        plotArea={plotArea}
        emiTenureAdjustment={emiTenureAdjustment}
      />
    </div>
  );
}
