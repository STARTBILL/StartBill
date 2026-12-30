import React, { useState, useRef, useEffect } from 'react';
import {
  Home,
  FileText,
  CreditCard,
  BarChart3,
  MoreHorizontal,
  Search,
  Calendar,
  Filter,
  ChevronLeft,
  ChevronRight,
  Download,
  Mail,
  MessageSquare,
  Send,
  Trash2,
  Copy,
  Plus,
  Info,
  Check,
  AlertCircle,
  FileSpreadsheet,
  Upload,
  UserPlus,
  ArrowRight,
  PlusCircle,
  TrendingUp,
  SlidersHorizontal,
  ChevronDown,
  Pencil,
  Percent,
  RefreshCw,
  PiggyBank,
  Receipt,
  Settings,
  Zap,
  Menu,
  X,
  Bell,
  LogIn,
  ShieldCheck,
  ShieldAlert,
  Globe,
  Building2,
  Sparkles,
  Lock,
  LogOut,
  AlertTriangle,
  Compass,
  Clock,
  Activity,
  Package,
  Bike,
  Scale,
  Smartphone,
  Calculator,
  Camera,
  Loader2,
  LifeBuoy
} from 'lucide-react';
import { Invoice, Expense, Client, ScreenId, InvoiceStatus, ProductItem, CompanyProfile } from '../types';
import { DEFAULT_COMPANIES } from '../data/defaultCompanies';
import DetailedAnalysisPage from './DetailedAnalysisPage';
import FinancialAlertsPage from './FinancialAlertsPage';
import FinancialTrendsPage from './FinancialTrendsPage';
import FinancialForecastsPage from './FinancialForecastsPage';
import FinancialHistoryPage from './FinancialHistoryPage';
import AiAdvisorPage from './AiAdvisorPage';
import Dashboard from './Dashboard';
import ClientsPage from './ClientsPage';
import InvoicesPage from './InvoicesPage';
import ExpensesPage from './ExpensesPage';
import ProductsPage from './ProductsPage';
import ReportsPage from './ReportsPage';
import NotificationsPage from './NotificationsPage';
import LoginPage from './LoginPage';
import ChooseRegionPage from './ChooseRegionPage';
import CompanySetupPage from './CompanySetupPage';
import WelcomeDashboardPage from './WelcomeDashboardPage';
import LandingPage from './LandingPage';
import PricingPage from './PricingPage';
import SubscriptionResultPage from './SubscriptionResultPage';
import AdminDashboard from './AdminDashboard';
import SettingsPage from './SettingsPage';
import LegalPage from './LegalPage';
import ContactPage from './ContactPage';
import SessionLockModal from './SessionLockModal';
import { canCreateInvoice, checkFeatureAccess, normalizeUserPlan, getFreeTrialInfo, UserPlan } from '../lib/planAccess';
import { ConfirmModal } from './ui/ConfirmModal';
import { REGIONS } from '../data/regions';
import { downloadInvoicePdf, generateInvoicePdfFile, triggerBlobDownload, stripEmojis } from '../lib/pdfGenerator';
import ProtectedFeature from './ProtectedFeature';
import { useRegionalContext } from '../context/RegionalContext';
import { useAuth } from '../context/AuthContext';
import { isSuperAdminEmail, SUPER_ADMIN_EMAIL } from '../lib/authSecurity';
import { prepareReceiptFile } from '../lib/imageCompression';
import {
  extractReceiptData,
  mapOcrCategoryToStartBill,
  mapOcrPaymentMethodToStartBill,
  splitPrintedTaxForProvince,
  ReceiptOcrResult,
} from '../lib/receiptOcr';
import { openSafeExternalWindow, isSafeImageSrc } from '../lib/inputSecurity';
import { sanitizeFilename, escapeCsvCell } from '../lib/fileSecurity';
import { getStripeConfig, startStripeCheckout, verifyStripeCheckoutSession } from '../lib/stripeService';
import { getRegionalTaxConfig, calculateRegionalTaxes, TaxRegion } from '../lib/regionalTaxes';
import { StartBillLogo, StartBillIcon } from './common/StartBillLogo';
import { getUserCompaniesFromFirestore, saveUserCompaniesToFirestore } from '../lib/firebase';
import { generateSmartAlerts, isAlertDismissed } from '../lib/alerts';
import { FEATURE_FLAGS, isRegionEnabled, resolveActiveRegion } from '../config/featureFlags';

export const PROVINCES_TAXES = [
  { name: 'Québec', gst: 0.05, pst: 0.09975, pstLabel: 'QST (9.975%)', gstLabel: 'GST (5%)' },
  { name: 'Ontario', gst: 0, pst: 0.13, pstLabel: 'HST (13%)', gstLabel: '' },
  { name: 'Alberta', gst: 0.05, pst: 0, pstLabel: '', gstLabel: 'GST (5%)' },
  { name: 'Colombie-Britannique', gst: 0.05, pst: 0.07, pstLabel: 'PST (7%)', gstLabel: 'GST (5%)' },
  { name: 'Manitoba', gst: 0.05, pst: 0.07, pstLabel: 'RST (7%)', gstLabel: 'GST (5%)' },
  { name: 'Saskatchewan', gst: 0.05, pst: 0.06, pstLabel: 'PST (6%)', gstLabel: 'GST (5%)' },
  { name: 'Nouvelle-Écosse', gst: 0, pst: 0.14, pstLabel: 'HST (14%)', gstLabel: '' },
  { name: 'Nouveau-Brunswick', gst: 0, pst: 0.15, pstLabel: 'HST (15%)', gstLabel: '' },
  { name: 'Terre-Neuve-et-Labrador', gst: 0, pst: 0.15, pstLabel: 'HST (15%)', gstLabel: '' },
  { name: 'Île-du-Prince-Édouard', gst: 0, pst: 0.15, pstLabel: 'HST (15%)', gstLabel: '' },
  { name: 'Territoires', gst: 0.05, pst: 0, pstLabel: '', gstLabel: 'GST (5%)' },
];

export interface TaxResult {
  gst: number;
  pst: number;
  qst: number;
  hst: number;
  totalTax: number;
  total: number;
}

export function calculateTaxes(provinceOrRate: string | number, subtotal: number, regionOverride?: TaxRegion): TaxResult {
  const safeSubtotal = Math.max(0, subtotal || 0);
  const activeRegion: TaxRegion = resolveActiveRegion(
    regionOverride || (typeof localStorage !== 'undefined' ? (localStorage.getItem('startbill_region') as TaxRegion) : 'canada') || 'canada'
  );

  if (activeRegion === 'afrique' || activeRegion === 'haiti') {
    const regional = calculateRegionalTaxes(safeSubtotal, activeRegion, provinceOrRate);
    return {
      gst: regional.tax1Amount,
      pst: regional.tax2Amount || 0,
      qst: 0,
      hst: 0,
      totalTax: regional.totalTax,
      total: regional.total
    };
  }

  const rates: Record<string, { gst: number; pst: number; qst: number; hst: number }> = {
    'Québec': { gst: 0.05, pst: 0, qst: 0.09975, hst: 0 },
    'Ontario': { gst: 0, pst: 0, qst: 0, hst: 0.13 },
    'Alberta': { gst: 0.05, pst: 0, qst: 0, hst: 0 },
    'Colombie-Britannique': { gst: 0.05, pst: 0.07, qst: 0, hst: 0 },
    'Manitoba': { gst: 0.05, pst: 0.07, qst: 0, hst: 0 }, // RST 7% maps to pst
    'Saskatchewan': { gst: 0.05, pst: 0.06, qst: 0, hst: 0 }, // PST 6% maps to pst
    'Nouvelle-Écosse': { gst: 0, pst: 0, qst: 0, hst: 0.14 },
    'Nouveau-Brunswick': { gst: 0, pst: 0, qst: 0, hst: 0.15 },
    'Terre-Neuve-et-Labrador': { gst: 0, pst: 0, qst: 0, hst: 0.15 },
    'Île-du-Prince-Édouard': { gst: 0, pst: 0, qst: 0, hst: 0.15 },
    'Territoires': { gst: 0.05, pst: 0, qst: 0, hst: 0 },
  };

  const prov = typeof provinceOrRate === 'string' ? provinceOrRate : 'Québec';
  const tax = rates[prov] || { gst: 0.05, pst: 0, qst: 0, hst: 0 };
  const gst = parseFloat((safeSubtotal * tax.gst).toFixed(2));
  const pst = parseFloat((safeSubtotal * tax.pst).toFixed(2));
  const qst = parseFloat((safeSubtotal * tax.qst).toFixed(2));
  const hst = parseFloat((safeSubtotal * tax.hst).toFixed(2));
  const totalTax = parseFloat((gst + pst + qst + hst).toFixed(2));
  return {
    gst,
    pst,
    qst,
    hst,
    totalTax,
    total: parseFloat((safeSubtotal + totalTax).toFixed(2)),
  };
}

interface DeviceSimulatorProps {
  invoices: Invoice[];
  expenses: Expense[];
  clients: Client[];
  currentScreen: ScreenId;
  setScreen: (screen: ScreenId) => void;
  selectedInvoiceId: string | null;
  setSelectedInvoiceId: (id: string | null) => void;
  selectedExpenseId: string | null;
  setSelectedExpenseId: (id: string | null) => void;
  onAddInvoice: (invoice: Invoice) => void | Promise<void>;
  onAddExpense: (expense: Expense) => void | Promise<void>;
  onAddClient: (client: Client) => void | Promise<void>;
  onUpdateClient?: (client: Client) => void | Promise<void>;
  onDeleteClient?: (id: string) => void | Promise<void>;
  onUpdateInvoiceStatus: (id: string, status: InvoiceStatus) => void | Promise<void>;
  onDeleteInvoice: (id: string) => void | Promise<void>;
  onDeleteExpense: (id: string) => void | Promise<void>;
  onUpdateInvoice: (invoice: Invoice) => void | Promise<void>;
  onUpdateExpense: (expense: Expense) => void | Promise<void>;
  isDbConnected?: boolean;
  isLoading?: boolean;
  dbError?: string | null;
  onRetrySync?: () => void | Promise<void>;
  onResetData?: () => void | Promise<void>;
}

export default function DeviceSimulator({
  invoices,
  expenses,
  clients,
  currentScreen,
  setScreen,
  selectedInvoiceId,
  setSelectedInvoiceId,
  selectedExpenseId,
  setSelectedExpenseId,
  onAddInvoice,
  onAddExpense,
  onAddClient,
  onUpdateClient = () => {},
  onDeleteClient = () => {},
  onUpdateInvoiceStatus,
  onDeleteInvoice,
  onDeleteExpense,
  onUpdateInvoice,
  onUpdateExpense,
  isDbConnected = true,
  isLoading = false,
  dbError: propDbError = null,
  onRetrySync,
  onResetData
}: DeviceSimulatorProps) {

  // Regional Context Integration (Web-first vs Mobile-first)
  const { 
    region: currentRegion, 
    setRegion: setCurrentRegion, 
    regionalSettings, 
    isWebFirst, 
    isMobileFirst,
    hasChannel,
    paymentProviders 
  } = useRegionalContext();

  // Search and Filter local states
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceTab, setInvoiceTab] = useState<'Toutes' | 'Envoyées' | 'Payées' | 'En retard' | 'Brouillons'>('Toutes');
  const [expenseSearch, setExpenseSearch] = useState('');
  const [expenseTab, setExpenseTab] = useState<'Toutes' | 'Ce mois'>('Toutes');
  const [clientSearch, setClientSearch] = useState('');
  const [reportTab, setReportTab] = useState<'Aperçu' | 'Comparaison' | 'Catégories' | 'Analyse détaillée'>('Aperçu');
  const [localPlan, setLocalPlan] = useState<'free' | 'start' | 'pro'>(() => {
    try {
      const savedPlan = localStorage.getItem('startbill_user_plan');
      if (savedPlan === 'pro' || savedPlan === 'enterprise') return 'pro';
      if (savedPlan === 'start') return 'start';
      const savedPro = localStorage.getItem('startbill_is_pro');
      if (savedPro === 'true') return 'pro';
    } catch {}
    return 'free';
  });
  const [isPro, setIsPro] = useState(() => {
    try {
      const savedPlan = localStorage.getItem('startbill_user_plan');
      if (savedPlan) return savedPlan === 'pro' || savedPlan === 'enterprise';
      const savedPro = localStorage.getItem('startbill_is_pro');
      if (savedPro !== null) return savedPro === 'true';
    } catch {}
    return false;
  });
  const [showProUpgradeModal, setShowProUpgradeModal] = useState(false);
  const [upgradeModalTargetPlan, setUpgradeModalTargetPlan] = useState<'start' | 'pro' | null>(null);
  const openUpgradeModal = React.useCallback((target?: 'start' | 'pro') => {
    setUpgradeModalTargetPlan(target || null);
    setShowProUpgradeModal(true);
  }, []);
  const closeUpgradeModal = React.useCallback(() => {
    setShowProUpgradeModal(false);
    setUpgradeModalTargetPlan(null);
  }, []);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Synchronize plan changes dispatched across the application
  useEffect(() => {
    const handlePlanEvent = (e: any) => {
      const plan = e.detail?.plan;
      if (plan === 'pro' || plan === 'enterprise') {
        setLocalPlan('pro');
        setIsPro(true);
      } else if (plan === 'start') {
        setLocalPlan('start');
        setIsPro(false);
      } else if (plan === 'free') {
        setLocalPlan('free');
        setIsPro(false);
      }
    };
    window.addEventListener('startbill-plan-changed', handlePlanEvent);
    return () => window.removeEventListener('startbill-plan-changed', handlePlanEvent);
  }, []);

  // Toast notifications state
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const triggerToast = React.useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  }, []);

  // Dynamic Payment States
  const [paymentOption, setPaymentOption] = useState<'total' | 'partial'>('total');
  const [customAmountPaid, setCustomAmountPaid] = useState<string>('');
  const [lastInvoiceId, setLastInvoiceId] = useState<string>('');

  const { user: authUser, firebaseUser, signOutUser, isSuperAdmin, userPlan, userRole, canAccess, loginWithEmail, updateUserPlan } = useAuth();

  const normalizedAuthPlan = userPlan ? normalizeUserPlan(userPlan) : null;

  useEffect(() => {
    if (normalizedAuthPlan === 'pro' || normalizedAuthPlan === 'enterprise') {
      setLocalPlan('pro');
      setIsPro(true);
    } else if (normalizedAuthPlan === 'start') {
      setLocalPlan('start');
      setIsPro(false);
    } else if (authUser) {
      setLocalPlan('free');
      setIsPro(false);
    }
  }, [normalizedAuthPlan, authUser]);

  const resolvedPlan: UserPlan = authUser
    ? normalizeUserPlan(userPlan)
    : normalizeUserPlan(localPlan);

  const effectivePlan: 'free' | 'start' | 'pro' =
    resolvedPlan === 'pro' || resolvedPlan === 'enterprise'
      ? 'pro'
      : resolvedPlan === 'start'
        ? 'start'
        : 'free';

  const processedStripeSessionRef = useRef<string | null>(null);

  // Single source of truth derived from App.tsx and AuthContext
  const currentUser = firebaseUser && !firebaseUser.isAnonymous ? firebaseUser : (authUser && !authUser.isAnonymous ? authUser : null);
  const dbLoading = isLoading;
  const dbError = propDbError ?? null;
  const fetchFirestoreData = React.useCallback((_uid?: string) => {
    if (onRetrySync) {
      return onRetrySync();
    }
  }, [onRetrySync]);

  // Module 4: Produits et services
  const [products, setProducts] = useState<ProductItem[]>(() => {
    try {
      const saved = localStorage.getItem('startbill_products');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('startbill_products', JSON.stringify(products));
    } catch {}
  }, [products]);

  const handleAddProduct = (newProd: ProductItem) => {
    let compId = activeCompany?.id;
    let compName = activeCompany?.companyName;
    if (!compId) {
      try {
        const saved = localStorage.getItem('startbill_active_company');
        if (saved) {
          const parsed = JSON.parse(saved);
          compId = parsed?.id;
          compName = parsed?.companyName;
        }
      } catch {}
    }
    const scopedProd: ProductItem = {
      ...newProd,
      companyId: newProd.companyId || compId,
      companyName: newProd.companyName || compName
    };
    setProducts(prev => [scopedProd, ...prev]);
  };

  const handleUpdateProduct = (updatedProd: ProductItem) => {
    setProducts(prev => prev.map(p => p.id === updatedProd.id ? updatedProd : p));
  };

  const handleDeleteProduct = (id: string) => {
    setProducts(prev => prev.filter(p => p.id !== id));
  };

  // Determine active email and Super Admin status (contact.startbill@gmail.com)
  const currentActiveEmail = (
    authUser?.email || 
    currentUser?.email || 
    firebaseUser?.email || 
    ''
  ).trim().toLowerCase();
  const isSuperAdminUser = Boolean(
    isSuperAdmin || 
    userRole === 'admin' || 
    authUser?.role === 'admin' || 
    isSuperAdminEmail(currentActiveEmail)
  );

  // Determine if there is an authenticated user session
  const isAuthenticated = Boolean(
    (firebaseUser && !firebaseUser.isAnonymous) || 
    (authUser && !authUser.isAnonymous)
  );

  // 1-minute inactivity timeout configuration (60,000 ms)
  const INACTIVITY_TIMEOUT_MS = 60 * 1000;

  const [isSessionLocked, setIsSessionLocked] = useState<boolean>(() => {
    try {
      return localStorage.getItem('startbill_session_locked') === 'true';
    } catch {
      return false;
    }
  });

  const lastActivityRef = useRef<number>(Date.now());

  const [legalDocId, setLegalDocId] = useState<string>('politique-confidentialite');
  const openLegalDoc = React.useCallback((docId: string) => {
    setLegalDocId(docId);
    setScreen('legal');
  }, [setScreen]);

  const handleLockSession = React.useCallback(() => {
    setIsSessionLocked(true);
    try {
      localStorage.setItem('startbill_session_locked', 'true');
    } catch {}
  }, []);

  const handleUnlockSession = React.useCallback(() => {
    setIsSessionLocked(false);
    try {
      localStorage.removeItem('startbill_session_locked');
      localStorage.setItem('startbill_last_active', String(Date.now()));
    } catch {}
    lastActivityRef.current = Date.now();
    triggerToast('Session déverrouillée avec succès');
  }, [triggerToast]);

  // Inactivity tracking effect (1 minute limit)
  useEffect(() => {
    const isExemptScreen = currentScreen === 'landing' || currentScreen === 'login' || currentScreen === 'contact';

    if (!isAuthenticated || isExemptScreen || isSessionLocked) {
      return;
    }

    const recordActivity = () => {
      lastActivityRef.current = Date.now();
      try {
        localStorage.setItem('startbill_last_active', String(Date.now()));
      } catch {}
    };

    // User activity listeners
    const activityEvents = ['mousedown', 'mousemove', 'keydown', 'touchstart', 'scroll', 'click'];
    activityEvents.forEach(evt => {
      window.addEventListener(evt, recordActivity, { passive: true });
    });

    // Interval check every second
    const intervalTimer = setInterval(() => {
      let lastActive = lastActivityRef.current;
      try {
        const stored = localStorage.getItem('startbill_last_active');
        if (stored) {
          const parsed = parseInt(stored, 10);
          if (!isNaN(parsed) && parsed > lastActive) {
            lastActive = parsed;
            lastActivityRef.current = parsed;
          }
        }
      } catch {}

      if (Date.now() - lastActive >= INACTIVITY_TIMEOUT_MS) {
        console.log('[Security] Inactivity limit reached (1 min). Locking session.');
        handleLockSession();
      }
    }, 1000);

    const handleCustomLockEvent = () => handleLockSession();
    window.addEventListener('startbill-lock-session', handleCustomLockEvent);

    return () => {
      activityEvents.forEach(evt => {
        window.removeEventListener(evt, recordActivity);
      });
      clearInterval(intervalTimer);
      window.removeEventListener('startbill-lock-session', handleCustomLockEvent);
    };
  }, [isAuthenticated, currentScreen, isSessionLocked, handleLockSession]);

  React.useEffect(() => {
    if (!isAuthenticated) {
      setIsSessionLocked(false);
      try {
        localStorage.removeItem('startbill_session_locked');
      } catch {}
    }
  }, [isAuthenticated]);

  const [, setNotifEventCount] = React.useState(0);
  React.useEffect(() => {
    const handleNotifUpdate = () => setNotifEventCount(v => v + 1);
    window.addEventListener('startbill-notifications-updated', handleNotifUpdate);
    return () => window.removeEventListener('startbill-notifications-updated', handleNotifUpdate);
  }, []);


  // Forms states for Expenses
  const [newExpenseTitle, setNewExpenseTitle] = useState('Logiciels & Abonnements');
  const [newExpenseCategory, setNewExpenseCategory] = useState('Logiciels');
  const [newExpenseProvider, setNewExpenseProvider] = useState('');
  const [newExpenseDate, setNewExpenseDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [newExpenseProvince, setNewExpenseProvince] = useState('Québec');
  const [newExpenseAmountHt, setNewExpenseAmountHt] = useState('100.00');
  const [newExpenseTps, setNewExpenseTps] = useState('5.00');
  const [newExpenseTvq, setNewExpenseTvq] = useState('9.98');
  const [newExpenseDeductible, setNewExpenseDeductible] = useState(true);
  const [newExpensePayment, setNewExpensePayment] = useState('Carte bancaire');
  const [newExpenseNotes, setNewExpenseNotes] = useState('');
  const [receiptImg, setReceiptImg] = useState<string | null>(null);
  const [isScanningReceipt, setIsScanningReceipt] = useState(false);
  const [receiptOcrResult, setReceiptOcrResult] = useState<ReceiptOcrResult | null>(null);
  const [receiptOcrError, setReceiptOcrError] = useState<string | null>(null);

  // Auto-calculate Canadian taxes based on Province and HT amount
  const recalculateExpenseTaxes = (amountHtStr: string, province: string) => {
    const raw = parseFloat(amountHtStr);
    const num = isNaN(raw) ? 0 : Math.max(0, raw);
    if (num <= 0) {
      setNewExpenseTps('0.00');
      setNewExpenseTvq('0.00');
      return;
    }
    const tax = calculateTaxes(province, num);
    const tpsHst = Math.max(0, tax.gst + tax.hst).toFixed(2);
    const tvqPst = Math.max(0, tax.qst + tax.pst).toFixed(2);
    setNewExpenseTps(tpsHst);
    setNewExpenseTvq(tvqPst);
  };

  // Edit Expense state
  const [isEditingExpense, setIsEditingExpense] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);

  // New & Edit Invoice form state
  const [showNewInvoiceModal, setShowNewInvoiceModal] = useState(false);
  const [formStep, setFormStep] = useState<number>(1);
  const [invClientName, setInvClientName] = useState('Client A');
  const [invDate, setInvDate] = useState('2026-05-12');
  const [invSubtotal, setInvSubtotal] = useState('1000.00');
  const [invStatus, setInvStatus] = useState<InvoiceStatus>('Envoyée');
  const [isEditingInvoice, setIsEditingInvoice] = useState(false);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);

  // Dynamic Canada Tax states
  const [invProvince, setInvProvince] = useState<string>('Québec');
  const [invDueDate, setInvDueDate] = useState<string>('2026-06-12');
  const [invCurrency, setInvCurrency] = useState<string>('CAD');
  const [invDescription, setInvDescription] = useState<string>('');
  const [invItems, setInvItems] = useState<Array<{ description: string; quantity: number; unitPrice: number; total: number }>>([
    { description: '', quantity: 1, unitPrice: 0, total: 0 }
  ]);

  // Global filters
  const [selectedPeriod, setSelectedPeriod] = useState<string>('Mai 2026');
  const [selectedAccount, setSelectedAccount] = useState<string>('Tous les comptes');
  const [selectedTaxPeriod, setSelectedTaxPeriod] = useState<string>('Année 2026');

  // New Client form state
  const [showNewClientModal, setShowNewClientModal] = useState(false);
  const [clientNameInput, setClientNameInput] = useState('');

  // AI Advisor dismiss state
  const [showAiAdvisor, setShowAiAdvisor] = useState(true);
  const [showPlusMenu, setShowPlusMenu] = useState(false);

  // Multi-Company State & Profiles for strict multi-company data segregation
  const [companies, setCompanies] = useState<CompanyProfile[]>(() => {
    try {
      const saved = localStorage.getItem(`startbill_companies_${currentRegion}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      const savedActive = localStorage.getItem('startbill_active_company');
      if (savedActive) {
        const parsedActive = JSON.parse(savedActive);
        if (parsedActive && parsedActive.id) return [parsedActive];
      }
    } catch {}
    return DEFAULT_COMPANIES;
  });

  const [activeCompany, setActiveCompany] = useState<CompanyProfile>(() => {
    try {
      const savedActive = localStorage.getItem('startbill_active_company');
      if (savedActive) {
        const parsed = JSON.parse(savedActive);
        if (parsed && parsed.id) return parsed;
      }
      const saved = localStorage.getItem(`startbill_companies_${currentRegion}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed[0];
      }
    } catch {}
    return DEFAULT_COMPANIES[0];
  });

  // Load user's saved companies from Firestore on sign-in
  useEffect(() => {
    const uid = firebaseUser && !firebaseUser.isAnonymous ? firebaseUser.uid : null;
    if (!uid) return;
    let cancelled = false;
    getUserCompaniesFromFirestore(uid).then((remote) => {
      if (cancelled || !remote || remote.companies.length === 0) return;
      setCompanies(remote.companies);
      try {
        localStorage.setItem(`startbill_companies_${currentRegion}`, JSON.stringify(remote.companies));
      } catch {}
      const preferred = remote.companies.find(c => c.id === remote.activeCompanyId) || remote.companies[0];
      if (preferred) {
        setActiveCompany(preferred);
        try {
          localStorage.setItem('startbill_active_company', JSON.stringify(preferred));
        } catch {}
      }
    });
    return () => { cancelled = true; };
  }, [firebaseUser?.uid, currentRegion]);

  // Company state variables (strictly synchronized with activeCompany)
  const [companyName, setCompanyName] = useState(() => activeCompany?.companyName || localStorage.getItem('company_name') || authUser?.companyName || '');
  const [companyOwner, setCompanyOwner] = useState(() => activeCompany?.ownerName || localStorage.getItem('company_owner') || authUser?.fullName || '');
  const [companyNE, setCompanyNE] = useState(() => activeCompany?.companyNE || activeCompany?.taxId2 || localStorage.getItem('company_ne') || '');
  const [companyAddress, setCompanyAddress] = useState(() => activeCompany?.address || localStorage.getItem('company_address') || '');
  const [companyPhone, setCompanyPhone] = useState(() => activeCompany?.phone || localStorage.getItem('company_phone') || authUser?.phone || '');
  const [companyLogo, setCompanyLogo] = useState(() => activeCompany?.logoUrl || localStorage.getItem('company_logo') || '');
  const [companySignature, setCompanySignature] = useState(() => localStorage.getItem('company_signature') || '');

  // Function to switch active company strictly and notify all components
  const handleSelectCompany = React.useCallback((comp: CompanyProfile) => {
    setActiveCompany(comp);
    setCompanyName(comp.companyName);
    setCompanyOwner(comp.ownerName || '');
    setCompanyNE(comp.companyNE || comp.taxId2 || '');
    setCompanyAddress(comp.address || '');
    setCompanyPhone(comp.phone || '');
    setCompanyLogo(comp.logoUrl || '');
    try {
      localStorage.setItem('startbill_active_company', JSON.stringify(comp));
      localStorage.setItem('company_name', comp.companyName);
      if (comp.ownerName) localStorage.setItem('company_owner', comp.ownerName);
      if (comp.companyNE || comp.taxId2) localStorage.setItem('company_ne', comp.companyNE || comp.taxId2 || '');
      if (comp.address) localStorage.setItem('company_address', comp.address);
      if (comp.phone) localStorage.setItem('company_phone', comp.phone);
      if (comp.logoUrl) localStorage.setItem('company_logo', comp.logoUrl);
    } catch {}
    if (firebaseUser && !firebaseUser.isAnonymous) {
      saveUserCompaniesToFirestore(firebaseUser.uid, companies, comp.id);
    }
    window.dispatchEvent(new CustomEvent('startbill-company-changed', { detail: comp }));
    triggerToast(`Entreprise active : ${comp.companyName}`);
  }, [triggerToast, firebaseUser, companies]);

  // Synchronize company changes & list updates dispatched by other components (Dashboard, Settings, CompanySetup)
  useEffect(() => {
    const syncCompaniesFromStorage = () => {
      try {
        const saved = localStorage.getItem(`startbill_companies_${currentRegion}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setCompanies(parsed);
          }
        }
      } catch {}
    };

    const handleCompanyEvent = (e: any) => {
      syncCompaniesFromStorage();
      const comp = e.detail as CompanyProfile;
      if (comp && comp.id) {
        setActiveCompany(comp);
        setCompanyName(comp.companyName || '');
        setCompanyOwner(comp.ownerName || '');
        setCompanyNE(comp.companyNE || comp.taxId2 || '');
        setCompanyAddress(comp.address || '');
        setCompanyPhone(comp.phone || '');
        setCompanyLogo(comp.logoUrl || '');
        setCompanies(prev => {
          const exists = prev.some(c => c.id === comp.id);
          return exists ? prev.map(c => (c.id === comp.id ? comp : c)) : [...prev, comp];
        });
      }
    };

    window.addEventListener('startbill-company-changed', handleCompanyEvent);
    window.addEventListener('startbill-companies-updated', syncCompaniesFromStorage);
    return () => {
      window.removeEventListener('startbill-company-changed', handleCompanyEvent);
      window.removeEventListener('startbill-companies-updated', syncCompaniesFromStorage);
    };
  }, [currentRegion]);

  // Multi-channel Send Modal (Email, WhatsApp & SMS options)
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [sendChannel, setSendChannel] = useState<'email' | 'whatsapp' | 'sms'>('email');
  const [emailRecipient, setEmailRecipient] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailMessage, setEmailMessage] = useState('');
  const [whatsappRecipient, setWhatsappRecipient] = useState('');
  const [whatsappMessage, setWhatsappMessage] = useState('');

  // Custom Confirm Modals
  const [showResetPaymentConfirm, setShowResetPaymentConfirm] = useState(false);
  const [showDeleteInvoiceConfirm, setShowDeleteInvoiceConfirm] = useState(false);
  const [showResetAllDataConfirm, setShowResetAllDataConfirm] = useState(false);

  // Persist company details changes
  React.useEffect(() => {
    localStorage.setItem('company_name', companyName);
    localStorage.setItem('company_owner', companyOwner);
    localStorage.setItem('company_ne', companyNE);
    localStorage.setItem('company_address', companyAddress);
    localStorage.setItem('company_phone', companyPhone);
    localStorage.setItem('company_logo', companyLogo);
    localStorage.setItem('company_signature', companySignature);
  }, [companyName, companyOwner, companyNE, companyAddress, companyPhone, companyLogo, companySignature]);

  // Filter helper functions
  const matchesPeriod = (dateStr: string) => {
    if (!dateStr || selectedPeriod === 'Tous les mois' || selectedPeriod === 'Toutes les dates') return true;
    if (selectedPeriod === 'Mai 2026' || selectedPeriod === 'Mois en cours') return true;
    return true;
  };

  const matchesAccount = (paymentMethod?: string) => {
    if (!selectedAccount || selectedAccount === 'Tous les comptes') return true;
    if (!paymentMethod) return true;
    const normSelect = selectedAccount.toLowerCase();
    const normPay = paymentMethod.toLowerCase();
    if (normSelect.includes('carte')) return normPay.includes('carte');
    if (normSelect.includes('virement')) return normPay.includes('virement');
    if (normSelect.includes('comptant')) return normPay.includes('comptant') || normPay.includes('cash');
    return true;
  };

  // Helper function to strictly match records against active company (without hiding records in single-company setups)
  const matchesActiveCompany = (item: any) => {
    if (!item) return false;
    if (!activeCompany || companies.length <= 1) return true;
    const currentCompId = activeCompany.id;
    const currentCompName = activeCompany.companyName?.trim().toLowerCase();

    if (item.companyId) {
      if (item.companyId === currentCompId) return true;
      const belongsToKnownCompany = companies.some(c => c.id === item.companyId);
      if (!belongsToKnownCompany) {
        if (item.companyName && currentCompName && item.companyName.trim().toLowerCase() === currentCompName) {
          return true;
        }
        return Boolean(activeCompany.isDefault || companies[0]?.id === currentCompId);
      }
      return false;
    }
    if (item.companyName && currentCompName) {
      return item.companyName.trim().toLowerCase() === currentCompName;
    }
    return Boolean(activeCompany.isDefault || currentCompId === 'comp_sante' || companies[0]?.id === currentCompId);
  };

  // Single source of truth directly from App.tsx props
  const allInvoices = invoices || [];
  const allExpenses = expenses || [];
  const allClients = clients || [];
  const allProducts = products;

  const activeInvoicesList = allInvoices.filter(matchesActiveCompany);
  const activeExpensesList = allExpenses.filter(matchesActiveCompany);
  const activeClientsList = allClients.filter(matchesActiveCompany);
  const activeProductsList = allProducts.filter(matchesActiveCompany);

  const currentPaidInvoicesSum = activeInvoicesList
    .filter(inv => (inv.status === 'Payée' || inv.status === 'paid' || inv.status === 'Partiellement payée' || inv.status === 'partial' || (inv.amountPaid !== undefined && inv.amountPaid > 0)) && matchesPeriod(inv.date || '') && matchesAccount(inv.paymentMethod))
    .reduce((sum, inv) => {
      if (inv.amountPaid !== undefined) {
        return sum + Number(inv.amountPaid);
      }
      if (inv.status === 'Payée' || inv.status === 'paid') {
        return sum + Number(inv.total || inv.subtotal || 0);
      }
      return sum;
    }, 0);

  const revenuesEncaissees = currentPaidInvoicesSum;

  const currentExpensesSum = activeExpensesList
    .filter(exp => matchesPeriod(exp.date || '') && matchesAccount(exp.paymentMethod))
    .reduce((sum, exp) => sum + Number(exp.total || exp.amountHt || 0), 0);

  const depensesAdmissibles = currentExpensesSum;

  const beneficeNet = Math.max(0, revenuesEncaissees - depensesAdmissibles);

  // Taxes to remit: TPS + TVQ.
  const currentInvoiceTaxesSum = activeInvoicesList
    .filter(inv => matchesPeriod(inv.date || '') && ((inv.status === 'Payée' || inv.status === 'paid') ? matchesAccount(inv.paymentMethod) : true))
    .reduce((sum, inv) => sum + Number(inv.tps || 0) + Number(inv.tvq || 0) + Number((inv as any).hst || 0), 0);

  const currentExpenseTaxesSum = activeExpensesList
    .filter(exp => matchesPeriod(exp.date || '') && matchesAccount(exp.paymentMethod))
    .reduce((sum, exp) => sum + Number(exp.tps || 0), 0);

  const taxesToRemit = Math.max(0, currentInvoiceTaxesSum - currentExpenseTaxesSum);

  // Impôt estimé (20%)
  const impotEstime = Math.max(0, beneficeNet * 0.20);
  const recommendedSavings = taxesToRemit + impotEstime;

  const smartAlerts = generateSmartAlerts(
    currentUser?.uid || 'user-default',
    revenuesEncaissees,
    taxesToRemit,
    activeInvoicesList,
    isPro
  );
  const unreadAlertsCount = smartAlerts.filter(a => !a.isRead && !isAlertDismissed(a.id, a.type, a.targetId, currentUser?.uid)).length;

  // Find selected detail items
  const selectedInvoice = activeInvoicesList.find(inv => inv.id === selectedInvoiceId) || activeInvoicesList[0];
  const selectedExpense = activeExpensesList.find(exp => exp.id === selectedExpenseId) || activeExpensesList[0];

  // Sync payment registration states on invoice change
  if (selectedInvoice && selectedInvoice.id !== lastInvoiceId) {
    setLastInvoiceId(selectedInvoice.id);
    const resolvedAmt = selectedInvoice.amountPaid !== undefined 
      ? selectedInvoice.amountPaid 
      : ((selectedInvoice.status === 'Payée' || selectedInvoice.status === 'paid') ? selectedInvoice.total : 0);
    setPaymentOption(selectedInvoice.status === 'Payée' || selectedInvoice.status === 'paid' ? 'total' : 'partial');
    setCustomAmountPaid(resolvedAmt.toString());
  }

  // Firestore dynamic values calculations - include full AND partial payments
  const totalRevenue = activeInvoicesList.reduce((sum, inv) => {
    if (inv.status === 'Payée' || inv.status === 'paid') {
      return sum + Number(inv.amountPaid !== undefined ? inv.amountPaid : (inv.total || 0));
    }
    if (inv.status === 'Partiellement payée' || inv.status === 'partial' || (inv.amountPaid !== undefined && inv.amountPaid > 0)) {
      return sum + Number(inv.amountPaid || 0);
    }
    return sum;
  }, 0);

  const totalTax = activeInvoicesList.reduce((sum, inv) => {
    const invTax = (inv as any).taxAmount !== undefined ? (inv as any).taxAmount : ((inv.tps || 0) + (inv.tvq || 0) + ((inv as any).hst || 0));
    if (inv.status === 'Payée' || inv.status === 'paid') {
      return sum + invTax;
    }
    if ((inv.status === 'Partiellement payée' || inv.status === 'partial' || (inv.amountPaid !== undefined && inv.amountPaid > 0)) && inv.total && inv.total > 0) {
      const paidRatio = Math.min(1, (inv.amountPaid || 0) / inv.total);
      return sum + (invTax * paidRatio);
    }
    return sum;
  }, 0);

  const estimatedTax = totalRevenue * 0.25;

  const paidInvoicesCount = activeInvoicesList.filter(inv => inv.status?.toLowerCase() === 'paid' || inv.status === 'Payée').length;
  const overdueInvoicesCount = activeInvoicesList.filter(inv => inv.status?.toLowerCase() === 'en retard' || inv.status?.toLowerCase() === 'overdue' || inv.status === 'En retard').length;

  const eligibleExpenses = activeExpensesList.filter(exp => exp.isEligible !== false);
  const totalEligibleExpenses = activeExpensesList.reduce((sum, exp) => sum + (exp.total || exp.amountHt || 0), 0);

  // Open New Invoice Modal with fully reset 2-step state
  const openNewInvoiceModal = () => {
    if (!canCreateInvoice(userPlan, invoices.length, (currentUser as any)?.createdAt) && !isSuperAdmin) {
      triggerToast("Votre période d'essai de 5 jours est terminée (limite de 5 factures atteinte). Passez au plan Start pour continuer à facturer en illimité !");
      setScreen('pricing');
      return;
    }
    setFormStep(1);
    setIsEditingInvoice(false);
    setEditingInvoiceId(null);
    setInvClientName(activeClientsList[0]?.name || '');
    setInvDate(new Date().toISOString().split('T')[0]);
    setInvDueDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]);
    setInvProvince('Québec');
    setInvCurrency('CAD');
    setInvDescription('');
    setInvItems([{ description: '', quantity: 1, unitPrice: 0, total: 0 }]);
    setShowNewInvoiceModal(true);
  };

  // Handler for adding or editing an invoice
  const handleCreateInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const sanitizedItems = invItems.map(it => {
      const q = Math.max(0, it.quantity || 0);
      const p = Math.max(0, it.unitPrice || 0);
      return {
        ...it,
        quantity: q,
        unitPrice: p,
        total: parseFloat(Math.max(0, q * p).toFixed(2))
      };
    });

    const sub = parseFloat(Math.max(0, sanitizedItems.reduce((sum, item) => sum + item.total, 0)).toFixed(2));
    const taxRes = calculateTaxes(invProvince, sub);
    const tpsVal = parseFloat(Math.max(0, taxRes.gst + taxRes.hst).toFixed(2));
    const tvqVal = parseFloat(Math.max(0, taxRes.pst + taxRes.qst).toFixed(2));
    const tot = parseFloat(Math.max(0, taxRes.total).toFixed(2));

    const scopedCompanyId = activeCompany?.id || 'comp_sante';
    const scopedCompanyName = activeCompany?.companyName || companyName || 'Santé.Inc';

    try {
      if (isEditingInvoice && editingInvoiceId) {
        const updatedInv: Invoice = {
          id: editingInvoiceId,
          clientName: invClientName,
          date: invDate,
          status: invStatus,
          subtotal: sub,
          tps: tpsVal,
          tvq: tvqVal,
          total: tot,
          province: invProvince,
          dueDate: invDueDate,
          currency: invCurrency,
          description: invDescription,
          items: sanitizedItems,
          companyId: scopedCompanyId,
          companyName: scopedCompanyName
        };
        await onUpdateInvoice(updatedInv);
        setIsEditingInvoice(false);
        setEditingInvoiceId(null);
        setShowNewInvoiceModal(false);
        triggerToast(`Facture ${updatedInv.id} modifiée avec succès !`);
        setScreen('invoice_detail');
      } else {
        const newId = `FACT-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`;
        const newInv: Invoice = {
          id: newId,
          clientName: invClientName,
          date: invDate,
          status: 'Envoyée',
          subtotal: sub,
          tps: tpsVal,
          tvq: tvqVal,
          total: tot,
          province: invProvince,
          dueDate: invDueDate,
          currency: invCurrency,
          description: invDescription,
          items: sanitizedItems,
          companyId: scopedCompanyId,
          companyName: scopedCompanyName
        };

        await onAddInvoice(newInv);
        setSelectedInvoiceId(newId);
        setShowNewInvoiceModal(false);
        triggerToast(`Facture ${newInv.id} créée avec succès !`);
        setScreen('invoice_detail');
      }
    } catch (err) {
      console.error('Erreur lors de la sauvegarde de la facture:', err);
      triggerToast('Erreur lors de la sauvegarde de la facture. Veuillez réessayer.');
    }
  };

  // Professional PDF generation using downloadInvoicePdf utility
  const handleDownloadPdf = async (invoiceId: string) => {
    await downloadInvoicePdf({
      invoiceId,
      elementId: 'printable-invoice-content',
      onStart: () => triggerToast('Génération du PDF professionnel en cours...'),
      onSuccess: () => triggerToast('Facture PDF téléchargée avec succès !'),
      onError: (err) => {
        console.error('Erreur téléchargement PDF:', err);
        triggerToast("Génération du PDF en cours...");
      }
    });
  };

  // Handler for recording a payment in Module 5 (Payments & Collections)
  const handleRecordPayment = async (invoiceId: string, amount: number, method: string, date: string, _reference?: string) => {
    const inv = activeInvoicesList.find(i => i.id === invoiceId);
    if (!inv) return;

    const currentPaid = inv.amountPaid || 0;
    const newPaid = parseFloat((currentPaid + amount).toFixed(2));
    const newRemaining = parseFloat(Math.max(0, (inv.total || 0) - newPaid).toFixed(2));
    const newStatus: InvoiceStatus = newRemaining <= 0.01 ? 'Payée' : 'Partiellement payée';

    const updatedInv: Invoice = {
      ...inv,
      amountPaid: newPaid,
      remainingBalance: newRemaining,
      status: newStatus,
      paymentMethod: method,
      paymentDate: date,
      paymentStatus: newRemaining <= 0.01 ? 'paid' : 'partial',
      companyId: inv.companyId || activeCompany?.id,
      companyName: inv.companyName || activeCompany?.companyName
    };

    try {
      await onUpdateInvoice(updatedInv);
      triggerToast(`Encaissement de ${amount.toFixed(2)} $ CAD enregistré avec succès sur la facture ${invoiceId} !`);
    } catch (err) {
      console.error('Erreur encaissement:', err);
      triggerToast("Erreur lors de l'enregistrement du paiement.");
    }
  };

  // Handle verified Stripe Checkout redirects (?payment_success=true, ?invoice_paid=true, ?payment_canceled=true)
  useEffect(() => {
    if (!firebaseUser || firebaseUser.isAnonymous) return;
    let params: URLSearchParams;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return;
    }

    const paymentSuccess = params.get('payment_success') === 'true';
    const paymentCanceled = params.get('payment_canceled') === 'true';
    const invoicePaid = params.get('invoice_paid') === 'true';
    const invoiceCanceled = params.get('invoice_canceled') === 'true';
    const sessionId = params.get('session_id') || '';
    const paidInvoiceId = params.get('invoiceId') || '';

    if (!paymentSuccess && !paymentCanceled && !invoicePaid && !invoiceCanceled) {
      return;
    }

    const cleanUrlParams = () => {
      try {
        const cleanUrl = `${window.location.pathname}${window.location.hash || ''}`;
        window.history.replaceState({}, '', cleanUrl);
      } catch {}
    };

    if (paymentCanceled) {
      cleanUrlParams();
      triggerToast('Paiement Stripe annulé. Votre forfait actuel reste inchangé.');
      return;
    }

    if (invoiceCanceled) {
      cleanUrlParams();
      triggerToast('Règlement de facture par Stripe annulé.');
      return;
    }

    if (!sessionId || processedStripeSessionRef.current === sessionId) {
      if (!sessionId && (paymentSuccess || invoicePaid)) {
        cleanUrlParams();
        triggerToast('Session Stripe manquante pour valider le paiement.');
      }
      return;
    }

    processedStripeSessionRef.current = sessionId;

    verifyStripeCheckoutSession(sessionId).then(async (result) => {
      cleanUrlParams();
      if (!result.verified) {
        triggerToast(result.error || 'Paiement Stripe non confirmé par le serveur.');
        return;
      }

      if (paymentSuccess && result.mode === 'subscription' && result.planId) {
        await updateUserPlan(result.planId, {
          stripeSessionId: sessionId,
          stripeCustomerId: result.customerId,
          stripeSubscriptionId: result.subscriptionId,
        });
        setLocalPlan(result.planId);
        setIsPro(result.planId === 'pro');
        window.dispatchEvent(new CustomEvent('startbill-plan-changed', { detail: { plan: result.planId } }));
        triggerToast(`Paiement vérifié ! Votre forfait ${result.planId.toUpperCase()} est maintenant actif.`);
        return;
      }

      if (invoicePaid && result.mode === 'payment' && result.invoiceId) {
        if (paidInvoiceId && result.invoiceId !== paidInvoiceId) {
          triggerToast('Incohérence détectée sur le numéro de facture Stripe.');
          return;
        }
        if (!result.alreadyCredited && typeof result.amountPaid === 'number' && result.amountPaid > 0) {
          await handleRecordPayment(
            result.invoiceId,
            result.amountPaid,
            'Stripe',
            new Date().toISOString().split('T')[0],
            sessionId
          );
        }
        triggerToast(`Paiement Stripe confirmé pour la facture ${result.invoiceId} !`);
      }
    }).catch(() => {
      cleanUrlParams();
      triggerToast('Impossible de vérifier la transaction Stripe pour le moment.');
    });
  }, [firebaseUser]);

  // Handler for adding or editing an expense
  const handleCreateExpenseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sub = parseFloat(Math.max(0, parseFloat(newExpenseAmountHt) || 0).toFixed(2));
    if (sub <= 0) {
      triggerToast('Le montant de la dépense doit être supérieur à zéro. Les valeurs négatives ne sont pas acceptées.');
      return;
    }
    const tpsVal = parseFloat(Math.max(0, parseFloat(newExpenseTps) || 0).toFixed(2));
    const tvqVal = parseFloat(Math.max(0, parseFloat(newExpenseTvq) || 0).toFixed(2));
    const tot = parseFloat(Math.max(0, sub + tpsVal + tvqVal).toFixed(2));
    const scopedCompanyId = activeCompany?.id || 'comp_sante';
    const scopedCompanyName = activeCompany?.companyName || companyName || 'Santé.Inc';

    try {
      if (isEditingExpense && editingExpenseId) {
        const updatedExp: Expense = {
          id: editingExpenseId,
          category: newExpenseCategory,
          provider: newExpenseProvider || newExpenseTitle || 'Fournisseur',
          date: newExpenseDate,
          amountHt: sub,
          tps: tpsVal,
          tvq: tvqVal,
          total: tot,
          province: newExpenseProvince,
          paymentMethod: newExpensePayment,
          notes: newExpenseNotes,
          ...(receiptImg ? { receiptUrl: receiptImg } : {}),
          isEligible: newExpenseDeductible,
          taxDeductiblePercentage: newExpenseDeductible ? 100 : 0,
          companyId: scopedCompanyId,
          companyName: scopedCompanyName
        };
        await onUpdateExpense(updatedExp);
        setIsEditingExpense(false);
        setEditingExpenseId(null);
        triggerToast(`Dépense modifiée avec succès !`);
        setNewExpenseProvider('');
        setNewExpenseNotes('');
        setReceiptImg(null);
        setReceiptOcrResult(null);
        setReceiptOcrError(null);
        setScreen('expense_detail');
      } else {
        const newExp: Expense = {
          id: `EXP-${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`,
          category: newExpenseCategory,
          provider: newExpenseProvider || newExpenseTitle || 'Fournisseur',
          date: newExpenseDate,
          amountHt: sub,
          tps: tpsVal,
          tvq: tvqVal,
          total: tot,
          province: newExpenseProvince,
          paymentMethod: newExpensePayment,
          notes: newExpenseNotes,
          ...(receiptImg ? { receiptUrl: receiptImg } : {}),
          isEligible: newExpenseDeductible,
          taxDeductiblePercentage: newExpenseDeductible ? 100 : 0,
          companyId: scopedCompanyId,
          companyName: scopedCompanyName
        };

        await onAddExpense(newExp);
        triggerToast(`Dépense de ${tot.toFixed(2)} $ enregistrée !`);
        setNewExpenseProvider('');
        setNewExpenseNotes('');
        setReceiptImg(null);
        setReceiptOcrResult(null);
        setReceiptOcrError(null);
        setScreen('expenses');
      }
    } catch (err) {
      console.error('Erreur sauvegarde dépense:', err);
      triggerToast('Erreur lors de la sauvegarde de la dépense.');
    }
  };

  // Handler for adding client
  const handleCreateClientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientNameInput.trim()) return;

    const newCli: Client = {
      id: `CLI-${Date.now().toString(36).toUpperCase().slice(-4)}${Math.floor(10 + Math.random() * 89)}`,
      name: clientNameInput.trim(),
      amountDue: 0.00,
      status: 'Actif',
      companyId: activeCompany?.id || 'comp_sante',
      companyName: activeCompany?.companyName || companyName || 'Santé.Inc'
    };

    try {
      await onAddClient(newCli);
      setInvClientName(newCli.name);
      setClientNameInput('');
      setShowNewClientModal(false);
      triggerToast(`Client "${newCli.name}" ajouté avec succès !`);
    } catch (err) {
      console.error('Erreur ajout client:', err);
      triggerToast("Erreur lors de l'enregistrement du client.");
    }
  };

  const runReceiptOcr = async (dataUrl: string) => {
    setIsScanningReceipt(true);
    setReceiptOcrError(null);
    setReceiptOcrResult(null);
    try {
      const result = await extractReceiptData(dataUrl);
      setReceiptOcrResult(result);

      if (!result.receipt) {
        triggerToast('Document illisible ou non reconnu comme un reçu payé.');
        return;
      }

      if (result.vendor) {
        setNewExpenseProvider(result.vendor);
        if (!newExpenseTitle.trim() || newExpenseTitle === 'Logiciels & Abonnements') {
          setNewExpenseTitle(result.vendor);
        }
      }
      if (result.date) {
        setNewExpenseDate(result.date);
      }
      const mappedCategory = mapOcrCategoryToStartBill(result.category);
      if (mappedCategory) {
        setNewExpenseCategory(mappedCategory);
      }
      const mappedPayment = mapOcrPaymentMethodToStartBill(result.paymentMethod);
      if (mappedPayment) {
        setNewExpensePayment(mappedPayment);
      }
      if (result.totalCents !== null) {
        if (result.taxCents !== null && result.totalCents >= result.taxCents) {
          const htCents = result.totalCents - result.taxCents;
          setNewExpenseAmountHt((htCents / 100).toFixed(2));
          const split = splitPrintedTaxForProvince(result.taxCents, newExpenseProvince);
          setNewExpenseTps(split.tps);
          setNewExpenseTvq(split.tvq);
        } else {
          // Never guess missing taxes: place full printed total in HT and let user confirm tax
          setNewExpenseAmountHt((result.totalCents / 100).toFixed(2));
          setNewExpenseTps('0.00');
          setNewExpenseTvq('0.00');
        }
      }
      triggerToast('Reçu analysé ! Vérifiez les champs avant d’enregistrer.');
    } catch (err: any) {
      const msg = err?.message || "Impossible d'analyser ce reçu.";
      setReceiptOcrError(msg);
      triggerToast(msg);
    } finally {
      setIsScanningReceipt(false);
    }
  };

  const handleReceiptScanFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const imgData = await prepareReceiptFile(file);
      setReceiptImg(imgData);
      await runReceiptOcr(imgData);
    } catch (err: any) {
      const msg = err?.message || "Impossible de traiter ce reçu.";
      setReceiptOcrError(msg);
      triggerToast(msg);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const imgData = await prepareReceiptFile(file);
      setReceiptImg(imgData);
      setReceiptOcrError(null);
      setReceiptOcrResult(null);
      triggerToast('Justificatif ajouté !');
    } catch (err: any) {
      const msg = err?.message || "Impossible de traiter ce reçu.";
      triggerToast(msg);
    }
  };

  // Duplicate invoice
  const handleDuplicateInvoice = async (invoice: Invoice) => {
    const newId = `FACT-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`;
    const newInv: Invoice = {
      ...invoice,
      id: newId,
      date: new Date().toISOString().split('T')[0],
      status: 'Brouillon',
      amountPaid: 0,
      remainingBalance: invoice.total,
      companyId: invoice.companyId || activeCompany?.id,
      companyName: invoice.companyName || activeCompany?.companyName
    };
    delete newInv.paymentStatus;
    try {
      await onAddInvoice(newInv);
      triggerToast(`Facture ${invoice.id} dupliquée en ${newInv.id} (Brouillon)`);
      setSelectedInvoiceId(newInv.id);
    } catch (err) {
      console.error('Erreur duplication facture:', err);
      triggerToast('Erreur lors de la duplication de la facture.');
    }
  };

  // Export files (CSV formula-injection & filename sanitized)
  const triggerDownloadCSV = (filename: string, content: string) => {
    const safeFilename = sanitizeFilename(filename, 'export.csv');
    const sanitizedLines = content.split(/\r?\n/).map((line) =>
      line
        .split(',')
        .map((cell) => escapeCsvCell(cell.replace(/^"|"$/g, '').replace(/""/g, '"')))
        .join(',')
    );
    const blob = new Blob(['\uFEFF' + sanitizedLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', safeFilename);
    link.setAttribute('rel', 'noopener noreferrer');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    triggerToast(`Export ${safeFilename} téléchargé !`);
  };

  // Status badging utility
  const getStatusBadgeClass = (status: InvoiceStatus) => {
    switch (status) {
      case 'Payée':
      case 'paid':
        return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
      case 'En retard':
        return 'bg-rose-50 text-rose-700 border border-rose-200';
      case 'Envoyée':
        return 'bg-blue-50 text-blue-700 border border-blue-200';
      case 'Partiellement payée':
      case 'partial':
        return 'bg-amber-50 text-amber-700 border border-amber-200';
      default:
        return 'bg-gray-50 text-gray-600 border border-gray-200';
    }
  };

  // Render Sidebar content
  const renderSidebarContent = (onItemClick?: () => void) => {
    return (
      <div className="flex flex-col justify-between h-full">
        <div className="space-y-6">
          {/* Official StartBill Logo */}
          <div className="flex items-center gap-3 px-1 justify-between">
            <div 
              onClick={() => { setScreen('dashboard'); if (onItemClick) onItemClick(); }}
              className="cursor-pointer transition hover:opacity-95"
              title="StartBill - Ton assistant financier"
            >
              <StartBillLogo 
                variant="horizontal" 
                size="md" 
                theme="light" 
                showTagline={true} 
              />
            </div>
            {onItemClick && (
              <button 
                onClick={() => setIsMobileMenuOpen(false)}
                className="lg:hidden p-1.5 text-secondary-500 hover:text-secondary-900 hover:bg-secondary-100 rounded-lg transition"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Nav Links - Strict RBAC: Administration shield is NEVER rendered in DOM for standard users */}
          <nav className="space-y-1.5">
            {[
              { id: 'dashboard' as ScreenId, label: 'Dashboard', sublabel: "Vue d'ensemble", icon: Home, isPublic: false },
              { id: 'invoices' as ScreenId, label: 'Factures & Paiements', sublabel: 'Facturation & encaissements', icon: FileText, isPublic: false },
              { id: 'clients' as ScreenId, label: 'Clients', sublabel: 'Gestion des clients', icon: UserPlus, isPublic: false },
              { id: 'products' as ScreenId, label: 'Produits & Services', sublabel: 'Articles et catalogues', icon: Package, isPublic: false },
              { id: 'expenses' as ScreenId, label: 'Dépenses', sublabel: 'Gestion des dépenses', icon: CreditCard, isPublic: false },
              { id: 'reports' as ScreenId, label: 'Rapports & Analyses', sublabel: 'Rapports détaillés', icon: BarChart3, isPublic: false, requiredPlan: 'pro' as const },
              { id: 'financial_health' as ScreenId, label: 'Santé financière', sublabel: 'Score et analyse', icon: TrendingUp, isPublic: false, requiredPlan: 'pro' as const },
              { id: 'financial_alerts' as ScreenId, label: 'Alertes fiscales', sublabel: 'Seuils & obligations', icon: AlertTriangle, isPublic: false, requiredPlan: 'pro' as const },
              { id: 'tax_prep' as ScreenId, label: 'Préparation impôts', sublabel: 'Déclarations TPS/TVQ', icon: Calculator, isPublic: false, requiredPlan: 'pro' as const },
              { id: 'ai_advisor' as ScreenId, label: 'Conseiller AI', sublabel: 'Assistant intelligent', icon: Sparkles, isPublic: false, requiredPlan: 'pro' as const },
              { id: 'settings' as ScreenId, label: 'Paramètres', sublabel: 'Configuration générale', icon: Settings, isPublic: false },
              { id: 'legal' as ScreenId, label: 'Centre Juridique & RGPD', sublabel: '14 documents & Lois', icon: Scale, isPublic: false },
              { id: 'pricing' as ScreenId, label: 'Abonnement & Forfaits', sublabel: 'Gérer mon abonnement', icon: Zap, isPublic: false, badge: effectivePlan === 'free' ? 'GRATUIT' : effectivePlan.toUpperCase() },
              { id: 'contact' as ScreenId, label: 'Service client', sublabel: 'Support & assistance', icon: LifeBuoy, isPublic: true, badge: 'AIDE' },
              ...(isSuperAdminUser ? [
                { id: 'admin' as ScreenId, label: 'Administration', sublabel: 'CEO Command Center', icon: ShieldCheck, isPublic: false, badge: 'ADMIN' }
              ] : [])
            ].map((item) => {
              const Icon = item.icon;
              const isLockedByPlan = Boolean(
                item.requiredPlan &&
                !checkFeatureAccess(resolvedPlan, undefined, item.requiredPlan)
              );
              const isSelected = !isLockedByPlan && (
                currentScreen === item.id || 
                (item.id === 'invoices' && (currentScreen === 'invoice_detail' || currentScreen === 'payments')) ||
                (item.id === 'expenses' && (currentScreen === 'expense_detail' || currentScreen === 'add_expense')) ||
                (item.id === 'financial_health' && ['financial_trends', 'financial_forecasts', 'financial_history'].includes(currentScreen))
              );

              return (
                <button
                  key={`${item.id}-${item.label}`}
                  onClick={() => {
                    if (isLockedByPlan) {
                      triggerToast(
                        effectivePlan === 'start'
                          ? `Module inclus dans le forfait Pro (votre forfait actuel : Start). Passez en Pro pour l'activer.`
                          : `Fonctionnalité réservée au forfait Pro. Passez en Pro pour l'activer.`
                      );
                      openUpgradeModal('pro');
                      if (onItemClick) onItemClick();
                      return;
                    }
                    if (item.id === 'admin') {
                      setScreen('admin');
                      return;
                    }
                    if (item.id === 'invoices') {
                      setInvoiceSearch('');
                      setInvoiceTab('Toutes');
                    } else if (item.id === 'expenses') {
                      setExpenseSearch('');
                      setExpenseTab('Toutes');
                    }
                    setScreen(item.id);
                    if (onItemClick) onItemClick();
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer text-left group ${
                    isSelected
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                      : isLockedByPlan
                      ? 'bg-slate-50/80 text-slate-400 opacity-65 hover:opacity-90 hover:bg-slate-100'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition ${
                      isSelected
                        ? 'bg-white/15 text-white'
                        : isLockedByPlan
                        ? 'bg-slate-100 text-slate-400'
                        : 'bg-slate-100 text-slate-500 group-hover:text-blue-600 group-hover:bg-blue-50'
                    }`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className={`text-xs font-bold leading-tight truncate ${
                        isSelected ? 'text-white' : isLockedByPlan ? 'text-slate-400' : 'text-slate-900'
                      }`}>
                        {item.label}
                      </span>
                      <span className={`text-[10px] leading-tight truncate mt-0.5 ${
                        isSelected ? 'text-blue-100 font-medium' : 'text-slate-400 group-hover:text-slate-500'
                      }`}>
                        {isLockedByPlan ? 'Forfait Pro requis' : item.sublabel}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isLockedByPlan ? (
                      <span className="inline-flex items-center gap-1 text-[9px] font-black px-1.5 py-0.5 rounded-full bg-slate-200/80 text-slate-500">
                        <Lock className="w-2.5 h-2.5" /> PRO
                      </span>
                    ) : item.badge ? (
                      <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-full ${
                        isSelected ? 'bg-white text-blue-600' : 'bg-blue-100 text-blue-700'
                      }`}>
                        {item.badge}
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer */}
        <div className="pt-4 border-t border-secondary-100 space-y-3">
          {/* Plan Upgrade Card inside Sidebar (SaaS style) */}
          {effectivePlan !== 'pro' ? (
            <div className="bg-gradient-to-br from-primary-50 to-indigo-50 border border-primary-100/70 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg bg-blue-500 flex items-center justify-center text-white">
                  <Zap className="w-3.5 h-3.5" />
                </div>
                <div className="text-[11px] font-black text-secondary-900">
                  {effectivePlan === 'start' ? 'Passer en Pro' : 'Passer en Start'}
                </div>
              </div>
              <p className="text-[10px] text-secondary-500 leading-normal">
                {effectivePlan === 'start'
                  ? "Débloquez les alertes fiscales, analyses, exports comptables et le Conseiller AI."
                  : "Factures illimitées, export PDF conforme et paiements Interac & Stripe."}
              </p>
              <button
                onClick={() => {
                  openUpgradeModal();
                  if (onItemClick) onItemClick();
                }}
                className="w-full bg-blue-500 hover:bg-blue-700 text-white text-[10px] font-bold py-1.5 px-3 rounded-lg shadow-sm transition cursor-pointer"
              >
                {effectivePlan === 'start' ? 'Passer en Pro' : 'Passer en Start'}
              </button>
            </div>
          ) : (
            <div className="bg-success-50 border border-success-100 rounded-2xl p-3 flex items-center justify-between">
              <span className="text-[10px] font-black text-success-800 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-success-500 animate-pulse"></span>
                Plan PRO Actif
              </span>
              <span className="text-[8px] bg-success-600 text-white font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider">
                PRO
              </span>
            </div>
          )}

          {isAuthenticated ? (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-2.5 space-y-2">
              <button 
                onClick={() => {
                  setScreen('settings');
                  if (onItemClick) onItemClick();
                }}
                className="w-full flex items-center justify-between gap-2 hover:bg-white p-1 rounded-xl transition text-left cursor-pointer group"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-700 font-black text-xs border border-blue-200 group-hover:scale-105 transition overflow-hidden shrink-0">
                    {isSafeImageSrc(companyLogo) ? (
                      <img src={isSafeImageSrc(companyLogo)} alt="Logo" className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                    ) : (
                      'F'
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-bold text-secondary-950 truncate group-hover:text-blue-600 transition">
                      {companyName || authUser?.fullName || 'Ferline'}
                    </div>
                    <div className="text-[9px] text-secondary-400 truncate font-semibold">
                      {authUser?.email || 'ferline@startbill.com'}
                    </div>
                  </div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-secondary-400 shrink-0 group-hover:text-secondary-600 transition" />
              </button>

              <button
                type="button"
                onClick={() => {
                  handleLockSession();
                  triggerToast('Session verrouillée pour sécurité');
                  if (onItemClick) onItemClick();
                }}
                className="w-full flex items-center justify-center gap-1.5 text-[10px] font-bold text-amber-700 hover:text-amber-800 bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-200 py-1.5 px-2 rounded-xl transition cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                <span>Verrouiller l'écran</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  setIsSessionLocked(false);
                  try {
                    localStorage.removeItem('startbill_session_locked');
                  } catch {}
                  await signOutUser();
                  triggerToast('Vous avez été déconnecté avec succès');
                  setScreen('login');
                  if (onItemClick) onItemClick();
                }}
                className="w-full flex items-center justify-center gap-1.5 text-[10px] font-bold text-rose-600 hover:text-rose-700 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 py-1.5 px-2 rounded-xl transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Se déconnecter</span>
              </button>
            </div>
          ) : (
            <div className="bg-blue-50/70 border border-blue-200/80 rounded-2xl p-3 text-center space-y-2">
              <div className="text-[11px] font-bold text-blue-900">
                Non connecté
              </div>
              <p className="text-[10px] text-blue-700 leading-tight">
                Connectez-vous pour débloquer votre tableau de bord et vos données.
              </p>
              <button
                type="button"
                onClick={() => {
                  setScreen('login');
                  if (onItemClick) onItemClick();
                }}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-[10px] py-2 px-3 rounded-xl shadow-xs transition cursor-pointer flex items-center justify-center gap-1.5"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Se connecter</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  // Check if current screen is part of the sequential 5-step onboarding and authentication flow
  const isOnboarding = [
    'landing', 
    'choose_region', 
    'login', 
    'company_setup', 
    'welcome_dashboard'
  ].includes(currentScreen) || (currentScreen === 'contact' && !isAuthenticated);

  // Show full SaaS navigation chrome when not in onboarding
  const showSaaSChrome = !isOnboarding;

  return (
    <div className="w-full min-h-screen lg:h-screen bg-slate-50 flex flex-col lg:flex-row relative text-slate-800 font-sans overflow-hidden">
      
      {/* Desktop Sidebar (hidden during onboarding flow) */}
      {showSaaSChrome && (
        <div className="hidden lg:flex w-[260px] bg-white text-slate-900 flex-col justify-between border-r border-[#E5E7EB] p-5 flex-shrink-0 z-30 h-screen sticky top-0 overflow-y-auto no-print">
          {renderSidebarContent()}
        </div>
      )}

      {/* Slide-over Mobile/Tablet Drawer Backdrop */}
      {showSaaSChrome && isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-slate-950/40 backdrop-blur-sm z-40 lg:hidden transition-opacity duration-300 no-print" 
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Slide-over Drawer Sidebar */}
      {showSaaSChrome && (
        <div className={`fixed inset-y-0 left-0 w-[280px] bg-white text-slate-900 flex flex-col justify-between border-r border-[#E5E7EB] p-5 z-50 h-screen transform transition-transform duration-300 lg:hidden no-print ${
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}>
          {renderSidebarContent(() => setIsMobileMenuOpen(false))}
        </div>
      )}

      {/* Mobile & Tablet Top Header (hidden during onboarding flow) */}
      {showSaaSChrome && (
        <div className="lg:hidden bg-slate-900 border-b border-slate-800 px-4 py-3 flex items-center justify-between z-30 sticky top-0 no-print">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => setIsMobileMenuOpen(true)}
              className="p-1.5 -ml-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 transition flex items-center justify-center cursor-pointer"
            >
              <Menu className="w-6 h-6" />
            </button>
            <div 
              onClick={() => setScreen('dashboard')} 
              className="cursor-pointer transition hover:opacity-95"
            >
              <StartBillLogo 
                variant="horizontal" 
                size="sm" 
                theme="dark" 
                showTagline={false} 
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (effectivePlan === 'pro') {
                  setScreen('pricing');
                } else {
                  openUpgradeModal();
                }
              }}
              className={`inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-black transition cursor-pointer ${
                effectivePlan === 'pro'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : effectivePlan === 'start'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                    : 'bg-blue-500/20 text-blue-300 border border-blue-400/40'
              }`}
            >
              {effectivePlan === 'pro'
                ? 'PRO'
                : effectivePlan === 'start'
                  ? 'Passer en Pro'
                  : 'Passer en Start'}
            </button>
            <span className="bg-blue-500/10 text-blue-400 text-[9px] font-bold px-2 py-0.5 rounded-full border border-blue-500/20">
              {isDbConnected ? "Live" : "Offline"}
            </span>
          </div>
        </div>
      )}

      {/* Main Screen Content Container (occupies rest on desktop, full-screen on mobile) */}
      <div className={`flex-1 bg-slate-50 flex flex-col overflow-y-auto relative text-slate-800 min-h-screen ${
        showSaaSChrome ? 'lg:min-h-0 lg:h-screen lg:overflow-y-auto pb-16 md:pb-6' : 'w-full pb-0'
      }`}>
        
        {/* Toast Notification */}
        {toastMessage && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 bg-slate-800 text-white text-xs py-2 px-4 rounded-full shadow-lg z-50 flex items-center gap-2 border border-slate-700 animate-bounce no-print">
            <Check className="w-3.5 h-3.5 text-emerald-400" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Desktop Sticky Header Bar (SaaS Chrome) */}
        {showSaaSChrome && (
          <header className="hidden lg:flex h-16 bg-white border-b border-slate-200/90 px-8 items-center justify-between sticky top-0 z-20 shrink-0 no-print">
            {/* Left: Breadcrumbs & Page title */}
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-slate-400">StartBill Pro</span>
              <span className="text-slate-300">/</span>
              <h2 className="text-sm font-black text-slate-800 uppercase tracking-wider">
                {currentScreen === 'dashboard' ? 'Tableau de bord' :
                 (currentScreen === 'invoices' || currentScreen === 'payments' || currentScreen === 'invoice_detail') ? 'Factures & Paiements' :
                 currentScreen === 'expenses' ? 'Dépenses & Reçus' :
                 currentScreen === 'clients' ? 'Clients & CRM' :
                 currentScreen === 'reports' ? 'Rapports & Statistiques' :
                 currentScreen === 'products' ? 'Produits & Services' :
                 currentScreen === 'tax_prep' ? 'Déclarations & Taxes' :
                 currentScreen === 'financial_alerts' ? 'Alertes & Trésorerie' :
                 currentScreen === 'pricing' ? 'Forfaits & Abonnements' :
                 currentScreen === 'settings' ? 'Paramètres & Configuration' :
                 currentScreen === 'legal' ? 'Centre Juridique & Conformité Loi 25' :
                 currentScreen === 'contact' ? 'Service client & Support' :
                 currentScreen === 'admin' ? 'Super Administration' :
                 currentScreen === 'notifications' ? 'Centre de Notifications' :
                 'Espace Professionnel'}
              </h2>
            </div>

            {/* Right: Quick actions, Company Selector, Region selector, Notifications, Profile */}
            <div className="flex items-center gap-3 xl:gap-4">
              {/* Desktop Company Selector */}
              <div className="flex items-center bg-slate-100 hover:bg-slate-200/70 border border-slate-200 rounded-xl px-2.5 py-1 text-xs transition">
                <Building2 className="w-3.5 h-3.5 text-blue-600 mr-1.5 shrink-0" />
                <select
                  value={activeCompany?.id || ''}
                  onChange={(e) => {
                    const sel = companies.find(c => c.id === e.target.value);
                    if (sel) handleSelectCompany(sel);
                  }}
                  className="bg-transparent text-xs font-bold text-slate-800 pr-2 cursor-pointer focus:outline-none"
                  aria-label="Sélectionner l'entreprise"
                >
                  {companies.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.companyName}
                    </option>
                  ))}
                </select>
              </div>

              {/* Region Indicator: Static Badge for Standard Users vs Multi-region for Super Admin */}
              {isSuperAdminUser && FEATURE_FLAGS.MULTI_REGION_ENABLED ? (
                <div className="flex items-center bg-purple-50 p-1 rounded-xl border border-purple-200 text-xs font-bold" title="Super Admin : Superviseur Multi-Régions">
                  <span className="text-[10px] font-black uppercase text-purple-700 px-1.5 flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-purple-600" /> Super Admin :
                  </span>
                  {isRegionEnabled('canada') && (
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentRegion('canada');
                        triggerToast('Super Admin : Vue Canada (CAD, TPS/TVQ)');
                      }}
                      className={`px-2 py-0.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                        currentRegion === 'canada' ? 'bg-purple-600 text-white shadow-xs' : 'text-purple-700 hover:text-purple-900'
                      }`}
                      title="Canada (CAD $)"
                    >
                      <span>CA</span>
                      <span className="hidden xl:inline">Canada</span>
                    </button>
                  )}
                  {isRegionEnabled('afrique') && (
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentRegion('afrique');
                        triggerToast('Super Admin : Vue Afrique (FCFA, Mobile Money)');
                      }}
                      className={`px-2 py-0.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                        currentRegion === 'afrique' ? 'bg-purple-600 text-white shadow-xs' : 'text-purple-700 hover:text-purple-900'
                      }`}
                      title="Afrique (FCFA)"
                    >
                      <span>AF</span>
                      <span className="hidden xl:inline">Afrique</span>
                    </button>
                  )}
                  {isRegionEnabled('haiti') && (
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentRegion('haiti');
                        triggerToast('Super Admin : Vue Haïti (HTG / USD, MonCash)');
                      }}
                      className={`px-2 py-0.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                        currentRegion === 'haiti' ? 'bg-purple-600 text-white shadow-xs' : 'text-purple-700 hover:text-purple-900'
                      }`}
                      title="Haïti (HTG)"
                    >
                      <span>HT</span>
                      <span className="hidden xl:inline">Haïti</span>
                    </button>
                  )}
                </div>
              ) : isSuperAdminUser ? (
                <div 
                  className="flex items-center gap-2 px-3 py-1.5 bg-purple-50 border border-purple-200 rounded-xl text-xs font-bold text-purple-800 shadow-2xs select-none"
                  title="Lancement MVP V1 verrouillé sur Canada (autres régions désactivées par Feature Flag)"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                  <span>Canada (MVP V1)</span>
                </div>
              ) : (
                <div 
                  className="flex items-center gap-2 px-3 py-1.5 bg-slate-100/90 border border-slate-200/90 rounded-xl text-xs font-bold text-slate-700 shadow-2xs select-none"
                  title="Région verrouillée à l'inscription (Cloisonnement strict des données)"
                >
                  <span className="text-[11px] font-semibold text-slate-500">Compte :</span>
                  <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                    {currentRegion === 'canada' ? 'CA' : currentRegion === 'afrique' ? 'AF' : 'HT'}
                  </span>
                  <span className="font-extrabold text-slate-900">
                    {currentRegion === 'canada' ? 'Canada' : currentRegion === 'afrique' ? 'Afrique' : 'Haïti'}
                  </span>
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </div>
              )}

              {/* Quick Create Invoice Button */}
              <button
                type="button"
                onClick={() => {
                  setIsEditingInvoice(false);
                  setScreen('invoices');
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Facture</span>
              </button>

              {/* Notifications Icon with Badge */}
              <button
                type="button"
                onClick={() => setScreen('notifications')}
                className="relative p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                title="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadAlertsCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-rose-500 rounded-full"></span>
                )}
              </button>

              {/* Manual Session Lock Button */}
              <button
                type="button"
                onClick={() => {
                  handleLockSession();
                  triggerToast('Session verrouillée pour sécurité');
                }}
                className="p-2 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded-xl transition cursor-pointer"
                title="Verrouiller la session (délai inactivité : 1 min)"
              >
                <Lock className="w-4 h-4" />
              </button>

              {/* Plan / Upgrade Status Badge */}
              <button
                type="button"
                onClick={() => {
                  if (effectivePlan === 'pro') {
                    setScreen('pricing');
                  } else {
                    openUpgradeModal();
                  }
                }}
                className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-black transition cursor-pointer border ${
                  effectivePlan === 'pro'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                    : effectivePlan === 'start'
                      ? 'bg-gradient-to-r from-amber-500/10 to-amber-600/10 border-amber-300 text-amber-800 hover:bg-amber-100'
                      : 'bg-gradient-to-r from-blue-500/10 to-indigo-500/10 border-blue-300 text-blue-800 hover:bg-blue-100'
                }`}
              >
                <span>
                  {effectivePlan === 'pro'
                    ? 'PRO'
                    : effectivePlan === 'start'
                      ? 'Passer en Pro'
                      : 'Passer en Start'}
                </span>
              </button>
            </div>
          </header>
        )}

        {/* ======================================= */}
        {/* SCREEN 1: TABLEAU DE BORD - CANADA */}
        {/* ======================================= */}
        {currentScreen === 'dashboard' && (
          <Dashboard
            dbLoading={dbLoading}
            dbError={dbError}
            currentUser={currentUser}
            fetchFirestoreData={fetchFirestoreData}
            selectedTaxPeriod={selectedTaxPeriod}
            setSelectedTaxPeriod={setSelectedTaxPeriod}
            triggerToast={triggerToast}
            setIsEditingInvoice={setIsEditingInvoice}
            setInvClientName={setInvClientName}
            setInvDate={setInvDate}
            setInvSubtotal={setInvSubtotal}
            setInvStatus={setInvStatus}
            setShowNewInvoiceModal={setShowNewInvoiceModal}
            setShowNewClientModal={setShowNewClientModal}
            setScreen={setScreen}
            dbClients={activeClientsList}
            totalRevenue={revenuesEncaissees}
            paidInvoicesCount={paidInvoicesCount}
            totalTax={taxesToRemit}
            estimatedTax={impotEstime}
            overdueInvoicesCount={overdueInvoicesCount}
            totalEligibleExpenses={depensesAdmissibles}
            dbInvoices={activeInvoicesList}
            dbExpenses={activeExpensesList}
            setSelectedInvoiceId={setSelectedInvoiceId}
            setIsPro={setIsPro}
            isPro={effectivePlan === 'pro'}
            effectivePlan={effectivePlan}
            onOpenUpgradeModal={() => openUpgradeModal()}
            activeCompany={activeCompany}
            onSelectCompany={handleSelectCompany}
            companies={companies}
          />
        )}

        {/* ======================================= */}
        {/* SCREEN 2: FACTURES & PAIEMENTS (UNIFIÉ) */}
        {/* ======================================= */}
        {(currentScreen === 'invoices' || currentScreen === 'payments') && (
          <InvoicesPage
            invoices={activeInvoicesList}
            clients={activeClientsList}
            products={activeProductsList}
            onAddProduct={handleAddProduct}
            dbLoading={dbLoading}
            dbError={dbError}
            fetchFirestoreData={() => fetchFirestoreData(currentUser?.uid)}
            activeCompany={activeCompany}
            onAddInvoice={async (inv) => {
              const scopedInv = {
                ...inv,
                companyId: inv.companyId || activeCompany?.id || 'comp_sante',
                companyName: inv.companyName || activeCompany?.companyName || 'Santé.Inc'
              };
              await onAddInvoice(scopedInv);
            }}
            onAddExpense={async (exp) => {
              const scopedExp = {
                ...exp,
                companyId: exp.companyId || activeCompany?.id || 'comp_sante',
                companyName: exp.companyName || activeCompany?.companyName || 'Santé.Inc'
              };
              await onAddExpense(scopedExp);
            }}
            onUpdateInvoice={async (inv) => {
              await onUpdateInvoice(inv);
            }}
            onUpdateInvoiceStatus={async (id, status) => {
              await onUpdateInvoiceStatus(id, status);
            }}
            onDeleteInvoice={async (id) => {
              await onDeleteInvoice(id);
            }}
            onRecordPayment={handleRecordPayment}
            currencySymbol={regionalSettings?.currencySymbol || '$'}
            companyName={companyName}
            triggerToast={triggerToast}
            setScreen={setScreen}
            selectedInvoiceId={selectedInvoiceId}
            setSelectedInvoiceId={setSelectedInvoiceId}
            currentScreen={currentScreen}
            effectivePlan={effectivePlan}
            onOpenUpgradeModal={() => openUpgradeModal()}
          />
        )}

        {/* ======================================= */}
        {/* SCREEN 3: DÉTAIL FACTURE */}
        {/* ======================================= */}
        {currentScreen === 'invoice_detail' && !selectedInvoice && (
          <div className="w-full max-w-4xl mx-auto px-4 py-12 text-center">
            <p className="text-slate-500 font-medium mb-4">Aucune facture sélectionnée ou disponible.</p>
            <button onClick={() => setScreen('invoices')} className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold">
              Retour aux factures
            </button>
          </div>
        )}
        {currentScreen === 'invoice_detail' && selectedInvoice && (
          <div className="w-full max-w-4xl mx-auto px-4 py-4 md:px-6 md:py-6 pb-32 space-y-6">
            {/* Header with Back button and Status Label */}
            <div className="flex items-center justify-between mb-4 border-b border-slate-100 pb-3 no-print">
              <button 
                onClick={() => setScreen('invoices')} 
                className="text-slate-500 hover:text-slate-900 flex items-center gap-1.5 text-xs font-bold transition"
              >
                <ChevronLeft className="w-4 h-4" /> Retour aux factures
              </button>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">État :</span>
                <span className={`text-[10px] uppercase tracking-wide px-2.5 py-0.5 rounded-full font-extrabold ${getStatusBadgeClass(selectedInvoice.status)}`}>
                  {selectedInvoice.status}
                </span>
              </div>
            </div>

            {/* PROFESSIONAL SINGLE-PAGE A4 INVOICE DOCUMENT */}
            <div 
              id="printable-invoice-content"
              className="w-full max-w-3xl mx-auto bg-white border border-slate-200 shadow-lg rounded-[16px] p-5 md:p-7 text-left text-slate-800 flex flex-col font-sans space-y-3.5 relative overflow-hidden"
            >
              {/* Filigrane / Cachet diagonal pour facture Soldée ou Partiellement soldée */}
              {(selectedInvoice.status === 'Payée' || selectedInvoice.status === 'paid' || (selectedInvoice.remainingBalance !== undefined && selectedInvoice.remainingBalance === 0)) && (
                <div 
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-10 overflow-hidden"
                >
                  <div className="transform -rotate-25 border-4 border-emerald-500/35 text-emerald-600/40 font-black text-3xl sm:text-5xl tracking-[0.2em] uppercase px-6 py-2 rounded-2xl shadow-sm">
                    SOLDÉ
                  </div>
                </div>
              )}

              {(selectedInvoice.status === 'Partiellement payée' || selectedInvoice.status === 'partial' || ((selectedInvoice.amountPaid || 0) > 0 && (selectedInvoice.remainingBalance || 0) > 0)) && (
                <div 
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-10 overflow-hidden"
                >
                  <div className="transform -rotate-25 border-4 border-amber-500/35 text-amber-600/40 font-black text-xl sm:text-3xl tracking-widest uppercase px-5 py-2 rounded-2xl shadow-sm text-center">
                    PARTIELLEMENT SOLDÉ
                  </div>
                </div>
              )}

              {/* Decorative top color accent */}
              <div className={`absolute top-0 left-0 right-0 h-1.5 ${selectedInvoice.status === 'Payée' ? 'bg-emerald-500' : 'bg-[#1F6FEB]'}`}></div>

              {/* Header section (Company & Invoice title) */}
              <div className="flex flex-col sm:flex-row justify-between items-start gap-3 border-b border-slate-100 pb-3">
                <div className="space-y-1">
                  {/* Company Logo from dynamic state (no icons or emojis) */}
                  {isSafeImageSrc(companyLogo) ? (
                    <div className="h-10 w-32 flex items-center justify-start overflow-hidden mb-1">
                      <img 
                        src={isSafeImageSrc(companyLogo)} 
                        alt={stripEmojis(companyName)} 
                        className="max-h-full max-w-full object-contain" 
                        onError={(e) => { 
                          (e.target as HTMLImageElement).style.display = 'none';
                        }} 
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  ) : null}
                  <div>
                    <h1 className="text-sm font-black text-slate-900">{stripEmojis(companyName)}</h1>
                    <p className="text-[10px] text-slate-500 leading-snug">{stripEmojis(companyAddress)}</p>
                    <p className="text-[10px] text-slate-500 leading-snug">Tél : {stripEmojis(companyPhone)}</p>
                    <p className="text-[10px] text-slate-400 font-medium leading-snug">NE Canada : {stripEmojis(companyNE)}</p>
                  </div>
                </div>

                <div className="sm:text-right space-y-0.5">
                  <h2 className="text-xl font-black text-slate-900 tracking-tight">FACTURE</h2>
                  <p className="text-xs font-bold text-slate-700">{stripEmojis(selectedInvoice.id)}</p>
                  <div className="text-[10px] text-slate-500 pt-1 space-y-0.5">
                    <p><span className="font-semibold text-slate-400">Date d'émission :</span> {stripEmojis(selectedInvoice.date)}</p>
                    <p><span className="font-semibold text-slate-400">Date d'échéance :</span> {stripEmojis(selectedInvoice.dueDate || selectedInvoice.date)}</p>
                    <p><span className="font-semibold text-slate-400">Province fiscale :</span> {stripEmojis(selectedInvoice.province || 'Québec')}</p>
                  </div>
                </div>
              </div>

              {/* Bill To / Client Section */}
              {(() => {
                const activeClients = activeClientsList;
                const clientObj = activeClients.find(c => c.name === selectedInvoice.clientName);

                return (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50 border border-slate-100/80 rounded-xl p-3">
                    <div>
                      <h3 className="text-[9px] font-extrabold text-slate-400 uppercase tracking-widest mb-0.5">Facturé à :</h3>
                      <p className="text-xs font-black text-slate-900">{stripEmojis(selectedInvoice.clientName)}</p>
                      <p className="text-[10px] text-slate-600 leading-snug mt-0.5">
                        {stripEmojis(clientObj?.address || "Adresse non configurée")}
                      </p>
                      <p className="text-[10px] text-slate-600">
                        {stripEmojis(clientObj?.province || selectedInvoice.province || "Québec")}
                      </p>
                    </div>
                    <div className="md:text-right flex flex-col justify-end text-[10px] text-slate-500 space-y-0.5">
                      {clientObj?.email && (
                        <p><span className="font-semibold text-slate-400">Courriel :</span> {stripEmojis(clientObj.email)}</p>
                      )}
                      {clientObj?.phone && (
                        <p><span className="font-semibold text-slate-400">Téléphone :</span> {stripEmojis(clientObj.phone)}</p>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Description summary block */}
              {selectedInvoice.description && stripEmojis(selectedInvoice.description) && (
                <div className="text-[10px] text-slate-600 bg-slate-50/50 p-2 rounded-lg border border-slate-100 text-left">
                  <p className="font-bold text-slate-400 text-[8px] uppercase tracking-wider mb-0.5">Notes de prestation / Description</p>
                  <p className="leading-snug font-medium">{stripEmojis(selectedInvoice.description)}</p>
                </div>
              )}

              {/* Articles Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                      <th className="py-2 px-3">Description de l'article / service</th>
                      <th className="py-2 px-3 text-center">Quantité</th>
                      <th className="py-2 px-3 text-right">Prix unitaire</th>
                      <th className="py-2 px-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedInvoice.items && selectedInvoice.items.length > 0 ? (
                      selectedInvoice.items.map((it, idx) => (
                        <tr key={idx} className="border-b border-slate-100 last:border-0 text-slate-700">
                          <td className="py-1.5 px-3 font-semibold text-slate-900">{stripEmojis(it.description) || "Prestation de services"}</td>
                          <td className="py-1.5 px-3 text-center font-medium">{it.quantity}</td>
                          <td className="py-1.5 px-3 text-right font-medium">{it.unitPrice.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $</td>
                          <td className="py-1.5 px-3 text-right font-black text-slate-950">{it.total.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $</td>
                        </tr>
                      ))
                    ) : (
                      <tr className="border-b border-slate-100 last:border-0 text-slate-700">
                        <td className="py-1.5 px-3 font-semibold text-slate-900">Prestation de services standard</td>
                        <td className="py-1.5 px-3 text-center font-medium">1</td>
                        <td className="py-1.5 px-3 text-right font-medium">{selectedInvoice.subtotal.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $</td>
                        <td className="py-1.5 px-3 text-right font-black text-slate-950">{selectedInvoice.subtotal.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Taxes Breakdown and Grand Total */}
              <div className="flex flex-col sm:flex-row justify-between items-start gap-3 pt-2.5 border-t border-slate-100">
                <div className="text-[10px] text-slate-500 space-y-0.5 max-w-sm leading-snug">
                  <p className="font-bold text-slate-700">Conditions de paiement :</p>
                  <p>Payable sous 30 jours à réception de la facture.</p>
                  <p>Veuillez effectuer votre paiement par virement de fonds électronique Interac à <strong>contact@startbill.ca</strong> en indiquant le numéro de facture <strong>{stripEmojis(selectedInvoice.id)}</strong>.</p>
                </div>

                <div className="w-full sm:w-64 space-y-1 text-xs">
                  <div className="flex justify-between text-slate-600 font-medium">
                    <span>Sous-total HT</span>
                    <span>{selectedInvoice.subtotal.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $</span>
                  </div>

                  {(() => {
                    const provinceName = selectedInvoice.province || 'Québec';
                    const activeProvince = PROVINCES_TAXES.find(p => p.name === provinceName) || PROVINCES_TAXES[0];
                    const taxRes = calculateTaxes(provinceName, selectedInvoice.subtotal);

                    return (
                      <>
                        {taxRes.gst > 0 && (
                          <div className="flex justify-between text-slate-500">
                            <span>{stripEmojis(activeProvince.gstLabel) || 'GST (5%)'}</span>
                            <span>{taxRes.gst.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $</span>
                          </div>
                        )}
                        {taxRes.pst > 0 && (
                          <div className="flex justify-between text-slate-500">
                            <span>{stripEmojis(activeProvince.pstLabel) || 'PST'}</span>
                            <span>{taxRes.pst.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $</span>
                          </div>
                        )}
                        {taxRes.qst > 0 && (
                          <div className="flex justify-between text-slate-500">
                            <span>{stripEmojis(activeProvince.pstLabel) || 'QST (9.975%)'}</span>
                            <span>{taxRes.qst.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $</span>
                          </div>
                        )}
                        {taxRes.hst > 0 && (
                          <div className="flex justify-between text-slate-500">
                            <span>{stripEmojis(activeProvince.pstLabel) || 'HST'}</span>
                            <span>{taxRes.hst.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $</span>
                          </div>
                        )}

                        {/* Total TTC Standard Facture */}
                        <div className="mt-2 border-t-2 border-slate-200 pt-2 flex justify-between items-center bg-slate-50/80 px-3 py-1.5 rounded-xl border border-slate-100">
                          <span className="text-xs font-black text-slate-800 uppercase tracking-wide">TOTAL TTC :</span>
                          <span className="text-sm font-black text-blue-700">
                            {taxRes.total.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $ {stripEmojis(selectedInvoice.currency || 'CAD')}
                          </span>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* Signature section */}
              <div className="flex justify-between items-end pt-3 border-t border-slate-100">
                <div className="text-[9px] text-slate-400">
                  <p>Facture générée numériquement par l'application StartBill Canada.</p>
                  <p className="mt-0.5">Merci de votre confiance et de votre fidélité commerciale !</p>
                </div>

                <div className="text-right w-40 flex flex-col items-end">
                  <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1">Pour l'entreprise :</span>
                  
                  {/* Real signature or handwritten fallback */}
                  <div className="h-10 w-28 flex items-center justify-center overflow-hidden mb-1 relative border border-slate-100 bg-slate-50/50 rounded-lg p-1">
                    {isSafeImageSrc(companySignature) ? (
                      <img 
                        src={isSafeImageSrc(companySignature)} 
                        alt="Signature" 
                        className="max-h-full max-w-full object-contain" 
                        onError={(e) => { 
                          (e.target as HTMLImageElement).style.display = 'none';
                        }} 
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className="font-cursive text-slate-700 italic font-bold text-sm tracking-wide">{stripEmojis(companyOwner)}</span>
                    )}
                  </div>
                  <div className="w-28 border-t border-slate-300"></div>
                  <p className="text-[10px] text-slate-600 font-bold mt-0.5 text-center w-28">{stripEmojis(companyOwner)}</p>
                </div>
              </div>
            </div>

            {/* ACTION ROW BUTTONS (PDF, EMAIL, WHATSAPP, EDIT, DUPLICATE, DELETE) */}
            <div className="space-y-3 no-print">
            {(() => {
              const trialInfo = getFreeTrialInfo(authUser?.createdAt);
              const canDownloadPdf = checkFeatureAccess(resolvedPlan, 'pdf') || trialInfo.isActive;
              const canUseWhatsappOrSms = checkFeatureAccess(resolvedPlan, 'whatsapp');

              return (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {/* 1. Télécharger PDF */}
                    <button
                      type="button"
                      onClick={() => {
                        if (!canDownloadPdf) {
                          triggerToast('Export PDF réservé au forfait Start ou Pro.');
                          openUpgradeModal('start');
                          return;
                        }
                        handleDownloadPdf(selectedInvoice.id);
                      }}
                      className={`text-xs py-2.5 px-3 rounded-xl font-bold flex items-center justify-center gap-1.5 transition shadow-sm cursor-pointer ${
                        canDownloadPdf
                          ? 'bg-slate-900 hover:bg-slate-800 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-400 border border-slate-200'
                      }`}
                    >
                      {canDownloadPdf ? <Download className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5 text-slate-400" />}
                      <span>PDF</span>
                      {!canDownloadPdf && (
                        <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600 uppercase">Start</span>
                      )}
                    </button>

                    {/* 2. Envoyer par Courriel */}
                    <button
                      type="button"
                      onClick={() => {
                        const activeClients = activeClientsList;
                        const clientObj = activeClients.find(c => c.name === selectedInvoice.clientName);
                        const invoiceUrl = `${window.location.origin}/?invoice=${encodeURIComponent(selectedInvoice.id)}`;
                        const recipient = clientObj?.email || '';
                        setEmailRecipient(recipient);
                        setEmailSubject(`Facture #${selectedInvoice.id} - ${selectedInvoice.clientName}`);
                        setEmailMessage(
                          `Bonjour ${selectedInvoice.clientName},\n\nVeuillez trouver ci-joint le PDF de votre facture #${selectedInvoice.id} d'un montant de ${selectedInvoice.total} $ CAD.\nDate d'échéance : ${selectedInvoice.dueDate || selectedInvoice.date}.\n\nMerci de votre confiance,\n${companyName || 'StartBill'}`
                        );
                        setWhatsappRecipient(clientObj?.phone || '');
                        setWhatsappMessage(
                          `Bonjour ${selectedInvoice.clientName},\n\nVoici votre facture #${selectedInvoice.id} d'un montant de ${selectedInvoice.total} $ CAD émise par ${companyName || 'StartBill'}.\nÉchéance : ${selectedInvoice.dueDate || selectedInvoice.date}.\n\nConsultez votre facture en ligne : ${invoiceUrl}\n\nMerci de procéder au règlement.`
                        );
                        setSendChannel('email');
                        setShowEmailModal(true);
                      }}
                      className="bg-blue-600 hover:bg-blue-700 text-white text-xs py-2.5 px-3 rounded-xl font-bold flex items-center justify-center gap-1.5 transition shadow-sm cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5" /> Courriel
                    </button>

                    {/* 3. Envoyer par WhatsApp */}
                    <button
                      type="button"
                      onClick={() => {
                        if (!canUseWhatsappOrSms) {
                          triggerToast('Envoi WhatsApp réservé au forfait Start ou Pro.');
                          openUpgradeModal('start');
                          return;
                        }
                        const activeClients = activeClientsList;
                        const clientObj = activeClients.find(c => c.name === selectedInvoice.clientName);
                        const invoiceUrl = `${window.location.origin}/?invoice=${encodeURIComponent(selectedInvoice.id)}`;
                        setWhatsappRecipient(clientObj?.phone || '');
                        setWhatsappMessage(
                          `Bonjour ${selectedInvoice.clientName},\n\nVoici votre facture #${selectedInvoice.id} d'un montant de ${selectedInvoice.total} $ CAD émise par ${companyName || 'StartBill'}.\nÉchéance : ${selectedInvoice.dueDate || selectedInvoice.date}.\n\nConsultez votre facture en ligne : ${invoiceUrl}\n\nMerci de procéder au règlement.`
                        );
                        setEmailRecipient(clientObj?.email || '');
                        setEmailSubject(`Facture #${selectedInvoice.id} - ${selectedInvoice.clientName}`);
                        setEmailMessage(
                          `Bonjour ${selectedInvoice.clientName},\n\nVeuillez trouver ci-joint le PDF de votre facture #${selectedInvoice.id} d'un montant de ${selectedInvoice.total} $ CAD.\nDate d'échéance : ${selectedInvoice.dueDate || selectedInvoice.date}.\n\nMerci de votre confiance,\n${companyName || 'StartBill'}`
                        );
                        setSendChannel('whatsapp');
                        setShowEmailModal(true);
                      }}
                      className={`text-xs py-2.5 px-3 rounded-xl font-bold flex items-center justify-center gap-1.5 transition shadow-sm cursor-pointer ${
                        canUseWhatsappOrSms
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-400 border border-slate-200'
                      }`}
                    >
                      {canUseWhatsappOrSms ? <MessageSquare className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5 text-slate-400" />}
                      <span>WhatsApp</span>
                      {!canUseWhatsappOrSms && (
                        <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600 uppercase">Start</span>
                      )}
                    </button>

                    {/* 4. Envoyer par SMS */}
                    <button
                      type="button"
                      onClick={() => {
                        if (!canUseWhatsappOrSms) {
                          triggerToast('Envoi SMS réservé au forfait Start ou Pro.');
                          openUpgradeModal('start');
                          return;
                        }
                        const activeClients = activeClientsList;
                        const clientObj = activeClients.find(c => c.name === selectedInvoice.clientName);
                        const invoiceUrl = `${window.location.origin}/?invoice=${encodeURIComponent(selectedInvoice.id)}`;
                        setWhatsappRecipient(clientObj?.phone || '');
                        setWhatsappMessage(
                          `Bonjour ${selectedInvoice.clientName}, voici le lien de votre facture #${selectedInvoice.id} (${selectedInvoice.total} $ CAD) : ${invoiceUrl} (Échéance : ${selectedInvoice.dueDate || selectedInvoice.date}).`
                        );
                        setSendChannel('sms');
                        setShowEmailModal(true);
                      }}
                      className={`text-xs py-2.5 px-3 rounded-xl font-bold flex items-center justify-center gap-1.5 transition shadow-sm cursor-pointer ${
                        canUseWhatsappOrSms
                          ? 'bg-purple-600 hover:bg-purple-700 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-400 border border-slate-200'
                      }`}
                    >
                      {canUseWhatsappOrSms ? <Smartphone className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5 text-slate-400" />}
                      <span>SMS</span>
                      {!canUseWhatsappOrSms && (
                        <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600 uppercase">Start</span>
                      )}
                    </button>
                  </div>
              );
            })()}

              <div className="grid grid-cols-3 gap-2">
                {/* 3. Modifier la facture (opens creation form with preset variables) */}
                <button
                  onClick={() => {
                    setFormStep(1);
                    setIsEditingInvoice(true);
                    setEditingInvoiceId(selectedInvoice.id);
                    setInvClientName(selectedInvoice.clientName);
                    setInvDate(selectedInvoice.date);
                    setInvSubtotal(selectedInvoice.subtotal.toString());
                    setInvStatus(selectedInvoice.status);
                    setInvProvince(selectedInvoice.province || 'Québec');
                    setInvDueDate(selectedInvoice.dueDate || selectedInvoice.date);
                    setInvCurrency(selectedInvoice.currency || 'CAD');
                    setInvDescription(selectedInvoice.description || '');
                    setInvItems(selectedInvoice.items || [
                      { description: 'Prestation de services', quantity: 1, unitPrice: selectedInvoice.subtotal, total: selectedInvoice.subtotal }
                    ]);
                    setShowNewInvoiceModal(true);
                    triggerToast(`Modification de la facture ${selectedInvoice.id} ouverte !`);
                  }}
                  className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs py-2 px-3 rounded-lg font-medium flex items-center justify-center gap-1.5 transition"
                >
                  <Pencil className="w-3 h-3 text-slate-500" /> Modifier
                </button>

                {/* 4. Dupliquer la facture */}
                <button
                  onClick={() => handleDuplicateInvoice(selectedInvoice)}
                  className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs py-2 px-3 rounded-lg font-medium flex items-center justify-center gap-1.5 transition"
                >
                  <Copy className="w-3 h-3 text-slate-500" /> Dupliquer
                </button>

                {/* 5. Supprimer la facture */}
                <button
                  onClick={() => setShowDeleteInvoiceConfirm(true)}
                  className="bg-rose-50 hover:bg-rose-100 border border-rose-150 text-rose-700 text-xs py-2 px-3 rounded-lg font-medium flex items-center justify-center gap-1.5 transition"
                >
                  <Trash2 className="w-3 h-3 text-rose-500" /> Supprimer
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ======================================= */}
        {/* SCREEN 4: AJOUTER DÉPENSE */}
        {/* ======================================= */}
        {currentScreen === 'add_expense' && (
          <form onSubmit={handleCreateExpenseSubmit} className="flex-1 flex flex-col min-h-0 overflow-y-auto px-4 py-3 pb-28 md:pb-8">
            <div className="flex items-center justify-between mb-4">
              <button
                type="button"
                onClick={() => {
                  setIsEditingExpense(false);
                  setEditingExpenseId(null);
                  setReceiptOcrResult(null);
                  setReceiptOcrError(null);
                  setScreen('expenses');
                }}
                className="text-slate-500 hover:text-slate-900 flex items-center gap-1 text-xs"
              >
                <ChevronLeft className="w-4 h-4" /> Dépenses
              </button>
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                {isEditingExpense ? 'Modifier la dépense' : 'Ajouter une dépense'}
              </h2>
              <div className="w-6"></div>
            </div>

            <div className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm space-y-3.5 mb-4 text-left">
              {/* Receipt OCR quick scan bar */}
              <div className="bg-slate-50 border border-dashed border-blue-200 rounded-xl p-3 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
                      {isScanningReceipt ? (
                        <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
                      ) : (
                        <Camera className="w-4 h-4 text-blue-600" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-slate-900 block">
                        Remplissage automatique par reçu (OCR)
                      </span>
                      <span className="text-[10px] text-slate-500 font-medium block">
                        Importez une photo ou un PDF de reçu payé pour préremplir fournisseur, date, taxes et total.
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {receiptImg && !isScanningReceipt && (
                      <button
                        type="button"
                        onClick={() => runReceiptOcr(receiptImg)}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-blue-400 text-[11px] font-bold text-slate-700 transition cursor-pointer"
                      >
                        Analyser le reçu joint
                      </button>
                    )}
                    <label
                      className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold transition ${
                        isScanningReceipt
                          ? 'bg-slate-200 text-slate-500 cursor-wait'
                          : 'bg-blue-600 hover:bg-blue-700 text-white cursor-pointer shadow-xs'
                      }`}
                    >
                      {isScanningReceipt ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Analyse en cours...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-3.5 h-3.5" />
                          <span>Scanner un reçu</span>
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/*,.pdf"
                        capture="environment"
                        disabled={isScanningReceipt}
                        onChange={handleReceiptScanFileChange}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {receiptOcrError && (
                  <div className="flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-2 text-[11px] text-rose-800">
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                    <span>{receiptOcrError}</span>
                  </div>
                )}

                {receiptOcrResult && !receiptOcrResult.receipt && (
                  <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-2 text-[11px] text-amber-900">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Ce document n’a pas été reconnu comme un reçu payé unique et lisible. Essayez une photo plus nette ou complétez les champs manuellement.
                    </span>
                  </div>
                )}

                {receiptOcrResult && receiptOcrResult.receipt && (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-2 text-[11px] text-emerald-900 space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Données extraites — vérifiez les champs avant d’enregistrer.</span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-emerald-800">
                      <span>Fournisseur : <strong>{receiptOcrResult.vendor || 'Non détecté'}</strong></span>
                      <span>Date : <strong>{receiptOcrResult.date || 'Non détectée'}</strong></span>
                      <span>
                        Total :{' '}
                        <strong>
                          {receiptOcrResult.totalCents !== null
                            ? `${(receiptOcrResult.totalCents / 100).toFixed(2)} ${receiptOcrResult.currency || ''}`.trim()
                            : 'Non détecté'}
                        </strong>
                      </span>
                      <span>
                        Taxes :{' '}
                        <strong>
                          {receiptOcrResult.taxCents !== null
                            ? `${(receiptOcrResult.taxCents / 100).toFixed(2)} ${receiptOcrResult.currency || ''}`.trim()
                            : 'À vérifier'}
                        </strong>
                      </span>
                    </div>
                    {receiptOcrResult.currency && receiptOcrResult.currency !== 'CAD' && (
                      <div className="text-[10px] text-amber-800 font-semibold">
                        Attention : devise détectée ({receiptOcrResult.currency}) différente du CAD. Vérifiez le montant converti.
                      </div>
                    )}
                    {receiptOcrResult.taxCents === null && receiptOcrResult.totalCents !== null && (
                      <div className="text-[10px] text-amber-800 font-semibold">
                        Taxes non clairement imprimées sur le reçu : le montant total a été placé en HT sans estimation.
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Titre de la dépense */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Titre de la dépense</label>
                <input
                  type="text"
                  placeholder="Ex: Logiciels & Abonnements, Frais de déplacement..."
                  value={newExpenseTitle}
                  onChange={(e) => setNewExpenseTitle(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>

              {/* Category selector */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Catégorie</label>
                <select
                  id="select-expense-category"
                  value={newExpenseCategory}
                  onChange={(e) => setNewExpenseCategory(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white"
                >
                  <option value="Logiciels">Logiciels & SaaS</option>
                  <option value="Transport">Transport & Véhicule</option>
                  <option value="Téléphone / Internet">Téléphone / Internet</option>
                  <option value="Publicité">Publicité & Marketing</option>
                  <option value="Fournitures de bureau">Fournitures de bureau</option>
                  <option value="Repas d'affaires">Repas d'affaires (50%)</option>
                  <option value="Assurance">Assurance commerciale</option>
                  <option value="Autres">Autres dépenses</option>
                </select>
              </div>

              {/* Provider field */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Fournisseur / Bénéficiaire *</label>
                <input
                  id="input-expense-provider"
                  type="text"
                  required
                  placeholder="Ex: Google Ads, Bell, Adobe..."
                  value={newExpenseProvider}
                  onChange={(e) => setNewExpenseProvider(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>

              {/* Date & Province fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Date de la dépense *</label>
                  <input
                    id="input-expense-date"
                    type="date"
                    required
                    value={newExpenseDate}
                    onChange={(e) => setNewExpenseDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Province fiscale *</label>
                  <select
                    value={newExpenseProvince}
                    onChange={(e) => {
                      const prov = e.target.value;
                      setNewExpenseProvince(prov);
                      recalculateExpenseTaxes(newExpenseAmountHt, prov);
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white"
                  >
                    <option value="Québec">Québec (TPS 5% + TVQ 9.975%)</option>
                    <option value="Ontario">Ontario (TVH 13%)</option>
                    <option value="Alberta">Alberta (TPS 5%)</option>
                    <option value="Colombie-Britannique">Colombie-Britannique (TPS 5% + TVP 7%)</option>
                    <option value="Manitoba">Manitoba (TPS 5% + TVP 7%)</option>
                    <option value="Saskatchewan">Saskatchewan (TPS 5% + TVP 6%)</option>
                    <option value="Nouvelle-Écosse">Nouvelle-Écosse (TVH 14%)</option>
                    <option value="Nouveau-Brunswick">Nouveau-Brunswick (TVH 15%)</option>
                    <option value="Terre-Neuve-et-Labrador">Terre-Neuve-et-Labrador (TVH 15%)</option>
                    <option value="Île-du-Prince-Édouard">Île-du-Prince-Édouard (TVH 15%)</option>
                    <option value="Territoires">Territoires (TPS 5%)</option>
                  </select>
                </div>
              </div>

              {/* Amounts section (HT, TPS, TVQ) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                    Montant hors taxes (HT) *
                  </label>
                  <div className="relative">
                    <input
                      id="input-expense-amount-ht"
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      placeholder="0.00"
                      value={newExpenseAmountHt}
                      onChange={(e) => {
                        const raw = parseFloat(e.target.value);
                        const val = isNaN(raw) ? '' : Math.max(0, raw).toString();
                        setNewExpenseAmountHt(val);
                        recalculateExpenseTaxes(val, newExpenseProvince);
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-2.5 pr-8 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white text-right font-bold"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-bold">$</span>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      TPS/TVH payée
                    </label>
                    <span className="text-[9px] text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.2 rounded">auto</span>
                  </div>
                  <div className="relative">
                    <input
                      id="input-expense-tps"
                      type="number"
                      step="0.01"
                      min="0"
                      value={newExpenseTps}
                      onChange={(e) => {
                        const raw = parseFloat(e.target.value);
                        setNewExpenseTps(isNaN(raw) ? '0.00' : Math.max(0, raw).toFixed(2));
                      }}
                      placeholder="0.00"
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-2.5 pr-8 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white text-right"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-bold">$</span>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      {newExpenseProvince === 'Québec' ? 'TVQ (9.975%)' : 'TVP / Prov.'}
                    </label>
                    <span className="text-[9px] text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.2 rounded">auto</span>
                  </div>
                  <div className="relative">
                    <input
                      id="input-expense-tvq"
                      type="number"
                      step="0.01"
                      min="0"
                      value={newExpenseTvq}
                      onChange={(e) => {
                        const raw = parseFloat(e.target.value);
                        setNewExpenseTvq(isNaN(raw) ? '0.00' : Math.max(0, raw).toFixed(2));
                      }}
                      placeholder="0.00"
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-2.5 pr-8 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white text-right"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-bold">$</span>
                  </div>
                </div>
              </div>

              {/* Déductible à 100% Switch */}
              <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <div>
                  <span className="text-xs font-bold text-slate-800 block">Dépense déductible fiscalement à 100%</span>
                  <span className="text-[10px] text-slate-500 font-medium">Donne droit au remboursement des taxes payées (CTI & RTI)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setNewExpenseDeductible(!newExpenseDeductible)}
                  className={`w-11 h-6 flex items-center rounded-full p-1 cursor-pointer transition-colors ${
                    newExpenseDeductible ? 'bg-emerald-600 justify-end' : 'bg-slate-300 justify-start'
                  }`}
                >
                  <span className="bg-white w-4 h-4 rounded-full shadow-md transform transition-transform" />
                </button>
              </div>

              {/* Total calculated display with complete breakdown */}
              <div className="bg-blue-50/70 border border-blue-200/80 rounded-xl p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Montant Hors Taxes (HT) :</span>
                  <span className="font-bold text-slate-800">$ {(parseFloat(newExpenseAmountHt) || 0).toFixed(2)} CAD</span>
                </div>
                {parseFloat(newExpenseTps) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>TPS / TVH calculée :</span>
                    <span className="font-semibold text-slate-700">$ {(parseFloat(newExpenseTps) || 0).toFixed(2)} CAD</span>
                  </div>
                )}
                {newExpenseProvince === 'Québec' && parseFloat(newExpenseTvq) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>TVQ (9.975%) calculée :</span>
                    <span className="font-semibold text-slate-700">$ {(parseFloat(newExpenseTvq) || 0).toFixed(2)} CAD</span>
                  </div>
                )}
                {newExpenseProvince !== 'Québec' && parseFloat(newExpenseTvq) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>TVP / Taxe provinciale :</span>
                    <span className="font-semibold text-slate-700">$ {(parseFloat(newExpenseTvq) || 0).toFixed(2)} CAD</span>
                  </div>
                )}
                <div className="border-t border-blue-200 pt-2 flex justify-between items-center text-sm font-black text-slate-900">
                  <span>TOTAL TTC :</span>
                  <span className="text-blue-700 font-black text-base">
                    $ {((parseFloat(newExpenseAmountHt) || 0) + (parseFloat(newExpenseTps) || 0) + (parseFloat(newExpenseTvq) || 0)).toFixed(2)} CAD
                  </span>
                </div>
              </div>

              {/* Payment method */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Méthode de paiement</label>
                <select
                  value={newExpensePayment}
                  onChange={(e) => setNewExpensePayment(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white"
                >
                  <option value="Carte bancaire">Carte bancaire / Débit</option>
                  <option value="Carte de crédit">Carte de crédit d'entreprise</option>
                  <option value="Virement Interac">Virement Interac / Bancaire</option>
                  <option value="Comptant">Comptant (Cash)</option>
                  <option value="Prélèvement automatique">Prélèvement automatique</option>
                </select>
              </div>

              {/* Receipt File upload */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Justificatif / Reçu (Photo ou document)</label>
                <div className="flex items-center gap-3">
                  <label className="flex-1 bg-white hover:bg-slate-50 border border-dashed border-slate-300 hover:border-blue-500 rounded-lg px-3 py-2.5 text-center cursor-pointer flex flex-col items-center justify-center gap-1 transition">
                    <Upload className="w-4 h-4 text-slate-400" />
                    <span className="text-[10px] font-medium text-slate-600">
                      {receiptImg ? "Reçu attaché (Changer)" : "Joindre un reçu (Photo / PDF)"}
                    </span>
                    <input type="file" accept="image/*,.pdf" onChange={handleFileChange} className="hidden" />
                  </label>
                  {receiptImg && (
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="relative w-12 h-12 rounded-lg border border-slate-200 overflow-hidden shadow-sm flex-shrink-0">
                        {isSafeImageSrc(receiptImg) && (
                          <img src={isSafeImageSrc(receiptImg)} alt="Receipt preview" className="w-full h-full object-cover" />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setReceiptImg(null);
                            setReceiptOcrResult(null);
                            setReceiptOcrError(null);
                          }}
                          className="absolute top-0 right-0 bg-slate-900/60 hover:bg-slate-900 text-white rounded-bl-lg p-0.5"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Optional Notes */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Notes (optionnel)</label>
                <textarea
                  placeholder="Ex: Essence pour déplacement client"
                  value={newExpenseNotes}
                  onChange={(e) => setNewExpenseNotes(e.target.value)}
                  rows={2}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white"
                ></textarea>
              </div>
            </div>

            <div className="sticky bottom-[56px] md:bottom-0 z-30 -mx-4 px-4 py-3 bg-slate-50/95 backdrop-blur-sm border-t border-slate-200 mt-4">
              <button
                type="submit"
                className="bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white text-sm sm:text-xs font-bold min-h-[44px] py-2.5 px-4 rounded-xl shadow-md text-center transition w-full cursor-pointer"
              >
                {isEditingExpense ? 'Enregistrer les modifications' : 'Enregistrer la dépense'}
              </button>
            </div>
          </form>
        )}

        {/* ======================================= */}
        {/* SCREEN 5: DÉPENSES */}
        {/* ======================================= */}
        {currentScreen === 'expenses' && (
          <ExpensesPage
            expenses={activeExpensesList}
            dbLoading={dbLoading}
            dbError={dbError}
            fetchFirestoreData={() => fetchFirestoreData(currentUser?.uid)}
            activeCompany={activeCompany}
            onAddExpense={async (exp) => {
              const scopedExp = {
                ...exp,
                companyId: exp.companyId || activeCompany?.id || 'comp_sante',
                companyName: exp.companyName || activeCompany?.companyName || 'Santé.Inc'
              };
              await onAddExpense(scopedExp);
            }}
            onUpdateExpense={async (exp) => {
              await onUpdateExpense(exp);
            }}
            onDeleteExpense={async (id) => {
              await onDeleteExpense(id);
            }}
            triggerToast={triggerToast}
            setScreen={setScreen}
          />
        )}

        {/* ======================================= */}
        {/* ======================================= */}
        {/* SCREEN: 2. ANALYSE DÉTAILLÉE */}
        {/* ======================================= */}
        {currentScreen === 'financial_health' && (
          <ProtectedFeature
            plan="pro"
            feature="financial_analysis"
            currentPlan={resolvedPlan}
            onUpgradeClick={() => openUpgradeModal('pro')}
          >
            <DetailedAnalysisPage
              triggerToast={triggerToast}
              setScreen={setScreen}
              currentUser={currentUser}
              currentRegion={currentRegion}
              currency={REGIONS[currentRegion]?.currency || 'CAD'}
              invoices={activeInvoicesList}
              expenses={activeExpensesList}
              clients={activeClientsList}
              activeCompany={activeCompany}
            />
          </ProtectedFeature>
        )}

        {/* ======================================= */}
        {/* SCREEN: CONSEILLER AI (ASSISTANT INTELLIGENT) */}
        {/* ======================================= */}
        {currentScreen === 'ai_advisor' && (
          <ProtectedFeature
            plan="pro"
            feature="ai_advisor"
            currentPlan={resolvedPlan}
            onUpgradeClick={() => openUpgradeModal('pro')}
          >
            <AiAdvisorPage
              setScreen={setScreen}
              triggerToast={triggerToast}
              invoices={activeInvoicesList}
              expenses={activeExpensesList}
              clients={activeClientsList}
              activeCompany={activeCompany}
              currency={REGIONS[currentRegion]?.currency || 'CAD'}
            />
          </ProtectedFeature>
        )}

        {/* ======================================= */}
        {/* SCREEN: 3. ALERTES FINANCIÈRES */}
        {/* ======================================= */}
        {currentScreen === 'financial_alerts' && (
          <div className="flex-1 flex flex-col overflow-y-auto bg-slate-50/50 p-3 sm:p-6 min-h-screen">
            <ProtectedFeature
              plan="pro"
              feature="fiscal_alerts"
              currentPlan={resolvedPlan}
              onUpgradeClick={() => openUpgradeModal('pro')}
            >
              <FinancialAlertsPage
                setScreen={setScreen}
                triggerToast={triggerToast}
                invoices={activeInvoicesList}
                expenses={activeExpensesList}
                clients={activeClientsList}
                activeCompany={activeCompany}
                currency={REGIONS[currentRegion]?.currency || 'CAD'}
              />
            </ProtectedFeature>
          </div>
        )}

        {/* ======================================= */}
        {/* SCREEN: 4. TENDANCES */}
        {/* ======================================= */}
        {currentScreen === 'financial_trends' && (
          <div className="flex-1 flex flex-col overflow-y-auto bg-slate-50/50 p-3 sm:p-6 min-h-screen">
            <ProtectedFeature
              plan="pro"
              feature="financial_analysis"
              currentPlan={resolvedPlan}
              onUpgradeClick={() => openUpgradeModal('pro')}
            >
              <FinancialTrendsPage
                setScreen={setScreen}
                triggerToast={triggerToast}
              />
            </ProtectedFeature>
          </div>
        )}

        {/* ======================================= */}
        {/* SCREEN: 5. PRÉVISIONS */}
        {/* ======================================= */}
        {currentScreen === 'financial_forecasts' && (
          <div className="flex-1 flex flex-col overflow-y-auto bg-slate-50/50 p-3 sm:p-6 min-h-screen">
            <ProtectedFeature
              plan="pro"
              feature="financial_analysis"
              currentPlan={resolvedPlan}
              onUpgradeClick={() => openUpgradeModal('pro')}
            >
              <FinancialForecastsPage
                setScreen={setScreen}
                triggerToast={triggerToast}
                invoices={activeInvoicesList}
                expenses={activeExpensesList}
                clients={activeClientsList}
                activeCompany={activeCompany}
                currency={REGIONS[currentRegion]?.currency || 'CAD'}
              />
            </ProtectedFeature>
          </div>
        )}

        {/* ======================================= */}
        {/* SCREEN: 6. HISTORIQUE DES ÉVALUATIONS */}
        {/* ======================================= */}
        {currentScreen === 'financial_history' && (
          <div className="flex-1 flex flex-col overflow-y-auto bg-slate-50/50 p-3 sm:p-6 min-h-screen">
            <ProtectedFeature
              plan="pro"
              feature="financial_analysis"
              currentPlan={resolvedPlan}
              onUpgradeClick={() => openUpgradeModal('pro')}
            >
              <FinancialHistoryPage
                setScreen={setScreen}
                triggerToast={triggerToast}
                invoices={activeInvoicesList}
                expenses={activeExpensesList}
                clients={activeClientsList}
              />
            </ProtectedFeature>
          </div>
        )}

        {/* ======================================= */}
        {/* SCREEN 7: DÉTAIL DÉPENSE */}
        {/* ======================================= */}
        {currentScreen === 'expense_detail' && !selectedExpense && (
          <div className="flex-1 flex flex-col px-4 py-12 text-center">
            <p className="text-slate-500 font-medium mb-4">Aucune dépense sélectionnée ou disponible.</p>
            <button onClick={() => setScreen('expenses')} className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold self-center">
              Retour aux dépenses
            </button>
          </div>
        )}
        {currentScreen === 'expense_detail' && selectedExpense && (
          <div className="flex-1 flex flex-col overflow-y-auto px-4 py-3 pb-20">
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <button onClick={() => setScreen('expenses')} className="text-slate-500 hover:text-slate-900 flex items-center gap-1 text-xs">
                <ChevronLeft className="w-4 h-4" /> Dépenses
              </button>
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wide">Détail de la dépense</h2>
              <div className="w-6"></div>
            </div>

            <div className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm mb-4">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center text-sm font-bold text-blue-600">
                  {selectedExpense.category.slice(0, 2)}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">{selectedExpense.category}</h3>
                  <div className="text-[10px] text-slate-400">{selectedExpense.date}</div>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Fournisseur</span>
                  <span className="font-bold text-slate-950">{selectedExpense.provider}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Montant (HT)</span>
                  <span className="font-semibold text-slate-950">$ {selectedExpense.amountHt.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">TPS / TVH</span>
                  <span className="font-medium text-slate-700">$ {selectedExpense.tps.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between border-t border-slate-100 pt-2 font-bold text-sm text-slate-900">
                  <span>Total</span>
                  <span>$ {selectedExpense.total.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} CAD</span>
                </div>
                <div className="flex justify-between border-t border-slate-50 pt-2">
                  <span className="text-slate-500">Méthode de paiement</span>
                  <span className="font-medium text-slate-800">{selectedExpense.paymentMethod}</span>
                </div>
              </div>
            </div>

            {/* Receipt Preview */}
            <div className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm mb-4">
              <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-2">Justificatif numérisé</h4>
              {isSafeImageSrc(selectedExpense.receiptUrl || receiptImg) ? (
                <div className="border border-slate-100 rounded-lg overflow-hidden max-h-36 flex items-center justify-center bg-slate-50 relative group">
                  <img src={isSafeImageSrc(selectedExpense.receiptUrl || receiptImg)} alt="Receipt image" className="object-contain max-h-36 w-full" />
                </div>
              ) : (
                <div className="border-2 border-dashed border-slate-200 rounded-lg py-4 text-center bg-slate-50 text-[11px] text-slate-400">
                  Aucune photo associée à cette dépense.
                </div>
              )}
            </div>

            {/* Optional Notes */}
            {selectedExpense.notes && (
              <div className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm mb-4">
                <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Notes</h4>
                <p className="text-xs text-slate-700 italic">"{selectedExpense.notes}"</p>
              </div>
            )}

            {/* Actions */}
            <div className="grid grid-cols-2 gap-2 mb-4">
              <button
                type="button"
                onClick={() => {
                  setIsEditingExpense(true);
                  setEditingExpenseId(selectedExpense.id);
                  setNewExpenseCategory(selectedExpense.category);
                  setNewExpenseProvider(selectedExpense.provider);
                  setNewExpenseDate(selectedExpense.date);
                  setNewExpenseAmountHt(selectedExpense.amountHt.toString());
                  setNewExpenseTps(selectedExpense.tps.toString());
                  setNewExpensePayment(selectedExpense.paymentMethod);
                  setNewExpenseNotes(selectedExpense.notes || '');
                  setReceiptImg(selectedExpense.receiptUrl || null);
                  setScreen('add_expense');
                  triggerToast('Modification de la dépense activée !');
                }}
                className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs py-2 px-3 rounded-lg font-medium text-center transition"
              >
                Modifier
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await onDeleteExpense(selectedExpense.id);
                    triggerToast(`Dépense supprimée !`);
                    setScreen('expenses');
                  } catch {
                    triggerToast('Erreur lors de la suppression de la dépense.');
                  }
                }}
                className="bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs py-2 px-3 rounded-lg font-medium text-center transition"
              >
                Supprimer
              </button>
            </div>
          </div>
        )}

        {/* ======================================= */}
        {/* SCREEN 8: RÉSUMÉ MENSUEL */}
        {/* ======================================= */}
        {currentScreen === 'monthly_summary' && (
          <ProtectedFeature
            plan="pro"
            feature="financial_analysis"
            currentPlan={resolvedPlan}
            onUpgradeClick={() => openUpgradeModal('pro')}
          >
            <div className="flex-1 flex flex-col overflow-y-auto px-4 py-3 pb-20">
              <h1 className="text-[18px] font-bold text-slate-900 mb-2">Résumé mensuel</h1>

              <div className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between text-xs font-medium text-slate-700 shadow-sm mb-4">
                <span>Mai 2026</span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </div>

              {/* Summary Numbers */}
              <div className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm space-y-3 mb-4">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Revenus encaissés</span>
                  <span className="font-bold text-slate-950">$ {revenuesEncaissees.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Dépenses admissibles</span>
                  <span className="font-bold text-slate-950">$ {depensesAdmissibles.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between text-xs border-t border-slate-100 pt-2.5 font-bold text-slate-900">
                  <span>Bénéfice net</span>
                  <span>$ {beneficeNet.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between text-xs text-emerald-700">
                  <span>Marge bénéficiaire</span>
                  <span className="font-bold">{((beneficeNet / revenuesEncaissees) * 100).toFixed(1)}%</span>
                </div>
              </div>

              {/* Repartition des dépenses (Pie / Donut) */}
              <div className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm mb-4">
                <h3 className="text-xs font-bold text-slate-900 mb-3 uppercase tracking-wider">Répartition des dépenses</h3>
                
                {/* Custom SVG Donut Chart */}
                <div className="relative w-32 h-32 mx-auto mb-4 flex items-center justify-center">
                  <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                    {/* Transport: 22% */}
                    <circle cx="18" cy="18" r="15.915" fill="none" stroke="#2563eb" strokeWidth="3.2" strokeDasharray="22 78" strokeDashoffset="0" />
                    {/* Publicité: 18% */}
                    <circle cx="18" cy="18" r="15.915" fill="none" stroke="#eab308" strokeWidth="3.2" strokeDasharray="18 82" strokeDashoffset="-22" />
                    {/* Logiciels: 14% */}
                    <circle cx="18" cy="18" r="15.915" fill="none" stroke="#a855f7" strokeWidth="3.2" strokeDasharray="14 86" strokeDashoffset="-40" />
                    {/* Fournitures: 12% */}
                    <circle cx="18" cy="18" r="15.915" fill="none" stroke="#06b6d4" strokeWidth="3.2" strokeDasharray="12 88" strokeDashoffset="-54" />
                    {/* Téléphone / Internet: 10% */}
                    <circle cx="18" cy="18" r="15.915" fill="none" stroke="#ec4899" strokeWidth="3.2" strokeDasharray="10 90" strokeDashoffset="-66" />
                    {/* Autres: 24% */}
                    <circle cx="18" cy="18" r="15.915" fill="none" stroke="#64748b" strokeWidth="3.2" strokeDasharray="24 76" strokeDashoffset="-76" />
                  </svg>
                  <div className="absolute text-center">
                    <span className="text-[10px] text-slate-400 font-bold block uppercase">Total</span>
                    <span className="text-xs font-black text-slate-900">$ {depensesAdmissibles.toLocaleString('fr-CA', { maximumFractionDigits: 0 })}</span>
                  </div>
                </div>

                {/* Legends */}
                <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[10px]">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-600 flex-shrink-0"></span>
                    <span className="text-slate-600 truncate">Transport (22%)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-yellow-500 flex-shrink-0"></span>
                    <span className="text-slate-600 truncate">Publicité (18%)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-purple-500 flex-shrink-0"></span>
                    <span className="text-slate-600 truncate">Logiciels (14%)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-cyan-500 flex-shrink-0"></span>
                    <span className="text-slate-600 truncate">Fournitures (12%)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-pink-500 flex-shrink-0"></span>
                    <span className="text-slate-600 truncate">Téléphone (10%)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-500 flex-shrink-0"></span>
                    <span className="text-slate-600 truncate">Autres (24%)</span>
                  </div>
                </div>
              </div>

              <button
                onClick={() => setScreen('expenses')}
                className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold py-2 px-4 rounded-xl shadow-sm text-center transition w-full"
              >
                Voir toutes les dépenses
              </button>
            </div>
          </ProtectedFeature>
        )}

        {/* ======================================= */}
        {/* SCREEN 9: PRÉPARATION IMPÔTS */}
        {/* ======================================= */}
        {currentScreen === 'tax_prep' && (
          <ProtectedFeature
            plan="pro"
            feature="tax_prep"
            currentPlan={resolvedPlan}
            onUpgradeClick={() => openUpgradeModal('pro')}
          >
            {(() => {
          // Dynamic calculation based on selectedTaxPeriod
          let taxRev = 145230.00;
          let taxExp = 62450.00;
          let taxNet = 82780.00;
          let taxRemit = taxesToRemit;

          // Compute dynamic modifications by user from live state to show feedback when adding things
          const addedInvoicesSum = invoices.reduce((s, inv) => {
            const isNew = !['FACT-2026-045', 'FACT-2026-044', 'FACT-2026-043', 'FACT-2026-042', 'FACT-2026-041', 'FACT-2026-040'].includes(inv.id);
            return isNew && inv.status === 'Payée' ? s + inv.total : s;
          }, 0);

          const addedExpensesSum = expenses.reduce((s, exp) => {
            const isNew = !['EXP-001', 'EXP-002', 'EXP-003', 'EXP-004', 'EXP-005', 'EXP-006', 'EXP-007'].includes(exp.id);
            return isNew ? s + exp.total : s;
          }, 0);

          if (selectedTaxPeriod === 'Année 2026') {
            taxRev = 145230.00 + addedInvoicesSum;
            taxExp = 62450.00 + addedExpensesSum;
            taxNet = taxRev - taxExp;
            taxRemit = Math.max(0, 3120.00 + (addedInvoicesSum * 0.14975) - (addedExpensesSum * 0.05));
          } else if (selectedTaxPeriod === 'Trimestre 2 2026') {
            taxRev = 41530.00 + addedInvoicesSum;
            taxExp = 16282.00 + addedExpensesSum;
            taxNet = taxRev - taxExp;
            taxRemit = Math.max(0, 3960.00 + (addedInvoicesSum * 0.14975) - (addedExpensesSum * 0.05));
          } else if (selectedTaxPeriod === 'Trimestre 1 2026') {
            taxRev = 53400.00;
            taxExp = 21500.00;
            taxNet = taxRev - taxExp;
            taxRemit = 4920.00;
          } else if (selectedTaxPeriod === 'Mai 2026') {
            const maiPaidInvoicesSum = invoices
              .filter(inv => inv.status === 'Payée' && inv.date.includes('-05-'))
              .reduce((sum, inv) => sum + inv.total, 0);
            const maiExpensesSum = expenses
              .filter(exp => exp.date.includes('-05-'))
              .reduce((sum, exp) => sum + exp.total, 0);

            taxRev = Math.max(0, 23030.00 + (maiPaidInvoicesSum - 2400.00));
            taxExp = Math.max(0, 9082.00 + (maiExpensesSum - 768.00));
            taxNet = taxRev - taxExp;

            const maiInvoiceTaxes = invoices
              .filter(inv => inv.date.includes('-05-') && inv.status === 'Payée')
              .reduce((sum, inv) => sum + inv.tps + inv.tvq, 0);
            const maiExpenseTaxes = expenses
              .filter(exp => exp.date.includes('-05-'))
              .reduce((sum, exp) => sum + exp.tps, 0);

            taxRemit = Math.max(0, 2210.00 + (maiInvoiceTaxes - 149.75) - (maiExpenseTaxes - 37.00));
          } else if (selectedTaxPeriod === 'Avril 2026') {
            const avrPaidInvoicesSum = invoices
              .filter(inv => inv.status === 'Payée' && inv.date.includes('-04-'))
              .reduce((sum, inv) => sum + inv.total, 0);
            const avrExpensesSum = expenses
              .filter(exp => exp.date.includes('-04-'))
              .reduce((sum, exp) => sum + exp.total, 0);

            taxRev = Math.max(0, 18500.00 + avrPaidInvoicesSum);
            taxExp = Math.max(0, 7200.00 + avrExpensesSum);
            taxNet = taxRev - taxExp;

            const avrInvoiceTaxes = invoices
              .filter(inv => inv.date.includes('-04-') && inv.status === 'Payée')
              .reduce((sum, inv) => sum + inv.tps + inv.tvq, 0);
            const avrExpenseTaxes = expenses
              .filter(exp => exp.date.includes('-04-'))
              .reduce((sum, exp) => sum + exp.tps, 0);

            taxRemit = Math.max(0, 1750.00 + avrInvoiceTaxes - avrExpenseTaxes);
          } else if (selectedTaxPeriod === 'Mars 2026') {
            taxRev = 19800.00;
            taxExp = 8100.00;
            taxNet = taxRev - taxExp;
            taxRemit = 1820.00;
          } else if (selectedTaxPeriod === 'Février 2026') {
            taxRev = 17400.00;
            taxExp = 6900.00;
            taxNet = taxRev - taxExp;
            taxRemit = 1610.00;
          } else if (selectedTaxPeriod === 'Janvier 2026') {
            taxRev = 16200.00;
            taxExp = 6500.00;
            taxNet = taxRev - taxExp;
            taxRemit = 1490.00;
          } else if (selectedTaxPeriod === 'Année 2025') {
            taxRev = 128450.00;
            taxExp = 52120.00;
            taxNet = taxRev - taxExp;
            taxRemit = 11840.00;
          } else if (selectedTaxPeriod === 'Année 2024') {
            taxRev = 112600.00;
            taxExp = 44800.00;
            taxNet = taxRev - taxExp;
            taxRemit = 10390.00;
          }

          const taxEstimated = Math.max(0, taxNet * 0.20);
          const taxSavingsRecommended = taxRemit + taxEstimated;

          const isAnnual = selectedTaxPeriod.includes('Année');
          const isQuarterly = selectedTaxPeriod.includes('Trimestre');

          return (
            <div className="flex-1 flex flex-col overflow-y-auto px-4 py-3 pb-20">
              <h1 className="text-[18px] font-bold text-slate-900 mb-2">Préparation impôts</h1>

              {/* Dynamic Interactive Period Selector Dropdown */}
              <div className="relative bg-white border border-slate-200/80 rounded-xl px-3 py-2 flex items-center justify-between text-xs font-semibold text-slate-700 shadow-xs mb-4 cursor-pointer hover:border-slate-300 transition">
                <select
                  id="select-tax-period-filter"
                  value={selectedTaxPeriod}
                  onChange={(e) => {
                    setSelectedTaxPeriod(e.target.value);
                    triggerToast(`Période fiscale : ${e.target.value}`);
                  }}
                  className="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10"
                >
                  <option value="Année 2026">Année 2026 (En cours)</option>
                  <option value="Trimestre 2 2026">Trimestre 2 2026</option>
                  <option value="Trimestre 1 2026">Trimestre 1 2026</option>
                  <option value="Mai 2026">Mai 2026</option>
                  <option value="Avril 2026">Avril 2026</option>
                  <option value="Mars 2026">Mars 2026</option>
                  <option value="Février 2026">Février 2026</option>
                  <option value="Janvier 2026">Janvier 2026</option>
                  <option value="Année 2025">Année 2025 (Déclarée)</option>
                  <option value="Année 2024">Année 2024 (Déclarée)</option>
                </select>
                <span className="truncate text-blue-700 font-semibold flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5 text-blue-600" />
                  {selectedTaxPeriod} {selectedTaxPeriod === 'Année 2026' ? '(En cours)' : (['Année 2025', 'Année 2024'].includes(selectedTaxPeriod) ? '(Déclarée)' : '')}
                </span>
                <ChevronDown className="w-4 h-4 text-slate-400 flex-shrink-0" />
              </div>

              {/* Period figures summary card */}
              <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-sm mb-4 space-y-3.5 text-xs">
                {/* Revenue row */}
                <div className="flex justify-between items-center py-2.5 px-3.5 rounded-xl bg-slate-50/80 hover:bg-slate-100/80 border border-slate-100/80 transition">
                  <span className="text-slate-600 font-semibold">{isAnnual ? 'Revenus annuels' : isQuarterly ? 'Revenus trimestriels' : 'Revenus mensuels'}</span>
                  <span className="font-extrabold text-slate-900 text-xs">$ {taxRev.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>

                {/* Expense row */}
                <div className="flex justify-between items-center py-2.5 px-3.5 rounded-xl bg-slate-50/40 hover:bg-slate-100/50 border border-slate-100/60 transition">
                  <span className="text-slate-600 font-semibold">Dépenses admissibles</span>
                  <span className="font-extrabold text-slate-900 text-xs">$ {taxExp.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>

                {/* Net Profit row - Highlighted with emphasis */}
                <div className="flex justify-between items-center py-3.5 px-4 rounded-xl bg-slate-950 text-white font-bold shadow-md border border-slate-800 transition">
                  <span className="text-slate-300 font-bold text-xs flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                    Bénéfice net
                  </span>
                  <span className="text-base font-black text-emerald-400 tracking-tight">$ {taxNet.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>

                {/* Estimated tax band - Soigné avec coins arrondis et padding généreux */}
                <div className="flex justify-between items-center bg-gradient-to-r from-amber-50 via-amber-50/90 to-amber-100/60 border border-amber-200/90 text-amber-950 p-4 rounded-2xl shadow-xs mt-2">
                  <span className="font-bold text-xs flex items-center gap-2 text-amber-900">
                    <Percent className="w-4 h-4 text-amber-600" />
                    Impôt estimé (20%)
                  </span>
                  <span className="font-black text-base text-amber-950">$ {taxEstimated.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              </div>

              {/* Recommendation card */}
              <div className="bg-gradient-to-br from-emerald-500/10 via-teal-500/5 to-emerald-500/15 border border-emerald-500/20 rounded-2xl p-5 shadow-sm text-center mb-4 relative overflow-hidden backdrop-blur-xs">
                <div className="flex items-center justify-center gap-2 mb-2">
                  <PiggyBank className="w-4.5 h-4.5 text-emerald-700" />
                  <span className="text-[11px] font-black text-emerald-900 uppercase tracking-wider">
                    Montant recommandé à mettre de côté
                  </span>
                </div>
                <div className="text-2xl md:text-3xl font-black text-emerald-950 tracking-tight">$ {taxSavingsRecommended.toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              </div>

              {/* Taxes nettes à remettre */}
              <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs mb-4 text-xs">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 flex-shrink-0">
                      <Receipt className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="font-bold text-slate-900 block text-xs">Taxes nettes à remettre</span>
                      <span className="text-[10px] font-medium text-slate-400">
                        {currentRegion === 'canada' 
                          ? 'TPS / TVH / TVQ (ARC & MRQ)' 
                          : `${getRegionalTaxConfig(currentRegion).taxName || 'TVA'} (Déclaration locale)`}
                      </span>
                    </div>
                  </div>
                  <span className="text-base font-black text-slate-900">
                    {taxRemit.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {REGIONS[currentRegion]?.currencySymbol || '$'}
                  </span>
                </div>
              </div>

              {/* Actions */}
              <div className="space-y-2.5 mb-4">
                <button
                  type="button"
                  onClick={() => triggerToast(`Dossier fiscal pour ${selectedTaxPeriod} partagé avec votre comptable par courriel !`)}
                  className="w-full h-10 bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white text-xs font-bold rounded-xl flex items-center justify-center gap-2 transition duration-150 shadow-xs shadow-blue-500/10 cursor-pointer"
                >
                  <Mail className="w-4 h-4" />
                  <span>Envoyer à mon comptable</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => triggerDownloadCSV(`Startbill_impots_resume_${selectedTaxPeriod.replace(/ /g, '_')}.csv`, `Metric,Amount\nRevenus,${taxRev.toFixed(2)}\nDepenses admissibles,${taxExp.toFixed(2)}\nBenefice net,${taxNet.toFixed(2)}\nImpot estime,${taxEstimated.toFixed(2)}\nTaxes a remettre,${taxRemit.toFixed(2)}`)}
                    className="w-full h-10 bg-white hover:bg-slate-50 hover:border-slate-300 active:scale-[0.99] border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition duration-150 shadow-2xs cursor-pointer truncate px-2"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
                    <span className="truncate">Exporter résumé ({selectedTaxPeriod})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerDownloadCSV(`Startbill_transactions_${selectedTaxPeriod.replace(/ /g, '_')}.csv`, `Date,Type,Description,Amount\n2026-05-12,Revenue,FACT-2026-045,1150.00`)}
                    className="w-full h-10 bg-white hover:bg-slate-50 hover:border-slate-300 active:scale-[0.99] border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition duration-150 shadow-2xs cursor-pointer truncate px-2"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                    <span className="truncate">Exporter comptable</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
          </ProtectedFeature>
        )}

        {/* ======================================= */}
        {/* SCREEN 10: CLIENTS */}
        {/* ======================================= */}
        {currentScreen === 'clients' && (
          <ClientsPage
            clients={activeClientsList}
            invoices={activeInvoicesList}
            dbLoading={dbLoading}
            dbError={dbError}
            fetchFirestoreData={() => fetchFirestoreData(currentUser?.uid)}
            activeCompany={activeCompany}
            onAddClient={async (cli) => {
              const scopedCli = {
                ...cli,
                companyId: cli.companyId || activeCompany?.id || 'comp_sante',
                companyName: cli.companyName || activeCompany?.companyName || 'Santé.Inc'
              };
              await onAddClient(scopedCli);
            }}
            onUpdateClient={onUpdateClient}
            onDeleteClient={async (id) => {
              await onDeleteClient(id);
            }}
            triggerToast={triggerToast}
            setScreen={setScreen}
            setSelectedInvoiceId={setSelectedInvoiceId}
            setShowNewInvoiceModalWithClient={(clientName: string) => {
              setFormStep(1);
              setIsEditingInvoice(false);
              setEditingInvoiceId(null);
              setInvClientName(clientName);
              setInvDate(new Date().toISOString().split('T')[0]);
              setInvDueDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]);
              setInvProvince('Québec');
              setInvCurrency('CAD');
              setInvDescription('');
              setInvItems([{ description: '', quantity: 1, unitPrice: 0, total: 0 }]);
              setShowNewInvoiceModal(true);
            }}
          />
        )}

        {/* ======================================= */}
        {/* SCREEN 10B: PRODUITS ET SERVICES (MODULE 4) */}
        {/* ======================================= */}
        {currentScreen === 'products' && (
          <ProductsPage
            products={activeProductsList}
            onAddProduct={handleAddProduct}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onSelectProductForInvoice={(prod) => {
              setFormStep(1);
              setIsEditingInvoice(false);
              setEditingInvoiceId(null);
              setInvDate(new Date().toISOString().split('T')[0]);
              setInvDueDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]);
              setInvProvince('Québec');
              setInvCurrency('CAD');
              setInvDescription(`Facturation de ${prod.name}`);
              setInvItems([{
                description: prod.name + (prod.description ? ` - ${prod.description}` : ''),
                quantity: 1,
                unitPrice: prod.unitPrice,
                total: prod.unitPrice
              }]);
              setShowNewInvoiceModal(true);
              setScreen('invoices');
              triggerToast(`Produit "${prod.name}" inséré dans la nouvelle facture.`);
            }}
            triggerToast={triggerToast}
            setScreen={setScreen}
          />
        )}

        {/* ======================================= */}
        {/* SCREEN: RAPPORTS & ANALYSES (MODULE 7) */}
        {/* ======================================= */}
        {currentScreen === 'reports' && (
          <ProtectedFeature
            plan="pro"
            feature="accounting_export"
            currentPlan={resolvedPlan}
            onUpgradeClick={() => openUpgradeModal('pro')}
          >
            <ReportsPage
              invoices={activeInvoicesList}
              expenses={activeExpensesList}
              clients={activeClientsList}
              triggerToast={triggerToast}
              setScreen={setScreen}
              companyName={companyName}
              currencySymbol={regionalSettings?.currencySymbol || '$'}
            />
          </ProtectedFeature>
        )}

        {/* ======================================= */}
        {/* SCREEN 12: PARAMÈTRES (MODULE 10) */}
        {/* ======================================= */}
        {currentScreen === 'settings' && (
          <SettingsPage
            companyName={companyName}
            setCompanyName={setCompanyName}
            companyOwner={companyOwner}
            setCompanyOwner={setCompanyOwner}
            companyNE={companyNE}
            setCompanyNE={setCompanyNE}
            companyAddress={companyAddress}
            setCompanyAddress={setCompanyAddress}
            companyPhone={companyPhone}
            setCompanyPhone={setCompanyPhone}
            companyLogo={companyLogo}
            setCompanyLogo={setCompanyLogo}
            companySignature={companySignature}
            setCompanySignature={setCompanySignature}
            currentRegion={currentRegion}
            isPro={effectivePlan === 'pro'}
            setIsPro={setIsPro}
            effectivePlan={effectivePlan}
            onOpenUpgradeModal={() => openUpgradeModal()}
            isLoading={isLoading}
            setShowResetAllDataConfirm={setShowResetAllDataConfirm}
            triggerToast={triggerToast}
            setScreen={setScreen}
            invoices={activeInvoicesList}
            expenses={activeExpensesList}
            clients={activeClientsList}
            products={activeProductsList}
            onLockSession={handleLockSession}
            activeCompany={activeCompany}
            onSelectCompany={handleSelectCompany}
            companies={companies}
          />
        )}

        {/* ======================================= */}
        {/* SCREEN 12: NOTIFICATIONS */}
        {/* ======================================= */}
        {currentScreen === 'notifications' && (
          <NotificationsPage
            setScreen={setScreen}
            setSelectedInvoiceId={setSelectedInvoiceId}
            triggerToast={triggerToast}
            currentUser={currentUser}
            totalRevenue={totalRevenue}
            totalTax={totalTax}
            dbInvoices={activeInvoicesList}
            isPro={effectivePlan === 'pro'}
          />
        )}

        {/* ======================================= */}
        {/* SCREEN 13: CONNEXION / AUTHENTIFICATION */}
        {/* ======================================= */}
        {currentScreen === 'login' && (
          <LoginPage
            setScreen={setScreen}
            triggerToast={triggerToast}
            currentUser={currentUser}
          />
        )}

        {/* ======================================= */}
        {/* SCREEN 14: CHOIX DE LA RÉGION (ONBOARDING) */}
        {/* ======================================= */}
        {currentScreen === 'choose_region' && (
          <ChooseRegionPage
            currentRegionId={currentRegion}
            onSelectRegion={(regId) => {
              setCurrentRegion(regId);
            }}
            onContinue={() => {
              triggerToast(`Région sélectionnée : ${REGIONS[currentRegion].name}`);
              setScreen('login');
            }}
            setScreen={setScreen}
            triggerToast={triggerToast}
          />
        )}

        {/* ======================================= */}
        {/* SCREEN: LANDING PAGE (ACCUEIL) */}
        {/* ======================================= */}
        {currentScreen === 'landing' && (
          <LandingPage
            setScreen={setScreen}
            onSelectRegion={(regId) => {
              setCurrentRegion(regId);
            }}
            currentRegionId={currentRegion}
            triggerToast={triggerToast}
            onOpenLegalDoc={openLegalDoc}
          />
        )}

        {/* ======================================= */}
        {/* SCREEN: CONTACT & SUPPORT */}
        {/* ======================================= */}
        {currentScreen === 'contact' && (
          <ContactPage
            setScreen={setScreen}
            onOpenLegalDoc={openLegalDoc}
            triggerToast={triggerToast}
            isEmbedded={isAuthenticated}
            defaultName={authUser?.fullName || companyName || ''}
            defaultEmail={authUser?.email || ''}
          />
        )}

        {/* ======================================= */}
        {/* SCREEN: CONFIGURATION RAPIDE DE L'ENTREPRISE */}
        {/* ======================================= */}
        {currentScreen === 'company_setup' && (
          <CompanySetupPage
            setScreen={setScreen}
            triggerToast={triggerToast}
          />
        )}

        {/* ======================================= */}
        {/* SCREEN: DASHBOARD DE BIENVENUE */}
        {/* ======================================= */}
        {currentScreen === 'welcome_dashboard' && (
          <WelcomeDashboardPage
            setScreen={setScreen}
            invoices={activeInvoicesList}
            expenses={activeExpensesList}
            clients={activeClientsList}
            triggerToast={triggerToast}
          />
        )}

        {/* ======================================= */}
        {/* SCREEN 15: PAGE TARIFS (PRICING) */}
        {/* ======================================= */}
        {currentScreen === 'pricing' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-24">
            <PricingPage
              setScreen={setScreen}
              currentPlan={effectivePlan}
              onSelectPlan={(planId) => {
                setLocalPlan(planId);
                setIsPro(planId === 'pro');
                try {
                  localStorage.setItem('startbill_is_pro', planId === 'pro' ? 'true' : 'false');
                  localStorage.setItem('startbill_user_plan', planId);
                  window.dispatchEvent(new CustomEvent('startbill-plan-changed', { detail: { plan: planId } }));
                } catch {}
              }}
            />
          </div>
        )}

        {/* ======================================= */}
        {/* SCREEN 15B: RETOUR STRIPE CHECKOUT (/abonnement/succes & /abonnement/annule) */}
        {/* ======================================= */}
        {(currentScreen === 'subscription_success' || currentScreen === 'subscription_cancel') && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-24 bg-slate-50">
            <SubscriptionResultPage
              mode={currentScreen === 'subscription_success' ? 'success' : 'cancel'}
              setScreen={setScreen}
              onPlanActivated={(planId) => {
                setLocalPlan(planId);
                setIsPro(planId === 'pro');
                triggerToast(`Abonnement StartBill ${planId.toUpperCase()} activé !`);
              }}
            />
          </div>
        )}

        {/* ======================================= */}
        {/* SCREEN: CENTRE JURIDIQUE & RGPD */}
        {/* ======================================= */}
        {currentScreen === 'legal' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-24 bg-slate-50">
            <LegalPage
              setScreen={setScreen}
              triggerToast={triggerToast}
              initialDocId={legalDocId}
            />
          </div>
        )}

        {/* ======================================= */}
        {/* SCREEN 16: ADMIN DASHBOARD */}
        {/* ======================================= */}
        {currentScreen === 'admin' && (
          <div className="flex-1 flex flex-col min-h-0 bg-[#070e1b] overflow-hidden">
            {isSuperAdminUser ? (
              <AdminDashboard
                setScreen={setScreen}
                triggerToast={triggerToast}
                invoices={activeInvoicesList}
              />
            ) : (
              <div className="w-full min-h-[550px] flex items-center justify-center p-6 bg-slate-900">
                <div className="max-w-md w-full bg-[#0B1528] border border-rose-500/30 rounded-3xl p-8 shadow-2xl text-center space-y-5 text-white">
                  <div className="w-16 h-16 rounded-2xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 mx-auto shadow-inner">
                    <ShieldAlert className="w-8 h-8" />
                  </div>
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-black uppercase tracking-wider border border-rose-500/30">
                      ERREUR 403 — FORBIDDEN
                    </div>
                    <h2 className="text-xl font-black text-white">
                      Accès Administrateur Refusé
                    </h2>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Cette section est protégée par le contrôle d'accès basé sur les rôles (RBAC). Seul l'administrateur principal (<strong className="text-white">contact@startbill.ca</strong>) ou un utilisateur avec le rôle <strong className="text-emerald-400">admin</strong> est autorisé à accéder au panneau d'administration.
                    </p>
                  </div>

                  <div className="p-3.5 bg-slate-900 rounded-2xl border border-slate-800 text-left space-y-1.5 text-xs">
                    <div className="flex justify-between items-center text-slate-400">
                      <span>Votre compte actuel :</span>
                      <span className="font-mono text-slate-300 font-semibold bg-slate-800 px-2 py-0.5 rounded border border-slate-700 truncate max-w-[200px]">
                        {currentActiveEmail || 'Non connecté'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-slate-400">
                      <span>Rôle détecté :</span>
                      <span className="font-mono text-rose-400 font-semibold uppercase">
                        {userRole || 'standard_user'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 pt-1 border-t border-slate-800 flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      <span>Requête bloquée avec code de sécurité 403.</span>
                    </div>
                  </div>

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setScreen('dashboard')}
                      className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-lg cursor-pointer"
                    >
                      Retourner au Tableau de Bord
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}


        {/* ======================================= */}
        {/* BOTTOM NAVIGATION BAR (Shown in full SaaS production mode) */}
        {/* ======================================= */}
        {showSaaSChrome && (
          <div className="md:hidden fixed bottom-0 left-0 right-0 h-[56px] bg-white border-t border-slate-200 px-2 flex items-center justify-between z-40 shadow-[0_-2px_10px_rgba(0,0,0,0.03)]">
            <button
              onClick={() => {
                setScreen('dashboard');
                setShowPlusMenu(false);
              }}
              className={`flex-1 flex flex-col items-center justify-center gap-0.5 text-[9px] font-medium transition ${
                currentScreen === 'dashboard' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <Home className="w-4 h-4" />
              <span>Accueil</span>
            </button>

            <button
              onClick={() => {
                setInvoiceSearch('');
                setInvoiceTab('Toutes');
                setScreen('invoices');
                setShowPlusMenu(false);
              }}
              className={`flex-1 flex flex-col items-center justify-center gap-0.5 text-[9px] font-medium transition ${
                currentScreen === 'invoices' || currentScreen === 'payments' || currentScreen === 'invoice_detail' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>Factures</span>
            </button>

            <button
              onClick={() => {
                setExpenseSearch('');
                setExpenseTab('Toutes');
                setScreen('expenses');
                setShowPlusMenu(false);
              }}
              className={`flex-1 flex flex-col items-center justify-center gap-0.5 text-[9px] font-medium transition ${
                currentScreen === 'expenses' || currentScreen === 'expense_detail' || currentScreen === 'add_expense' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <CreditCard className="w-4 h-4" />
              <span>Dépenses</span>
            </button>

            {(() => {
              const isProUnlocked = checkFeatureAccess(resolvedPlan, undefined, 'pro');
              const handleProNavClick = (targetScreen: ScreenId) => {
                setShowPlusMenu(false);
                if (!isProUnlocked) {
                  triggerToast('Fonctionnalité réservée au forfait Pro.');
                  openUpgradeModal('pro');
                  return;
                }
                setScreen(targetScreen);
              };

              return (
                <>
                  <button
                    onClick={() => handleProNavClick('reports')}
                    className={`flex-1 flex flex-col items-center justify-center gap-0.5 text-[9px] font-medium transition relative ${
                      !isProUnlocked
                        ? 'text-slate-400 opacity-65'
                        : currentScreen === 'reports'
                          ? 'text-blue-600'
                          : 'text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    <div className="relative">
                      <BarChart3 className="w-4 h-4" />
                      {!isProUnlocked && <Lock className="w-2.5 h-2.5 text-slate-500 absolute -top-1 -right-2" />}
                    </div>
                    <span>Rapports</span>
                  </button>

                  {/* Plus popover menu button or directly toggles side drawer */}
                  <div className="flex-1 relative group">
                    <button
                      onClick={() => setShowPlusMenu(!showPlusMenu)}
                      className={`w-full flex flex-col items-center justify-center gap-0.5 text-[9px] font-medium transition ${
                        ['financial_health', 'financial_alerts', 'financial_trends', 'financial_forecasts', 'financial_history', 'monthly_summary', 'tax_prep', 'clients', 'ai_advisor'].includes(currentScreen)
                          ? 'text-blue-600'
                          : 'text-slate-400 hover:text-slate-600'
                      }`}
                    >
                      <MoreHorizontal className="w-4 h-4" />
                      <span>Plus</span>
                    </button>

                    {/* Hover/Tap Popup Menu inside Simulator */}
                    <div className={`absolute bottom-[52px] right-0 bg-white border border-slate-100 rounded-xl shadow-xl p-2 w-48 space-y-1 z-50 transition ${
                      showPlusMenu ? 'block' : 'hidden group-hover:block hover:block'
                    }`}>
                      {[
                        { id: 'financial_health' as ScreenId, label: 'Analyse détaillée', icon: TrendingUp, isProOnly: true },
                        { id: 'financial_alerts' as ScreenId, label: 'Alertes financières', icon: AlertTriangle, isProOnly: true },
                        { id: 'ai_advisor' as ScreenId, label: 'Conseiller AI', icon: Sparkles, isProOnly: true },
                        { id: 'financial_trends' as ScreenId, label: 'Tendances', icon: BarChart3, isProOnly: true },
                        { id: 'financial_forecasts' as ScreenId, label: 'Prévisions', icon: Compass, isProOnly: true },
                        { id: 'financial_history' as ScreenId, label: 'Historique', icon: Clock, isProOnly: true },
                        { id: 'monthly_summary' as ScreenId, label: 'Résumé mensuel', icon: BarChart3, isProOnly: true },
                        { id: 'tax_prep' as ScreenId, label: 'Impôts Canada', icon: FileText, isProOnly: true },
                        { id: 'clients' as ScreenId, label: 'Clients', icon: UserPlus, isProOnly: false },
                        { id: 'products' as ScreenId, label: 'Produits & Services', icon: Package, isProOnly: false },
                      ].map((menuItem) => {
                        const MenuIcon = menuItem.icon;
                        const locked = menuItem.isProOnly && !isProUnlocked;
                        return (
                          <button
                            key={menuItem.id}
                            onClick={() => {
                              if (menuItem.isProOnly) {
                                handleProNavClick(menuItem.id);
                              } else {
                                setScreen(menuItem.id);
                                setShowPlusMenu(false);
                              }
                            }}
                            className={`w-full text-left text-[11px] font-medium px-2 py-1.5 rounded flex items-center justify-between gap-1.5 transition ${
                              locked
                                ? 'text-slate-400 opacity-70 hover:bg-slate-50'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span className="flex items-center gap-1.5 min-w-0 truncate">
                              <MenuIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span className="truncate">{menuItem.label}</span>
                            </span>
                            {locked && (
                              <span className="inline-flex items-center gap-0.5 text-[8px] font-black px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 shrink-0">
                                <Lock className="w-2.5 h-2.5" /> PRO
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        )}

      </div>

      {/* ======================================= */}
      {/* MODAL: ADD CLIENT */}
      {/* ======================================= */}
      {showNewClientModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <form onSubmit={handleCreateClientSubmit} className="bg-white rounded-2xl p-6 w-full max-w-[400px] shadow-2xl border border-slate-100">
            <h3 className="text-sm font-black text-slate-900 mb-3">Ajouter un Client</h3>
            <div className="space-y-3 mb-4">
              <div>
                <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Nom du client</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Client G"
                  value={clientNameInput}
                  onChange={(e) => setClientNameInput(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setShowNewClientModal(false)}
                className="text-[10px] text-slate-500 font-medium px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="text-[10px] text-white bg-blue-600 font-bold px-3 py-1.5 rounded-lg shadow-sm hover:bg-blue-700"
              >
                Ajouter
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ======================================= */}
      {/* MODAL: NEW & EDIT INVOICE */}
      {/* ======================================= */}
      {showNewInvoiceModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-[18px] p-6 w-full max-w-[480px] shadow-2xl border border-slate-100 flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="flex justify-between items-center pb-4 border-b border-slate-100">
              <h3 className="text-sm font-black text-slate-900">
                {isEditingInvoice ? 'Modifier la Facture' : 'Nouvelle Facture'}
              </h3>
              <div className="flex items-center gap-2">
                <span className={`text-[9px] font-black px-2 py-0.5 rounded-full ${formStep === 1 ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                  Étape 1 sur 2
                </span>
                <span className={`text-[9px] font-black px-2 py-0.5 rounded-full ${formStep === 2 ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                  Étape 2 sur 2
                </span>
              </div>
            </div>

            {/* Scrollable Form Body */}
            <div className="overflow-y-auto py-4 flex-1 space-y-4 text-left pr-1" style={{ scrollbarWidth: 'thin' }}>
              {formStep === 1 ? (
                <>
                  {/* Step 1: Informations Générales */}
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Client</label>
                    <select
                      value={invClientName}
                      onChange={(e) => {
                        if (e.target.value === '_new_client') {
                          setShowNewClientModal(true);
                        } else {
                          setInvClientName(e.target.value);
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white transition"
                    >
                      {activeClientsList.length === 0 && (
                        <option value="">-- Sélectionner ou créer un client --</option>
                      )}
                      {activeClientsList.map(cli => (
                        <option key={cli.id} value={cli.name}>{cli.name}</option>
                      ))}
                      <option value="_new_client" className="text-blue-600 font-extrabold">+ Nouveau client</option>
                    </select>
                  </div>

                  {currentRegion === 'canada' ? (
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Province du client / Lieu de vente</label>
                      <select
                        value={invProvince}
                        onChange={(e) => setInvProvince(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white transition font-medium"
                      >
                        {PROVINCES_TAXES.map(p => {
                          const taxLabelParts = [];
                          if (p.gstLabel) taxLabelParts.push(p.gstLabel);
                          if (p.pstLabel) taxLabelParts.push(p.pstLabel);
                          const taxDesc = taxLabelParts.join(' + ');
                          return (
                            <option key={p.name} value={p.name}>
                              {p.name} {taxDesc ? `(${taxDesc})` : ''}
                            </option>
                          );
                        })}
                      </select>
                      <p className="text-[9px] text-slate-400 mt-1 font-medium">
                        La province choisie détermine le taux de taxe appliqué.
                      </p>
                    </div>
                  ) : (
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                        Régime fiscal ({REGIONS[currentRegion]?.name || ''})
                      </label>
                      {(() => {
                        const regCfg = getRegionalTaxConfig(currentRegion);
                        return (
                          <select
                            value={invProvince}
                            onChange={(e) => setInvProvince(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white transition font-medium"
                          >
                            <option value={regCfg.taxName || 'TVA'}>
                              {regCfg.taxName || 'Taxe'} Standard ({regCfg.taxRatePercent}%)
                            </option>
                            <option value="Exonéré">Exonéré / Hors taxe (0%)</option>
                          </select>
                        );
                      })()}
                      <p className="text-[9px] text-slate-400 mt-1 font-medium">
                        Taux de taxe configuré pour cette région.
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Date d'émission</label>
                      <input
                        type="date"
                        required
                        value={invDate}
                        onChange={(e) => setInvDate(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white transition"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Date d'échéance</label>
                      <input
                        type="date"
                        required
                        value={invDueDate}
                        onChange={(e) => setInvDueDate(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white transition"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Devise</label>
                    <select
                      value={invCurrency}
                      onChange={(e) => setInvCurrency(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white transition font-medium"
                    >
                      {currentRegion === 'canada' && (
                        <>
                          <option value="CAD">CAD ($)</option>
                          <option value="USD">USD ($)</option>
                        </>
                      )}
                      {currentRegion === 'afrique' && (
                        <>
                          <option value="FCFA">FCFA (XOF / XAF)</option>
                          <option value="EUR">EUR (€)</option>
                          <option value="USD">USD ($)</option>
                        </>
                      )}
                      {currentRegion === 'haiti' && (
                        <>
                          <option value="HTG">HTG (Gourde)</option>
                          <option value="USD">USD ($)</option>
                        </>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Description</label>
                    <textarea
                      placeholder="Description de la facture..."
                      value={invDescription}
                      onChange={(e) => setInvDescription(e.target.value)}
                      rows={2}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white transition resize-none"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Statut</label>
                    <select
                      value={invStatus}
                      onChange={(e) => setInvStatus(e.target.value as InvoiceStatus)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white transition"
                    >
                      <option value="Envoyée">Envoyée</option>
                      <option value="Brouillon">Brouillon</option>
                      <option value="Partiellement payée">Partiellement payée</option>
                      <option value="Payée">Payée</option>
                      <option value="En retard">En retard</option>
                      <option value="Annulée">Annulée</option>
                    </select>
                  </div>
                </>
              ) : (
                <>
                  {/* Step 2: Lignes de Facture */}
                  <div className="space-y-3">
                    <div className="flex justify-between items-center">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Produits et services</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setInvItems([...invItems, { description: '', quantity: 1, unitPrice: 0, total: 0 }])}
                        className="text-[10px] text-blue-600 hover:text-blue-700 font-bold flex items-center gap-1 bg-blue-50 hover:bg-blue-100/80 px-2.5 py-1.5 rounded-lg transition"
                      >
                        <Plus className="w-3 h-3" /> Ajouter une ligne
                      </button>
                    </div>

                    <div className="space-y-3">
                      {invItems.map((item, index) => (
                        <div key={index} className="bg-slate-50/70 border border-slate-100 rounded-xl p-3 space-y-2 relative">
                          {invItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setInvItems(invItems.filter((_, i) => i !== index))}
                              className="absolute top-2 right-2 text-slate-400 hover:text-red-500 transition p-1"
                              title="Supprimer la ligne"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {/* Product Selector */}
                          <div>
                            <label className="text-[8px] font-bold text-slate-400 uppercase block mb-1">Sélectionner depuis le catalogue</label>
                            <select
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val) {
                                  const prod = products.find(p => p.id === val);
                                  if (prod) {
                                    const q = item.quantity || 1;
                                    setInvItems(invItems.map((it, i) => i === index ? {
                                      ...it,
                                      description: prod.name + (prod.description ? ` - ${prod.description}` : ''),
                                      unitPrice: prod.unitPrice,
                                      total: parseFloat((q * prod.unitPrice).toFixed(2))
                                    } : it));
                                  }
                                }
                              }}
                              defaultValue=""
                              className="w-full bg-blue-50/50 border border-blue-200/80 rounded-lg px-2 py-1 text-xs text-blue-900 font-medium focus:outline-none focus:border-blue-500"
                            >
                              <option value="">Sélectionner un produit / service depuis le catalogue...</option>
                              {products.map(p => (
                                <option key={p.id} value={p.id}>
                                  {p.name} — {p.unitPrice.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $ {p.unit ? `(${p.unit})` : ''}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="text-[8px] font-bold text-slate-400 uppercase">Description</label>
                            <input
                              type="text"
                              required
                              placeholder="Description du produit ou service"
                              value={item.description}
                              onChange={(e) => {
                                const val = e.target.value;
                                setInvItems(invItems.map((it, i) => i === index ? { ...it, description: val } : it));
                              }}
                              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label className="text-[8px] font-bold text-slate-400 uppercase">Quantité</label>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                required
                                value={item.quantity || ''}
                                onChange={(e) => {
                                  const raw = parseFloat(e.target.value);
                                  const q = isNaN(raw) ? 0 : Math.max(0, raw);
                                  const updated = invItems.map((it, i) => {
                                    if (i === index) {
                                      return { ...it, quantity: q, total: parseFloat((q * it.unitPrice).toFixed(2)) };
                                    }
                                    return it;
                                  });
                                  setInvItems(updated);
                                }}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 text-center"
                              />
                            </div>
                            <div>
                              <label className="text-[8px] font-bold text-slate-400 uppercase">Prix Unitaire</label>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                required
                                value={item.unitPrice || ''}
                                onChange={(e) => {
                                  const raw = parseFloat(e.target.value);
                                  const p = isNaN(raw) ? 0 : Math.max(0, raw);
                                  const updated = invItems.map((it, i) => {
                                    if (i === index) {
                                      return { ...it, unitPrice: p, total: parseFloat((it.quantity * p).toFixed(2)) };
                                    }
                                    return it;
                                  });
                                  setInvItems(updated);
                                }}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 text-right"
                              />
                            </div>
                            <div>
                              <label className="text-[8px] font-bold text-slate-400 uppercase block text-right">Total</label>
                              <div className="w-full bg-slate-100/50 border border-slate-100 rounded-lg px-2.5 py-1.5 text-xs text-slate-500 font-bold text-right mt-0.5">
                                {item.total.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Summary card (Calculé automatiquement) */}
                  <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4 space-y-2 mt-4 text-xs">
                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block mb-1">Résumé de la facture</span>
                    
                    {(() => {
                      const sub = invItems.reduce((sum, item) => sum + item.total, 0);
                      const regCfg = getRegionalTaxConfig(currentRegion);
                      const curSymbol = REGIONS[currentRegion]?.currencySymbol || '$';

                      if (currentRegion !== 'canada') {
                        const isExempt = invProvince === 'Exonéré';
                        const regTax = calculateRegionalTaxes(sub, currentRegion, undefined, isExempt);
                        return (
                          <>
                            <div className="flex justify-between text-slate-600 font-medium">
                              <span>Sous-total HT</span>
                              <span>{sub.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} {curSymbol}</span>
                            </div>

                            <div className="flex justify-between text-slate-500">
                              <span>{regTax.taxName} ({regTax.taxRateDisplay})</span>
                              <span>{regTax.totalTax.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} {curSymbol}</span>
                            </div>

                            <div className="flex justify-between pt-2 border-t border-slate-200 text-slate-900 font-medium">
                              <span>Total TTC</span>
                              <span>{regTax.total.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} {curSymbol} {invCurrency}</span>
                            </div>

                            <div className="mt-3 bg-emerald-50/80 border border-emerald-100 rounded-xl p-3 text-center shadow-sm">
                              <span className="text-[9px] font-extrabold text-emerald-600 uppercase tracking-wider block mb-0.5">Montant à payer</span>
                              <div className="text-base font-black text-emerald-700">
                                Montant à payer : {regTax.total.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} {curSymbol} {invCurrency}
                              </div>
                            </div>
                          </>
                        );
                      }

                      const activeProvince = PROVINCES_TAXES.find(p => p.name === invProvince) || PROVINCES_TAXES[0];
                      const taxRes = calculateTaxes(invProvince, sub, 'canada');
                      const tot = taxRes.total;

                      return (
                        <>
                          <div className="flex justify-between text-slate-600 font-medium">
                            <span>Sous-total HT</span>
                            <span>{sub.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $ {invCurrency}</span>
                          </div>
                          
                          {taxRes.gst > 0 && (
                            <div className="flex justify-between text-slate-500">
                              <span>{activeProvince.gstLabel || 'GST (5%)'}</span>
                              <span>{taxRes.gst.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $ {invCurrency}</span>
                            </div>
                          )}

                          {taxRes.pst > 0 && (
                            <div className="flex justify-between text-slate-500">
                              <span>{activeProvince.pstLabel || 'PST'}</span>
                              <span>{taxRes.pst.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $ {invCurrency}</span>
                            </div>
                          )}

                          {taxRes.qst > 0 && (
                            <div className="flex justify-between text-slate-500">
                              <span>{activeProvince.pstLabel || 'QST (9.975%)'}</span>
                              <span>{taxRes.qst.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $ {invCurrency}</span>
                            </div>
                          )}

                          {taxRes.hst > 0 && (
                            <div className="flex justify-between text-slate-500">
                              <span>{activeProvince.pstLabel || 'HST'}</span>
                              <span>{taxRes.hst.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $ {invCurrency}</span>
                            </div>
                          )}

                          <div className="flex justify-between pt-2 border-t border-slate-200 text-slate-900 font-medium">
                            <span>Total TTC</span>
                            <span>{tot.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $ {invCurrency}</span>
                          </div>

                          {/* Dynamic Highlight Card for Montant à payer */}
                          <div className="mt-3 bg-blue-50/80 border border-blue-100 rounded-xl p-3 text-center shadow-sm">
                            <span className="text-[9px] font-extrabold text-blue-600 uppercase tracking-wider block mb-0.5">Montant à payer</span>
                            <div className="text-base font-black text-blue-700">
                              Montant à payer : {tot.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $ {invCurrency}
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </>
              )}
            </div>

            {/* Footer Buttons */}
            <div className="flex justify-between items-center pt-4 border-t border-slate-100">
              {formStep === 1 ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewInvoiceModal(false);
                      setIsEditingInvoice(false);
                      setEditingInvoiceId(null);
                    }}
                    className="text-[10px] text-slate-500 font-medium px-4 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 transition"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      // Validate Step 1 description/client if any, then move to step 2
                      if (!invClientName) {
                        triggerToast('Veuillez sélectionner un client.');
                        return;
                      }
                      setFormStep(2);
                    }}
                    className="text-[10px] text-white bg-blue-600 font-bold px-5 py-2 rounded-lg shadow-sm hover:bg-blue-700 transition flex items-center gap-1"
                  >
                    Suivant <ArrowRight className="w-3 h-3" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setFormStep(1)}
                    className="text-[10px] text-slate-500 font-medium px-4 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 transition"
                  >
                    Retour
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateInvoiceSubmit}
                    className="text-[10px] text-white bg-blue-600 font-bold px-5 py-2 rounded-lg shadow-sm hover:bg-blue-700 transition"
                  >
                    {isEditingInvoice ? 'Enregistrer' : 'Suivant'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ======================================= */}
      {/* MODAL: SEND INVOICE (EMAIL & WHATSAPP OPTIONS) */}
      {/* ======================================= */}
      {showEmailModal && selectedInvoice && (
        <div className="fixed inset-0 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl border border-slate-100 space-y-4 animate-in fade-in zoom-in-95 duration-200 text-left">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                  <Send className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    Envoyer la facture #{selectedInvoice.id}
                  </h3>
                  <p className="text-[10px] text-slate-500 font-medium">
                    Montant : <strong>{selectedInvoice.total} $ CAD</strong>
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setShowEmailModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-50 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Mode Switcher Tabs: Email vs WhatsApp vs SMS */}
            <div className="grid grid-cols-3 gap-2 bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setSendChannel('email')}
                className={`py-2 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  sendChannel === 'email'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Mail className="w-3.5 h-3.5 text-blue-600" /> Courriel
              </button>
              <button
                type="button"
                onClick={() => setSendChannel('whatsapp')}
                className={`py-2 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  sendChannel === 'whatsapp'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 text-emerald-600" /> WhatsApp
              </button>
              <button
                type="button"
                onClick={() => setSendChannel('sms')}
                className={`py-2 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  sendChannel === 'sms'
                    ? 'bg-white text-purple-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5 text-purple-600" /> SMS
              </button>
            </div>

            {/* Email Form Fields */}
            {sendChannel === 'email' ? (
              <div className="space-y-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                    Destinataire (adresse courriel)
                  </label>
                  <input 
                    type="email"
                    value={emailRecipient}
                    onChange={(e) => setEmailRecipient(e.target.value)}
                    placeholder="client@domaine.ca"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                    Objet du message
                  </label>
                  <input 
                    type="text"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    placeholder="Facture #..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                    Message d'accompagnement
                  </label>
                  <textarea
                    rows={3}
                    value={emailMessage}
                    onChange={(e) => setEmailMessage(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <div className="bg-blue-50 border border-blue-200 rounded-xl p-2.5 space-y-1 text-[11px] text-blue-900">
                  <div className="flex items-center gap-1.5 font-extrabold text-blue-800">
                    <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span>Pièce jointe PDF incluse : Facture_{stripEmojis(selectedInvoice.id)}.pdf</span>
                  </div>
                  <p className="text-blue-800/90 leading-normal">
                    Le PDF professionnel de la facture sera joint au partage ou téléchargé automatiquement avec votre courriel prêt à envoyer.
                  </p>
                </div>
              </div>
            ) : sendChannel === 'whatsapp' ? (
              /* WhatsApp Form Fields */
              <div className="space-y-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                    Numéro de téléphone / WhatsApp du client
                  </label>
                  <input 
                    type="tel"
                    value={whatsappRecipient}
                    onChange={(e) => setWhatsappRecipient(e.target.value)}
                    placeholder="+1 (514) 000-0000"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-emerald-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                    Message WhatsApp avec lien direct vers la facture
                  </label>
                  <textarea
                    rows={4}
                    value={whatsappMessage}
                    onChange={(e) => setWhatsappMessage(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-emerald-500 focus:bg-white"
                  />
                </div>

                <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-2.5 text-[11px] text-emerald-800 flex items-center justify-between gap-2">
                  <span className="truncate font-semibold">
                    Lien : {window.location.origin}/?invoice={encodeURIComponent(selectedInvoice.id)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (navigator.clipboard) {
                        navigator.clipboard.writeText(whatsappMessage);
                        triggerToast("Message WhatsApp et lien copiés !");
                      }
                    }}
                    className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-2 py-1 rounded-md shrink-0 transition"
                  >
                    Copier
                  </button>
                </div>
              </div>
            ) : (
              /* SMS Form Fields */
              <div className="space-y-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                    Numéro de téléphone mobile (SMS)
                  </label>
                  <input 
                    type="tel"
                    value={whatsappRecipient}
                    onChange={(e) => setWhatsappRecipient(e.target.value)}
                    placeholder="+1 (514) 000-0000"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-purple-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                    Message SMS avec lien direct vers la facture
                  </label>
                  <textarea
                    rows={4}
                    value={whatsappMessage}
                    onChange={(e) => setWhatsappMessage(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-purple-500 focus:bg-white"
                  />
                </div>

                <div className="bg-purple-50 border border-purple-100 rounded-xl p-2.5 text-[11px] text-purple-800 flex items-center justify-between gap-2">
                  <span className="truncate font-semibold">
                    Lien : {window.location.origin}/?invoice={encodeURIComponent(selectedInvoice.id)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (navigator.clipboard) {
                        navigator.clipboard.writeText(whatsappMessage);
                        triggerToast("Texte SMS et lien copiés !");
                      }
                    }}
                    className="text-xs bg-purple-600 hover:bg-purple-700 text-white font-bold px-2 py-1 rounded-md shrink-0 transition"
                  >
                    Copier
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowEmailModal(false)}
                className="text-xs text-slate-500 font-bold px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 transition cursor-pointer"
              >
                Annuler
              </button>

              {sendChannel === 'email' ? (
                <button
                  type="button"
                  onClick={async () => {
                    if (!emailRecipient || !emailRecipient.includes('@')) {
                      triggerToast("Veuillez saisir une adresse courriel valide.");
                      return;
                    }
                    let generated: Awaited<ReturnType<typeof generateInvoicePdfFile>> | null = null;
                    try {
                      generated = await generateInvoicePdfFile({
                        invoiceId: selectedInvoice.id,
                        elementId: 'printable-invoice-content',
                        invoice: selectedInvoice,
                        companyName: activeCompany?.companyName || companyName,
                      });
                    } catch {}

                    if (generated && typeof navigator !== 'undefined' && navigator.share && navigator.canShare) {
                      try {
                        if (navigator.canShare({ files: [generated.file] })) {
                          await navigator.share({
                            files: [generated.file],
                            title: emailSubject || `Facture #${selectedInvoice.id}`,
                            text: emailMessage,
                          });
                          if (selectedInvoice.status !== 'Payée' && selectedInvoice.status !== 'paid' && selectedInvoice.status !== 'Partiellement payée' && selectedInvoice.status !== 'partial') {
                            await onUpdateInvoiceStatus(selectedInvoice.id, 'Envoyée');
                          }
                          setShowEmailModal(false);
                          triggerToast(`Facture ${selectedInvoice.id} envoyée avec le PDF ${generated.fileName} joint !`);
                          return;
                        }
                      } catch (shareErr: any) {
                        if (shareErr?.name === 'AbortError') return;
                      }
                    }

                    if (generated) {
                      triggerBlobDownload(generated.blob, generated.fileName);
                    }
                    const to = emailRecipient.trim().replace(/[\r\n?&<>'"\s\u0000-\u001F\u007F]/g, '');
                    const subj = encodeURIComponent(emailSubject || `Facture #${selectedInvoice.id}`);
                    const pdfNotice = generated
                      ? `\n\n[Pièce jointe PDF téléchargée : ${generated.fileName} — pensez à l'ajouter au courriel]`
                      : '';
                    const body = encodeURIComponent(`${emailMessage}${pdfNotice}`);
                    openSafeExternalWindow(`mailto:${to}?subject=${subj}&body=${body}`, ['mailto:']);
                    if (selectedInvoice.status !== 'Payée' && selectedInvoice.status !== 'paid' && selectedInvoice.status !== 'Partiellement payée' && selectedInvoice.status !== 'partial') {
                      await onUpdateInvoiceStatus(selectedInvoice.id, 'Envoyée');
                    }
                    setShowEmailModal(false);
                    triggerToast(
                      generated
                        ? `PDF ${generated.fileName} téléchargé et messagerie ouverte pour ${to} !`
                        : `Facture ${selectedInvoice.id} envoyée par courriel à ${to} !`
                    );
                  }}
                  className="text-xs text-white bg-blue-600 hover:bg-blue-700 font-bold px-4 py-2 rounded-xl shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" /> Envoyer avec PDF
                </button>
              ) : sendChannel === 'whatsapp' ? (
                <button
                  type="button"
                  onClick={async () => {
                    const invoiceUrl = `${window.location.origin}/?invoice=${encodeURIComponent(selectedInvoice.id)}`;
                    const finalText = whatsappMessage.includes('?invoice=') || whatsappMessage.includes('#invoice-')
                      ? whatsappMessage
                      : `${whatsappMessage}\n\nLien vers votre facture : ${invoiceUrl}`;
                    const cleanPhone = whatsappRecipient.replace(/[^0-9]/g, '');
                    const encodedText = encodeURIComponent(finalText);
                    const url = cleanPhone
                      ? `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedText}`
                      : `https://api.whatsapp.com/send?text=${encodedText}`;
                    openSafeExternalWindow(url, ['https:']);
                    if (selectedInvoice.status !== 'Payée' && selectedInvoice.status !== 'paid' && selectedInvoice.status !== 'Partiellement payée' && selectedInvoice.status !== 'partial') {
                      await onUpdateInvoiceStatus(selectedInvoice.id, 'Envoyée');
                    }
                    setShowEmailModal(false);
                    triggerToast(`Ouverture de WhatsApp avec le lien de la facture ${selectedInvoice.id} !`);
                  }}
                  className="text-xs text-white bg-emerald-600 hover:bg-emerald-700 font-bold px-4 py-2 rounded-xl shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" /> Envoyer le lien via WhatsApp
                </button>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    const invoiceUrl = `${window.location.origin}/?invoice=${encodeURIComponent(selectedInvoice.id)}`;
                    const finalText = whatsappMessage.includes('?invoice=') || whatsappMessage.includes('#invoice-')
                      ? whatsappMessage
                      : `${whatsappMessage} Lien : ${invoiceUrl}`;
                    const cleanPhone = whatsappRecipient.replace(/[^0-9]/g, '');
                    const encodedText = encodeURIComponent(finalText);
                    const url = cleanPhone ? `sms:${cleanPhone}?body=${encodedText}` : `sms:?body=${encodedText}`;
                    openSafeExternalWindow(url, ['sms:']);
                    if (selectedInvoice.status !== 'Payée' && selectedInvoice.status !== 'paid' && selectedInvoice.status !== 'Partiellement payée' && selectedInvoice.status !== 'partial') {
                      await onUpdateInvoiceStatus(selectedInvoice.id, 'Envoyée');
                    }
                    setShowEmailModal(false);
                    triggerToast(`Application SMS ouverte avec le lien de la facture ${selectedInvoice.id} !`);
                  }}
                  className="text-xs text-white bg-purple-600 hover:bg-purple-700 font-bold px-4 py-2 rounded-xl shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5" /> Envoyer le lien via SMS
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ======================================= */}
      {/* MODAL: PLAN UPGRADE (START FOR FREE, PRO FOR START) */}
      {/* ======================================= */}
      {showProUpgradeModal && (() => {
        const modalTargetPlan: 'start' | 'pro' = upgradeModalTargetPlan || (effectivePlan === 'start' ? 'pro' : 'start');
        const isTargetingPro = modalTargetPlan === 'pro';
        return (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center z-50 p-0 sm:p-4"
          onClick={closeUpgradeModal}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 w-full max-w-[480px] shadow-2xl border border-slate-100 space-y-5 max-h-[92dvh] overflow-y-auto animate-in fade-in zoom-in-95 duration-200"
          >
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto sm:hidden" />
            <div className="text-center space-y-1.5">
              <div className="w-11 h-11 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center mx-auto">
                <Zap className="w-6 h-6 text-[#1F6FEB]" />
              </div>
              <h3 className="text-lg font-black text-slate-950">
                {isTargetingPro ? 'Passez à StartBill Pro' : 'Passez à StartBill Start'}
              </h3>
              <p className="text-xs text-slate-500 font-semibold">
                {isTargetingPro
                  ? 'Le copilote fiscal complet avec alertes, analyses avancées et IA.'
                  : "L'essentiel pour facturer en illimité avec PDF, WhatsApp, SMS et paiements en ligne."}
              </p>
            </div>

            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex justify-between items-center">
              <div>
                <span className="text-xs font-black text-slate-500 uppercase tracking-widest block">
                  {isTargetingPro ? 'Forfait Pro' : 'Forfait Start'}
                </span>
                <span className="text-2xl font-black text-[#1F6FEB]">
                  {isTargetingPro ? '30,00 $' : '15,00 $'} <span className="text-xs text-slate-500 font-bold">CAD/mois</span>
                </span>
              </div>
              <span className="text-[10px] font-bold text-blue-800 bg-white border border-blue-200 px-2.5 py-1 rounded-md">
                Essai de 5 jours gratuit
              </span>
            </div>

            <div className="space-y-2.5">
              {(isTargetingPro
                ? [
                    'Alertes fiscales et détection des seuils TPS/TVQ',
                    'Export des déclarations prêtes pour l\'ARC / Revenu Québec',
                    'Analyses financières avancées et prévisions de trésorerie',
                    'Exports comptables complets aux formats CSV & Excel',
                    'Conseiller financier IA illimité',
                  ]
                : [
                    'Factures, clients, produits et dépenses en illimité',
                    'Téléchargement et envoi de factures PDF conformes',
                    'Encaissement par Virement Interac, virement et Stripe',
                    'Envoi WhatsApp, SMS et relances courriel automatiques',
                    'Support en français et en anglais',
                  ]
              ).map((feat, idx) => (
                <div key={idx} className="flex items-start gap-2.5 text-xs text-slate-700 font-bold">
                  <Check className="w-3.5 h-3.5 text-[#1F6FEB] shrink-0 mt-0.5" strokeWidth={3} />
                  <span>{feat}</span>
                </div>
              ))}
            </div>

            <div className="space-y-2 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={async () => {
                  const nextPlan = modalTargetPlan;
                  if (isSuperAdminUser) {
                    setLocalPlan(nextPlan);
                    setIsPro(nextPlan === 'pro');
                    await updateUserPlan(nextPlan);
                    window.dispatchEvent(new CustomEvent('startbill-plan-changed', { detail: { plan: nextPlan } }));
                    closeUpgradeModal();
                    triggerToast(
                      nextPlan === 'pro'
                        ? 'Mode Admin : forfait Pro activé !'
                        : 'Mode Admin : forfait Start activé !'
                    );
                    return;
                  }
                  const cfg = await getStripeConfig();
                  if (cfg.isConfigured && cfg.keyType !== 'none') {
                    const res = await startStripeCheckout({
                      planId: nextPlan,
                      interval: 'monthly',
                      region: currentRegion,
                    });
                    if (!res.success) {
                      triggerToast(res.error || 'Impossible d’ouvrir le paiement Stripe.');
                    }
                    return;
                  }
                  closeUpgradeModal();
                  setScreen('pricing');
                  triggerToast('Veuillez finaliser le paiement Stripe depuis la page Forfaits & Tarifs.');
                }}
                className="w-full bg-[#1F6FEB] hover:bg-[#1a5fcd] text-white text-xs font-extrabold py-3 rounded-xl shadow-lg shadow-[#1F6FEB]/20 transition text-center block min-h-[44px] cursor-pointer"
              >
                {isTargetingPro ? 'Passer au forfait Pro via Stripe' : 'Passer au forfait Start via Stripe'}
              </button>

              <button
                type="button"
                onClick={() => {
                  closeUpgradeModal();
                  setScreen('pricing');
                }}
                className="w-full text-xs font-bold text-blue-600 hover:text-blue-700 text-center py-2 transition cursor-pointer"
              >
                Comparer tous les forfaits
              </button>
              
              <button
                type="button"
                onClick={closeUpgradeModal}
                className="w-full text-xs font-bold text-slate-400 hover:text-slate-600 text-center py-1 transition cursor-pointer"
              >
                {effectivePlan === 'start' ? 'Continuer avec le forfait Start' : 'Continuer avec la version gratuite'}
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Confirm Reset Payment */}
      <ConfirmModal
        isOpen={showResetPaymentConfirm}
        title="Réinitialiser le paiement"
        message="Voulez-vous réinitialiser tout l'historique de paiement de cette facture et remettre le solde dû à 100% ?"
        confirmLabel="Réinitialiser"
        cancelLabel="Annuler"
        variant="warning"
        onConfirm={async () => {
          if (selectedInvoice) {
            const updatedInv: Invoice = {
              ...selectedInvoice,
              amountPaid: 0,
              remainingBalance: selectedInvoice.total,
              status: 'Envoyée'
            };
            delete updatedInv.paymentStatus;
            try {
              await onUpdateInvoice(updatedInv);
              setPaymentOption('partial');
              setCustomAmountPaid('0');
              triggerToast("Historique de paiement réinitialisé !");
            } catch {
              triggerToast("Erreur lors de la réinitialisation du paiement.");
            }
          }
          setShowResetPaymentConfirm(false);
        }}
        onCancel={() => setShowResetPaymentConfirm(false)}
      />

      {/* Confirm Delete Invoice */}
      <ConfirmModal
        isOpen={showDeleteInvoiceConfirm}
        title="Supprimer la facture"
        message={`Êtes-vous sûr de vouloir supprimer définitivement la facture ${selectedInvoice?.id} ?`}
        confirmLabel="Supprimer"
        cancelLabel="Annuler"
        variant="danger"
        onConfirm={async () => {
          if (selectedInvoice) {
            try {
              await onDeleteInvoice(selectedInvoice.id);
              triggerToast(`Facture ${selectedInvoice.id} supprimée`);
              setScreen('invoices');
            } catch {
              triggerToast("Erreur lors de la suppression de la facture.");
            }
          }
          setShowDeleteInvoiceConfirm(false);
        }}
        onCancel={() => setShowDeleteInvoiceConfirm(false)}
      />

      {/* Confirm Reset All Data */}
      <ConfirmModal
        isOpen={showResetAllDataConfirm}
        title="Réinitialiser toutes les données"
        message="Voulez-vous vraiment réinitialiser toutes les factures, dépenses et clients à leurs données initiales de démonstration ?"
        confirmLabel="Réinitialiser tout"
        cancelLabel="Annuler"
        variant="danger"
        onConfirm={async () => {
          if (onResetData) {
            await onResetData();
            triggerToast('Toutes les données ont été réinitialisées avec succès !');
          }
          setShowResetAllDataConfirm(false);
        }}
        onCancel={() => setShowResetAllDataConfirm(false)}
      />

      {/* 1-Minute Inactivity Auto-Lock Overlay */}
      <SessionLockModal
        isOpen={Boolean(
          isSessionLocked &&
          (isAuthenticated || (authUser && !authUser.isAnonymous)) &&
          currentScreen !== 'login' &&
          currentScreen !== 'landing'
        )}
        user={authUser || (firebaseUser ? {
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          fullName: firebaseUser.displayName || undefined,
          plan: 'free',
          role: 'user'
        } : null)}
        onUnlock={handleUnlockSession}
        onSignOut={async () => {
          setIsSessionLocked(false);
          try {
            localStorage.removeItem('startbill_session_locked');
          } catch {}
          await signOutUser();
          setScreen('login');
          triggerToast('Vous avez été déconnecté avec succès');
        }}
        loginWithEmail={loginWithEmail}
      />
    </div>
  );
}
