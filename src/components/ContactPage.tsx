import React, { useState } from 'react';
import {
  ArrowLeft,
  Mail,
  MapPin,
  Building2,
  ShieldCheck,
  CheckCircle2,
  Send,
  AlertCircle,
  Loader2,
  LifeBuoy,
  Copy,
  Check,
} from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { ScreenId } from '../types';
import { StartBillLogo } from './common/StartBillLogo';
import { LEGAL_COMPANY_INFO } from '../data/legalDocuments';
import { db } from '../firebase/config';
import { apiUrl } from '../lib/apiBase';

interface ContactPageProps {
  setScreen: (screen: ScreenId) => void;
  onOpenLegalDoc?: (docId: string) => void;
  triggerToast?: (msg: string) => void;
  isEmbedded?: boolean;
  defaultName?: string;
  defaultEmail?: string;
}

const CONTACT_SUBJECTS = [
  'Question générale sur StartBill',
  'Facturation, taxes TPS/TVQ/TVH et rapports',
  'Abonnement Start ou Pro (Stripe)',
  'Support technique ou import CSV',
  'Vie privée & exercice des droits (Loi 25)',
];

function createMessageId(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `MSG-${datePart}-${randomPart}`;
}

export default function ContactPage({
  setScreen,
  onOpenLegalDoc,
  triggerToast,
  isEmbedded = false,
  defaultName = '',
  defaultEmail = '',
}: ContactPageProps) {
  const [name, setName] = useState(defaultName);
  const [email, setEmail] = useState(defaultEmail);
  const [subject, setSubject] = useState(CONTACT_SUBJECTS[0]);
  const [message, setMessage] = useState('');
  const [websiteTrap, setWebsiteTrap] = useState('');
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);

  const handleCopyEmail = (addr: string) => {
    try {
      navigator.clipboard?.writeText(addr);
    } catch {}
    setCopiedEmail(addr);
    triggerToast?.(`Adresse copiée : ${addr}`);
    setTimeout(() => setCopiedEmail((prev) => (prev === addr ? null : prev)), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmittedRef(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedMessage = message.trim();

    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setError('Indique ton nom complet (entre 2 et 120 caractères).');
      return;
    }
    if (trimmedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Entre une adresse courriel valide.');
      return;
    }
    if (trimmedMessage.length < 15 || trimmedMessage.length > 4000) {
      setError('Décris ta demande entre 15 et 4 000 caractères.');
      return;
    }
    if (!privacyConsent) {
      setError('Confirme que tu acceptes le traitement de ta demande selon la Politique de confidentialité (Loi 25).');
      return;
    }

    setIsSubmitting(true);
    try {
      // 1. Primary path: rate-limited backend route
      let savedRef: string | null = null;
      let shouldFallbackToFirestore = false;

      try {
        const res = await fetch(apiUrl('/api/contact'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: trimmedName,
            email: trimmedEmail,
            subject,
            message: trimmedMessage,
            privacyConsent: true,
            website: websiteTrap,
          }),
        });

        const payload = await res.json().catch(() => null);
        if (res.ok && payload?.success && typeof payload?.referenceId === 'string') {
          savedRef = payload.referenceId;
        } else if (res.status === 404 || res.status === 502 || res.status === 503 || res.status === 504) {
          shouldFallbackToFirestore = true;
        } else if (payload?.error) {
          throw new Error(payload.error);
        } else {
          shouldFallbackToFirestore = true;
        }
      } catch (apiErr: any) {
        if (apiErr?.message && apiErr.name !== 'TypeError') {
          throw apiErr;
        }
        shouldFallbackToFirestore = true;
      }

      // 2. Reliable SaaS fallback: direct hardened create-only write to Firestore
      if (!savedRef && shouldFallbackToFirestore) {
        if (websiteTrap.trim()) {
          savedRef = 'MSG-RECEIVED';
        } else {
          const refId = createMessageId();
          await setDoc(doc(db, 'contact_messages', refId), {
            id: refId,
            name: trimmedName,
            email: trimmedEmail,
            subject,
            message: trimmedMessage,
            privacyConsent: true,
            status: 'new',
            source: 'web_contact',
            createdAt: new Date().toISOString(),
          });
          savedRef = refId;
        }
      }

      if (!savedRef) {
        throw new Error('Impossible d’enregistrer ta demande pour le moment.');
      }

      setSubmittedRef(savedRef);
      setName('');
      setEmail('');
      setMessage('');
      setPrivacyConsent(false);
      triggerToast?.(`Message enregistré (réf. ${savedRef}).`);
    } catch (err: any) {
      setError(
        err?.message ||
          `Impossible d’enregistrer ta demande pour le moment. Tu peux aussi écrire à ${LEGAL_COMPANY_INFO.supportEmail}.`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className={isEmbedded ? 'w-full text-slate-900 font-sans' : 'min-h-screen bg-slate-50 text-slate-900 font-sans flex flex-col'}>
      {!isEmbedded && (
        <header className="w-full bg-white border-b border-slate-200">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
            <button
              type="button"
              onClick={() => setScreen('landing')}
              className="inline-flex items-center cursor-pointer whitespace-nowrap shrink-0"
              aria-label="StartBill — Retour à l'accueil"
            >
              <StartBillLogo variant="horizontal" size="sm" showTagline={false} />
            </button>

            <nav aria-label="Navigation principale" className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
              <button type="button" onClick={() => setScreen('landing')} className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer">
                Accueil
              </button>
              <button type="button" onClick={() => setScreen('pricing')} className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer">
                Tarifs
              </button>
              <button type="button" onClick={() => (onOpenLegalDoc ? onOpenLegalDoc('politique-confidentialite') : setScreen('legal'))} className="hover:text-blue-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer">
                Loi 25 &amp; Légal
              </button>
            </nav>

            <button
              type="button"
              onClick={() => setScreen('login')}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Connexion
            </button>
          </div>
        </header>
      )}

      <main className={isEmbedded ? 'w-full max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-8' : 'flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 py-10 sm:py-14'}>
        {!isEmbedded && (
          <button
            type="button"
            onClick={() => setScreen('landing')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-blue-600 transition-colors mb-8 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Retour à l’accueil</span>
          </button>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Contact Information */}
          <section aria-labelledby="contact-heading" className="lg:col-span-5 space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-blue-700">Service client &amp; Support Canada</p>
              <h1 id="contact-heading" className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight leading-tight text-balance">
                Besoin d’aide ? Contacte l’équipe StartBill
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Un souci technique, une question sur les taxes TPS/TVQ/TVH, ton abonnement Stripe, l’import CSV ou tes droits (Loi 25) ? Écris-nous directement par courriel ou via le formulaire ci-contre.
              </p>
            </div>

            {/* Direct official email cards */}
            <div className="space-y-3">
              <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-4 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                    <LifeBuoy className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 text-sm">
                    <div className="font-bold text-slate-900">Service client &amp; support technique</div>
                    <p className="text-xs text-slate-600 mb-1">Problème technique, facturation, Stripe, import CSV ou remboursement.</p>
                    <a
                      href={`mailto:${LEGAL_COMPANY_INFO.supportEmail}`}
                      className="text-blue-700 hover:underline font-bold break-all"
                    >
                      {LEGAL_COMPANY_INFO.supportEmail}
                    </a>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyEmail(LEGAL_COMPANY_INFO.supportEmail)}
                  className="p-2 rounded-lg bg-white border border-blue-200 text-blue-700 hover:bg-blue-100 transition shrink-0 cursor-pointer"
                  title="Copier support@startbill.ca"
                  aria-label="Copier l'adresse support@startbill.ca"
                >
                  {copiedEmail === LEGAL_COMPANY_INFO.supportEmail ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    <Mail className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 text-sm">
                    <div className="font-bold text-slate-900">Contact général &amp; vie privée (DPO)</div>
                    <p className="text-xs text-slate-600 mb-1">Questions générales, partenariats ou demandes Loi 25 / RGPD.</p>
                    <a
                      href={`mailto:${LEGAL_COMPANY_INFO.email}`}
                      className="text-blue-700 hover:underline font-bold break-all"
                    >
                      {LEGAL_COMPANY_INFO.email}
                    </a>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyEmail(LEGAL_COMPANY_INFO.email)}
                  className="p-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100 transition shrink-0 cursor-pointer"
                  title="Copier contact@startbill.ca"
                  aria-label="Copier l'adresse contact@startbill.ca"
                >
                  {copiedEmail === LEGAL_COMPANY_INFO.email ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex items-start gap-3">
                <Building2 className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-sm space-y-0.5">
                  <div className="font-semibold text-slate-900">{LEGAL_COMPANY_INFO.name}</div>
                  <div className="text-slate-600">{LEGAL_COMPANY_INFO.legalForm}</div>
                  <div className="text-slate-500 text-xs tabular-nums">
                    Société fédérale n° {LEGAL_COMPANY_INFO.federalNumber}
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <MapPin className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-sm">
                  <div className="font-semibold text-slate-900">Adresse de correspondance</div>
                  <div className="text-slate-600">{LEGAL_COMPANY_INFO.headquarters}</div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-sm space-y-1">
                  <div className="font-semibold text-slate-900">
                    Responsable de la protection des renseignements (Loi 25)
                  </div>
                  <div className="text-slate-600">{LEGAL_COMPANY_INFO.dpoName}</div>
                  <button
                    type="button"
                    onClick={() => (onOpenLegalDoc ? onOpenLegalDoc('politique-confidentialite') : setScreen('legal'))}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Consulter la Politique de confidentialité
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Contact Form */}
          <section aria-labelledby="contact-form-heading" className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            <h2 id="contact-form-heading" className="text-xl font-bold text-slate-900 mb-2">
              Envoyer un message
            </h2>
            <p className="text-sm text-slate-600 mb-6">
              Ta demande est enregistrée de façon sécurisée avec un numéro de référence et accessible uniquement à l’équipe autorisée StartBill.
            </p>

            {submittedRef && (
              <div
                role="status"
                className="mb-6 p-4 rounded-lg bg-blue-50 border border-blue-200 text-sm text-blue-900 flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <div className="font-semibold">Demande enregistrée</div>
                  <p className="text-slate-700">
                    Nous avons bien reçu ton message. Conserve ton numéro de référence :{' '}
                    <span className="font-mono font-semibold text-blue-900">{submittedRef}</span>.
                  </p>
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-6 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5"
              >
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {/* Hidden anti-spam honeypot */}
              <div className="hidden" aria-hidden="true">
                <label htmlFor="contact-website">Site web</label>
                <input
                  id="contact-website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={websiteTrap}
                  onChange={(e) => setWebsiteTrap(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="contact-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Nom complet
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    required
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex. : Alexandre Tremblay"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400"
                  />
                </div>

                <div>
                  <label htmlFor="contact-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Adresse courriel
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nom@entreprise.ca"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="contact-subject" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Sujet
                </label>
                <select
                  id="contact-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900"
                >
                  {CONTACT_SUBJECTS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="contact-message" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Message
                </label>
                <textarea
                  id="contact-message"
                  rows={5}
                  required
                  minLength={15}
                  maxLength={4000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Explique ta question ou le contexte de ton entreprise..."
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 resize-y"
                />
                <div className="mt-1 text-xs text-slate-500 text-right tabular-nums">
                  {message.length} / 4 000
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={privacyConsent}
                  onChange={(e) => setPrivacyConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span>
                  J’accepte que les informations saisies soient enregistrées uniquement pour répondre à ma demande, conformément à la{' '}
                  <button
                    type="button"
                    onClick={() => (onOpenLegalDoc ? onOpenLegalDoc('politique-confidentialite') : setScreen('legal'))}
                    className="text-blue-700 underline font-medium cursor-pointer"
                  >
                    Politique de confidentialité (Loi 25)
                  </button>.
                </span>
              </label>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Envoi en cours...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>Envoyer ma demande</span>
                  </>
                )}
              </button>
            </form>
          </section>
        </div>
      </main>

      {!isEmbedded && (
        <footer className="w-full bg-white border-t border-slate-200 py-6">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-600">
            <span>© 2026 {LEGAL_COMPANY_INFO.name} — Société fédérale n° {LEGAL_COMPANY_INFO.federalNumber}</span>
            <div className="flex flex-wrap items-center gap-5">
              <button type="button" onClick={() => (onOpenLegalDoc ? onOpenLegalDoc('politique-confidentialite') : setScreen('legal'))} className="hover:text-blue-600 cursor-pointer">
                Confidentialité (Loi 25)
              </button>
              <button type="button" onClick={() => (onOpenLegalDoc ? onOpenLegalDoc('cgu') : setScreen('legal'))} className="hover:text-blue-600 cursor-pointer">
                CGU / CGV
              </button>
              <button type="button" onClick={() => (onOpenLegalDoc ? onOpenLegalDoc('mentions-legales') : setScreen('legal'))} className="hover:text-blue-600 cursor-pointer">
                Mentions légales
              </button>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
