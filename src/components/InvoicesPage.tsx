import React, { useState, useEffect } from 'react';
import { 
  FileText, 
  Search, 
  Plus, 
  ChevronLeft, 
  ChevronRight, 
  Mail, 
  Download, 
  Pencil, 
  Copy, 
  Trash2, 
  Check, 
  AlertCircle, 
  PlusCircle, 
  CreditCard,
  X,
  Filter,
  DollarSign,
  Calendar,
  Building2,
  Package,
  Tag,
  Share2,
  Send,
  MessageCircle,
  Smartphone,
  Wallet,
  Lock,
  Upload
} from 'lucide-react';
import { Invoice, InvoiceStatus, Client, Expense, ScreenId, ProductItem } from '../types';
import { isInvoiceOverdue, getPaymentSectionStatus } from '../lib/paymentStatus';
import { calculateTaxes } from './DeviceSimulator';
import { getRegionalTaxConfig, calculateRegionalTaxes, CANADIAN_PROVINCES, TaxRegion } from '../lib/regionalTaxes';
import { REGIONS } from '../data/regions';
import { DEFAULT_PRODUCTS_CANADA } from '../data/defaultProducts';
import { downloadInvoicePdf, generateInvoicePdfFile, triggerBlobDownload, stripEmojis } from '../lib/pdfGenerator';
import { createInvoiceOnlinePayment } from '../lib/stripeService';
import { openSafeExternalWindow, isSafeImageSrc, isSafeStripeRedirectUrl } from '../lib/inputSecurity';
import { StartBillLogo } from './common/StartBillLogo';
import { Button } from './ui/Button';
import { Card, CardHeader, CardTitle, CardContent } from './ui/Card';
import { Input } from './ui/Input';
import { Loader } from './ui/Loader';
import { EmptyState } from './ui/EmptyState';
import { ErrorState } from './ui/ErrorState';
import { ConfirmModal } from './ui/ConfirmModal';
import { Menu } from './ui/Menu';
import PaymentsPage from './PaymentsPage';
import TerminalImportModal from './TerminalImportModal';
import { useAuth } from '../context/AuthContext';
import { checkFeatureAccess, getFreeTrialInfo, normalizeUserPlan, PLAN_LEVELS } from '../lib/planAccess';

interface InvoicesPageProps {
  invoices: Invoice[];
  clients: Client[];
  products?: ProductItem[];
  onAddProduct?: (product: ProductItem) => void;
  dbLoading?: boolean;
  dbError?: string | null;
  fetchFirestoreData?: () => void;
  onAddInvoice: (invoice: Invoice) => void | Promise<void>;
  onAddExpense?: (expense: Expense) => void | Promise<void>;
  onUpdateInvoice: (invoice: Invoice) => void | Promise<void>;
  onUpdateInvoiceStatus: (id: string, status: InvoiceStatus) => void | Promise<void>;
  onDeleteInvoice: (id: string) => void | Promise<void>;
  triggerToast: (msg: string) => void;
  setScreen: (screen: ScreenId) => void;
  selectedInvoiceId: string | null;
  setSelectedInvoiceId: (id: string | null) => void;
  currentScreen: ScreenId;
  initialClientFilter?: string;
  activeCompany?: any;
  onRecordPayment?: (invoiceId: string, amount: number, paymentMethod: string, paymentDate: string, reference?: string) => void | Promise<void>;
  currencySymbol?: string;
  companyName?: string;
  effectivePlan?: 'free' | 'start' | 'pro';
  onOpenUpgradeModal?: () => void;
}

export default function InvoicesPage({
  invoices,
  clients,
  products = [],
  onAddProduct,
  dbLoading = false,
  dbError = null,
  fetchFirestoreData,
  onAddInvoice,
  onAddExpense,
  onUpdateInvoice,
  onUpdateInvoiceStatus,
  onDeleteInvoice,
  triggerToast,
  setScreen,
  selectedInvoiceId,
  setSelectedInvoiceId,
  currentScreen,
  initialClientFilter = '',
  activeCompany,
  onRecordPayment,
  currencySymbol,
  companyName,
  effectivePlan,
  onOpenUpgradeModal
}: InvoicesPageProps) {
  const { user: authUser, userPlan } = useAuth();
  const normalizedAuthPlan = normalizeUserPlan(userPlan);
  const normalizedPropPlan = effectivePlan ? normalizeUserPlan(effectivePlan) : null;
  const resolvedPlan = authUser
    ? (normalizedPropPlan && (PLAN_LEVELS[normalizedPropPlan] > PLAN_LEVELS[normalizedAuthPlan])
        ? normalizedPropPlan
        : normalizedAuthPlan)
    : (normalizedPropPlan || 'free');
  const trialInfo = getFreeTrialInfo(authUser?.createdAt);
  const canUseStripePayment = checkFeatureAccess(resolvedPlan, 'mobile_money');
  const canUseWhatsAppChannel = checkFeatureAccess(resolvedPlan, 'whatsapp');
  const canDownloadInvoicePdf = checkFeatureAccess(resolvedPlan, 'pdf') || trialInfo.isActive;

  const triggerStartUpgrade = (featureLabel: string) => {
    triggerToast(`${featureLabel} réservé au forfait Start ou Pro.`);
    if (onOpenUpgradeModal) {
      onOpenUpgradeModal();
    } else {
      setScreen('pricing');
    }
  };

  // Unified workspace tab: Factures vs Paiements & Encaissements
  const [showTerminalImportModal, setShowTerminalImportModal] = useState(false);
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<'invoices' | 'payments'>(
    currentScreen === 'payments' ? 'payments' : 'invoices'
  );

  useEffect(() => {
    if (currentScreen === 'payments') {
      setActiveWorkspaceTab('payments');
    } else if (currentScreen === 'invoices') {
      setActiveWorkspaceTab('invoices');
    }
  }, [currentScreen]);

  // Local state for list
  const [searchQuery, setSearchQuery] = useState('');
  const [statusTab, setStatusTab] = useState<'Toutes' | 'Envoyées' | 'Payées' | 'En retard' | 'Brouillons'>('Toutes');
  const [selectedClientFilter, setSelectedClientFilter] = useState(initialClientFilter);

  // Modal / Form state
  const [showModal, setShowModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formStep, setFormStep] = useState<1 | 2>(1);

  // Form Fields
  const [editingId, setEditingId] = useState('');
  const [invClientName, setInvClientName] = useState(clients[0]?.name || 'Client A');
  const [invDate, setInvDate] = useState(new Date().toISOString().split('T')[0]);
  const [invDueDate, setInvDueDate] = useState('');
  const [invProvince, setInvProvince] = useState('Québec');
  const [invStatus, setInvStatus] = useState<InvoiceStatus>('Envoyée');
  const [invCurrency, setInvCurrency] = useState('CAD');
  const [invDescription, setInvDescription] = useState('');
  const [invTaxMode, setInvTaxMode] = useState<'standard' | 'exempt' | 'custom'>('standard');
  const [invCustomTaxRate, setInvCustomTaxRate] = useState<string>('18');

  // Strict active region detection
  const currentRegion: TaxRegion = (activeCompany?.region || (typeof localStorage !== 'undefined' ? localStorage.getItem('startbill_region') : 'canada') || 'canada') as TaxRegion;
  const currentRegionalConfig = getRegionalTaxConfig(currentRegion);
  const regionalCurrencySymbol = REGIONS[currentRegion]?.currencySymbol || '$';

  const [invItems, setInvItems] = useState<Array<{ description: string; quantity: number; unitPrice: number; total: number }>>([
    { description: 'Prestation de services', quantity: 1, unitPrice: 500, total: 500 }
  ]);

  // Payment Tracking local state for detail view
  const [paymentOption, setPaymentOption] = useState<'total' | 'partial'>('total');
  const [customAmountPaid, setCustomAmountPaid] = useState<string>('');

  // Multi-channel invoice dispatch modal state (Email, WhatsApp & SMS)
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [sendChannel, setSendChannel] = useState<'email' | 'whatsapp' | 'sms'>('email');
  const [emailRecipient, setEmailRecipient] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailMessage, setEmailMessage] = useState('');
  const [whatsappRecipient, setWhatsappRecipient] = useState('');
  const [whatsappMessage, setWhatsappMessage] = useState('');

  // Stripe Online Payment modal state
  const [stripePaymentModal, setStripePaymentModal] = useState<{
    isOpen: boolean;
    url: string;
    invoiceId: string;
    amount: number;
    clientName: string;
  } | null>(null);
  const [isGeneratingPaymentLink, setIsGeneratingPaymentLink] = useState(false);

  // Confirmation state
  const [invoiceToDelete, setInvoiceToDelete] = useState<string | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  // Products from Module 4
  const activeProducts: ProductItem[] = (products && products.length > 0) ? products : DEFAULT_PRODUCTS_CANADA;
  const [showQuickAddProduct, setShowQuickAddProduct] = useState(false);
  const [quickProdName, setQuickProdName] = useState('');
  const [quickProdPrice, setQuickProdPrice] = useState('');
  const [quickProdCategory, setQuickProdCategory] = useState('Service');

  const handleCreateQuickProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickProdName.trim()) return;
    const pPrice = parseFloat(quickProdPrice) || 0;
    const newProd: ProductItem = {
      id: `prod_${Date.now()}`,
      name: quickProdName.trim(),
      unitPrice: pPrice,
      category: quickProdCategory,
      unit: 'Forfait',
      taxApplicable: true,
      createdAt: new Date().toISOString()
    };
    if (onAddProduct) {
      onAddProduct(newProd);
    }
    // Automatically add this new product to the invoice items
    setInvItems(prev => [
      ...prev,
      { description: newProd.name, quantity: 1, unitPrice: pPrice, total: pPrice }
    ]);
    triggerToast(`Produit "${newProd.name}" ajouté au catalogue et inséré dans la facture !`);
    setQuickProdName('');
    setQuickProdPrice('');
    setShowQuickAddProduct(false);
  };

  // Helper to open new invoice form
  const openNewInvoiceModal = (presetClient?: string) => {
    setIsEditing(false);
    setFormStep(1);
    setEditingId(`FACT-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`);
    setInvClientName(presetClient || clients[0]?.name || 'Client A');
    setInvDate(new Date().toISOString().split('T')[0]);
    
    // Default due date +30 days
    const d = new Date();
    d.setDate(d.getDate() + 30);
    setInvDueDate(d.toISOString().split('T')[0]);
    
    setInvProvince(currentRegion === 'canada' ? 'Québec' : (currentRegionalConfig.taxName || 'TVA'));
    setInvStatus('Envoyée');
    setInvCurrency(REGIONS[currentRegion]?.currency || 'CAD');
    setInvTaxMode(currentRegionalConfig.enabled ? 'standard' : 'exempt');
    setInvCustomTaxRate(String(currentRegionalConfig.taxRatePercent ?? 18));
    setInvDescription('');
    setInvItems([{ description: 'Prestation de services', quantity: 1, unitPrice: 1000, total: 1000 }]);
    setShowModal(true);
  };

  // Helper to edit existing invoice
  const openEditInvoiceModal = (inv: Invoice, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setIsEditing(true);
    setFormStep(1);
    setEditingId(inv.id);
    setInvClientName(inv.clientName);
    setInvDate(inv.date || new Date().toISOString().split('T')[0]);
    setInvDueDate(inv.dueDate || inv.date);
    setInvProvince(inv.province || 'Québec');
    setInvStatus(inv.status);
    setInvCurrency(inv.currency || 'CAD');
    setInvDescription(inv.description || '');
    setInvItems(inv.items && inv.items.length > 0 ? inv.items : [
      { description: 'Prestation de services', quantity: 1, unitPrice: inv.subtotal, total: inv.subtotal }
    ]);
    setShowModal(true);
  };

  const getInvoiceDirectUrl = (invId: string) =>
    `${window.location.origin}/?invoice=${encodeURIComponent(invId)}`;

  const sendInvoiceByEmailWithPdf = async (
    inv: Invoice,
    recipient: string,
    subject: string,
    messageBody: string
  ) => {
    let generated: Awaited<ReturnType<typeof generateInvoicePdfFile>> | null = null;
    try {
      generated = await generateInvoicePdfFile({
        invoiceId: inv.id,
        elementId: 'printable-invoice-content',
        invoice: inv,
        companyName: activeCompany?.companyName || companyName,
      });
    } catch (err) {
      console.warn('PDF generation notice before email:', err);
    }

    if (generated && typeof navigator !== 'undefined' && navigator.share && navigator.canShare) {
      try {
        if (navigator.canShare({ files: [generated.file] })) {
          await navigator.share({
            files: [generated.file],
            title: subject,
            text: messageBody,
          });
          triggerToast(`Facture ${inv.id} partagée avec le PDF ${generated.fileName} joint !`);
          return;
        }
      } catch (shareErr: any) {
        if (shareErr?.name === 'AbortError') {
          throw shareErr;
        }
      }
    }

    if (generated) {
      triggerBlobDownload(generated.blob, generated.fileName);
    }

    const to = recipient.trim().replace(/[\r\n?&<>'"\s\u0000-\u001F\u007F]/g, '');
    const subj = encodeURIComponent(subject || `Facture #${inv.id}`);
    const pdfNotice = generated
      ? `\n\n[Pièce jointe PDF téléchargée : ${generated.fileName} — pensez à l'ajouter au courriel]`
      : '';
    const body = encodeURIComponent(`${messageBody}${pdfNotice}`);
    openSafeExternalWindow(`mailto:${to}?subject=${subj}&body=${body}`, ['mailto:']);
    triggerToast(
      generated
        ? `PDF ${generated.fileName} téléchargé et messagerie ouverte pour l'envoi à ${to || 'votre client'} !`
        : `Ouverture de votre messagerie pour la facture ${inv.id}...`
    );
  };

  // Multi-channel invoice sharing handlers (WhatsApp, Email, Facebook, Direct Link)
  const handleShareWhatsApp = (inv: Invoice, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const clientObj = clients.find(c => c.name === inv.clientName);
    const clientPhone = clientObj?.phone ? clientObj.phone.replace(/[^0-9]/g, '') : '';
    const invoiceUrl = getInvoiceDirectUrl(inv.id);
    const text = encodeURIComponent(
      `Bonjour ${inv.clientName},\n\nVoici votre facture #${inv.id} d'un montant de ${inv.total.toFixed(2)} $ CAD émise par ${activeCompany?.companyName || companyName || 'StartBill'}.\nÉchéance : ${inv.dueDate || inv.date}.\n\nConsultez votre facture en ligne : ${invoiceUrl}\n\nMerci de procéder au règlement.`
    );
    const url = clientPhone 
      ? `https://api.whatsapp.com/send?phone=${clientPhone}&text=${text}` 
      : `https://api.whatsapp.com/send?text=${text}`;
    openSafeExternalWindow(url, ['https:']);
    triggerToast(`Ouverture de WhatsApp avec le lien direct de la facture ${inv.id}...`);
  };

  const handleShareEmail = async (inv: Invoice, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const clientObj = clients.find(c => c.name === inv.clientName);
    const to = clientObj?.email || '';
    const subject = `Facture #${inv.id} - ${inv.clientName}`;
    const body = `Bonjour ${inv.clientName},\n\nVeuillez trouver ci-joint le PDF de votre facture #${inv.id} d'un montant de ${inv.total.toFixed(2)} $ CAD.\nDate d'échéance : ${inv.dueDate || inv.date}.\n\nCordialement,\n${activeCompany?.companyName || companyName || 'StartBill Facturation'}`;
    try {
      await sendInvoiceByEmailWithPdf(inv, to, subject, body);
    } catch {}
  };

  const handleShareSms = async (inv: Invoice, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const clientObj = clients.find(c => c.name === inv.clientName);
    const clientPhone = clientObj?.phone ? clientObj.phone.replace(/[^0-9]/g, '') : '';
    const invoiceUrl = getInvoiceDirectUrl(inv.id);
    const text = encodeURIComponent(
      `Bonjour ${inv.clientName}, voici le lien de votre facture #${inv.id} (${inv.total.toFixed(2)} $ CAD) : ${invoiceUrl} (Échéance : ${inv.dueDate || inv.date}).`
    );
    const url = clientPhone ? `sms:${clientPhone}?body=${text}` : `sms:?body=${text}`;
    openSafeExternalWindow(url, ['sms:']);
    try {
      if (inv.status !== 'Payée' && inv.status !== 'paid' && inv.status !== 'Partiellement payée' && inv.status !== 'partial') {
        await onUpdateInvoiceStatus(inv.id, 'Envoyée');
      }
      triggerToast(`SMS ouvert avec le lien direct de la facture ${inv.id}...`);
    } catch {
      triggerToast("Erreur lors de la mise à jour du statut de la facture.");
    }
  };

  const handleShareFacebook = (inv: Invoice, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const shareText = encodeURIComponent(`Facture #${inv.id} pour ${inv.clientName} - Montant : ${inv.total.toFixed(2)} $ CAD`);
    const shareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(getInvoiceDirectUrl(inv.id))}&quote=${shareText}`;
    openSafeExternalWindow(shareUrl, ['https:']);
    triggerToast('Ouverture du partage Facebook...');
  };

  const handleCopyInvoiceLink = (inv: Invoice, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const link = getInvoiceDirectUrl(inv.id);
    if (navigator.clipboard) {
      navigator.clipboard.writeText(link);
      triggerToast(`Lien direct de la facture #${inv.id} copié dans le presse-papier !`);
    } else {
      triggerToast(`Lien direct : ${link}`);
    }
  };

  const handleGenerateStripePayment = async (inv: Invoice, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setIsGeneratingPaymentLink(true);
    try {
      const res = await createInvoiceOnlinePayment({
        invoiceId: inv.id,
        clientName: inv.clientName,
        totalAmount: inv.total,
        currency: inv.currency || 'CAD'
      });
      if (res.success && res.url) {
        setStripePaymentModal({
          isOpen: true,
          url: res.url,
          invoiceId: inv.id,
          amount: inv.total,
          clientName: inv.clientName
        });
        triggerToast('Lien de paiement Stripe sécurisé généré avec succès !');
      } else {
        triggerToast(res.error || 'Erreur lors de la création du lien Stripe. Vérifiez votre clé restreinte.');
      }
    } catch (err: any) {
      triggerToast(`Erreur : ${err.message}`);
    } finally {
      setIsGeneratingPaymentLink(false);
    }
  };

  const handleAddItemLine = () => {
    setInvItems([...invItems, { description: '', quantity: 1, unitPrice: 0, total: 0 }]);
  };

  const handleRemoveItemLine = (index: number) => {
    if (invItems.length <= 1) return;
    setInvItems(invItems.filter((_, i) => i !== index));
  };

  const handleItemChange = (index: number, field: string, val: any) => {
    const updated = [...invItems];
    const item = { ...updated[index], [field]: val };
    if (field === 'quantity' || field === 'unitPrice') {
      const rawQ = field === 'quantity' ? parseFloat(val) : item.quantity;
      const rawU = field === 'unitPrice' ? parseFloat(val) : item.unitPrice;
      const q = Math.max(0, isNaN(rawQ) ? 0 : rawQ);
      const u = Math.max(0, isNaN(rawU) ? 0 : rawU);
      if (field === 'quantity') item.quantity = q;
      if (field === 'unitPrice') item.unitPrice = u;
      item.total = parseFloat((q * u).toFixed(2));
    }
    updated[index] = item;
    setInvItems(updated);
  };

  // Subtotal & Regional Tax calculation for form
  const computedSubtotal = invItems.reduce((s, it) => s + (it.total || 0), 0);
  const regionalTaxCalc = calculateRegionalTaxes(
    computedSubtotal,
    currentRegion,
    currentRegion === 'canada' 
      ? invProvince 
      : (invTaxMode === 'custom' ? (parseFloat(invCustomTaxRate) || 0) : undefined),
    invTaxMode === 'exempt'
  );

  const handleSaveInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const scopedCompanyId = activeCompany?.id || 'comp_sante';
    const scopedCompanyName = activeCompany?.companyName || 'Santé.Inc';
    const newInvoiceObj: Invoice = {
      id: editingId,
      clientName: invClientName,
      date: invDate,
      dueDate: invDueDate || invDate,
      province: currentRegion === 'canada' ? invProvince : (regionalTaxCalc.isExempt ? 'Exonéré' : `${regionalTaxCalc.taxName} (${regionalTaxCalc.taxRateDisplay})`),
      status: invStatus,
      subtotal: computedSubtotal,
      tps: currentRegion === 'canada' ? regionalTaxCalc.tax1Amount : 0,
      tvq: currentRegion === 'canada' ? (regionalTaxCalc.tax2Amount || 0) : 0,
      taxAmount: regionalTaxCalc.totalTax,
      taxName: regionalTaxCalc.taxName,
      total: regionalTaxCalc.total,
      currency: invCurrency,
      description: invDescription,
      items: invItems,
      companyId: scopedCompanyId,
      companyName: scopedCompanyName,
      region: currentRegion
    };

    try {
      if (isEditing) {
        await onUpdateInvoice(newInvoiceObj);
        triggerToast(`Facture ${editingId} mise à jour avec succès !`);
      } else {
        await onAddInvoice(newInvoiceObj);
        triggerToast(`Nouvelle facture ${editingId} créée avec succès !`);
      }
      setShowModal(false);
    } catch {
      triggerToast("Erreur lors de l'enregistrement de la facture.");
    }
  };

  const handleDuplicateInvoice = async (inv: Invoice) => {
    const duplId = `FACT-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`;
    const duplInv: Invoice = {
      ...inv,
      id: duplId,
      date: new Date().toISOString().split('T')[0],
      status: 'Brouillon',
      companyId: inv.companyId || activeCompany?.id || 'comp_sante',
      companyName: inv.companyName || activeCompany?.companyName || 'Santé.Inc'
    };
    try {
      await onAddInvoice(duplInv);
      triggerToast(`Facture ${inv.id} dupliquée sous le numéro ${duplId}`);
    } catch {
      triggerToast("Erreur lors de la duplication de la facture.");
    }
  };

  // Status helper class
  const getStatusBadgeClass = (status: InvoiceStatus) => {
    switch (status) {
      case 'Payée':
      case 'paid':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      case 'Partiellement payée':
      case 'partial':
        return 'bg-amber-100 text-amber-800 border-amber-200';
      case 'En retard':
        return 'bg-rose-100 text-rose-800 border-rose-200';
      case 'Envoyée':
        return 'bg-blue-100 text-blue-800 border-blue-200';
      default:
        return 'bg-secondary-100 text-secondary-700 border-secondary-200';
    }
  };

  // Filter invoices
  const filteredInvoices = invoices.filter((inv) => {
    const matchesSearch = 
      inv.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      inv.clientName.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesClient = !selectedClientFilter || inv.clientName === selectedClientFilter;

    let matchesTab = true;
    if (statusTab === 'Envoyées') matchesTab = inv.status === 'Envoyée' || inv.status === 'Partiellement payée';
    if (statusTab === 'Payées') matchesTab = inv.status === 'Payée' || inv.status === 'paid';
    if (statusTab === 'En retard') matchesTab = inv.status === 'En retard' || ((inv.status !== 'Payée' && inv.status !== 'paid') && isInvoiceOverdue(inv.dueDate));
    if (statusTab === 'Brouillons') matchesTab = inv.status === 'Brouillon';

    return matchesSearch && matchesClient && matchesTab;
  });

  const selectedInvoice = invoices.find((inv) => inv.id === selectedInvoiceId) || invoices[0];

  if (dbLoading) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <Loader size="lg" label="Chargement des factures..." />
      </div>
    );
  }

  if (dbError) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <ErrorState 
          title="Erreur de chargement" 
          message={dbError} 
          onRetry={fetchFirestoreData} 
        />
      </div>
    );
  }

  // ==========================================
  // VIEW: INVOICE DETAIL VIEW
  // ==========================================
  if (currentScreen === 'invoice_detail' && selectedInvoice) {
    const taxRes = calculateTaxes(selectedInvoice.province || 'Québec', selectedInvoice.subtotal);

    const total = selectedInvoice.total;
    const amountPaid = selectedInvoice.amountPaid !== undefined 
      ? selectedInvoice.amountPaid 
      : ((selectedInvoice.status === 'Payée' || selectedInvoice.status === 'paid') ? total : 0);
    const remainingBalance = selectedInvoice.remainingBalance !== undefined 
      ? selectedInvoice.remainingBalance 
      : (total - amountPaid);

    const handleSavePayment = async () => {
      const finalAmountPaid = paymentOption === 'total' ? total : (parseFloat(customAmountPaid) || 0);
      const finalRemaining = parseFloat(Math.max(0, total - finalAmountPaid).toFixed(2));
      
      let finalStatus: InvoiceStatus = 'Brouillon';
      if (finalAmountPaid >= total) {
        finalStatus = 'Payée';
      } else if (finalAmountPaid > 0) {
        finalStatus = 'Partiellement payée';
      } else if (selectedInvoice.status === 'Envoyée' || selectedInvoice.status === 'En retard') {
        finalStatus = selectedInvoice.status;
      } else {
        finalStatus = 'Brouillon';
      }

      const updatedInv: Invoice = {
        ...selectedInvoice,
        amountPaid: finalAmountPaid,
        remainingBalance: finalRemaining,
        status: finalStatus
      };
      if (finalAmountPaid >= total) {
        updatedInv.paymentStatus = 'paid';
      } else if (finalAmountPaid > 0) {
        updatedInv.paymentStatus = 'partial';
      } else {
        delete updatedInv.paymentStatus;
      }

      try {
        await onUpdateInvoice(updatedInv);
        triggerToast(`Paiement de ${finalAmountPaid.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $ enregistré !`);
      } catch {
        triggerToast("Erreur lors de l'enregistrement du paiement.");
      }
    };

    return (
      <div className="w-full max-w-4xl mx-auto px-4 py-4 md:px-6 md:py-6 pb-32 space-y-6">
        {/* Navigation Bar */}
        <div className="flex items-center justify-between border-b border-secondary-200 pb-3 no-print">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setScreen('invoices')}
            className="text-secondary-600 hover:text-secondary-900"
          >
            <ChevronLeft className="w-4 h-4" /> Retour aux factures
          </Button>

          <div className="flex items-center gap-2">
            <span className="text-[10px] text-secondary-400 uppercase font-bold tracking-wider">Statut :</span>
            <span className={`text-[10px] uppercase font-extrabold px-3 py-1 rounded-full border ${getStatusBadgeClass(selectedInvoice.status)}`}>
              {selectedInvoice.status}
            </span>
          </div>
        </div>

        {/* Printable Single-Page Invoice Document */}
        <div id="printable-invoice-content" className="w-full max-w-3xl mx-auto">
          <Card className="bg-white border-secondary-200 shadow-lg p-5 md:p-7 space-y-3.5 relative overflow-hidden">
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

            {/* Top Accent bar */}
            <div className={`absolute top-0 left-0 right-0 h-1.5 ${
              selectedInvoice.status === 'Payée' ? 'bg-emerald-500' : 'bg-primary-600'
            }`} />

            {/* Header: Seller Company Info (strictly emoji-free & icon-free) */}
            <div className="flex flex-col md:flex-row justify-between items-start border-b border-secondary-100 pb-3.5 gap-3">
              <div>
                {isSafeImageSrc(activeCompany?.logoUrl) ? (
                  <div className="h-10 w-32 flex items-center justify-start overflow-hidden mb-1.5">
                    <img
                      src={isSafeImageSrc(activeCompany?.logoUrl)}
                      alt={stripEmojis(activeCompany?.companyName || 'Entreprise')}
                      className="max-h-full max-w-full object-contain"
                      onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                      referrerPolicy="no-referrer"
                    />
                  </div>
                ) : null}
                <div className="text-xs text-secondary-500 leading-snug">
                  <p className="text-sm font-black text-secondary-900">
                    {stripEmojis(activeCompany?.companyName || 'Startbill Services Numériques Inc.')}
                  </p>
                  <p>{stripEmojis(activeCompany?.address || '1000 Rue de la Gauchetière O, Suite 2400')}</p>
                  {!activeCompany?.address && <p>Montréal, QC H3B 4W5, Canada</p>}
                  {activeCompany?.phone && <p>Tél : {stripEmojis(activeCompany.phone)}</p>}
                  <p className="mt-0.5">
                    TPS/NE : {stripEmojis(activeCompany?.taxId1 || '123456789 RT0001')} • TVQ : {stripEmojis(activeCompany?.taxId2 || '1234567890 TQ0001')}
                  </p>
                </div>
              </div>

              <div className="text-left md:text-right">
                <h1 className="text-xl font-black text-secondary-900 tracking-tight uppercase">FACTURE</h1>
                <p className="text-xs font-bold text-primary-600 font-mono mt-0.5">{stripEmojis(selectedInvoice.id)}</p>
                <div className="text-[11px] text-secondary-500 mt-1.5 space-y-0.5">
                  <p><span className="font-semibold text-secondary-700">Date d'émission :</span> {stripEmojis(selectedInvoice.date)}</p>
                  <p><span className="font-semibold text-secondary-700">Date d'échéance :</span> {stripEmojis(selectedInvoice.dueDate || selectedInvoice.date)}</p>
                  <p><span className="font-semibold text-secondary-700">Province fiscale :</span> {stripEmojis(selectedInvoice.province || 'Québec')}</p>
                </div>
              </div>
            </div>

            {/* Client Info Banner */}
            <div className="bg-secondary-50/70 border border-secondary-200/80 rounded-xl p-3 flex flex-col md:flex-row justify-between gap-3">
              <div>
                <span className="text-[10px] font-bold text-secondary-400 uppercase tracking-wider block mb-0.5">FACTURÉ À :</span>
                <p className="text-xs font-black text-secondary-900">{stripEmojis(selectedInvoice.clientName)}</p>
                <p className="text-[11px] text-secondary-600 font-medium">Canada</p>
              </div>

              <div className="text-left md:text-right">
                <span className="text-[10px] font-bold text-secondary-400 uppercase tracking-wider block mb-0.5">DÉTAILS DU PAIEMENT :</span>
                <p className="text-[11px] text-secondary-700 font-semibold">{stripEmojis(activeCompany?.defaultPaymentMethod || 'Virement Interac / Bancaire')}</p>
                <p className="text-[11px] text-secondary-500">Devise : {stripEmojis(selectedInvoice.currency || 'CAD')} ($)</p>
              </div>
            </div>

            {selectedInvoice.description && stripEmojis(selectedInvoice.description) && (
              <div className="text-[11px] text-secondary-600 bg-secondary-50/50 p-2 rounded-lg border border-secondary-100">
                <span className="font-bold text-secondary-400 text-[9px] uppercase tracking-wider block mb-0.5">Description</span>
                <p className="leading-snug">{stripEmojis(selectedInvoice.description)}</p>
              </div>
            )}

            {/* Items Table */}
            <div className="border border-secondary-200 rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-secondary-100/70 border-b border-secondary-200 text-secondary-700 font-bold uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="py-2 px-4">Description</th>
                    <th className="py-2 px-3 text-center">Qté</th>
                    <th className="py-2 px-3 text-right">Prix Unitaire</th>
                    <th className="py-2 px-4 text-right">Total ($)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-secondary-100">
                  {selectedInvoice.items && selectedInvoice.items.length > 0 ? (
                    selectedInvoice.items.map((item, idx) => (
                      <tr key={idx} className="hover:bg-secondary-50/50">
                        <td className="py-2 px-4 font-semibold text-secondary-800">{stripEmojis(item.description) || 'Prestation de services'}</td>
                        <td className="py-2 px-3 text-center text-secondary-600 font-medium">{item.quantity}</td>
                        <td className="py-2 px-3 text-right text-secondary-600 font-medium">
                          $ {item.unitPrice.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-2 px-4 text-right font-bold text-secondary-900">
                          $ {item.total.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td className="py-2 px-4 font-semibold text-secondary-800">Prestation de services professionnels</td>
                      <td className="py-2 px-3 text-center text-secondary-600 font-medium">1</td>
                      <td className="py-2 px-3 text-right text-secondary-600 font-medium">
                        $ {selectedInvoice.subtotal.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2 px-4 text-right font-bold text-secondary-900">
                        $ {selectedInvoice.subtotal.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Subtotal & Taxes Summary Box */}
            <div className="flex justify-end pt-1">
              <div className="w-full md:w-72 bg-secondary-50/80 border border-secondary-200 rounded-xl p-3 space-y-1.5 text-xs">
                <div className="flex justify-between text-secondary-600">
                  <span>Sous-total HT :</span>
                  <span className="font-bold text-secondary-900">$ {selectedInvoice.subtotal.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}</span>
                </div>

                {taxRes.gst > 0 && (
                  <div className="flex justify-between text-secondary-500">
                    <span>TPS (5.0%) :</span>
                    <span className="font-semibold text-secondary-800">$ {taxRes.gst.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}</span>
                  </div>
                )}

                {taxRes.qst > 0 && (
                  <div className="flex justify-between text-secondary-500">
                    <span>TVQ (9.975%) :</span>
                    <span className="font-semibold text-secondary-800">$ {taxRes.qst.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}</span>
                  </div>
                )}

                {taxRes.hst > 0 && (
                  <div className="flex justify-between text-secondary-500">
                    <span>TVH (13%) :</span>
                    <span className="font-semibold text-secondary-800">$ {taxRes.hst.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}</span>
                  </div>
                )}

                <div className="border-t border-secondary-200 pt-1.5 flex justify-between font-black text-sm text-secondary-900">
                  <span>TOTAL TTC :</span>
                  <span className="text-primary-700">$ {taxRes.total.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} {stripEmojis(selectedInvoice.currency || 'CAD')}</span>
                </div>
              </div>
            </div>
          </Card>
        </div>

        {/* Actions Bar */}
        <div className="space-y-2 no-print">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <button
              type="button"
              disabled={isGeneratingPaymentLink}
              onClick={() => {
                if (!canUseStripePayment) {
                  triggerStartUpgrade('Paiement en ligne Stripe');
                  return;
                }
                handleGenerateStripePayment(selectedInvoice);
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl font-bold text-xs shadow-xs transition cursor-pointer disabled:opacity-50 ${
                canUseStripePayment
                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-400 border border-slate-200'
              }`}
            >
              {canUseStripePayment ? <CreditCard className="w-4 h-4" /> : <Lock className="w-3.5 h-3.5 text-slate-400" />}
              <span>{isGeneratingPaymentLink ? 'Création...' : 'Payer via Stripe'}</span>
              {!canUseStripePayment && (
                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600 uppercase">Start</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (!canUseWhatsAppChannel) {
                  triggerStartUpgrade('Envoi par WhatsApp');
                  return;
                }
                const clientObj = clients.find(c => c.name === selectedInvoice.clientName);
                const invoiceUrl = getInvoiceDirectUrl(selectedInvoice.id);
                setWhatsappRecipient(clientObj?.phone || '');
                setWhatsappMessage(
                  `Bonjour ${selectedInvoice.clientName},\n\nVoici votre facture #${selectedInvoice.id} d'un montant de ${selectedInvoice.total.toFixed(2)} $ CAD émise par ${activeCompany?.companyName || companyName || 'StartBill'}.\nÉchéance : ${selectedInvoice.dueDate || selectedInvoice.date}.\n\nConsultez votre facture en ligne : ${invoiceUrl}\n\nMerci de procéder au règlement.`
                );
                setEmailRecipient(clientObj?.email || '');
                setEmailSubject(`Facture #${selectedInvoice.id} - ${selectedInvoice.clientName}`);
                setEmailMessage(
                  `Bonjour ${selectedInvoice.clientName},\n\nVeuillez trouver ci-joint le PDF de votre facture #${selectedInvoice.id} d'un montant de ${selectedInvoice.total.toFixed(2)} $ CAD.\nDate d'échéance : ${selectedInvoice.dueDate || selectedInvoice.date}.\n\nCordialement,\n${activeCompany?.companyName || companyName || 'StartBill Facturation'}`
                );
                setSendChannel('whatsapp');
                setShowEmailModal(true);
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl font-bold text-xs shadow-xs transition cursor-pointer ${
                canUseWhatsAppChannel
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-400 border border-slate-200'
              }`}
            >
              {canUseWhatsAppChannel ? <MessageCircle className="w-4 h-4" /> : <Lock className="w-3.5 h-3.5 text-slate-400" />}
              <span>Envoyer par WhatsApp</span>
              {!canUseWhatsAppChannel && (
                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600 uppercase">Start</span>
              )}
            </button>

            <Button
              variant="primary"
              size="md"
              onClick={() => {
                const clientObj = clients.find(c => c.name === selectedInvoice.clientName);
                const invoiceUrl = getInvoiceDirectUrl(selectedInvoice.id);
                setEmailRecipient(clientObj?.email || '');
                setEmailSubject(`Facture #${selectedInvoice.id} - ${selectedInvoice.clientName}`);
                setEmailMessage(
                  `Bonjour ${selectedInvoice.clientName},\n\nVeuillez trouver ci-joint le PDF de votre facture #${selectedInvoice.id} d'un montant de ${selectedInvoice.total.toFixed(2)} $ CAD.\nDate d'échéance : ${selectedInvoice.dueDate || selectedInvoice.date}.\n\nCordialement,\n${activeCompany?.companyName || companyName || 'StartBill Facturation'}`
                );
                setWhatsappRecipient(clientObj?.phone || '');
                setWhatsappMessage(
                  `Bonjour ${selectedInvoice.clientName},\n\nVoici votre facture #${selectedInvoice.id} d'un montant de ${selectedInvoice.total.toFixed(2)} $ CAD émise par ${activeCompany?.companyName || companyName || 'StartBill'}.\nÉchéance : ${selectedInvoice.dueDate || selectedInvoice.date}.\n\nConsultez votre facture en ligne : ${invoiceUrl}\n\nMerci de procéder au règlement.`
                );
                setSendChannel('email');
                setShowEmailModal(true);
              }}
            >
              <Mail className="w-4 h-4" /> Envoyer par courriel
            </Button>

            <button
              type="button"
              onClick={() => handleShareFacebook(selectedInvoice)}
              className="flex items-center justify-center gap-2 py-2.5 px-3 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl font-bold text-xs transition cursor-pointer"
            >
              <Share2 className="w-4 h-4 text-blue-600" /> Partager (Facebook)
            </button>

            <Button
              variant="outline"
              size="md"
              className={!canDownloadInvoicePdf ? 'bg-slate-100 hover:bg-slate-200 text-slate-400 border-slate-200' : ''}
              onClick={() => {
                if (!canDownloadInvoicePdf) {
                  triggerStartUpgrade('Téléchargement PDF');
                  return;
                }
                downloadInvoicePdf({
                  invoiceId: selectedInvoice.id,
                  elementId: 'printable-invoice-content',
                  onStart: () => triggerToast('Génération du PDF professionnel en cours...'),
                  onSuccess: () => triggerToast('Facture PDF téléchargée avec succès !'),
                  onError: () => triggerToast('Impression de la facture seule lancée...')
                });
              }}
            >
              {canDownloadInvoicePdf ? (
                <Download className="w-4 h-4 text-secondary-600" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>Télécharger PDF</span>
              {!canDownloadInvoicePdf && (
                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600 uppercase">Start</span>
              )}
            </Button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={(e) => openEditInvoiceModal(selectedInvoice, e)}
              className="border border-secondary-200"
            >
              <Pencil className="w-3.5 h-3.5 text-secondary-500" /> Modifier
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => handleDuplicateInvoice(selectedInvoice)}
              className="border border-secondary-200"
            >
              <Copy className="w-3.5 h-3.5 text-secondary-500" /> Dupliquer
            </Button>

            <Button
              variant="danger"
              size="sm"
              onClick={() => setInvoiceToDelete(selectedInvoice.id)}
            >
              <Trash2 className="w-3.5 h-3.5" /> Supprimer
            </Button>
          </div>
        </div>

        {/* SEND MODAL: EMAIL & WHATSAPP OPTIONS */}
        {showEmailModal && (
          <div className="fixed inset-0 bg-secondary-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <Card className="w-full max-w-lg bg-white p-6 space-y-4 shadow-2xl rounded-2xl">
              <div className="flex items-center justify-between border-b border-secondary-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-primary-50 text-primary-600 flex items-center justify-center font-bold">
                    <Send className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-secondary-900">
                      Envoyer la facture #{selectedInvoice.id}
                    </h3>
                    <p className="text-[11px] text-secondary-500 font-medium">
                      Choisissez le canal de transmission : Courriel ou WhatsApp.
                    </p>
                  </div>
                </div>
                <button onClick={() => setShowEmailModal(false)} className="text-secondary-400 hover:text-secondary-700">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Tabs Switcher: Email vs WhatsApp vs SMS */}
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
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-600" /> WhatsApp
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

              {/* Content: Email Option */}
              {sendChannel === 'email' ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Adresse courriel du destinataire
                    </label>
                    <Input
                      type="email"
                      placeholder="client@domaine.ca"
                      value={emailRecipient}
                      onChange={(e) => setEmailRecipient(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Objet du courriel
                    </label>
                    <Input
                      type="text"
                      placeholder="Facture #..."
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Message d'accompagnement
                    </label>
                    <textarea
                      rows={4}
                      value={emailMessage}
                      onChange={(e) => setEmailMessage(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:bg-white leading-relaxed"
                    />
                  </div>

                  <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 space-y-1.5 text-[11px] text-blue-900">
                    <div className="flex items-center gap-1.5 font-extrabold text-blue-800">
                      <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span>Pièce jointe PDF incluse : Facture_{stripEmojis(selectedInvoice.id)}.pdf</span>
                    </div>
                    <p className="text-blue-800/90">
                      Le PDF professionnel de la facture sera joint au partage ou téléchargé automatiquement avec votre courriel prêt à envoyer.
                    </p>
                  </div>
                </div>
              ) : sendChannel === 'whatsapp' ? (
                /* Content: WhatsApp Option */
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Numéro de téléphone / WhatsApp du client
                    </label>
                    <Input
                      type="tel"
                      placeholder="+1 (514) 000-0000"
                      value={whatsappRecipient}
                      onChange={(e) => setWhatsappRecipient(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Message WhatsApp avec lien direct vers la facture
                    </label>
                    <textarea
                      rows={5}
                      value={whatsappMessage}
                      onChange={(e) => setWhatsappMessage(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-emerald-500 focus:bg-white leading-relaxed"
                    />
                  </div>

                  <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-3 text-[11px] text-emerald-800 flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">Lien inclus : {getInvoiceDirectUrl(selectedInvoice.id)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (navigator.clipboard) {
                          navigator.clipboard.writeText(whatsappMessage);
                          triggerToast("Message WhatsApp et lien copiés !");
                        }
                      }}
                      className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-2.5 py-1 rounded-lg shrink-0 transition cursor-pointer"
                    >
                      Copier
                    </button>
                  </div>
                </div>
              ) : (
                /* Content: SMS Option */
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Numéro de téléphone mobile du client (SMS)
                    </label>
                    <Input
                      type="tel"
                      placeholder="+1 (514) 000-0000"
                      value={whatsappRecipient}
                      onChange={(e) => setWhatsappRecipient(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Message SMS avec lien direct vers la facture
                    </label>
                    <textarea
                      rows={4}
                      value={whatsappMessage}
                      onChange={(e) => setWhatsappMessage(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-purple-500 focus:bg-white leading-relaxed"
                    />
                  </div>

                  <div className="bg-purple-50 border border-purple-100 rounded-xl p-3 text-[11px] text-purple-800 flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">Lien inclus : {getInvoiceDirectUrl(selectedInvoice.id)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (navigator.clipboard) {
                          navigator.clipboard.writeText(whatsappMessage);
                          triggerToast("Texte SMS et lien copiés !");
                        }
                      }}
                      className="text-xs bg-purple-600 hover:bg-purple-700 text-white font-bold px-2.5 py-1 rounded-lg shrink-0 transition cursor-pointer"
                    >
                      Copier
                    </button>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-secondary-100">
                <Button variant="outline" size="sm" onClick={() => setShowEmailModal(false)}>
                  Annuler
                </Button>
                {sendChannel === 'email' ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={async () => {
                      if (!emailRecipient || !emailRecipient.includes('@')) {
                        triggerToast("Veuillez saisir une adresse courriel valide.");
                        return;
                      }
                      try {
                        await sendInvoiceByEmailWithPdf(
                          selectedInvoice,
                          emailRecipient,
                          emailSubject,
                          emailMessage
                        );
                        if (selectedInvoice.status !== 'Payée' && selectedInvoice.status !== 'paid' && selectedInvoice.status !== 'Partiellement payée' && selectedInvoice.status !== 'partial') {
                          await onUpdateInvoiceStatus(selectedInvoice.id, 'Envoyée');
                        }
                        setShowEmailModal(false);
                      } catch (err: any) {
                        if (err?.name !== 'AbortError') {
                          triggerToast("Erreur lors de la préparation de l'envoi par courriel.");
                        }
                      }
                    }}
                  >
                    <Mail className="w-3.5 h-3.5" /> Envoyer avec PDF
                  </Button>
                ) : sendChannel === 'whatsapp' ? (
                  <button
                    type="button"
                    onClick={async () => {
                      const invoiceUrl = getInvoiceDirectUrl(selectedInvoice.id);
                      const finalText = whatsappMessage.includes('?invoice=') || whatsappMessage.includes('#invoice-')
                        ? whatsappMessage
                        : `${whatsappMessage}\n\nLien vers votre facture : ${invoiceUrl}`;
                      const cleanPhone = whatsappRecipient.replace(/[^0-9]/g, '');
                      const encodedText = encodeURIComponent(finalText);
                      const url = cleanPhone
                        ? `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedText}`
                        : `https://api.whatsapp.com/send?text=${encodedText}`;
                      openSafeExternalWindow(url, ['https:']);
                      try {
                        if (selectedInvoice.status !== 'Payée' && selectedInvoice.status !== 'paid' && selectedInvoice.status !== 'Partiellement payée' && selectedInvoice.status !== 'partial') {
                          await onUpdateInvoiceStatus(selectedInvoice.id, 'Envoyée');
                        }
                        setShowEmailModal(false);
                        triggerToast(`Ouverture de WhatsApp avec le lien de la facture ${selectedInvoice.id} !`);
                      } catch {
                        triggerToast("Erreur lors de la mise à jour du statut de la facture.");
                      }
                    }}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2 px-4 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> Envoyer le lien via WhatsApp
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      const invoiceUrl = getInvoiceDirectUrl(selectedInvoice.id);
                      const finalText = whatsappMessage.includes('?invoice=') || whatsappMessage.includes('#invoice-')
                        ? whatsappMessage
                        : `${whatsappMessage} Lien : ${invoiceUrl}`;
                      const cleanPhone = whatsappRecipient.replace(/[^0-9]/g, '');
                      const encodedText = encodeURIComponent(finalText);
                      const url = cleanPhone ? `sms:${cleanPhone}?body=${encodedText}` : `sms:?body=${encodedText}`;
                      openSafeExternalWindow(url, ['sms:']);
                      try {
                        if (selectedInvoice.status !== 'Payée' && selectedInvoice.status !== 'paid' && selectedInvoice.status !== 'Partiellement payée' && selectedInvoice.status !== 'partial') {
                          await onUpdateInvoiceStatus(selectedInvoice.id, 'Envoyée');
                        }
                        setShowEmailModal(false);
                        triggerToast(`Application SMS ouverte avec le lien de la facture ${selectedInvoice.id} !`);
                      } catch {
                        triggerToast("Erreur lors de la mise à jour du statut de la facture.");
                      }
                    }}
                    className="bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs py-2 px-4 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <Smartphone className="w-3.5 h-3.5" /> Envoyer le lien via SMS
                  </button>
                )}
              </div>
            </Card>
          </div>
        )}
      </div>
    );
  }

  // Count open / unpaid invoices for the Paiements & Encaissements tab badge
  const pendingPaymentsCount = invoices.filter((inv) => {
    const st = getPaymentSectionStatus(inv);
    return st !== 'Payé';
  }).length;

  // ==========================================
  // MAIN VIEW: FACTURES & PAIEMENTS UNIFIED WORKSPACE
  // ==========================================
  return (
    <div className="flex-1 flex flex-col overflow-y-auto px-4 py-4 md:px-6 md:py-6 pb-24 max-w-7xl mx-auto w-full space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-secondary-200 pb-4">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-secondary-900 flex items-center gap-2.5 tracking-tight">
            <FileText className="w-6 h-6 text-primary-600" />
            <span>Factures &amp; Paiements</span>
          </h1>
          <p className="text-xs text-secondary-500 font-medium mt-1">
            Gestion des factures clients, taxes canadiennes, suivi des encaissements et reçus officiels.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            id="btn-open-terminal-import"
            onClick={() => setShowTerminalImportModal(true)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-blue-400 text-slate-700 text-xs font-bold shadow-xs transition min-h-[42px] cursor-pointer"
          >
            <Upload className="w-4 h-4 text-blue-600" />
            <span>Importer caisse / terminal</span>
          </button>

          <Button
            id="btn-trigger-new-invoice"
            variant="primary"
            size="md"
            onClick={() => openNewInvoiceModal()}
            className="shadow-sm min-h-[42px]"
          >
            <Plus className="w-4 h-4" /> Nouvelle facture
          </Button>
        </div>
      </div>

      {/* Unified Workspace Switcher: Factures | Paiements & Encaissements */}
      <div className="inline-flex w-full sm:w-auto p-1 bg-slate-100 border border-slate-200/80 rounded-2xl gap-1">
        <button
          type="button"
          onClick={() => {
            setActiveWorkspaceTab('invoices');
            if (currentScreen !== 'invoices') setScreen('invoices');
          }}
          className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition min-h-[42px] cursor-pointer ${
            activeWorkspaceTab === 'invoices'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FileText className={`w-4 h-4 ${activeWorkspaceTab === 'invoices' ? 'text-blue-600' : 'text-slate-400'}`} />
          <span>Factures</span>
          <span className={`px-2 py-0.5 text-[10px] rounded-full font-extrabold tabular-nums ${
            activeWorkspaceTab === 'invoices' ? 'bg-blue-50 text-blue-700' : 'bg-slate-200/70 text-slate-600'
          }`}>
            {invoices.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveWorkspaceTab('payments');
            if (currentScreen !== 'payments') setScreen('payments');
          }}
          className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition min-h-[42px] cursor-pointer ${
            activeWorkspaceTab === 'payments'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Wallet className={`w-4 h-4 ${activeWorkspaceTab === 'payments' ? 'text-blue-600' : 'text-slate-400'}`} />
          <span>Paiements &amp; Encaissements</span>
          {pendingPaymentsCount > 0 && (
            <span className={`px-2 py-0.5 text-[10px] rounded-full font-extrabold tabular-nums ${
              activeWorkspaceTab === 'payments' ? 'bg-amber-100 text-amber-800' : 'bg-amber-100/80 text-amber-700'
            }`}>
              {pendingPaymentsCount}
            </span>
          )}
        </button>
      </div>

      {activeWorkspaceTab === 'payments' ? (
        <PaymentsPage
          embedded
          invoices={invoices}
          clients={clients}
          onRecordPayment={onRecordPayment || (async () => {})}
          triggerToast={triggerToast}
          setScreen={setScreen}
          setSelectedInvoiceId={(id) => setSelectedInvoiceId(id)}
          currencySymbol={currencySymbol || regionalCurrencySymbol}
          companyName={companyName || activeCompany?.companyName || 'Mon Entreprise Inc.'}
        />
      ) : (
        <>
          {/* Filter and Search controls */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="flex-1">
              <Input
                id="input-search-invoices-page"
                placeholder="Rechercher par numéro de facture ou nom de client..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                icon={<Search className="w-4 h-4 stroke-[1.75]" />}
              />
            </div>

            {/* Client filter select */}
            {clients.length > 0 && (
              <div className="w-full sm:w-56">
                <select
                  value={selectedClientFilter}
                  onChange={(e) => setSelectedClientFilter(e.target.value)}
                  className="w-full text-xs bg-white border border-secondary-200 rounded-xl py-2 px-3 outline-none focus:border-primary-500 font-semibold text-secondary-700 transition"
                >
                  <option value="">Tous les clients</option>
                  {clients.map(cli => (
                    <option key={cli.id} value={cli.name}>{cli.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Status Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {(['Toutes', 'Envoyées', 'Payées', 'En retard', 'Brouillons'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setStatusTab(tab)}
                className={`text-[11px] font-semibold px-3 py-1.5 rounded-xl transition border whitespace-nowrap ${
                  statusTab === tab
                    ? 'bg-primary-600 text-white border-primary-600 shadow-sm'
                    : 'bg-white text-secondary-600 border-secondary-200 hover:bg-secondary-50'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

      {/* Invoices List / Table */}
      {filteredInvoices.length === 0 ? (
        <EmptyState
          id="empty-invoices"
          icon={<FileText className="w-7 h-7 stroke-[1.5]" />}
          title={searchQuery || selectedClientFilter ? "Aucune facture trouvée" : "Aucune facture"}
          description={
            searchQuery || selectedClientFilter
              ? "Aucune facture ne correspond à vos filtres actuels."
              : "Créez votre première facture professionnelle pour votre entreprise."
          }
          actionLabel="Nouvelle facture"
          onAction={() => openNewInvoiceModal()}
        />
      ) : (
        <div className="bg-white border border-secondary-200 rounded-2xl overflow-hidden shadow-sm">
          {/* Scrollable Table View for all screen sizes */}
          <div className="max-h-[380px] md:max-h-[420px] overflow-y-auto overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[650px] md:min-w-full">
              <thead className="sticky top-0 z-10 bg-secondary-50 shadow-sm">
                <tr>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider">Numéro</th>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider">Client</th>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider">Date</th>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider">Échéance</th>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider">Statut</th>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider text-right">Montant ($)</th>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-secondary-100">
                {filteredInvoices.map((inv) => (
                  <tr
                    key={inv.id}
                    onClick={() => {
                      setSelectedInvoiceId(inv.id);
                      setScreen('invoice_detail');
                    }}
                    className="hover:bg-secondary-50/70 cursor-pointer transition"
                  >
                    <td className="py-3.5 px-4 font-black text-secondary-900">{inv.id}</td>
                    <td className="py-3.5 px-4 font-bold text-secondary-800">{inv.clientName}</td>
                    <td className="py-3.5 px-4 text-secondary-500 font-medium">{inv.date}</td>
                    <td className="py-3.5 px-4 text-secondary-500 font-medium">{inv.dueDate || inv.date}</td>
                    <td className="py-3.5 px-4">
                      <span className={`text-[9px] font-bold px-2.5 py-1 rounded-full border ${getStatusBadgeClass(inv.status)}`}>
                        {inv.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-black text-secondary-900">
                      $ {inv.total.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-center gap-1.5">
                        {/* Menu Envoyer / Partager via WhatsApp / Courriel / Facebook */}
                        <Menu
                          id={`invoice-share-${inv.id}`}
                          align="right"
                          trigger={
                            <button
                              type="button"
                              className="px-2.5 py-1 bg-primary-50 hover:bg-primary-100 text-primary-700 hover:text-primary-800 rounded-lg border border-primary-200 transition cursor-pointer flex items-center gap-1 text-[11px] font-extrabold shadow-2xs group"
                              title="Envoyer la facture via WhatsApp, Courriel ou Facebook"
                            >
                              <Send className="w-3.5 h-3.5 text-primary-600 group-hover:translate-x-0.5 transition-transform" />
                              <span className="hidden sm:inline">Envoyer</span>
                            </button>
                          }
                          items={[
                            {
                              id: 'stripe-payment',
                              label: (
                                <div className={`flex items-center justify-between gap-2 py-1 font-bold text-xs w-full ${canUseStripePayment ? 'text-indigo-700' : 'text-slate-400 opacity-75'}`}>
                                  <span className="flex items-center gap-2">
                                    {canUseStripePayment ? <CreditCard className="w-4 h-4 text-indigo-600 shrink-0" /> : <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                                    <span>Lien Paiement Stripe</span>
                                  </span>
                                  {!canUseStripePayment && <span className="text-[8px] font-black px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600 uppercase">Start</span>}
                                </div>
                              ),
                              onClick: () => {
                                if (!canUseStripePayment) {
                                  triggerStartUpgrade('Paiement en ligne Stripe');
                                  return;
                                }
                                handleGenerateStripePayment(inv);
                              }
                            },
                            {
                              id: 'whatsapp',
                              label: (
                                <div className={`flex items-center justify-between gap-2 py-1 font-bold text-xs w-full ${canUseWhatsAppChannel ? 'text-emerald-700' : 'text-slate-400 opacity-75'}`}>
                                  <span className="flex items-center gap-2">
                                    {canUseWhatsAppChannel ? <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0" /> : <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                                    <span>Envoyer via WhatsApp</span>
                                  </span>
                                  {!canUseWhatsAppChannel && <span className="text-[8px] font-black px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600 uppercase">Start</span>}
                                </div>
                              ),
                              onClick: () => {
                                if (!canUseWhatsAppChannel) {
                                  triggerStartUpgrade('Envoi par WhatsApp');
                                  return;
                                }
                                handleShareWhatsApp(inv);
                              }
                            },
                            {
                              id: 'email',
                              label: (
                                <div className="flex items-center gap-2 py-1 text-primary-700 font-bold text-xs w-full">
                                  <Mail className="w-4 h-4 text-primary-600 shrink-0" />
                                  <span>Envoyer par Courriel</span>
                                </div>
                              ),
                              onClick: () => handleShareEmail(inv)
                            },
                            {
                              id: 'sms',
                              label: (
                                <div className={`flex items-center justify-between gap-2 py-1 font-bold text-xs w-full ${canUseWhatsAppChannel ? 'text-purple-700' : 'text-slate-400 opacity-75'}`}>
                                  <span className="flex items-center gap-2">
                                    {canUseWhatsAppChannel ? <Smartphone className="w-4 h-4 text-purple-600 shrink-0" /> : <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                                    <span>Envoyer par SMS</span>
                                  </span>
                                  {!canUseWhatsAppChannel && <span className="text-[8px] font-black px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-600 uppercase">Start</span>}
                                </div>
                              ),
                              onClick: () => {
                                if (!canUseWhatsAppChannel) {
                                  triggerStartUpgrade('Envoi par SMS');
                                  return;
                                }
                                handleShareSms(inv);
                              }
                            },
                            {
                              id: 'facebook',
                              label: (
                                <div className="flex items-center gap-2 py-1 text-blue-700 font-bold text-xs w-full">
                                  <Share2 className="w-4 h-4 text-blue-600 shrink-0" />
                                  <span>Partager sur Facebook</span>
                                </div>
                              ),
                              onClick: () => handleShareFacebook(inv)
                            },
                            {
                              id: 'copy-link',
                              label: (
                                <div className="flex items-center gap-2 py-1 text-slate-700 font-semibold text-xs border-t border-slate-100 pt-1.5 w-full hover:text-slate-900">
                                  <Copy className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                  <span>Copier le lien direct</span>
                                </div>
                              ),
                              onClick: () => handleCopyInvoiceLink(inv)
                            }
                          ]}
                        />

                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={(e) => openEditInvoiceModal(inv, e)}
                          title="Modifier"
                        >
                          <Pencil className="w-3.5 h-3.5 text-secondary-500" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => handleDuplicateInvoice(inv)}
                          title="Dupliquer"
                        >
                          <Copy className="w-3.5 h-3.5 text-secondary-500" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => setInvoiceToDelete(inv.id)}
                          title="Supprimer"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-error-500" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {/* ========================================== */}
      {/* MODAL: FORM CREATION / EDIT INVOICE */}
      {/* ========================================== */}
      {showModal && (
        <div
          className="fixed inset-0 bg-secondary-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center z-50 p-0 sm:p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-white shadow-2xl rounded-t-3xl sm:rounded-2xl border border-secondary-200 max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mt-2.5 sm:hidden shrink-0" />
            <div className="flex items-center justify-between border-b border-secondary-100 px-4 sm:px-6 py-3 flex-shrink-0">
              <h3 className="text-sm font-black text-secondary-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-primary-600" />
                {isEditing ? `Modifier Facture ${editingId}` : `Créer une Facture (${editingId})`}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="Fermer"
                className="text-secondary-400 hover:text-secondary-700 min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl hover:bg-secondary-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveInvoiceSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden text-left">
              <div className="overflow-y-auto overscroll-contain flex-1 min-h-0 px-4 sm:px-6 py-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider">
                    Client *
                  </label>
                  <select
                    value={invClientName}
                    onChange={(e) => setInvClientName(e.target.value)}
                    className="w-full text-xs bg-secondary-50/70 border border-secondary-200 rounded-xl py-2 px-3 outline-none focus:bg-white focus:border-primary-500 transition"
                  >
                    {clients.map((cli) => (
                      <option key={cli.id} value={cli.name}>{cli.name} {cli.company ? `(${cli.company})` : ''}</option>
                    ))}
                  </select>
                </div>

                {currentRegion === 'canada' ? (
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider">
                      Province Fiscale (Taxes) *
                    </label>
                    <select
                      value={invProvince}
                      onChange={(e) => setInvProvince(e.target.value)}
                      className="w-full text-xs bg-secondary-50/70 border border-secondary-200 rounded-xl py-2 px-3 outline-none focus:bg-white focus:border-primary-500 transition"
                    >
                      {CANADIAN_PROVINCES.map((p) => (
                        <option key={p.name} value={p.name}>
                          {p.name} ({p.pstLabel ? `${p.gstLabel ? `${p.gstLabel} + ` : ''}${p.pstLabel}` : p.gstLabel})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider">
                      Régime de taxe ({REGIONS[currentRegion]?.name || ''}) *
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={invTaxMode}
                        onChange={(e) => setInvTaxMode(e.target.value as any)}
                        className="flex-1 text-xs bg-secondary-50/70 border border-secondary-200 rounded-xl py-2 px-3 outline-none focus:bg-white focus:border-primary-500 transition font-medium"
                      >
                        <option value="standard">
                          {currentRegionalConfig.taxName || 'Taxe'} Standard ({currentRegionalConfig.taxRatePercent}%)
                        </option>
                        <option value="exempt">Exonéré / Hors taxe (0%)</option>
                        <option value="custom">Taux personnalisé...</option>
                      </select>
                      {invTaxMode === 'custom' && (
                        <div className="w-24 relative">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max="100"
                            value={invCustomTaxRate}
                            onChange={(e) => setInvCustomTaxRate(e.target.value)}
                            placeholder="%"
                            className="w-full text-xs bg-white border border-secondary-200 rounded-xl py-2 px-2.5 outline-none focus:border-primary-500 pr-6 font-bold"
                          />
                          <span className="absolute right-2 top-2 text-xs text-secondary-400 font-bold">%</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input
                  label="Date d'émission"
                  type="date"
                  value={invDate}
                  onChange={(e) => setInvDate(e.target.value)}
                />

                <Input
                  label="Date d'échéance"
                  type="date"
                  value={invDueDate}
                  onChange={(e) => setInvDueDate(e.target.value)}
                />

                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider">
                    Statut
                  </label>
                  <select
                    value={invStatus}
                    onChange={(e) => setInvStatus(e.target.value as InvoiceStatus)}
                    className="w-full text-xs bg-secondary-50/70 border border-secondary-200 rounded-xl py-2 px-3 outline-none focus:bg-white focus:border-primary-500 transition"
                  >
                    <option value="Envoyée">Envoyée</option>
                    <option value="Brouillon">Brouillon</option>
                    <option value="Payée">Payée</option>
                    <option value="En retard">En retard</option>
                  </select>
                </div>
              </div>

              {/* Items Table Lines */}
              <div className="space-y-2 pt-2 border-t border-secondary-100">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider block">
                      Produits et services
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowQuickAddProduct(!showQuickAddProduct)}
                      className="text-[10px] font-bold text-primary-600 hover:text-primary-800 flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Nouveau produit / service
                    </button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={handleAddItemLine}
                    >
                      <Plus className="w-3 h-3" /> Ajouter une ligne
                    </Button>
                  </div>
                </div>

                {/* Quick Add Product Inline Banner if toggled */}
                {showQuickAddProduct && (
                  <div className="bg-primary-50/70 border border-primary-200 rounded-xl p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-primary-900 flex items-center gap-1 text-[11px]">
                        <Package className="w-3.5 h-3.5 text-primary-600" /> Ajouter rapidement au catalogue
                      </span>
                      <button 
                        type="button" 
                        onClick={() => setShowQuickAddProduct(false)}
                        className="text-secondary-400 hover:text-secondary-700 p-0.5"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        placeholder="Nom du produit ou service *"
                        value={quickProdName}
                        onChange={(e) => setQuickProdName(e.target.value)}
                        className="bg-white border border-secondary-200 rounded-lg py-1 px-2.5 outline-none focus:border-primary-500 text-xs"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Prix unitaire ($) *"
                        value={quickProdPrice}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          setQuickProdPrice(isNaN(v) ? '' : Math.max(0, v).toString());
                        }}
                        className="bg-white border border-secondary-200 rounded-lg py-1 px-2.5 outline-none focus:border-primary-500 text-xs"
                      />
                      <div className="flex gap-1.5">
                        <select
                          value={quickProdCategory}
                          onChange={(e) => setQuickProdCategory(e.target.value)}
                          className="bg-white border border-secondary-200 rounded-lg py-1 px-2 outline-none text-xs flex-1"
                        >
                          <option value="Service">Service</option>
                          <option value="Consultation">Consultation</option>
                          <option value="Produit">Produit</option>
                          <option value="Forfait">Forfait</option>
                        </select>
                        <button
                          type="button"
                          onClick={handleCreateQuickProduct}
                          className="bg-primary-600 hover:bg-primary-700 text-white font-bold px-2.5 py-1 rounded-lg text-xs"
                        >
                          Enregistrer
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  {invItems.map((item, index) => (
                    <div key={index} className="bg-secondary-50/70 p-2.5 rounded-xl border border-secondary-200/80 space-y-2">
                      {/* Product Selector Dropdown linked to Module 4 */}
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <select
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '_new_product') {
                                setShowQuickAddProduct(true);
                              } else if (val) {
                                const prod = activeProducts.find(p => p.id === val);
                                if (prod) {
                                  handleItemChange(index, 'description', prod.name + (prod.description ? ` - ${prod.description}` : ''));
                                  handleItemChange(index, 'unitPrice', prod.unitPrice);
                                }
                              }
                            }}
                            defaultValue=""
                            className="w-full text-xs bg-white border border-primary-200/90 text-secondary-800 font-semibold rounded-lg py-1.5 px-2.5 outline-none focus:border-primary-500 shadow-2xs"
                          >
                            <option value="">Sélectionner un produit / service depuis le catalogue...</option>
                            {activeProducts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} — {p.unitPrice.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} $ {p.unit ? `(${p.unit})` : ''}
                              </option>
                            ))}
                            <option value="_new_product" className="text-primary-700 font-bold">
                              + Créer un nouveau produit / service...
                            </option>
                          </select>
                        </div>
                        {invItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItemLine(index)}
                            className="text-error-500 hover:text-error-700 p-1 rounded hover:bg-error-50 transition"
                            title="Supprimer la ligne"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Line inputs: Description, Quantity, Unit Price, Total */}
                      <div className="grid grid-cols-12 gap-2 items-center">
                        <div className="col-span-5">
                          <input
                            type="text"
                            placeholder="Description du produit ou prestation..."
                            value={item.description}
                            onChange={(e) => handleItemChange(index, 'description', e.target.value)}
                            className="w-full text-xs bg-white border border-secondary-200 rounded-lg py-1.5 px-2.5 outline-none focus:border-primary-500"
                          />
                        </div>
                        <div className="col-span-2">
                          <input
                            type="number"
                            min="0"
                            placeholder="Qté"
                            value={item.quantity}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              handleItemChange(index, 'quantity', isNaN(v) ? 0 : Math.max(0, v));
                            }}
                            className="w-full text-xs bg-white border border-secondary-200 rounded-lg py-1.5 px-2 outline-none focus:border-primary-500 text-center"
                          />
                        </div>
                        <div className="col-span-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="Prix ($)"
                            value={item.unitPrice}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              handleItemChange(index, 'unitPrice', isNaN(v) ? 0 : Math.max(0, v));
                            }}
                            className="w-full text-xs bg-white border border-secondary-200 rounded-lg py-1.5 px-2 outline-none focus:border-primary-500 text-right"
                          />
                        </div>
                        <div className="col-span-3 text-right font-black text-xs text-secondary-900">
                          $ {item.total.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Total Summary */}
              <div className="bg-secondary-50 border border-secondary-200 rounded-xl p-3 space-y-1.5 text-xs text-secondary-700">
                <div className="flex justify-between">
                  <span>Sous-total HT :</span>
                  <span className="font-bold">{computedSubtotal.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} {regionalCurrencySymbol}</span>
                </div>
                <div className="flex justify-between text-secondary-500">
                  <span>{regionalTaxCalc.taxName} ({regionalTaxCalc.taxRateDisplay}) :</span>
                  <span className="font-semibold">{regionalTaxCalc.totalTax.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} {regionalCurrencySymbol}</span>
                </div>
                <div className="border-t border-secondary-200 pt-1.5 flex justify-between font-black text-sm text-secondary-900">
                  <span>Total Facture :</span>
                  <span className="text-primary-700">{regionalTaxCalc.total.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} {regionalCurrencySymbol} {invCurrency}</span>
                </div>
              </div>
              </div>

              <div className="shrink-0 px-4 sm:px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] bg-white border-t border-secondary-200 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowModal(false)}
                  className="min-h-[44px] sm:min-h-0 w-full sm:w-auto"
                >
                  Annuler
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  className="min-h-[44px] sm:min-h-0 w-full sm:w-auto text-sm sm:text-xs font-bold"
                >
                  {isEditing ? 'Mettre à jour' : 'Enregistrer la facture'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Invoice Confirm Modal */}
      <ConfirmModal
        isOpen={!!invoiceToDelete}
        title="Supprimer la facture"
        message={`Êtes-vous sûr de vouloir supprimer définitivement la facture ${invoiceToDelete} ? Cette action est irréversible.`}
        confirmLabel="Supprimer"
        cancelLabel="Annuler"
        variant="danger"
        onConfirm={async () => {
          if (invoiceToDelete) {
            try {
              await onDeleteInvoice(invoiceToDelete);
              triggerToast(`Facture ${invoiceToDelete} supprimée avec succès`);
              setInvoiceToDelete(null);
              if (currentScreen === 'invoice_detail') {
                setScreen('invoices');
              }
            } catch {
              triggerToast("Erreur lors de la suppression de la facture.");
            }
          }
        }}
        onCancel={() => setInvoiceToDelete(null)}
      />

      {/* Reset Payment Status Confirm Modal */}
      <ConfirmModal
        isOpen={showResetConfirm}
        title="Réinitialiser le paiement"
        message="Voulez-vous réinitialiser le statut de cette facture à 'Envoyée' (remise du solde dû à 100%) ?"
        confirmLabel="Réinitialiser"
        cancelLabel="Annuler"
        variant="warning"
        onConfirm={async () => {
          if (selectedInvoice) {
            try {
              await onUpdateInvoiceStatus(selectedInvoice.id, 'Envoyée');
              setPaymentOption('total');
              setCustomAmountPaid('0');
              triggerToast("Statut de la facture réinitialisé.");
              setShowResetConfirm(false);
            } catch {
              triggerToast("Erreur lors de la réinitialisation du paiement.");
            }
          } else {
            setShowResetConfirm(false);
          }
        }}
        onCancel={() => setShowResetConfirm(false)}
      />

      {/* Stripe Online Payment Modal */}
      {stripePaymentModal && stripePaymentModal.isOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-md w-full p-6 space-y-5 shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-[#635BFF] flex items-center justify-center font-bold">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Lien de Paiement Stripe
                  </h3>
                  <span className="text-[11px] text-slate-500 font-semibold block">
                    Facture #{stripePaymentModal.invoiceId} • {stripePaymentModal.amount.toFixed(2)} $
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStripePaymentModal(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-xl hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs text-slate-600">
              <p className="leading-relaxed">
                Ce lien de paiement direct Stripe permet à votre client <strong>{stripePaymentModal.clientName}</strong> de régler instantanément sa facture par carte bancaire (Visa, Mastercard, Amex, Apple Pay).
              </p>

              <div>
                <label className="font-extrabold text-slate-800 block mb-1">
                  URL de paiement sécurisée
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={stripePaymentModal.url}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono text-[11px] text-slate-800 select-all"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(stripePaymentModal.url);
                      triggerToast('Lien de paiement copié dans le presse-papier !');
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold transition flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copier</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <a
                  href={isSafeStripeRedirectUrl(stripePaymentModal.url) ? stripePaymentModal.url : '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs shadow-xs text-center flex items-center justify-center gap-2 cursor-pointer transition"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>Tester et Ouvrir le Checkout Stripe</span>
                </a>

                <button
                  type="button"
                  onClick={() => {
                    const message = encodeURIComponent(
                      `Bonjour ${stripePaymentModal.clientName},\n\nVous pouvez régler en ligne votre facture #${stripePaymentModal.invoiceId} d'un montant de ${stripePaymentModal.amount.toFixed(2)} $ via ce lien sécurisé Stripe :\n${stripePaymentModal.url}\n\nMerci de votre confiance !`
                    );
                    openSafeExternalWindow(`https://api.whatsapp.com/send?text=${message}`, ['https:']);
                  }}
                  className="w-full py-2.5 px-4 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl font-bold text-xs text-center flex items-center justify-center gap-2 cursor-pointer transition"
                >
                  <MessageCircle className="w-4 h-4 text-emerald-600" />
                  <span>Transmettre au Client par WhatsApp</span>
                </button>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400 font-medium">
                <span className="flex items-center gap-1">
                  <Check className="w-3 h-3 text-emerald-600" />
                  Sécurisé par Stripe Access Policies
                </span>
                <a
                  href="https://docs.stripe.com/keys#access-policies"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-indigo-600 hover:underline"
                >
                  docs.stripe.com
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      <TerminalImportModal
        isOpen={showTerminalImportModal}
        onClose={() => setShowTerminalImportModal(false)}
        existingInvoices={invoices}
        onImportInvoice={onAddInvoice}
        onImportFeeExpense={onAddExpense}
        triggerToast={triggerToast}
        defaultProvince={activeCompany?.province || 'Québec'}
        currencySymbol={currencySymbol || regionalCurrencySymbol}
      />
    </div>
  );
}
