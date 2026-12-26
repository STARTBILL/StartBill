import React, { useState, useEffect } from 'react';
import {
  AdminModuleId,
  AdminProfile,
  AdminBusiness,
  Founding100Candidate,
  StrategicObjective,
  FeatureFlagItem,
  AiSupervisionState,
  AdminSupportTicket,
  PlatformGeneralConfig,
  AdminUserAccount,
} from './admin/adminTypes';
import {
  loadAdminStore,
  saveAdminStore,
  AdminStoreState,
  INITIAL_RBAC_MATRIX,
} from './admin/adminStore';
import { AdminSidebar } from './admin/AdminSidebar';
import { AdminHeader } from './admin/AdminHeader';
import { AdminProfileModal } from './admin/AdminProfileModal';
import { CeoDashboardView } from './admin/modules/CeoDashboardView';
import { Founding100View } from './admin/modules/Founding100View';
import { StrategicSteeringView } from './admin/modules/StrategicSteeringView';
import { BusinessesModule } from './admin/modules/BusinessesModule';
import { RbacPermissionsView } from './admin/modules/RbacPermissionsView';
import { ComprehensiveModulesView } from './admin/modules/ComprehensiveModulesView';
import { ScreenId, Invoice } from '../types';
import { useAuth } from '../context/AuthContext';
import { isSuperAdminEmail } from '../lib/authSecurity';
import {
  AdminUser,
  subscribeAdminUsers,
  subscribeAdminBusinesses,
  getAllAdminUsers,
  mapFirestoreUserToAdminAccount,
  mapFirestoreUsersToAdminBusinesses,
  computeLiveCeoMetrics,
  updateAdminUser,
} from '../lib/adminFirestore';
import {
  getStripeConfig,
  verifyStripeAccessPolicies,
  updateStripeAdminKeys,
  StripeConfigResponse,
  StripePolicyVerificationResult,
} from '../lib/stripeService';
import {
  KeyRound,
  ShieldCheck,
  RefreshCw,
  AlertTriangle,
  Eye,
  EyeOff,
} from 'lucide-react';

interface AdminDashboardProps {
  setScreen: (screen: ScreenId) => void;
  triggerToast: (msg: string) => void;
  invoices?: Invoice[];
}

export default function AdminDashboard({
  setScreen,
  triggerToast,
  invoices = [],
}: AdminDashboardProps) {
  const {
    user: authUser,
    firebaseUser,
    emailVerified,
    sendVerificationEmail,
    refreshEmailVerification,
  } = useAuth();
  const currentEmail = (authUser?.email || firebaseUser?.email || '').trim().toLowerCase();
  const isAuthorized = Boolean(firebaseUser && !firebaseUser.isAnonymous && isSuperAdminEmail(currentEmail));
  const [sendingVerification, setSendingVerification] = useState(false);
  const [refreshingAuth, setRefreshingAuth] = useState(false);

  // Real-time Firestore state for users & businesses
  const [firestoreUsers, setFirestoreUsers] = useState<AdminUser[]>([]);
  const [firestoreBusinesses, setFirestoreBusinesses] = useState<Record<string, any>[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState<boolean>(true);
  const [isUsersSynced, setIsUsersSynced] = useState<boolean>(false);
  const [usersSyncError, setUsersSyncError] = useState<string | null>(null);
  const [lastUsersSyncAt, setLastUsersSyncAt] = useState<string | null>(null);
  const [syncRetryNonce, setSyncRetryNonce] = useState<number>(0);

  // Active module in the 24 modules list
  const [activeModule, setActiveModule] = useState<AdminModuleId>('ceo_dashboard');

  // CEO Profile Modal visibility
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);

  // Central Store State
  const [store, setStore] = useState<AdminStoreState>(() => loadAdminStore());

  // Save to persistent localStorage on store changes
  useEffect(() => {
    saveAdminStore(store);
  }, [store]);

  // Real-time Firestore listener for all registered user accounts & businesses
  useEffect(() => {
    if (!isAuthorized || !firebaseUser || firebaseUser.isAnonymous) {
      setIsLoadingUsers(false);
      return;
    }

    setIsLoadingUsers(true);
    setUsersSyncError(null);

    const unsubUsers = subscribeAdminUsers(
      (users) => {
        setFirestoreUsers(users);
        setIsLoadingUsers(false);
        setIsUsersSynced(true);
        setUsersSyncError(null);
        setLastUsersSyncAt(
          new Date().toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        );
      },
      (errInfo) => {
        setIsLoadingUsers(false);
        setIsUsersSynced(false);
        const msg = (errInfo?.error || '').toLowerCase();
        if (msg.includes('permission') || msg.includes('insufficient')) {
          setUsersSyncError(
            !emailVerified
              ? "Votre adresse courriel administrateur n'est pas encore vérifiée. Confirmez le lien reçu par courriel puis cliquez sur « Actualiser » pour afficher tous les comptes."
              : "Accès refusé par les règles de sécurité. Vérifiez votre session administrateur et actualisez."
          );
        } else {
          setUsersSyncError("Impossible de charger les comptes depuis la base de données pour le moment.");
        }
      }
    );

    const unsubBusinesses = subscribeAdminBusinesses(
      (bizList) => {
        setFirestoreBusinesses(bizList);
      },
      () => {
        // Optional supplementary collection; users collection drives primary businesses list
      }
    );

    return () => {
      unsubUsers();
      unsubBusinesses();
    };
  }, [isAuthorized, firebaseUser?.uid, emailVerified, syncRetryNonce]);

  const handleRefreshUsers = async () => {
    setIsLoadingUsers(true);
    setUsersSyncError(null);
    try {
      await refreshEmailVerification();
      const freshUsers = await getAllAdminUsers();
      setFirestoreUsers(freshUsers);
      setIsUsersSynced(true);
      setLastUsersSyncAt(
        new Date().toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      setSyncRetryNonce(n => n + 1);
      triggerToast(`${freshUsers.length} compte(s) synchronisé(s) depuis la base de données.`);
    } catch (err: any) {
      const msg = (err?.message || '').toLowerCase();
      if (msg.includes('permission') || msg.includes('insufficient')) {
        setUsersSyncError(
          "Votre adresse courriel administrateur n'est pas encore vérifiée. Cliquez sur le lien reçu par courriel puis réessayez."
        );
      } else {
        setUsersSyncError('Échec de la synchronisation avec la base de données.');
      }
    } finally {
      setIsLoadingUsers(false);
    }
  };

  const handleToggleUserStatus = async (account: AdminUserAccount) => {
    const nextStatus = account.status === 'suspended' ? 'active' : 'suspended';
    try {
      await updateAdminUser({
        uid: account.id,
        email: account.email,
        status: nextStatus,
      });
      triggerToast(
        nextStatus === 'suspended'
          ? `Compte ${account.email} suspendu.`
          : `Compte ${account.email} réactivé.`
      );
    } catch {
      triggerToast('Impossible de mettre à jour le statut de ce compte.');
    }
  };

  const liveUsers: AdminUserAccount[] = React.useMemo(
    () => firestoreUsers.map(mapFirestoreUserToAdminAccount),
    [firestoreUsers]
  );

  const liveBusinesses: AdminBusiness[] = React.useMemo(
    () => mapFirestoreUsersToAdminBusinesses(firestoreUsers, firestoreBusinesses),
    [firestoreUsers, firestoreBusinesses]
  );

  const liveMetrics = React.useMemo(
    () =>
      isUsersSynced
        ? computeLiveCeoMetrics(store.metrics, firestoreUsers, liveBusinesses)
        : store.metrics,
    [isUsersSynced, store.metrics, firestoreUsers, liveBusinesses]
  );

  // Stripe & Policy Verification states (Module 06: Paiements STARTBILL)
  const [stripeConfig, setStripeConfig] = useState<StripeConfigResponse | null>(null);
  const [policyAuditResult, setPolicyAuditResult] = useState<StripePolicyVerificationResult | null>(null);
  const [isAuditingPolicies, setIsAuditingPolicies] = useState<boolean>(false);
  const [showKeySecrets, setShowKeySecrets] = useState<boolean>(false);
  const [stripeKeyForm, setStripeKeyForm] = useState<{
    restrictedKey: string;
    publishableKey: string;
    webhookSecret: string;
  }>({
    restrictedKey: '',
    publishableKey: '',
    webhookSecret: '',
  });

  // Load Stripe configuration
  const fetchStripeStatus = async () => {
    try {
      const cfg = await getStripeConfig();
      setStripeConfig(cfg);
    } catch (e) {
      console.error('Failed to load Stripe config:', e);
    }
  };

  useEffect(() => {
    fetchStripeStatus();
  }, []);

  const handleAuditPolicies = async () => {
    setIsAuditingPolicies(true);
    try {
      const result = await verifyStripeAccessPolicies();
      setPolicyAuditResult(result);
      await fetchStripeStatus();
      if (result.accessPolicyCompliant) {
        triggerToast('Politiques d’accès Stripe validées à 100% avec succès.');
      } else {
        triggerToast('Vérification effectuée. Des permissions excessives ou manquantes ont été détectées.');
      }
    } catch (e) {
      console.error(e);
      triggerToast('Erreur lors de l’audit des politiques d’accès.');
    } finally {
      setIsAuditingPolicies(false);
    }
  };

  const handleSaveStripeKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const result = await updateStripeAdminKeys(stripeKeyForm);
      if (!result.success) {
        triggerToast(result.message || 'Validation Stripe refusée.');
        return;
      }
      setStripeKeyForm({ restrictedKey: '', publishableKey: '', webhookSecret: '' });
      if (result.config) {
        setStripeConfig(result.config);
      }
      triggerToast('Configuration appliquée en mémoire. Vérification en cours...');
      await handleAuditPolicies();
    } catch (e: any) {
      triggerToast(e.message || 'Échec de l’enregistrement des clés Stripe.');
    }
  };

  // Updaters for modules
  const handleUpdateCandidate = (id: string, updates: Partial<Founding100Candidate>) => {
    setStore(prev => ({
      ...prev,
      foundingCandidates: prev.foundingCandidates.map(c => (c.id === id ? { ...c, ...updates } : c)),
    }));
  };

  const handleAddCandidate = (candidate: Founding100Candidate) => {
    setStore(prev => ({
      ...prev,
      foundingCandidates: [candidate, ...prev.foundingCandidates],
    }));
  };

  const handleUpdateObjective = (id: string, updates: Partial<StrategicObjective>) => {
    setStore(prev => ({
      ...prev,
      objectives: prev.objectives.map(o => (o.id === id ? { ...o, ...updates } : o)),
    }));
  };

  const handleAddObjective = (obj: StrategicObjective) => {
    setStore(prev => ({
      ...prev,
      objectives: [obj, ...prev.objectives],
    }));
  };

  const handleUpdateBusiness = async (id: string, updates: Partial<AdminBusiness>) => {
    if (id.startsWith('biz_') && updates.status) {
      const uid = id.slice(4);
      try {
        await updateAdminUser({
          uid,
          status: updates.status === 'suspended' ? 'suspended' : 'active',
        });
      } catch {
        triggerToast('Erreur lors de la mise à jour du statut en base de données.');
      }
      return;
    }
    setStore(prev => ({
      ...prev,
      businesses: prev.businesses.map(b => (b.id === id ? { ...b, ...updates } : b)),
    }));
  };

  const handleUpdateUsers = (updatedUsers: AdminUserAccount[]) => {
    setStore(prev => ({ ...prev, users: updatedUsers }));
  };

  const handleUpdateFlags = (updatedFlags: FeatureFlagItem[]) => {
    setStore(prev => ({ ...prev, featureFlags: updatedFlags }));
  };

  const handleUpdateAi = (updatedAi: AiSupervisionState) => {
    setStore(prev => ({ ...prev, aiSupervision: updatedAi }));
  };

  const handleUpdateTickets = (updatedTickets: AdminSupportTicket[]) => {
    setStore(prev => ({ ...prev, tickets: updatedTickets }));
  };

  const handleUpdatePlatformConfig = (updatedCfg: PlatformGeneralConfig) => {
    setStore(prev => ({ ...prev, platformConfig: updatedCfg }));
  };

  const handleUpdateProfile = (updatedProfile: Partial<AdminProfile>) => {
    setStore(prev => ({
      ...prev,
      ceoProfile: { ...prev.ceoProfile, ...updatedProfile },
    }));
  };

  return (
    <div className="flex h-screen bg-[#070e1b] text-slate-100 font-sans overflow-hidden">
      {/* 24-Module Navigation Sidebar */}
      <AdminSidebar
        activeModule={activeModule}
        setActiveModule={setActiveModule}
        onSwitchToClientApp={() => setScreen('dashboard')}
        onOpenProfile={() => setIsProfileModalOpen(true)}
        ceoName={store.ceoProfile.name}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[#070e1b]">
        {/* Top Header */}
        <AdminHeader
          activeModule={activeModule}
          ceoProfile={store.ceoProfile}
          onOpenProfile={() => setIsProfileModalOpen(true)}
          onSwitchToClientApp={() => setScreen('dashboard')}
          unreadAlertsCount={2}
          isFirestoreSynced={isUsersSynced}
          hasSyncError={Boolean(usersSyncError)}
        />

        {/* Scrollable Viewport */}
        <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 space-y-6">
          {!isAuthorized ? (
            <div className="max-w-lg mx-auto mt-12 p-6 bg-[#0B1528] border border-rose-500/40 rounded-2xl text-center space-y-3">
              <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
              <h2 className="text-lg font-bold text-white">Accès Administrateur refusé</h2>
              <p className="text-xs text-slate-300">
                Une session Firebase authentifiée autorisée est requise pour consulter cet espace.
              </p>
            </div>
          ) : (
            <>
              {firebaseUser && !emailVerified && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-amber-100">
                      <p className="font-bold">Vérification d'adresse courriel requise pour les règles Firestore</p>
                      <p className="text-amber-200/80 mt-0.5">
                        Votre compte administrateur est connecté, mais son courriel n'est pas encore vérifié. Cliquez sur le lien reçu par courriel pour activer les lectures administrateur en base de données.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={refreshingAuth}
                      onClick={async () => {
                        setRefreshingAuth(true);
                        try {
                          const ok = await refreshEmailVerification();
                          if (ok) {
                            triggerToast('Courriel vérifié ! Synchronisation des comptes en cours...');
                            setSyncRetryNonce(n => n + 1);
                          } else {
                            triggerToast("Courriel pas encore vérifié. Ouvrez le lien reçu dans votre boîte mail.");
                          }
                        } finally {
                          setRefreshingAuth(false);
                        }
                      }}
                      className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl cursor-pointer transition disabled:opacity-50"
                    >
                      {refreshingAuth ? 'Vérification...' : 'Actualiser'}
                    </button>
                    <button
                      type="button"
                      disabled={sendingVerification}
                      onClick={async () => {
                        setSendingVerification(true);
                        try {
                          await sendVerificationEmail();
                          triggerToast('Lien de vérification envoyé à votre adresse courriel.');
                        } catch (e: any) {
                          triggerToast(e?.message || "Impossible d'envoyer le courriel de vérification.");
                        } finally {
                          setSendingVerification(false);
                        }
                      }}
                      className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl cursor-pointer transition disabled:opacity-50"
                    >
                      {sendingVerification ? 'Envoi...' : 'Envoyer le lien'}
                    </button>
                  </div>
                </div>
              )}
          {/* Module 01: Tableau de bord CEO */}
          {activeModule === 'ceo_dashboard' && (
            <CeoDashboardView
              metrics={liveMetrics}
              businesses={liveBusinesses}
              foundingCandidates={store.foundingCandidates}
              recentUsers={liveUsers}
              isLoadingUsers={isLoadingUsers}
              usersSyncError={usersSyncError}
              onNavigateToModule={setActiveModule}
              triggerToast={triggerToast}
            />
          )}

          {/* Module 02: Pilotage stratégique */}
          {activeModule === 'strategic_steering' && (
            <StrategicSteeringView
              objectives={store.objectives}
              onUpdateObjective={handleUpdateObjective}
              onAddObjective={handleAddObjective}
              triggerToast={triggerToast}
            />
          )}

          {/* Module 03: Entreprises */}
          {activeModule === 'businesses' && (
            <BusinessesModule
              businesses={liveBusinesses}
              onUpdateBusiness={handleUpdateBusiness}
              onRefresh={handleRefreshUsers}
              isLoading={isLoadingUsers}
              syncError={usersSyncError}
              triggerToast={triggerToast}
            />
          )}

          {/* Module 06: Paiements STARTBILL & Stripe Restricted Keys Policies */}
          {activeModule === 'payments' && (
            <div className="space-y-6">
              <div className="bg-[#0B1528] border border-slate-800 rounded-3xl p-6 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-blue-500/20 text-blue-300 border border-blue-400/30">
                    PAIEMENTS STARTBILL
                  </span>
                  <h2 className="text-xl font-black text-white mt-1">Encaissements & Passerelles Sécurisées</h2>
                  <p className="text-xs text-slate-300">
                    Gestion des abonnements STARTBILL. Intégration conforme aux politiques de clés restreintes Stripe et passerelles régionales.
                  </p>
                </div>
              </div>

              {/* Stripe Restricted Keys & Access Policies Card */}
              <div className="bg-[#0B1528] border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-5 h-5 text-blue-400" />
                    <div>
                      <h3 className="font-bold text-white text-sm">
                        Clés API & Politiques d’accès Stripe (Moindre privilège)
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        Privilégiez une clé restreinte (rk_) avec politique d’accès dédiée et sans autorisations à risque élevé.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleAuditPolicies}
                    disabled={isAuditingPolicies}
                    className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-2 cursor-pointer transition disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isAuditingPolicies ? 'animate-spin' : ''}`} />
                    <span>Lancer l'audit de conformité</span>
                  </button>
                </div>

                {/* Current Key Status Summary */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px]">
                  <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3">
                    <div className="text-slate-400">Statut clé serveur</div>
                    <div className={`font-bold mt-0.5 ${stripeConfig?.isConfigured ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {stripeConfig?.isConfigured ? (stripeConfig.keyPrefix || 'Configurée') : 'Non configurée'}
                    </div>
                  </div>
                  <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3">
                    <div className="text-slate-400">Type de clé</div>
                    <div className="font-bold text-white mt-0.5">
                      {stripeConfig?.keyType === 'restricted'
                        ? 'Restreinte (rk_)'
                        : stripeConfig?.keyType === 'org'
                          ? 'Organisation (sk_org_)'
                          : stripeConfig?.keyType === 'standard'
                            ? 'Standard (sk_)'
                            : 'Aucune'}
                    </div>
                  </div>
                  <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3">
                    <div className="text-slate-400">Environnement</div>
                    <div className="font-bold text-white mt-0.5">
                      {!stripeConfig?.isConfigured ? '—' : stripeConfig.isLive ? 'Production (live)' : 'Test (sandbox)'}
                    </div>
                  </div>
                  <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3">
                    <div className="text-slate-400">Signature webhook</div>
                    <div className={`font-bold mt-0.5 ${stripeConfig?.hasWebhookSecret ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {stripeConfig?.hasWebhookSecret ? 'Configurée (whsec_)' : 'Manquante'}
                    </div>
                  </div>
                </div>

                {stripeConfig?.modeMismatch && (
                  <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-200 text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                    <span>Incohérence détectée : la clé secrète et la clé publiable ne sont pas dans le même mode (test vs live).</span>
                  </div>
                )}

                {/* Minimal Least-Privilege Permissions Matrix */}
                <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-3.5 space-y-2 text-[11px]">
                  <div className="font-bold text-slate-200">Autorisations minimales requises sur votre clé restreinte (rk_) :</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    <div className="text-slate-300"><span className="font-bold text-blue-300">Customers</span> : Écriture</div>
                    <div className="text-slate-300"><span className="font-bold text-blue-300">Checkout Sessions</span> : Écriture</div>
                    <div className="text-slate-300"><span className="font-bold text-blue-300">Subscriptions</span> : Lecture</div>
                    <div className="text-slate-300"><span className="font-bold text-blue-300">Customer Portal</span> : Écriture</div>
                    <div className="text-slate-300"><span className="font-bold text-slate-400">Invoices / Webhooks</span> : Aucune</div>
                    <div className="text-slate-300"><span className="font-bold text-amber-300">Risque élevé (Payouts/IAM...)</span> : Aucune</div>
                  </div>
                </div>

                {/* Audit Result Display */}
                {policyAuditResult && (
                  <div
                    className={`p-4 rounded-xl border text-xs space-y-2.5 ${
                      policyAuditResult.accessPolicyCompliant
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-bold">
                      <div className="flex items-center gap-2">
                        {policyAuditResult.accessPolicyCompliant ? (
                          <>
                            <ShieldCheck className="w-4 h-4 text-emerald-400" />
                            <span>Politique conforme aux recommandations Stripe</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="w-4 h-4 text-amber-400" />
                            <span>Audit : ajustements recommandés sur la configuration Stripe</span>
                          </>
                        )}
                      </div>
                      <span className="text-[11px] font-mono">Score : {policyAuditResult.complianceScore}/100</span>
                    </div>
                    <p className="text-[11px] text-slate-200">{policyAuditResult.message}</p>

                    {policyAuditResult.diagnostics.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                        {policyAuditResult.diagnostics.map((d) => (
                          <div key={d.resource} className="bg-slate-900/60 border border-slate-700/60 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-slate-200 truncate">{d.resource}</span>
                            <span className={`font-bold shrink-0 ${
                              d.status === 'granted' ? 'text-emerald-400' : d.status === 'denied' ? 'text-rose-400' : 'text-amber-300'
                            }`}>
                              {d.status === 'granted' ? 'OK' : d.status === 'denied' ? 'Refusé' : 'Inconnu'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {policyAuditResult.recommendations.length > 0 && (
                      <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-300 pt-1">
                        {policyAuditResult.recommendations.map((rec, idx) => (
                          <li key={idx}>{rec}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {/* Form to test keys in server memory */}
                <form onSubmit={handleSaveStripeKeys} className="space-y-3 text-xs pt-2 border-t border-slate-800">
                  <p className="text-[11px] text-slate-400">
                    Test en mémoire serveur uniquement : pour conserver vos clés après redémarrage, ajoutez-les dans <strong className="text-slate-200">Settings → Secrets</strong>.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-slate-400 font-bold mb-1">
                        Clé Restreinte (rk_test_... / rk_live_...)
                      </label>
                      <input
                        type={showKeySecrets ? 'text' : 'password'}
                        autoComplete="off"
                        value={stripeKeyForm.restrictedKey}
                        onChange={e => setStripeKeyForm({ ...stripeKeyForm, restrictedKey: e.target.value })}
                        placeholder="rk_test_..."
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white font-mono text-[11px] focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-400 font-bold mb-1">
                        Clé Publiable (pk_test_... / pk_live_...)
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        value={stripeKeyForm.publishableKey}
                        onChange={e => setStripeKeyForm({ ...stripeKeyForm, publishableKey: e.target.value })}
                        placeholder="pk_test_..."
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white font-mono text-[11px] focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-400 font-bold mb-1">
                        Secret Webhook (whsec_...)
                      </label>
                      <input
                        type={showKeySecrets ? 'text' : 'password'}
                        autoComplete="off"
                        value={stripeKeyForm.webhookSecret}
                        onChange={e => setStripeKeyForm({ ...stripeKeyForm, webhookSecret: e.target.value })}
                        placeholder="whsec_..."
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white font-mono text-[11px] focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => setShowKeySecrets(!showKeySecrets)}
                      className="text-slate-400 hover:text-white text-xs flex items-center gap-1 cursor-pointer"
                    >
                      {showKeySecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{showKeySecrets ? 'Masquer les secrets' : 'Afficher les secrets'}</span>
                    </button>

                    <button
                      type="submit"
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl cursor-pointer shadow-md"
                    >
                      Valider et auditer
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Module 07: STARTBILL FOUNDING 100 */}
          {activeModule === 'founding100' && (
            <Founding100View
              candidates={store.foundingCandidates}
              onUpdateCandidate={handleUpdateCandidate}
              onAddCandidate={handleAddCandidate}
              triggerToast={triggerToast}
            />
          )}

          {/* Module 20: Rôles & Permissions (RBAC) */}
          {activeModule === 'rbac_permissions' && (
            <RbacPermissionsView
              matrix={INITIAL_RBAC_MATRIX}
              triggerToast={triggerToast}
            />
          )}

          {/* All Other Specialized Modules (04, 05, 08, 09, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 24) */}
          {activeModule !== 'ceo_dashboard' &&
            activeModule !== 'strategic_steering' &&
            activeModule !== 'businesses' &&
            activeModule !== 'payments' &&
            activeModule !== 'founding100' &&
            activeModule !== 'rbac_permissions' && (
              <ComprehensiveModulesView
                activeModule={activeModule}
                users={liveUsers}
                isLoadingUsers={isLoadingUsers}
                usersSyncError={usersSyncError}
                lastUsersSyncAt={lastUsersSyncAt}
                onRefreshUsers={handleRefreshUsers}
                onToggleUserStatus={handleToggleUserStatus}
                plans={store.plans}
                prospects={store.prospects}
                markets={store.markets}
                featureFlags={store.featureFlags}
                aiSupervision={store.aiSupervision}
                fiscalSources={store.fiscalSources}
                tickets={store.tickets}
                partners={store.partners}
                team={store.team}
                securityEvents={store.securityEvents}
                auditLogs={store.auditLogs}
                healthMetrics={store.healthMetrics}
                roadmap={store.roadmap}
                platformConfig={store.platformConfig}
                onUpdateUsers={handleUpdateUsers}
                onUpdateFlags={handleUpdateFlags}
                onUpdateAiState={handleUpdateAi}
                onUpdateTickets={handleUpdateTickets}
                onUpdatePlatformConfig={handleUpdatePlatformConfig}
                triggerToast={triggerToast}
              />
            )}
            </>
          )}
        </main>
      </div>

      {/* Profile Modal: "Mon profil administrateur" */}
      <AdminProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        profile={store.ceoProfile}
        onUpdateProfile={handleUpdateProfile}
        triggerToast={triggerToast}
      />
    </div>
  );
}
