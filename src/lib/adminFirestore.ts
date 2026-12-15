import { 
  collection, 
  doc, 
  getDocs, 
  getDoc, 
  setDoc, 
  deleteDoc, 
  query, 
  limit,
  onSnapshot 
} from 'firebase/firestore';
import { auth, db, OperationType, FirestoreErrorInfo, sanitizeForFirestore, handleFirestoreError } from './firebase';
import { isSuperAdminEmail } from './authSecurity';
import { AdminBusiness, AdminUserAccount, CeoMetrics } from '../components/admin/adminTypes';

export interface AdminUser {
  uid: string;
  email: string;
  role: 'admin' | 'user';
  firstName?: string;
  lastName?: string;
  fullName?: string;
  companyName?: string;
  phone?: string;
  plan?: 'free' | 'start' | 'pro' | 'enterprise' | string;
  region?: 'canada' | 'afrique' | 'haiti' | string;
  currency?: string;
  legalStatus?: string;
  industry?: string;
  city?: string;
  taxId1?: string;
  hasCompletedCompanySetup?: boolean;
  companies?: Array<{
    id?: string;
    companyName?: string;
    industry?: string;
    city?: string;
    region?: string;
    taxId1?: string;
    phone?: string;
    email?: string;
  }>;
  status?: 'active' | 'suspended' | 'pending';
  emailVerified?: boolean;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map(provider => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export interface AdminSubscription {
  id: string;
  userId: string;
  userEmail: string;
  plan: 'free' | 'pro' | 'enterprise';
  amount: number;
  currency: string;
  interval: 'monthly' | 'yearly';
  status: 'active' | 'cancelled' | 'past_due' | 'trialing';
  startDate: string;
  nextBillingDate: string;
  region?: string;
}

export interface AdminPayment {
  id: string;
  invoiceId?: string;
  userId: string;
  userEmail: string;
  amount: number;
  currency: string;
  method: string;
  status: 'success' | 'pending' | 'failed' | 'refunded';
  date: string;
  transactionRef?: string;
  notes?: string;
}

export interface LearningArticle {
  id: string;
  title: string;
  slug: string;
  category: 'Fiscalité' | 'Facturation' | 'Trésorerie' | 'Légal' | 'Conseils' | 'Général';
  excerpt: string;
  content: string;
  author: string;
  readTime: string;
  published: boolean;
  targetRegion: 'all' | 'canada' | 'afrique' | 'haiti';
  createdAt: string;
  updatedAt?: string;
  viewsCount?: number;
}

export interface GlobalAlert {
  id: string;
  userId?: string;
  title: string;
  message: string;
  severity: 'info' | 'success' | 'warning' | 'danger';
  isRead?: boolean;
  isGlobal: boolean;
  targetRegion?: 'all' | 'canada' | 'afrique' | 'haiti';
  createdAt: string;
  actionUrl?: string;
}

export interface RegionalSettingConfig {
  id: 'canada' | 'afrique' | 'haiti';
  name: string;
  currency: string;
  currencySymbol: string;
  defaultGst: number;
  defaultPst: number;
  defaultQst: number;
  isChannelActive: boolean;
  supportedPaymentMethods: string[];
}

// -------------------------------------------------------------
// SEED DEFAULT DATA - PERMANENTLY DISABLED FOR PRODUCTION
// -------------------------------------------------------------
export async function seedInitialAdminData(): Promise<void> {
  // Strictly no-op: Automatic seeding is permanently disabled in production.
  // New workspaces and accounts remain 100% empty and isolated.
  return Promise.resolve();
}

// -------------------------------------------------------------
// USER MANAGEMENT API (Real-Time Firestore Sync)
// -------------------------------------------------------------
export async function getAllAdminUsers(): Promise<AdminUser[]> {
  try {
    const qUsers = query(collection(db, 'users'), limit(250));
    const snap = await getDocs(qUsers);
    const list: AdminUser[] = [];
    snap.forEach(d => {
      const data = d.data() as Partial<AdminUser>;
      list.push({
        ...(data as AdminUser),
        uid: data.uid || d.id,
        email: data.email || '',
        role: data.role === 'admin' ? 'admin' : 'user',
        createdAt: data.createdAt || data.updatedAt || '',
      });
    });
    return list.sort((a, b) => (b.createdAt || b.updatedAt || '').localeCompare(a.createdAt || a.updatedAt || ''));
  } catch (err) {
    buildFirestoreErrorInfo(err, OperationType.LIST, 'users');
    throw err;
  }
}

export function subscribeAdminUsers(
  onData: (users: AdminUser[], fromCache: boolean) => void,
  onError?: (errInfo: FirestoreErrorInfo) => void
): () => void {
  const qUsers = query(collection(db, 'users'), limit(250));
  return onSnapshot(
    qUsers,
    (snap) => {
      const list: AdminUser[] = [];
      snap.forEach(d => {
        const data = d.data() as Partial<AdminUser>;
        list.push({
          ...(data as AdminUser),
          uid: data.uid || d.id,
          email: data.email || '',
          role: data.role === 'admin' ? 'admin' : 'user',
          createdAt: data.createdAt || data.updatedAt || '',
        });
      });
      list.sort((a, b) => (b.createdAt || b.updatedAt || '').localeCompare(a.createdAt || a.updatedAt || ''));
      onData(list, snap.metadata.fromCache);
    },
    (error) => {
      const errInfo = buildFirestoreErrorInfo(error, OperationType.LIST, 'users');
      if (onError) onError(errInfo);
    }
  );
}

export function subscribeAdminBusinesses(
  onData: (businesses: Record<string, any>[]) => void,
  onError?: (errInfo: FirestoreErrorInfo) => void
): () => void {
  const qBiz = query(collection(db, 'businesses'), limit(250));
  return onSnapshot(
    qBiz,
    (snap) => {
      const list: Record<string, any>[] = [];
      snap.forEach(d => {
        list.push({ id: d.id, ...d.data() });
      });
      onData(list);
    },
    (error) => {
      const errInfo = buildFirestoreErrorInfo(error, OperationType.LIST, 'businesses');
      if (onError) onError(errInfo);
    }
  );
}

export function formatAdminCountry(region?: string): AdminBusiness['country'] {
  const r = (region || '').toLowerCase();
  if (r === 'haiti') return 'Haïti';
  if (r === 'afrique') return 'Afrique';
  return 'Canada';
}

export function formatAdminCurrency(region?: string, explicitCurrency?: string): string {
  if (explicitCurrency) return explicitCurrency;
  const r = (region || '').toLowerCase();
  if (r === 'haiti') return 'HTG';
  if (r === 'afrique') return 'FCFA';
  return 'CAD';
}

export function formatAdminPlanLabel(plan?: string): AdminBusiness['plan'] {
  const p = (plan || 'free').toLowerCase();
  if (p === 'pro') return 'Pro';
  if (p === 'start') return 'Start';
  if (p === 'enterprise' || p === 'business') return 'Business';
  return 'Free';
}

export function formatDateShort(isoOrStr?: string): string {
  if (!isoOrStr) return '—';
  const d = new Date(isoOrStr);
  if (Number.isNaN(d.getTime())) return isoOrStr.slice(0, 16);
  return d.toLocaleString('fr-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function mapFirestoreUserToAdminAccount(u: AdminUser): AdminUserAccount {
  const isSuper = isSuperAdminEmail(u.email);
  const isAdminUser = isSuper || u.role === 'admin';
  const primaryCompany =
    u.companyName?.trim() ||
    (Array.isArray(u.companies) && u.companies[0]?.companyName?.trim()) ||
    '';

  const displayName =
    u.fullName?.trim() ||
    [u.firstName, u.lastName].filter(Boolean).join(' ').trim() ||
    (u.email ? u.email.split('@')[0] : 'Utilisateur');

  return {
    id: u.uid,
    fullName: displayName,
    email: u.email || 'Courriel non renseigné',
    role: isSuper ? 'SUPER_ADMIN' : isAdminUser ? 'ADMIN_OPERATIONS' : 'READ_ONLY',
    accountType: isAdminUser ? 'admin' : 'client',
    plan: isSuper ? 'Enterprise' : formatAdminPlanLabel(u.plan),
    region: (u.region as any) || 'canada',
    phone: u.phone,
    businessName: primaryCompany || (isSuper ? 'STARTBILL Inc. (Siège)' : 'Profil entreprise en attente'),
    country: formatAdminCountry(u.region),
    status: u.status === 'suspended' ? 'suspended' : 'active',
    emailVerified: Boolean(u.emailVerified || isSuper),
    mfaEnabled: isSuper,
    createdAt: formatDateShort(u.createdAt),
    lastLoginAt: formatDateShort(u.lastLoginAt || u.updatedAt || u.createdAt),
    activeSessionsCount: 1,
    hasCompletedSetup: Boolean(u.hasCompletedCompanySetup || primaryCompany),
    isRealAccount: true,
  };
}

export function mapFirestoreUsersToAdminBusinesses(
  users: AdminUser[],
  extraBusinesses: Record<string, any>[] = []
): AdminBusiness[] {
  const result: AdminBusiness[] = [];
  const seenIds = new Set<string>();

  for (const u of users) {
    const isSuper = isSuperAdminEmail(u.email);
    const primaryCompany =
      u.companyName?.trim() ||
      (Array.isArray(u.companies) && u.companies[0]?.companyName?.trim()) ||
      '';

    // Show every non-super-admin account (and any account with an enterprise profile)
    if (isSuper && !primaryCompany) continue;

    const firstComp = Array.isArray(u.companies) && u.companies[0] ? u.companies[0] : undefined;
    const planLabel = isSuper ? 'Business' : formatAdminPlanLabel(u.plan);
    const isPaid = planLabel === 'Start' || planLabel === 'Pro' || planLabel === 'Business';

    const bizId = `biz_${u.uid}`;
    seenIds.add(bizId);

    result.push({
      id: bizId,
      name: primaryCompany || (u.fullName ? `Entreprise de ${u.fullName}` : u.email || 'Nouveau compte'),
      legalNumber: u.taxId1 || firstComp?.taxId1 || undefined,
      country: formatAdminCountry(u.region),
      currency: formatAdminCurrency(u.region, u.currency),
      sector: u.industry || firstComp?.industry || (primaryCompany ? 'Services & Gestion' : 'Configuration en attente'),
      size: '1-5',
      contactName: u.fullName?.trim() || (u.email ? u.email.split('@')[0] : 'Propriétaire'),
      contactEmail: u.email || '',
      contactPhone: u.phone || firstComp?.phone,
      plan: planLabel,
      status: u.status === 'suspended' ? 'suspended' : (u.hasCompletedCompanySetup || isPaid || primaryCompany ? 'active' : 'trial'),
      verificationStatus: u.emailVerified ? 'verified' : 'pending',
      registrationDate: (u.createdAt || '').slice(0, 10) || '—',
      lastActiveDate: (u.lastLoginAt || u.updatedAt || u.createdAt || '').slice(0, 10) || '—',
      openTickets: 0,
      isRealAccount: true,
    });
  }

  for (const b of extraBusinesses) {
    if (!b.id || seenIds.has(b.id) || (b.ownerRef && seenIds.has(`biz_${b.ownerRef}`))) continue;
    result.push({
      id: b.id,
      name: b.businessName || b.name || 'Entreprise',
      country: formatAdminCountry(b.region),
      currency: formatAdminCurrency(b.region, b.currency),
      sector: b.sector || 'Entreprise enregistrée',
      size: '1-5',
      contactName: b.contactName || 'Propriétaire',
      contactEmail: b.contactEmail || '',
      plan: formatAdminPlanLabel(b.plan),
      status: 'active',
      verificationStatus: 'verified',
      registrationDate: (b.createdAt || '').slice(0, 10) || '—',
      lastActiveDate: (b.updatedAt || b.createdAt || '').slice(0, 10) || '—',
      openTickets: 0,
      isRealAccount: true,
    });
  }

  return result.sort((a, b) => (b.registrationDate || '').localeCompare(a.registrationDate || ''));
}

export function computeLiveCeoMetrics(
  baseMetrics: CeoMetrics,
  users: AdminUser[],
  businesses: AdminBusiness[]
): CeoMetrics {
  const now = new Date();
  const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const clientUsers = users.filter(u => !isSuperAdminEmail(u.email));
  const newThisMonth = clientUsers.filter(u => (u.createdAt || '').startsWith(currentMonthPrefix)).length;
  const activeUsersCount = users.filter(u => u.status !== 'suspended').length;
  const activeBusinessesCount = businesses.filter(b => b.status === 'active').length;
  const trialBusinessesCount = businesses.filter(b => b.status === 'trial').length;
  const paidSubsCount = clientUsers.filter(u => {
    const p = (u.plan || 'free').toLowerCase();
    return p === 'start' || p === 'pro' || p === 'enterprise' || p === 'business';
  }).length;

  const estimatedMrr = clientUsers.reduce((acc, u) => {
    const p = (u.plan || 'free').toLowerCase();
    if (p === 'start') return acc + 14.99;
    if (p === 'pro') return acc + 29.99;
    if (p === 'enterprise' || p === 'business') return acc + 69.99;
    return acc;
  }, 0);

  return {
    ...baseMetrics,
    totalBusinesses: businesses.length,
    newRegistrationsThisMonth: newThisMonth,
    activeBusinesses: activeBusinessesCount,
    activeUsers: activeUsersCount,
    trialBusinesses: trialBusinessesCount,
    paidSubscriptions: paidSubsCount,
    mrrCad: Math.round(estimatedMrr * 100) / 100,
    arrCad: Math.round(estimatedMrr * 12 * 100) / 100,
    conversionRate:
      clientUsers.length > 0
        ? Math.round((paidSubsCount / clientUsers.length) * 1000) / 10
        : 0,
  };
}

export async function updateAdminUser(user: Partial<AdminUser> & { uid: string }): Promise<void> {
  try {
    const payload: Record<string, any> = sanitizeForFirestore({
      ...user,
      updatedAt: new Date().toISOString(),
    });
    // Prevent demoting the Super Admin account
    if (user.email && isSuperAdminEmail(user.email)) {
      payload.role = 'admin';
      payload.plan = 'enterprise';
      payload.status = 'active';
    }

    const ref = doc(db, 'users', user.uid);
    await setDoc(ref, payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function deleteAdminUser(uid: string): Promise<void> {
  if (uid === 'super_admin_contact') {
    throw new Error('Le compte Super Administrateur principal ne peut pas être supprimé.');
  }
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      const data = snap.data();
      if (isSuperAdminEmail(data.email)) {
        throw new Error('Le compte Super Administrateur principal ne peut pas être supprimé.');
      }
    }
    await deleteDoc(doc(db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }
}

// -------------------------------------------------------------
// SUBSCRIPTION MANAGEMENT API
// -------------------------------------------------------------
export async function getAllAdminSubscriptions(): Promise<AdminSubscription[]> {
  try {
    const snap = await getDocs(query(collection(db, 'subscriptions'), limit(250)));
    const list: AdminSubscription[] = [];
    snap.forEach(d => list.push(d.data() as AdminSubscription));
    return list;
  } catch (err) {
    console.error('Error fetching subscriptions:', err);
    return [];
  }
}

export async function saveAdminSubscription(sub: AdminSubscription): Promise<void> {
  try {
    await setDoc(doc(db, 'subscriptions', sub.id), sub, { merge: true });
  } catch (err) {
    console.error('Error saving subscription:', err);
    throw err;
  }
}

// -------------------------------------------------------------
// PAYMENT LOGS API
// -------------------------------------------------------------
export async function getAllAdminPayments(): Promise<AdminPayment[]> {
  try {
    const snap = await getDocs(query(collection(db, 'payments'), limit(250)));
    const list: AdminPayment[] = [];
    snap.forEach(d => list.push(d.data() as AdminPayment));
    return list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  } catch (err) {
    console.error('Error fetching payments:', err);
    return [];
  }
}

export async function saveAdminPayment(payment: AdminPayment): Promise<void> {
  try {
    await setDoc(doc(db, 'payments', payment.id), payment, { merge: true });
  } catch (err) {
    console.error('Error saving payment:', err);
    throw err;
  }
}

// -------------------------------------------------------------
// LEARNING CENTER ARTICLES API
// -------------------------------------------------------------
export async function getAllLearningArticles(): Promise<LearningArticle[]> {
  try {
    const snap = await getDocs(query(collection(db, 'learning_articles'), limit(100)));
    const list: LearningArticle[] = [];
    snap.forEach(d => list.push(d.data() as LearningArticle));
    return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    console.error('Error fetching learning articles:', err);
    return [];
  }
}

export async function saveLearningArticle(article: LearningArticle): Promise<void> {
  try {
    await setDoc(doc(db, 'learning_articles', article.id), article, { merge: true });
  } catch (err) {
    console.error('Error saving learning article:', err);
    throw err;
  }
}

export async function deleteLearningArticle(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'learning_articles', id));
  } catch (err) {
    console.error('Error deleting learning article:', err);
    throw err;
  }
}

// -------------------------------------------------------------
// ALERTS & BROADCAST NOTIFICATIONS API
// -------------------------------------------------------------
export async function getAllAdminAlerts(): Promise<GlobalAlert[]> {
  try {
    const snap = await getDocs(query(collection(db, 'alerts'), limit(200)));
    const list: GlobalAlert[] = [];
    snap.forEach(d => list.push(d.data() as GlobalAlert));
    return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    console.error('Error fetching admin alerts:', err);
    return [];
  }
}

export async function saveAdminAlert(alert: GlobalAlert): Promise<void> {
  try {
    await setDoc(doc(db, 'alerts', alert.id), alert, { merge: true });
  } catch (err) {
    console.error('Error saving admin alert:', err);
    throw err;
  }
}

export async function deleteAdminAlert(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'alerts', id));
  } catch (err) {
    console.error('Error deleting alert:', err);
    throw err;
  }
}

// -------------------------------------------------------------
// REGIONAL SETTINGS API
// -------------------------------------------------------------
export async function getAllAdminRegionalSettings(): Promise<RegionalSettingConfig[]> {
  try {
    const snap = await getDocs(query(collection(db, 'regionalSettings'), limit(20)));
    const list: RegionalSettingConfig[] = [];
    snap.forEach(d => {
      const data = d.data() as RegionalSettingConfig;
      list.push({
        ...data,
        id: data.id || (d.id as any) || 'canada',
      });
    });
    return list;
  } catch (err) {
    console.error('Error fetching regional settings:', err);
    return [];
  }
}

export async function saveAdminRegionalSetting(setting: RegionalSettingConfig): Promise<void> {
  try {
    const docId = setting?.id || (setting as any)?.code || (setting as any)?.region || 'canada';
    const payload = { ...setting, id: docId };
    await setDoc(doc(db, 'regionalSettings', docId), payload, { merge: true });
  } catch (err) {
    console.error('Error saving regional setting:', err);
    throw err;
  }
}
