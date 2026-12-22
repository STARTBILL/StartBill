import React, { useState, useRef } from 'react';
import { 
  Receipt, 
  Search, 
  Plus, 
  Tag, 
  Building, 
  Calendar, 
  CreditCard, 
  Pencil, 
  Trash2, 
  FileCheck, 
  X, 
  Paperclip, 
  Image as ImageIcon,
  DollarSign,
  TrendingDown,
  PieChart,
  ChevronRight,
  Eye,
  Mic,
  MicOff,
  Sparkles,
  Upload,
  FileText,
  CheckCircle2,
  AlertCircle,
  Download,
  Camera,
  Loader2,
  Check,
  AlertTriangle
} from 'lucide-react';
import { Expense, ScreenId } from '../types';
import { Button } from './ui/Button';
import { Card, CardHeader, CardTitle, CardContent } from './ui/Card';
import { Input } from './ui/Input';
import { Loader } from './ui/Loader';
import { EmptyState } from './ui/EmptyState';
import { ErrorState } from './ui/ErrorState';
import { ConfirmModal } from './ui/ConfirmModal';
import { calculateTaxes } from './DeviceSimulator';
import { getRegionalTaxConfig, calculateRegionalTaxes, CANADIAN_PROVINCES, TaxRegion } from '../lib/regionalTaxes';
import { REGIONS } from '../data/regions';
import { prepareReceiptFile } from '../lib/imageCompression';
import {
  extractReceiptData,
  mapOcrCategoryToStartBill,
  mapOcrPaymentMethodToStartBill,
  splitPrintedTaxForProvince,
  ReceiptOcrResult,
} from '../lib/receiptOcr';
import { downloadSafeCsv } from '../lib/fileSecurity';

interface ExpensesPageProps {
  expenses: Expense[];
  dbLoading?: boolean;
  dbError?: string | null;
  fetchFirestoreData?: () => void;
  onAddExpense: (expense: Expense) => void | Promise<void>;
  onUpdateExpense?: (expense: Expense) => void | Promise<void>;
  onDeleteExpense: (id: string) => void | Promise<void>;
  triggerToast: (msg: string) => void;
  setScreen: (screen: ScreenId) => void;
  activeCompany?: any;
}

const CATEGORIES = [
  'Transport',
  'Téléphone / Internet',
  'Publicité',
  'Fournitures de bureau',
  'Logiciels',
  'Repas d\'affaires',
  'Assurance',
  'Frais bancaires',
  'Services professionnels',
  'Autre'
];

export default function ExpensesPage({
  expenses,
  dbLoading = false,
  dbError = null,
  fetchFirestoreData,
  onAddExpense,
  onUpdateExpense,
  onDeleteExpense,
  triggerToast,
  setScreen,
  activeCompany
}: ExpensesPageProps) {
  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Toutes');
  
  // Detail view modal
  const [selectedExpenseDetail, setSelectedExpenseDetail] = useState<Expense | null>(null);
  const [expenseToDelete, setExpenseToDelete] = useState<Expense | null>(null);

  // Form modal
  const [showModal, setShowModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Form fields
  const [formCategory, setFormCategory] = useState(CATEGORIES[0]);
  const [formProvider, setFormProvider] = useState('');
  const [formDate, setFormDate] = useState(new Date().toISOString().split('T')[0]);
  const [formProvince, setFormProvince] = useState('Québec');
  const [formAmountHt, setFormAmountHt] = useState('');
  const [formTps, setFormTps] = useState('');
  const [formTvq, setFormTvq] = useState('');
  const [formDeductible, setFormDeductible] = useState(true);
  const [formPaymentMethod, setFormPaymentMethod] = useState('Carte bancaire');
  const [formNotes, setFormNotes] = useState('');
  const [formReceiptUrl, setFormReceiptUrl] = useState('');
  const [isScanningReceipt, setIsScanningReceipt] = useState(false);
  const [receiptOcrResult, setReceiptOcrResult] = useState<ReceiptOcrResult | null>(null);
  const [receiptOcrError, setReceiptOcrError] = useState<string | null>(null);

  // Strict active region detection
  const currentRegion: TaxRegion = (activeCompany?.region || (typeof localStorage !== 'undefined' ? localStorage.getItem('startbill_region') : 'canada') || 'canada') as TaxRegion;
  const currentRegionalConfig = getRegionalTaxConfig(currentRegion);
  const regionalCurrencySymbol = REGIONS[currentRegion]?.currencySymbol || '$';

  const [formTaxMode, setFormTaxMode] = useState<'standard' | 'exempt' | 'custom'>('standard');
  const [formCustomTaxRate, setFormCustomTaxRate] = useState<string>(() => String(currentRegionalConfig.taxRatePercent ?? 18));

  // Calculate taxes strictly based on region (Canada vs Africa/Haiti)
  const handleAmountOrProvinceChange = (newHt: string, newProvOrMode: string, customRateStr?: string) => {
    const rawNum = parseFloat(newHt);
    const num = isNaN(rawNum) ? 0 : Math.max(0, rawNum);
    const safeHt = isNaN(rawNum) ? '' : num.toString();
    setFormAmountHt(safeHt);

    if (currentRegion === 'canada') {
      setFormProvince(newProvOrMode);
      if (num <= 0) {
        setFormTps('0.00');
        setFormTvq('0.00');
        return;
      }
      const tax = calculateTaxes(newProvOrMode, num);
      const tpsHst = (tax.gst + tax.hst).toFixed(2);
      const tvqPst = (tax.qst + tax.pst).toFixed(2);
      setFormTps(tpsHst);
      setFormTvq(tvqPst);
    } else {
      // Africa & Haiti manual tax calculation
      const mode = (newProvOrMode as 'standard' | 'exempt' | 'custom') || formTaxMode;
      const rateToUse = mode === 'exempt' ? 0 : (mode === 'custom' ? (parseFloat(customRateStr || formCustomTaxRate) || 0) : (currentRegionalConfig.taxRatePercent || 0));
      const calculatedTax = parseFloat((num * (rateToUse / 100)).toFixed(2));
      setFormTps(calculatedTax.toFixed(2)); // Primary regional tax amount
      setFormTvq('0.00');
    }
  };

  // Speech Recognition States (Voice Dictation)
  const [isListening, setIsListening] = useState(false);
  const [speechLang, setSpeechLang] = useState<'fr-CA' | 'en-CA'>('fr-CA');
  const [speechTargetField, setSpeechTargetField] = useState<'notes' | 'provider' | 'general'>('notes');
  const [liveTranscript, setLiveTranscript] = useState('');
  const recognitionRef = useRef<any>(null);


  // Toggle Voice Dictation using SpeechRecognition API with simulated voice dictation fallback
  const toggleVoiceDictation = (
    targetField: 'notes' | 'provider' | 'general' = 'notes',
    overrideLang?: 'fr-CA' | 'en-CA'
  ) => {
    setSpeechTargetField(targetField);
    const selectedLang = overrideLang || speechLang;

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (isListening) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch (e) {}
      }
      setIsListening(false);
      setLiveTranscript('');
      triggerToast(selectedLang === 'fr-CA' ? "Dictée vocale arrêtée." : "Voice dictation stopped.");
      return;
    }

    setLiveTranscript('');

    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognition.lang = selectedLang; // 'fr-CA' or 'en-CA'
        recognition.continuous = true;
        recognition.interimResults = true;

        recognition.onstart = () => {
          setIsListening(true);
          triggerToast(
            selectedLang === 'fr-CA' 
              ? "Dictée vocale (FR-CA) activée : Parlez maintenant..." 
              : "Voice dictation (EN-CA) active: Speak now..."
          );
        };

        recognition.onresult = (event: any) => {
          const transcript = Array.from(event.results)
            .map((result: any) => result[0].transcript)
            .join('');

          setLiveTranscript(transcript);

          if (targetField === 'provider') {
            setFormProvider(transcript);
          } else if (targetField === 'notes') {
            setFormNotes(transcript);
          } else {
            setFormNotes(transcript);
          }
        };

        recognition.onerror = (err: any) => {
          console.warn("Speech recognition error:", err);
          setIsListening(false);
          runSimulatedVoiceDictation(targetField, selectedLang);
        };

        recognition.onend = () => {
          setIsListening(false);
        };

        recognitionRef.current = recognition;
        recognition.start();
      } catch (e) {
        runSimulatedVoiceDictation(targetField, selectedLang);
      }
    } else {
      runSimulatedVoiceDictation(targetField, selectedLang);
    }
  };

  const runSimulatedVoiceDictation = (
    targetField: 'notes' | 'provider' | 'general',
    selectedLang: 'fr-CA' | 'en-CA' = speechLang
  ) => {
    setIsListening(true);
    setLiveTranscript(selectedLang === 'fr-CA' ? "Écoute en cours..." : "Listening...");

    const frPhrase = targetField === 'provider' 
      ? 'Bell Canada Affaires' 
      : 'Achat de fournitures de bureau et cartouches d’encre.';

    const enPhrase = targetField === 'provider'
      ? 'Bell Canada Business'
      : 'Office supplies purchase and printer ink cartridges.';

    const finalPhrase = selectedLang === 'fr-CA' ? frPhrase : enPhrase;

    setTimeout(() => {
      setLiveTranscript(finalPhrase);
      if (targetField === 'provider') {
        setFormProvider(finalPhrase);
      } else {
        setFormNotes(prev => (prev ? `${prev} ${finalPhrase}` : finalPhrase));
      }
      setIsListening(false);
      triggerToast(
        selectedLang === 'fr-CA'
          ? `Texte dicté (FR) : "${finalPhrase}"`
          : `Dictated text (EN): "${finalPhrase}"`
      );
    }, 2200);
  };

  const openAddModal = () => {
    setEditingExpense(null);
    setFormCategory(CATEGORIES[0]);
    setFormProvider('');
    setFormDate(new Date().toISOString().split('T')[0]);
    setFormAmountHt('');
    setFormTps('0.00');
    setFormTvq('0.00');
    setFormTaxMode(currentRegionalConfig.enabled ? 'standard' : 'exempt');
    setFormCustomTaxRate(String(currentRegionalConfig.taxRatePercent ?? 18));
    setFormProvince(currentRegion === 'canada' ? 'Québec' : (currentRegionalConfig.taxName || 'TVA'));
    setFormPaymentMethod('Carte bancaire');
    setFormNotes('');
    setFormReceiptUrl('');
    setReceiptOcrResult(null);
    setReceiptOcrError(null);
    setShowModal(true);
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
        setFormProvider(result.vendor);
      }
      if (result.date) {
        setFormDate(result.date);
      }
      const mappedCategory = mapOcrCategoryToStartBill(result.category);
      if (mappedCategory) {
        const normalizedCategory = mappedCategory === 'Autres' ? 'Autre' : mappedCategory;
        if (CATEGORIES.includes(normalizedCategory)) {
          setFormCategory(normalizedCategory);
        }
      }
      const mappedPayment = mapOcrPaymentMethodToStartBill(result.paymentMethod);
      if (mappedPayment) {
        setFormPaymentMethod(mappedPayment);
      }
      if (result.totalCents !== null) {
        if (result.taxCents !== null && result.totalCents >= result.taxCents) {
          const htCents = result.totalCents - result.taxCents;
          setFormAmountHt((htCents / 100).toFixed(2));
          const split = splitPrintedTaxForProvince(result.taxCents, formProvince);
          setFormTps(split.tps);
          setFormTvq(split.tvq);
          setFormTaxMode(result.taxCents === 0 ? 'exempt' : 'standard');
        } else {
          // Never guess missing taxes: keep full total in HT and let user confirm tax
          setFormAmountHt((result.totalCents / 100).toFixed(2));
          setFormTps('0.00');
          setFormTvq('0.00');
          setFormTaxMode('exempt');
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

  const handleScanReceiptFile = async (e: React.ChangeEvent<HTMLInputElement>, autoOpenModal = false) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (autoOpenModal) {
      openAddModal();
    }
    try {
      const dataUrl = await prepareReceiptFile(file);
      setFormReceiptUrl(dataUrl);
      await runReceiptOcr(dataUrl);
    } catch (err: any) {
      const msg = err?.message || "Impossible de traiter ce reçu.";
      setReceiptOcrError(msg);
      triggerToast(msg);
    }
  };

  const openEditModal = (expense: Expense, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingExpense(expense);
    setFormCategory(expense.category || CATEGORIES[0]);
    setFormProvider(expense.provider || '');
    setFormDate(expense.date || new Date().toISOString().split('T')[0]);
    setFormProvince(expense.province || (currentRegion === 'canada' ? 'Québec' : (currentRegionalConfig.taxName || 'TVA')));
    setFormAmountHt((expense.amountHt || expense.total).toFixed(2));
    setFormTps((expense.tps || 0).toFixed(2));
    setFormTvq((expense.tvq || 0).toFixed(2));
    if (expense.province === 'Exonéré' || (expense.tps === 0 && expense.tvq === 0)) {
      setFormTaxMode('exempt');
    } else {
      setFormTaxMode('standard');
    }
    setFormDeductible(expense.isEligible !== false);
    setFormPaymentMethod(expense.paymentMethod || 'Carte bancaire');
    setFormNotes(expense.notes || '');
    setFormReceiptUrl(expense.receiptUrl || '');
    setReceiptOcrResult(null);
    setReceiptOcrError(null);
    setShowModal(true);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !formProvider.trim()) return;
    setIsSubmitting(true);

    const amountHtNum = parseFloat(formAmountHt) || 0;
    const tpsNum = parseFloat(formTps) || 0;
    const tvqNum = parseFloat(formTvq) || 0;
    const totalNum = parseFloat((amountHtNum + tpsNum + tvqNum).toFixed(2));

    const taxLabel = currentRegion === 'canada' ? 'TPS/TVQ' : (currentRegionalConfig.taxName || 'TVA');
    const provOrTaxModeLabel = currentRegion === 'canada' 
      ? formProvince 
      : (formTaxMode === 'exempt' ? 'Exonéré' : `${taxLabel} (${formTaxMode === 'custom' ? formCustomTaxRate : currentRegionalConfig.taxRatePercent}%)`);

    const trimmedNotes = formNotes.trim();
    const trimmedReceiptUrl = formReceiptUrl.trim();

    try {
      if (editingExpense) {
        const updated: Expense = {
          ...editingExpense,
          category: formCategory,
          provider: formProvider.trim(),
          date: formDate,
          amountHt: amountHtNum,
          tps: tpsNum,
          tvq: tvqNum,
          total: totalNum,
          taxAmount: tpsNum + tvqNum,
          taxName: taxLabel,
          province: provOrTaxModeLabel,
          paymentMethod: formPaymentMethod,
          isEligible: formDeductible,
          taxDeductiblePercentage: formDeductible ? 100 : 0,
          companyId: editingExpense?.companyId || activeCompany?.id || 'comp_sante',
          companyName: editingExpense?.companyName || activeCompany?.companyName || 'Santé.Inc',
          region: currentRegion
        };
        if (trimmedNotes) updated.notes = trimmedNotes;
        else delete updated.notes;
        if (trimmedReceiptUrl) updated.receiptUrl = trimmedReceiptUrl;
        else delete updated.receiptUrl;

        if (onUpdateExpense) {
          await onUpdateExpense(updated);
        } else {
          await onAddExpense(updated);
        }
        triggerToast(`Dépense chez "${updated.provider}" mise à jour !`);
        if (selectedExpenseDetail?.id === updated.id) {
          setSelectedExpenseDetail(updated);
        }
      } else {
        const newExpense: Expense = {
          id: `EXP-${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`,
          category: formCategory,
          provider: formProvider.trim(),
          date: formDate,
          amountHt: amountHtNum,
          tps: tpsNum,
          tvq: tvqNum,
          total: totalNum,
          taxAmount: tpsNum + tvqNum,
          taxName: taxLabel,
          province: provOrTaxModeLabel,
          paymentMethod: formPaymentMethod,
          isEligible: formDeductible,
          taxDeductiblePercentage: formDeductible ? 100 : 0,
          companyId: activeCompany?.id || 'comp_sante',
          companyName: activeCompany?.companyName || 'Santé.Inc',
          region: currentRegion
        };
        if (trimmedNotes) newExpense.notes = trimmedNotes;
        if (trimmedReceiptUrl) newExpense.receiptUrl = trimmedReceiptUrl;

        await onAddExpense(newExpense);
        triggerToast(`Dépense de ${totalNum.toFixed(2)} ${regionalCurrencySymbol} enregistrée !`);
      }

      setShowModal(false);
    } catch {
      triggerToast("Erreur lors de l'enregistrement de la dépense.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = (expense: Expense, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setExpenseToDelete(expense);
  };

  // Filter expenses
  const filteredExpenses = expenses.filter((exp) => {
    const matchesSearch = 
      exp.provider.toLowerCase().includes(searchQuery.toLowerCase()) ||
      exp.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (exp.notes && exp.notes.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesCat = selectedCategory === 'Toutes' || exp.category === selectedCategory;

    return matchesSearch && matchesCat;
  });

  // Calculate totals
  const totalAmountTtc = filteredExpenses.reduce((sum, e) => sum + e.total, 0);
  const totalAmountHt = filteredExpenses.reduce((sum, e) => sum + (e.amountHt || (e.total / 1.05)), 0);
  const totalTaxesRecoverable = filteredExpenses.reduce((sum, e) => sum + (e.tps || (e.total - e.amountHt)), 0);
  const uniqueProvidersCount = new Set(expenses.map(e => e.provider.trim())).size;

  // Export expenses to CSV (formula-injection & filename protected)
  const handleExportCsv = () => {
    const headers = ['N°', 'Fournisseur', 'Catégorie', 'Date', 'Mode de paiement', 'Montant HT', 'TPS (5%)', 'TVQ (9.975%)', 'Total TTC', 'Admissibilité', 'Notes'];
    const rows = filteredExpenses.map((exp, idx) => [
      exp.id || idx + 1,
      exp.provider,
      exp.category,
      exp.date,
      exp.paymentMethod || 'Carte bancaire',
      (exp.amountHt || (exp.total / 1.05)).toFixed(2),
      (exp.tps || (exp.total * 0.05 / 1.05)).toFixed(2),
      (exp.total - (exp.amountHt || (exp.total / 1.05)) - (exp.tps || 0)).toFixed(2),
      exp.total.toFixed(2),
      '100% Déductible',
      exp.notes || ''
    ]);

    downloadSafeCsv(`StartBill_Depenses_${new Date().toISOString().split('T')[0]}.csv`, headers, rows);
    triggerToast('Journal des dépenses exporté en CSV avec succès !');
  };

  if (dbLoading) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <Loader size="lg" label="Chargement des dépenses..." />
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

  return (
    <div className="flex-1 flex flex-col overflow-y-auto px-4 py-4 md:px-6 md:py-6 pb-24 md:pb-10 max-w-6xl mx-auto w-full space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200/90 pb-4">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-slate-900 flex items-center gap-2 tracking-tight">
            <Receipt className="w-6 h-6 text-blue-600 shrink-0" /> Dépenses & Justificatifs
          </h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Suivi des charges d'entreprise, déductions fiscales TPS/TVQ et archivage des justificatifs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          {/* Export CSV */}
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center justify-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs min-h-[40px] sm:min-h-0 py-2 px-3 rounded-xl border border-slate-200 transition shadow-2xs cursor-pointer"
            title="Exporter le journal des dépenses en format CSV"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Exporter (CSV)</span>
          </button>

          {/* Voice Dictation Language Selector & Button */}
          <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => {
                setSpeechLang('fr-CA');
                if (isListening) toggleVoiceDictation(speechTargetField, 'fr-CA');
              }}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg text-[10px] font-black transition cursor-pointer ${
                speechLang === 'fr-CA' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-500 hover:text-slate-900'
              }`}
              title="Dictée en Français Canada (fr-CA)"
            >
              FR-CA
            </button>
            <button
              type="button"
              onClick={() => {
                setSpeechLang('en-CA');
                if (isListening) toggleVoiceDictation(speechTargetField, 'en-CA');
              }}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg text-[10px] font-black transition cursor-pointer ${
                speechLang === 'en-CA' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-500 hover:text-slate-900'
              }`}
              title="Voice Dictation in English Canada (en-CA)"
            >
              EN-CA
            </button>
          </div>

          <button
            type="button"
            onClick={() => toggleVoiceDictation('notes')}
            className={`flex items-center justify-center gap-1.5 font-extrabold text-xs min-h-[40px] sm:min-h-0 py-2 px-3 rounded-xl border transition shadow-2xs cursor-pointer ${
              isListening
                ? 'bg-red-500 text-white border-red-600 animate-pulse'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
            }`}
            title={speechLang === 'fr-CA' ? "Activer la dictée vocale" : "Activate voice dictation"}
          >
            {isListening ? <MicOff className="w-4 h-4 text-white" /> : <Mic className="w-4 h-4 text-purple-600" />}
            <span>{isListening ? (speechLang === 'fr-CA' ? 'Écoute en cours...' : 'Listening...') : (speechLang === 'fr-CA' ? 'Dictée Vocale' : 'Voice Input')}</span>
          </button>

          <label
            id="btn-scan-receipt-ocr-main"
            className={`flex items-center justify-center gap-1.5 font-extrabold text-xs min-h-[40px] sm:min-h-0 py-2 px-3 rounded-xl border transition shadow-2xs ${
              isScanningReceipt
                ? 'bg-blue-50 text-blue-500 border-blue-200 cursor-wait'
                : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200 cursor-pointer'
            }`}
            title="Scanner un reçu ou une facture payée (OCR)"
          >
            {isScanningReceipt ? (
              <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
            ) : (
              <Camera className="w-4 h-4 text-blue-600" />
            )}
            <span>{isScanningReceipt ? 'Analyse...' : 'Scanner un reçu (OCR)'}</span>
            <input
              type="file"
              accept="image/*,.pdf"
              capture="environment"
              disabled={isScanningReceipt}
              onChange={(e) => handleScanReceiptFile(e, true)}
              className="hidden"
            />
          </label>

          <Button
            id="btn-add-expense-main"
            variant="primary"
            size="md"
            onClick={openAddModal}
            className="shadow-sm font-bold w-full sm:w-auto min-h-[44px] sm:min-h-0"
          >
            <Plus className="w-4 h-4" /> Saisir une dépense
          </Button>
        </div>
      </div>

      {/* Real-time Listening Indicator Banner */}
      {isListening && (
        <div className="bg-gradient-to-r from-purple-900 via-indigo-900 to-slate-900 text-white rounded-2xl p-4 shadow-lg border border-purple-500/30 flex flex-col md:flex-row items-center justify-between gap-4 animate-in fade-in duration-300">
          <div className="flex items-center gap-3 min-w-0 w-full md:w-auto">
            <div className="relative w-10 h-10 rounded-xl bg-purple-500/20 text-purple-300 flex items-center justify-center shrink-0 border border-purple-400/30">
              <Mic className="w-5 h-5 text-purple-300 animate-pulse" />
              <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-red-500 animate-ping" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider bg-purple-500/40 text-purple-200 px-2 py-0.5 rounded-full border border-purple-400/30">
                  {speechLang === 'fr-CA' ? 'Dictée fr-CA' : 'Dictation en-CA'}
                </span>
                
                {/* Audio Waveform Bars Simulation */}
                <div className="flex items-center gap-0.5 h-3">
                  <span className="w-0.5 h-full bg-purple-400 animate-pulse" style={{ animationDuration: '0.4s' }} />
                  <span className="w-0.5 h-2/3 bg-purple-300 animate-pulse" style={{ animationDuration: '0.6s' }} />
                  <span className="w-0.5 h-full bg-purple-400 animate-pulse" style={{ animationDuration: '0.3s' }} />
                  <span className="w-0.5 h-1/2 bg-purple-200 animate-pulse" style={{ animationDuration: '0.5s' }} />
                </div>
              </div>

              <div className="text-xs font-semibold text-purple-100 truncate mt-1">
                {liveTranscript ? `"${liveTranscript}"` : (speechLang === 'fr-CA' ? 'Parlez directement dans votre microphone...' : 'Speak directly into your microphone...')}
              </div>
            </div>
          </div>

          <button
            onClick={() => toggleVoiceDictation(speechTargetField)}
            className="bg-red-500 hover:bg-red-600 text-white text-xs font-bold py-1.5 px-3 rounded-xl border border-red-400/40 transition shrink-0 cursor-pointer flex items-center gap-1.5 shadow-2xs"
          >
            <MicOff className="w-3.5 h-3.5" />
            <span>{speechLang === 'fr-CA' ? 'Arrêter l’écoute' : 'Stop Listening'}</span>
          </button>
        </div>
      )}

      {/* Summary Banner / Metrics Box - 4 Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="bg-white border-slate-200/90 p-4 rounded-2xl shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Dépenses (TTC)</span>
            <div className="w-7 h-7 rounded-lg bg-rose-50 flex items-center justify-center">
              <TrendingDown className="w-4 h-4 text-rose-600" />
            </div>
          </div>
          <div className="text-xl font-black text-slate-900 mt-1">
            $ {totalAmountTtc.toLocaleString('fr-CA', { minimumFractionDigits: 2 })} CAD
          </div>
          <span className="text-[10px] text-slate-400 font-medium block mt-1">
            {filteredExpenses.length} dépense(s) enregistrée(s)
          </span>
        </Card>

        <Card className="bg-white border-slate-200/90 p-4 rounded-2xl shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Hors Taxes (HT)</span>
            <div className="w-7 h-7 rounded-lg bg-blue-50 flex items-center justify-center">
              <PieChart className="w-4 h-4 text-blue-600" />
            </div>
          </div>
          <div className="text-xl font-black text-slate-800 mt-1">
            $ {totalAmountHt.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[10px] text-slate-400 font-medium block mt-1">Dépenses nettes déductibles</span>
        </Card>

        <Card className="bg-white border-slate-200/90 p-4 rounded-2xl shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Taxes Récupérables</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-50 flex items-center justify-center">
              <FileCheck className="w-4 h-4 text-emerald-600" />
            </div>
          </div>
          <div className="text-xl font-black text-emerald-600 mt-1">
            $ {totalTaxesRecoverable.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[10px] text-emerald-700 font-semibold block mt-1">Crédits CTI (TPS) & RTI (TVQ)</span>
        </Card>

        <Card className="bg-white border-slate-200/90 p-4 rounded-2xl shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Fournisseurs Actifs</span>
            <div className="w-7 h-7 rounded-lg bg-indigo-50 flex items-center justify-center">
              <Building className="w-4 h-4 text-indigo-600" />
            </div>
          </div>
          <div className="text-xl font-black text-indigo-700 mt-1">
            {uniqueProvidersCount}
          </div>
          <span className="text-[10px] text-slate-400 font-medium block mt-1">Commerçants & partenaires</span>
        </Card>
      </div>

      {/* Search and Category Filter Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="flex-1">
          <Input
            id="input-search-expenses-page"
            placeholder="Rechercher par fournisseur, catégorie ou note..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            icon={<Search className="w-4 h-4 stroke-[1.75]" />}
          />
        </div>

        <div className="w-full sm:w-64">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="w-full text-xs bg-white border border-secondary-200 rounded-xl py-2 px-3 outline-none focus:border-primary-500 font-semibold text-secondary-700 transition"
          >
            <option value="Toutes">Toutes les catégories</option>
            {CATEGORIES.map(cat => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Expenses Table / Cards */}
      {filteredExpenses.length === 0 ? (
        <EmptyState
          id="empty-expenses"
          icon={<Receipt className="w-7 h-7 stroke-[1.5]" />}
          title={searchQuery || selectedCategory !== 'Toutes' ? "Aucune dépense trouvée" : "Aucune dépense enregistrée"}
          description={
            searchQuery || selectedCategory !== 'Toutes'
              ? "Aucune dépense ne correspond aux critères de filtre."
              : "Ajoutez vos pièces justificatives et dépenses professionnelles pour maximiser vos déductions."
          }
          actionLabel="Saisir une dépense"
          onAction={openAddModal}
        />
      ) : (
        <div className="bg-white border border-secondary-200 rounded-2xl overflow-hidden shadow-sm">
          {/* Mobile Cards View */}
          <div className="md:hidden divide-y divide-secondary-100">
            {filteredExpenses.map((exp) => (
              <div
                key={`mobile-${exp.id}`}
                onClick={() => setSelectedExpenseDetail(exp)}
                className="p-4 hover:bg-secondary-50/70 active:bg-secondary-100/60 transition cursor-pointer space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-black text-sm text-secondary-900 truncate">{exp.provider}</span>
                      {exp.receiptUrl && <Paperclip className="w-3.5 h-3.5 text-primary-500 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-secondary-500 font-medium mt-0.5">
                      {exp.category} · {exp.date}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-black text-sm text-secondary-900 tabular-nums">
                      $ {exp.total.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}
                    </div>
                    <span className="text-[10px] text-emerald-700 font-bold">
                      {exp.isEligible !== false ? 'Déductible 100%' : 'Partiel'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1" onClick={(e) => e.stopPropagation()}>
                  <span className="text-[11px] text-secondary-500 font-medium">{exp.paymentMethod}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedExpenseDetail(exp)}
                      aria-label="Voir le détail"
                      className="min-h-[40px] min-w-[40px] rounded-xl text-secondary-600 hover:bg-secondary-100 inline-flex items-center justify-center"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => openEditModal(exp, e)}
                      aria-label="Modifier"
                      className="min-h-[40px] min-w-[40px] rounded-xl text-secondary-600 hover:bg-secondary-100 inline-flex items-center justify-center"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleDelete(exp, e)}
                      aria-label="Supprimer"
                      className="min-h-[40px] min-w-[40px] rounded-xl text-error-600 hover:bg-error-50 inline-flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block max-h-[420px] overflow-y-auto overflow-x-auto">
            <table className="w-full text-left text-xs min-w-full">
              <thead className="sticky top-0 z-10 bg-secondary-50 shadow-sm">
                <tr>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider">Fournisseur</th>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider">Catégorie</th>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider">Date</th>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider">Mode de paiement</th>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider">Admissibilité</th>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider text-right">Montant TTC ($)</th>
                  <th className="py-3 px-4 sticky top-0 bg-secondary-50 z-10 border-b border-secondary-200 text-secondary-500 font-bold uppercase text-[10px] tracking-wider text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-secondary-100">
                {filteredExpenses.map((exp) => (
                  <tr
                    key={exp.id}
                    onClick={() => setSelectedExpenseDetail(exp)}
                    className="hover:bg-secondary-50/70 cursor-pointer transition"
                  >
                    <td className="py-3.5 px-4 font-black text-secondary-900">
                      <div className="flex items-center gap-2">
                        <span>{exp.provider}</span>
                        {exp.receiptUrl && (
                          <span title="Justificatif joint">
                            <Paperclip className="w-3.5 h-3.5 text-primary-500" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="bg-secondary-100 text-secondary-700 text-[10px] font-bold px-2.5 py-1 rounded-lg">
                        {exp.category}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-secondary-500 font-medium">{exp.date}</td>
                    <td className="py-3.5 px-4 text-secondary-600 font-medium">{exp.paymentMethod}</td>
                    <td className="py-3.5 px-4">
                      <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-extrabold px-2 py-0.5 rounded-md">
                        Admissible 100%
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-black text-secondary-900 tabular-nums">
                      $ {exp.total.toLocaleString('fr-CA', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => setSelectedExpenseDetail(exp)}
                          title="Voir le détail"
                        >
                          <Eye className="w-3.5 h-3.5 text-secondary-500" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={(e) => openEditModal(exp, e)}
                          title="Modifier"
                        >
                          <Pencil className="w-3.5 h-3.5 text-secondary-500" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={(e) => handleDelete(exp, e)}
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

      {/* ========================================== */}
      {/* MODAL: VIEW EXPENSE DETAIL */}
      {/* ========================================== */}
      {selectedExpenseDetail && (
        <div
          className="fixed inset-0 bg-secondary-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center z-50 p-0 sm:p-4"
          onClick={() => setSelectedExpenseDetail(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white shadow-2xl rounded-t-3xl sm:rounded-2xl border border-secondary-200 max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mt-2.5 sm:hidden shrink-0" />
            <div className="flex items-center justify-between border-b border-secondary-100 px-4 sm:px-6 py-3 shrink-0">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-primary-600" />
                <h3 className="text-sm font-black text-secondary-900">Détail de la dépense</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedExpenseDetail(null)}
                aria-label="Fermer"
                className="text-secondary-400 hover:text-secondary-700 min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl hover:bg-secondary-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 space-y-3 text-xs text-secondary-700">
              <div className="flex items-center justify-between bg-secondary-50 p-3 rounded-xl border border-secondary-100">
                <div>
                  <span className="text-[10px] font-bold text-secondary-400 uppercase tracking-wider block">Fournisseur</span>
                  <span className="text-sm font-black text-secondary-900">{selectedExpenseDetail.provider}</span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-bold text-secondary-400 uppercase tracking-wider block">Montant Total TTC</span>
                  <span className="text-sm font-black text-primary-700 tabular-nums">$ {selectedExpenseDetail.total.toFixed(2)} CAD</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <span className="text-[10px] font-bold text-secondary-400 uppercase tracking-wider block">Catégorie</span>
                  <span className="font-bold text-secondary-800">{selectedExpenseDetail.category}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-secondary-400 uppercase tracking-wider block">Date d'achat</span>
                  <span className="font-medium text-secondary-800">{selectedExpenseDetail.date}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-secondary-400 uppercase tracking-wider block">Montant HT</span>
                  <span className="font-semibold text-secondary-800 tabular-nums">$ {(selectedExpenseDetail.amountHt || (selectedExpenseDetail.total / 1.05)).toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-secondary-400 uppercase tracking-wider block">TPS (5%)</span>
                  <span className="font-semibold text-secondary-800 tabular-nums">$ {(selectedExpenseDetail.tps || (selectedExpenseDetail.total - selectedExpenseDetail.amountHt)).toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-secondary-400 uppercase tracking-wider block">Mode de paiement</span>
                  <span className="font-semibold text-secondary-800">{selectedExpenseDetail.paymentMethod}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-secondary-400 uppercase tracking-wider block">Admissibilité Fiscale</span>
                  <span className="text-emerald-700 font-extrabold">100% Déductible</span>
                </div>
              </div>

              {selectedExpenseDetail.notes && (
                <div className="pt-2 border-t border-secondary-100">
                  <span className="text-[10px] font-bold text-secondary-400 uppercase tracking-wider block mb-1">Notes & Description</span>
                  <p className="bg-secondary-50/70 p-2.5 rounded-lg border border-secondary-100 text-secondary-600 font-medium">{selectedExpenseDetail.notes}</p>
                </div>
              )}

              {selectedExpenseDetail.receiptUrl && (
                <div className="pt-2 border-t border-secondary-100">
                  <span className="text-[10px] font-bold text-secondary-400 uppercase tracking-wider block mb-1">Reçu / Justificatif numérisé</span>
                  <div className="p-3 bg-secondary-50 border border-secondary-200 rounded-xl flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-primary-600" />
                      <span className="font-semibold text-secondary-800 truncate">Recu_numérisé.png</span>
                    </div>
                    <Button variant="outline" size="xs" onClick={() => triggerToast("Ouverture du reçu...")}>
                      Aperçu
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="shrink-0 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-4 sm:px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] bg-white border-t border-secondary-200">
              <Button
                variant="danger"
                size="sm"
                className="min-h-[44px] sm:min-h-0 w-full sm:w-auto"
                onClick={(e) => handleDelete(selectedExpenseDetail, e)}
              >
                <Trash2 className="w-3.5 h-3.5" /> Supprimer
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="min-h-[44px] sm:min-h-0 w-full sm:w-auto"
                onClick={(e) => {
                  const exp = selectedExpenseDetail;
                  setSelectedExpenseDetail(null);
                  openEditModal(exp, e);
                }}
              >
                <Pencil className="w-3.5 h-3.5 text-secondary-500" /> Modifier
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* MODAL: ADD / EDIT EXPENSE FORM */}
      {/* ========================================== */}
      {showModal && (
        <div
          className="fixed inset-0 bg-secondary-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center z-50 p-0 sm:p-4"
          onClick={() => !isSubmitting && setShowModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white shadow-2xl rounded-t-3xl sm:rounded-2xl border border-secondary-200 max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mt-2.5 sm:hidden shrink-0" />
            <div className="flex items-center justify-between border-b border-secondary-100 px-4 sm:px-6 py-3 shrink-0">
              <h3 className="text-sm font-black text-secondary-900 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-primary-600" />
                {editingExpense ? 'Modifier la dépense' : 'Saisir une nouvelle dépense'}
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

            <form onSubmit={handleFormSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden text-left">
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 space-y-3.5">
                {/* Receipt OCR Quick Scan Bar */}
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
                          Photo ou PDF de reçu payé pour préremplir fournisseur, date, taxes et total.
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {formReceiptUrl && !isScanningReceipt && (
                        <button
                          type="button"
                          onClick={() => runReceiptOcr(formReceiptUrl)}
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-blue-400 text-[11px] font-bold text-slate-700 transition cursor-pointer"
                        >
                          Analyser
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
                            <span>Analyse...</span>
                          </>
                        ) : (
                          <>
                            <Camera className="w-3.5 h-3.5" />
                            <span>Scanner un reçu</span>
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/*,.pdf"
                          capture="environment"
                          disabled={isScanningReceipt}
                          onChange={(e) => handleScanReceiptFile(e, false)}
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
                          Attention : devise détectée ({receiptOcrResult.currency}) différente du CAD.
                        </div>
                      )}
                      {receiptOcrResult.taxCents === null && receiptOcrResult.totalCents !== null && (
                        <div className="text-[10px] text-amber-800 font-semibold">
                          Taxes non clairement imprimées : le total a été placé en HT sans estimation.
                        </div>
                      )}
                    </div>
                  )}
                </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider">
                    Catégorie de dépense *
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full text-xs bg-secondary-50/70 border border-secondary-200 rounded-xl py-2 px-3 outline-none focus:bg-white focus:border-primary-500 transition"
                  >
                    {CATEGORIES.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider">
                      Fournisseur / Commerce *
                    </label>
                    <button
                      type="button"
                      onClick={() => toggleVoiceDictation('provider')}
                      className={`text-[10px] font-bold flex items-center gap-1 transition ${
                        isListening && speechTargetField === 'provider'
                          ? 'text-red-600 animate-pulse'
                          : 'text-purple-600 hover:text-purple-800'
                      }`}
                    >
                      <Mic className="w-3 h-3" /> Dicter
                    </button>
                  </div>
                  <Input
                    required
                    placeholder="Ex: Bell Canada, Google Ads..."
                    value={formProvider}
                    onChange={(e) => setFormProvider(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Date de la dépense *"
                  type="date"
                  required
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                />

                {currentRegion === 'canada' ? (
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider">
                      Province fiscale *
                    </label>
                    <select
                      value={formProvince}
                      onChange={(e) => handleAmountOrProvinceChange(formAmountHt, e.target.value)}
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
                      Régime fiscal de la dépense ({REGIONS[currentRegion]?.name || ''}) *
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={formTaxMode}
                        onChange={(e) => {
                          const newMode = e.target.value as any;
                          setFormTaxMode(newMode);
                          handleAmountOrProvinceChange(formAmountHt, newMode, formCustomTaxRate);
                        }}
                        className="flex-1 text-xs bg-secondary-50/70 border border-secondary-200 rounded-xl py-2 px-3 outline-none focus:bg-white focus:border-primary-500 transition font-medium"
                      >
                        <option value="standard">
                          {currentRegionalConfig.taxName || 'Taxe'} Standard ({currentRegionalConfig.taxRatePercent}%)
                        </option>
                        <option value="exempt">Exonéré / Hors taxe (0%)</option>
                        <option value="custom">Taux personnalisé...</option>
                      </select>
                      {formTaxMode === 'custom' && (
                        <div className="w-24 relative">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max="100"
                            value={formCustomTaxRate}
                            onChange={(e) => {
                              setFormCustomTaxRate(e.target.value);
                              handleAmountOrProvinceChange(formAmountHt, 'custom', e.target.value);
                            }}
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

              {/* Amounts section (HT and taxes) */}
              {currentRegion === 'canada' ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Input
                    label="Montant Hors Taxes (HT) *"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    placeholder="0.00"
                    value={formAmountHt}
                    onChange={(e) => {
                      const raw = parseFloat(e.target.value);
                      handleAmountOrProvinceChange(isNaN(raw) ? '' : Math.max(0, raw).toString(), formProvince);
                    }}
                  />

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider">
                        TPS/TVH payée
                      </label>
                      <span className="text-[9px] text-emerald-600 font-bold bg-emerald-50 px-1 rounded">auto</span>
                    </div>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={formTps}
                      onChange={(e) => {
                        const raw = parseFloat(e.target.value);
                        setFormTps(isNaN(raw) ? '0.00' : Math.max(0, raw).toFixed(2));
                      }}
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider">
                        {formProvince === 'Québec' ? 'TVQ (9.975%)' : 'TVP / Prov.'}
                      </label>
                      <span className="text-[9px] text-emerald-600 font-bold bg-emerald-50 px-1 rounded">auto</span>
                    </div>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={formTvq}
                      onChange={(e) => {
                        const raw = parseFloat(e.target.value);
                        setFormTvq(isNaN(raw) ? '0.00' : Math.max(0, raw).toFixed(2));
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Montant Hors Taxes (HT) *"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    placeholder="0.00"
                    value={formAmountHt}
                    onChange={(e) => {
                      const raw = parseFloat(e.target.value);
                      handleAmountOrProvinceChange(isNaN(raw) ? '' : Math.max(0, raw).toString(), formTaxMode, formCustomTaxRate);
                    }}
                  />

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider">
                        {currentRegionalConfig.taxName || 'Taxe locale'} payée
                      </label>
                      <span className="text-[9px] text-emerald-600 font-bold bg-emerald-50 px-1 rounded">auto</span>
                    </div>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={formTps}
                      onChange={(e) => {
                        const raw = parseFloat(e.target.value);
                        setFormTps(isNaN(raw) ? '0.00' : Math.max(0, raw).toFixed(2));
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Déductible à 100% Toggle */}
              <div className="flex items-center justify-between p-3 bg-secondary-50 border border-secondary-200 rounded-xl">
                <div>
                  <span className="text-xs font-bold text-secondary-900 block">Dépense déductible fiscalement à 100%</span>
                  <span className="text-[10px] text-secondary-500 font-medium">
                    {currentRegion === 'canada' 
                      ? 'Donne droit au remboursement des taxes payées (CTI & RTI)' 
                      : `Donne droit à la déduction fiscale sur votre déclaration de ${currentRegionalConfig.taxName || 'taxe'}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setFormDeductible(!formDeductible)}
                  className={`w-11 h-6 flex items-center rounded-full p-1 cursor-pointer transition-colors ${
                    formDeductible ? 'bg-emerald-600 justify-end' : 'bg-slate-300 justify-start'
                  }`}
                >
                  <span className="bg-white w-4 h-4 rounded-full shadow-md transform transition-transform" />
                </button>
              </div>

              {/* Tax estimation banner & total breakdown */}
              <div className="bg-primary-50/70 border border-primary-200/80 rounded-xl p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between text-secondary-600">
                  <span>Montant Hors Taxes (HT) :</span>
                  <span className="font-bold text-secondary-900">{(parseFloat(formAmountHt) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} {regionalCurrencySymbol}</span>
                </div>
                {parseFloat(formTps) > 0 && (
                  <div className="flex justify-between text-secondary-600">
                    <span>{currentRegion === 'canada' ? 'TPS / TVH calculée :' : `${currentRegionalConfig.taxName || 'Taxe'} payée :`}</span>
                    <span className="font-semibold text-secondary-800">{(parseFloat(formTps) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} {regionalCurrencySymbol}</span>
                  </div>
                )}
                {currentRegion === 'canada' && parseFloat(formTvq) > 0 && (
                  <div className="flex justify-between text-secondary-600">
                    <span>{formProvince === 'Québec' ? 'TVQ (9.975%) calculée :' : 'TVP / Prov. :'}</span>
                    <span className="font-semibold text-secondary-800">{(parseFloat(formTvq) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} {regionalCurrencySymbol}</span>
                  </div>
                )}
                <div className="border-t border-primary-200 pt-1.5 flex justify-between font-black text-sm text-secondary-900">
                  <span>Total TTC Déboursé :</span>
                  <span className="text-primary-700">
                    {((parseFloat(formAmountHt) || 0) + (parseFloat(formTps) || 0) + (parseFloat(formTvq) || 0)).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} {regionalCurrencySymbol}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider">
                    Mode de paiement
                  </label>
                  <select
                    value={formPaymentMethod}
                    onChange={(e) => setFormPaymentMethod(e.target.value)}
                    className="w-full text-xs bg-secondary-50/70 border border-secondary-200 rounded-xl py-2 px-3 outline-none focus:bg-white focus:border-primary-500 transition"
                  >
                    <option value="Carte bancaire">Carte bancaire</option>
                    <option value="Virement bancaire">Virement bancaire</option>
                    <option value="Comptant">Comptant</option>
                    <option value="Chèque">Chèque</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider">
                      Note / Description
                    </label>
                    <button
                      type="button"
                      onClick={() => toggleVoiceDictation('notes')}
                      className={`text-[10px] font-bold flex items-center gap-1 transition ${
                        isListening && speechTargetField === 'notes'
                          ? 'text-red-600 animate-pulse'
                          : 'text-purple-600 hover:text-purple-800'
                      }`}
                    >
                      <Mic className="w-3 h-3" /> Dicter
                    </button>
                  </div>
                  <Input
                    placeholder="Ex: Essence déplacement client"
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                  />
                </div>
              </div>

              {/* Receipt File Upload */}
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-secondary-500 uppercase tracking-wider block">
                  Justificatif / Reçu (Photo ou document)
                </label>
                
                {formReceiptUrl ? (
                  <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-blue-600 shrink-0" />
                      <span className="font-bold text-slate-800 truncate">Reçu attaché</span>
                    </div>
                    <div className="flex items-center gap-3">
                      {!isScanningReceipt && (
                        <button
                          type="button"
                          onClick={() => runReceiptOcr(formReceiptUrl)}
                          className="text-blue-700 font-bold hover:underline cursor-pointer"
                        >
                          Analyser (OCR)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setFormReceiptUrl('');
                          setReceiptOcrResult(null);
                          setReceiptOcrError(null);
                        }}
                        className="text-red-600 font-bold hover:underline cursor-pointer"
                      >
                        Retirer
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="border-2 border-dashed border-secondary-200 hover:border-primary-400 bg-secondary-50/50 rounded-xl p-3.5 text-center cursor-pointer transition flex flex-col items-center justify-center gap-1.5">
                    <Upload className="w-5 h-5 text-secondary-500" />
                    <span className="text-xs font-bold text-secondary-700">Joindre un reçu (Photo / Fichier)</span>
                    <span className="text-[10px] text-slate-400">PNG, JPG, PDF</span>
                    <input 
                      type="file" 
                      accept="image/*,.pdf" 
                      className="hidden" 
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const dataUrl = await prepareReceiptFile(file);
                          setFormReceiptUrl(dataUrl);
                          triggerToast('Justificatif ajouté !');
                        } catch (err: any) {
                          triggerToast(err?.message || "Impossible de traiter ce reçu.");
                        }
                      }} 
                    />
                  </label>
                )}
              </div>
              </div>

              <div className="shrink-0 px-4 sm:px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] bg-white border-t border-secondary-200 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() => setShowModal(false)}
                  className="min-h-[44px] sm:min-h-0 w-full sm:w-auto"
                >
                  Annuler
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  isLoading={isSubmitting}
                  className="min-h-[44px] sm:min-h-0 w-full sm:w-auto text-sm sm:text-xs font-bold"
                >
                  {editingExpense ? 'Mettre à jour' : 'Enregistrer la dépense'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}



      {/* Delete Expense Confirm Modal */}
      <ConfirmModal
        isOpen={!!expenseToDelete}
        title="Supprimer la dépense"
        message={`Êtes-vous sûr de vouloir supprimer définitivement la dépense de $${expenseToDelete?.total.toFixed(2)} chez "${expenseToDelete?.provider}" ?`}
        confirmLabel="Supprimer"
        cancelLabel="Annuler"
        variant="danger"
        onConfirm={async () => {
          if (expenseToDelete) {
            try {
              await onDeleteExpense(expenseToDelete.id);
              triggerToast("Dépense supprimée avec succès.");
              if (selectedExpenseDetail?.id === expenseToDelete.id) {
                setSelectedExpenseDetail(null);
              }
              setExpenseToDelete(null);
            } catch {
              triggerToast("Erreur lors de la suppression de la dépense.");
            }
          }
        }}
        onCancel={() => setExpenseToDelete(null)}
      />
    </div>
  );
}
