import React, { useMemo, useState } from 'react';
import {
  X,
  Upload,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Download,
  Loader2,
  CreditCard,
  ArrowRight,
  ChevronLeft,
} from 'lucide-react';
import { Invoice, Expense } from '../types';
import {
  TERMINAL_PRESET_LABELS,
  PROVINCE_TAX_RATES,
  MAX_TERMINAL_CSV_BYTES,
  TerminalPresetId,
  TerminalTaxMode,
  TerminalColumnMapping,
  ParsedCsvTable,
  parseCsvText,
  detectTerminalPreset,
  suggestColumnMapping,
  buildTerminalPreviewRows,
  buildInvoiceFromTerminalRow,
  buildFeeExpenseFromTerminalRows,
  generateTerminalCsvTemplate,
  generateSupermarketCsvTemplate,
} from '../lib/terminalImport';
import { sanitizeFilename } from '../lib/fileSecurity';

interface TerminalImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingInvoices: Invoice[];
  onImportInvoice: (invoice: Invoice) => Promise<void> | void;
  onImportFeeExpense?: (expense: Expense) => Promise<void> | void;
  triggerToast: (msg: string) => void;
  defaultProvince?: string;
  currencySymbol?: string;
}

export const TerminalImportModal: React.FC<TerminalImportModalProps> = ({
  isOpen,
  onClose,
  existingInvoices,
  onImportInvoice,
  onImportFeeExpense,
  triggerToast,
  defaultProvince = 'Québec',
  currencySymbol = '$',
}) => {
  const [step, setStep] = useState<'upload' | 'map' | 'preview'>('upload');
  const [fileName, setFileName] = useState('');
  const [table, setTable] = useState<ParsedCsvTable | null>(null);
  const [preset, setPreset] = useState<TerminalPresetId>('auto');
  const [terminalName, setTerminalName] = useState('Terminal POS');
  const [province, setProvince] = useState(
    PROVINCE_TAX_RATES[defaultProvince] ? defaultProvince : 'Québec'
  );
  const [taxMode, setTaxMode] = useState<TerminalTaxMode>('from_csv');
  const [mapping, setMapping] = useState<TerminalColumnMapping>({
    date: -1,
    amount: -1,
    tax: -1,
    taxSecondary: -1,
    fee: -1,
    paymentMethod: -1,
    client: -1,
    transactionId: -1,
    status: -1,
    description: -1,
    register: -1,
  });
  const [deselectedRowIndexes, setDeselectedRowIndexes] = useState<Set<number>>(new Set());
  const [recordFeesAsExpense, setRecordFeesAsExpense] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const resetAll = () => {
    setStep('upload');
    setFileName('');
    setTable(null);
    setPreset('auto');
    setTerminalName('Terminal POS');
    setErrorMsg(null);
    setDeselectedRowIndexes(new Set());
    setIsImporting(false);
  };

  const handleClose = () => {
    if (isImporting) return;
    resetAll();
    onClose();
  };

  const handleDownloadTemplate = (kind: 'terminal' | 'supermarket' = 'terminal') => {
    const csv =
      '\uFEFF' +
      (kind === 'supermarket'
        ? generateSupermarketCsvTemplate()
        : generateTerminalCsvTemplate());
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sanitizeFilename(
      kind === 'supermarket'
        ? 'modele_caisse_supermarche_startbill.csv'
        : 'modele_terminal_startbill.csv'
    );
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    triggerToast(
      kind === 'supermarket'
        ? 'Modèle CSV Supermarché / Caisse téléchargé.'
        : 'Modèle CSV téléchargé.'
    );
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    const lower = file.name.toLowerCase();
    if (!/\.(csv|tsv|txt)$/.test(lower)) {
      setErrorMsg('Veuillez importer un fichier CSV, TSV ou TXT exporté par votre terminal de paiement.');
      return;
    }
    if (file.size <= 0) {
      setErrorMsg('Le fichier sélectionné est vide.');
      return;
    }
    if (file.size > MAX_TERMINAL_CSV_BYTES) {
      setErrorMsg('Fichier trop volumineux (maximum 5 Mo par importation).');
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseCsvText(text);
      const detected = detectTerminalPreset(parsed.headers);
      const suggested = suggestColumnMapping(parsed.headers);

      setFileName(file.name);
      setTable(parsed);
      setPreset(detected);
      if (detected !== 'custom' && detected !== 'auto') {
        setTerminalName(TERMINAL_PRESET_LABELS[detected]);
      }
      setMapping(suggested);
      setTaxMode(
        suggested.tax >= 0 || suggested.taxSecondary >= 0
          ? 'from_csv'
          : 'included_province'
      );
      setDeselectedRowIndexes(new Set());
      setStep('map');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de lire ce fichier CSV.');
    }
  };

  const previewRows = useMemo(() => {
    if (!table) return [];
    const built = buildTerminalPreviewRows(
      table,
      mapping,
      taxMode,
      province,
      terminalName.trim() || 'Terminal POS',
      existingInvoices
    );
    return built.map((row) => ({
      ...row,
      selected: row.selected && !deselectedRowIndexes.has(row.rowIndex),
    }));
  }, [table, mapping, taxMode, province, terminalName, existingInvoices, deselectedRowIndexes]);

  const summary = useMemo(() => {
    const selectedRows = previewRows.filter((r) => r.selected);
    const duplicateCount = previewRows.filter((r) => r.isDuplicate).length;
    const excludedCount = previewRows.filter((r) => r.isExcludedStatus).length;
    const errorCount = previewRows.filter((r) => Boolean(r.error)).length;
    const totalGross = selectedRows.reduce((s, r) => s + r.total, 0);
    const totalTaxes = selectedRows.reduce((s, r) => s + r.tps + r.tvq, 0);
    const totalFees = selectedRows.reduce((s, r) => s + r.fee, 0);
    return {
      selectedRows,
      selectedCount: selectedRows.length,
      duplicateCount,
      excludedCount,
      errorCount,
      totalGross: Number(totalGross.toFixed(2)),
      totalTaxes: Number(totalTaxes.toFixed(2)),
      totalFees: Number(totalFees.toFixed(2)),
    };
  }, [previewRows]);

  const handleConfirmImport = async () => {
    if (summary.selectedRows.length === 0) {
      triggerToast('Aucune transaction valide sélectionnée à importer.');
      return;
    }

    setIsImporting(true);
    setErrorMsg(null);
    let importedCount = 0;

    try {
      const cleanName = terminalName.trim() || 'Terminal POS';
      for (const row of summary.selectedRows) {
        const invoice = buildInvoiceFromTerminalRow(row, province, cleanName, 'CAD');
        await onImportInvoice(invoice);
        importedCount++;
      }

      if (recordFeesAsExpense && summary.totalFees > 0 && onImportFeeExpense) {
        const feeExpense = buildFeeExpenseFromTerminalRows(
          summary.selectedRows,
          province,
          cleanName,
          'CAD'
        );
        if (feeExpense) {
          await onImportFeeExpense(feeExpense);
        }
      }

      triggerToast(
        `${importedCount} transaction${importedCount > 1 ? 's' : ''} importée${importedCount > 1 ? 's' : ''} depuis ${cleanName} !`
      );
      resetAll();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Erreur lors de l'importation des transactions.");
    } finally {
      setIsImporting(false);
    }
  };

  if (!isOpen) return null;

  const mappingFields: Array<{
    key: keyof TerminalColumnMapping;
    label: string;
    required?: boolean;
  }> = [
    { key: 'date', label: 'Date de transaction / vente', required: true },
    { key: 'amount', label: 'Montant / Total TTC', required: true },
    { key: 'tax', label: 'Taxes totales ou TPS / TVH' },
    { key: 'taxSecondary', label: 'TVQ / TVP (si colonne séparée)' },
    { key: 'fee', label: 'Frais de terminal' },
    { key: 'paymentMethod', label: 'Mode de paiement / Carte' },
    { key: 'client', label: 'Client / Carte fidélité' },
    { key: 'transactionId', label: 'N° ticket / Référence unique' },
    { key: 'status', label: 'Statut (Payé / Remboursé...)' },
    { key: 'description', label: 'Description / Rayon / Article' },
    { key: 'register', label: 'Caisse / Magasin / Succursale' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={handleClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full max-w-4xl rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col max-h-[92dvh] overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
              <CreditCard className="w-5 h-5 text-blue-600" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-slate-900 truncate">
                Importer les ventes d’une caisse ou d’un terminal
              </h2>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                Supermarchés (Rapport Z / POS), Lightspeed, Shopify POS, Global Payments/Desjardins, TD, Square, Moneris, Clover, Stripe, CSV.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isImporting}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center gap-2 text-[11px] font-bold shrink-0">
          {[
            { id: 'upload', label: '1. Fichier CSV' },
            { id: 'map', label: '2. Colonnes & Taxes' },
            { id: 'preview', label: '3. Vérification & Import' },
          ].map((s, idx) => {
            const active = step === s.id;
            const passed =
              (s.id === 'upload' && step !== 'upload') ||
              (s.id === 'map' && step === 'preview');
            return (
              <React.Fragment key={s.id}>
                <span
                  className={`px-2.5 py-1 rounded-lg ${
                    active
                      ? 'bg-blue-600 text-white'
                      : passed
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'text-slate-400'
                  }`}
                >
                  {s.label}
                </span>
                {idx < 2 && <span className="text-slate-300">/</span>}
              </React.Fragment>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STEP 1: UPLOAD */}
          {step === 'upload' && (
            <div className="space-y-4">
              <label className="block border-2 border-dashed border-slate-300 hover:border-blue-500 bg-slate-50/70 hover:bg-blue-50/30 rounded-2xl p-8 text-center cursor-pointer transition">
                <Upload className="w-8 h-8 text-blue-600 mx-auto mb-3" />
                <span className="block text-sm font-black text-slate-900">
                  Sélectionner l’export CSV / TSV / TXT de votre caisse ou terminal
                </span>
                <span className="block text-xs text-slate-500 mt-1">
                  Compatible caisses enregistreuses de supermarchés (Rapport Z), Lightspeed, Shopify POS, Desjardins / Global Payments, TD, Moneris, Square, Clover, Stripe et SumUp (max. 5 Mo / 2 000 lignes).
                </span>
                <input
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/plain"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-slate-600 space-y-0.5">
                  <div className="font-bold text-slate-900">
                    Protection automatique anti-doublons &amp; remboursements
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Les tickets déjà importés, en attente ou remboursés sont détectés automatiquement. Les colonnes TPS et TVQ séparées (supermarchés) sont prises en charge.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDownloadTemplate('supermarket')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-bold text-blue-800 cursor-pointer transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Modèle Supermarché</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadTemplate('terminal')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Modèle Terminal</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: COLUMN MAPPING & TAX RULES */}
          {step === 'map' && table && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                    Fournisseur détecté
                  </label>
                  <select
                    value={preset}
                    onChange={(e) => {
                      const next = e.target.value as TerminalPresetId;
                      setPreset(next);
                      if (next !== 'auto' && next !== 'custom') {
                        setTerminalName(TERMINAL_PRESET_LABELS[next]);
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
                  >
                    {(Object.keys(TERMINAL_PRESET_LABELS) as TerminalPresetId[]).map((id) => (
                      <option key={id} value={id}>
                        {TERMINAL_PRESET_LABELS[id]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                    Nom de la source (affiché)
                  </label>
                  <input
                    type="text"
                    value={terminalName}
                    onChange={(e) => setTerminalName(e.target.value)}
                    placeholder="Ex: Square Comptoir"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                    Province fiscale
                  </label>
                  <select
                    value={province}
                    onChange={(e) => setProvince(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
                  >
                    {Object.entries(PROVINCE_TAX_RATES).map(([key, cfg]) => (
                      <option key={key} value={key}>
                        {cfg.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-black text-slate-900">
                    Association des colonnes ({fileName} • {table.rows.length} ligne{table.rows.length > 1 ? 's' : ''})
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {mappingFields.map((f) => (
                    <div key={f.key}>
                      <label className="text-[10px] font-bold text-slate-600 block mb-1">
                        {f.label} {f.required && <span className="text-rose-500">*</span>}
                      </label>
                      <select
                        value={mapping[f.key]}
                        onChange={(e) => {
                          const colIdx = Number(e.target.value);
                          setMapping((prev) => ({ ...prev, [f.key]: colIdx }));
                          if ((f.key === 'tax' || f.key === 'taxSecondary') && colIdx >= 0) {
                            setTaxMode('from_csv');
                          }
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                      >
                        <option value={-1}>— Non mappé —</option>
                        {table.headers.map((h, idx) => (
                          <option key={idx} value={idx}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-blue-50/60 border border-blue-200 rounded-2xl p-4 space-y-2">
                <div className="text-xs font-black text-slate-900">
                  Traitement des taxes TPS / TVQ / TVH
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      id: 'from_csv' as TerminalTaxMode,
                      label: 'Utiliser la/les colonnes Taxes (TPS/TVQ) du CSV',
                      disabled: mapping.tax < 0 && mapping.taxSecondary < 0,
                    },
                    {
                      id: 'included_province' as TerminalTaxMode,
                      label: 'Les montants incluent déjà les taxes provinciales',
                      disabled: false,
                    },
                    {
                      id: 'add_province' as TerminalTaxMode,
                      label: 'Les montants sont hors taxes (ajouter TPS/TVQ/TVH)',
                      disabled: false,
                    },
                    {
                      id: 'none' as TerminalTaxMode,
                      label: 'Aucune taxe à appliquer (0 $)',
                      disabled: false,
                    },
                  ].map((opt) => (
                    <label
                      key={opt.id}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                        opt.disabled
                          ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                          : taxMode === opt.id
                            ? 'bg-white border-blue-600 text-blue-800 shadow-xs'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="terminalTaxMode"
                        disabled={opt.disabled}
                        checked={taxMode === opt.id}
                        onChange={() => setTaxMode(opt.id)}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: PREVIEW & CONFIRM */}
          {step === 'preview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">À importer</div>
                  <div className="text-lg font-black text-blue-700">{summary.selectedCount}</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Total brut</div>
                  <div className="text-lg font-black text-slate-900">
                    {summary.totalGross.toFixed(2)} {currencySymbol}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Taxes incluses</div>
                  <div className="text-lg font-black text-emerald-700">
                    {summary.totalTaxes.toFixed(2)} {currencySymbol}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">Frais terminal</div>
                  <div className="text-lg font-black text-amber-700">
                    {summary.totalFees.toFixed(2)} {currencySymbol}
                  </div>
                </div>
              </div>

              {(summary.duplicateCount > 0 || summary.excludedCount > 0 || summary.errorCount > 0) && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-semibold text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  {summary.duplicateCount > 0 && (
                    <span>{summary.duplicateCount} doublon(s) ignoré(s)</span>
                  )}
                  {summary.excludedCount > 0 && (
                    <span>• {summary.excludedCount} remboursement/refus exclu(s)</span>
                  )}
                  {summary.errorCount > 0 && (
                    <span>• {summary.errorCount} ligne(s) invalide(s)</span>
                  )}
                </div>
              )}

              {summary.totalFees > 0 && onImportFeeExpense && (
                <label className="flex items-center gap-2.5 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recordFeesAsExpense}
                    onChange={(e) => setRecordFeesAsExpense(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>
                    Enregistrer aussi les frais cumulés ({summary.totalFees.toFixed(2)} {currencySymbol} CAD) comme dépense déductible
                  </span>
                </label>
              )}

              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="max-h-72 overflow-y-auto overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] sticky top-0 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2 w-8"></th>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Client / Réf</th>
                        <th className="px-3 py-2">Paiement</th>
                        <th className="px-3 py-2 text-right">Taxes</th>
                        <th className="px-3 py-2 text-right">Total</th>
                        <th className="px-3 py-2">État</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {previewRows.slice(0, 200).map((row) => {
                        const disabled = Boolean(row.error) || row.isDuplicate || row.isExcludedStatus;
                        return (
                          <tr
                            key={row.rowIndex}
                            className={disabled ? 'bg-slate-50/70 text-slate-400' : 'bg-white hover:bg-blue-50/30'}
                          >
                            <td className="px-3 py-2">
                              <input
                                type="checkbox"
                                disabled={disabled}
                                checked={row.selected}
                                onChange={() => {
                                  setDeselectedRowIndexes((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(row.rowIndex)) {
                                      next.delete(row.rowIndex);
                                    } else {
                                      next.add(row.rowIndex);
                                    }
                                    return next;
                                  });
                                }}
                              />
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap font-mono">{row.date || '—'}</td>
                            <td className="px-3 py-2">
                              <div className="font-bold text-slate-800 truncate max-w-[180px]">{row.clientName}</div>
                              <div className="text-[10px] text-slate-400 font-mono truncate max-w-[180px]">
                                {row.transactionId}
                              </div>
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">{row.paymentMethod}</td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              {(row.tps + row.tvq).toFixed(2)} {currencySymbol}
                            </td>
                            <td className="px-3 py-2 text-right font-bold whitespace-nowrap">
                              {row.total.toFixed(2)} {currencySymbol}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {row.error ? (
                                <span className="text-[10px] font-bold text-rose-600">{row.error}</span>
                              ) : row.isDuplicate ? (
                                <span className="text-[10px] font-bold text-amber-700">Doublon</span>
                              ) : row.isExcludedStatus ? (
                                <span className="text-[10px] font-bold text-slate-500">Exclu</span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                                  <CheckCircle2 className="w-3 h-3" /> Prêt
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              {previewRows.length > 200 && (
                <p className="text-[10px] text-slate-400 text-center">
                  Aperçu limité aux 200 premières lignes. Les {summary.selectedCount} transactions valides seront toutes importées.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
          {step === 'upload' ? (
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/70 transition cursor-pointer"
            >
              Annuler
            </button>
          ) : (
            <button
              type="button"
              disabled={isImporting}
              onClick={() => setStep(step === 'preview' ? 'map' : 'upload')}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Retour</span>
            </button>
          )}

          {step === 'map' && (
            <button
              type="button"
              disabled={mapping.date < 0 || mapping.amount < 0}
              onClick={() => {
                if (mapping.date < 0 || mapping.amount < 0) {
                  setErrorMsg('Veuillez associer au minimum les colonnes Date et Montant.');
                  return;
                }
                setErrorMsg(null);
                setStep('preview');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-bold transition cursor-pointer"
            >
              <span>Aperçu avant import</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {step === 'preview' && (
            <button
              type="button"
              disabled={isImporting || summary.selectedCount === 0}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-black transition cursor-pointer shadow-sm"
            >
              {isImporting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Importation...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    Importer {summary.selectedCount} transaction{summary.selectedCount > 1 ? 's' : ''}
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default TerminalImportModal;
