import { initializeApp } from 'firebase/app';
import { getFirestore, doc, setDoc } from 'firebase/firestore';
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import * as fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || '').trim();
const ADMIN_ROLE = 'admin';

async function seedAdmin() {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error(
      'Variables d’environnement manquantes : définissez ADMIN_EMAIL et ADMIN_PASSWORD avant d’exécuter ce script (jamais de mot de passe codé en dur).'
    );
  }
  if (
    ADMIN_PASSWORD.length < 12 ||
    !/[A-Z]/.test(ADMIN_PASSWORD) ||
    !/[a-z]/.test(ADMIN_PASSWORD) ||
    !/\d/.test(ADMIN_PASSWORD) ||
    !/[^A-Za-z0-9]/.test(ADMIN_PASSWORD)
  ) {
    throw new Error(
      'ADMIN_PASSWORD trop faible : minimum 12 caractères avec majuscule, minuscule, chiffre et caractère spécial.'
    );
  }

  console.log('--- INITIALISATION DU COMPTE ADMINISTRATEUR PRINCIPAL STARTBILL ---');

  const configPath = path.resolve(__dirname, '../firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error(`Fichier de configuration Firebase introuvable : ${configPath}`);
  }

  const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  const app = initializeApp(firebaseConfig, `admin-seeder-${Date.now()}`);
  const auth = getAuth(app);
  const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

  let authUser;
  try {
    const cred = await signInWithEmailAndPassword(auth, ADMIN_EMAIL, ADMIN_PASSWORD);
    authUser = cred.user;
    console.log(`Authentifié avec succès en tant qu’admin Firebase Auth (UID: ${authUser.uid})`);
  } catch (authErr: any) {
    if (
      authErr.code === 'auth/user-not-found' ||
      authErr.code === 'auth/invalid-credential' ||
      authErr.code === 'auth/wrong-password'
    ) {
      const cred = await createUserWithEmailAndPassword(auth, ADMIN_EMAIL, ADMIN_PASSWORD);
      authUser = cred.user;
      console.log(`Compte Firebase Auth créé avec succès (UID: ${authUser.uid})`);
    } else {
      throw authErr;
    }
  }

  if (!authUser) {
    throw new Error('Impossible d’authentifier ou créer le compte administrateur.');
  }

  if (!authUser.emailVerified) {
    console.warn('ATTENTION : vérifiez immédiatement le courriel de ce compte dans Firebase Auth pour activer les accès admin.');
  }

  // Never persist passwordHash or local credential dumps; Firebase Auth manages password hashing securely.
  const nowIso = new Date().toISOString();
  const adminProfileData = {
    uid: authUser.uid,
    email: ADMIN_EMAIL,
    fullName: 'Administrateur Principal StartBill',
    companyName: 'StartBill Technologies Inc.',
    role: ADMIN_ROLE,
    plan: 'enterprise',
    region: 'canada',
    isSuperAdmin: true,
    active: true,
    securityClearance: 'RBAC_LEVEL_1_SUPER_ADMIN',
    updatedAt: nowIso,
  };

  await setDoc(doc(db, 'users', authUser.uid), adminProfileData, { merge: true });
  console.log(`Profil Administrateur mis à jour dans Firestore : /users/${authUser.uid}`);
}

seedAdmin()
  .then(() => {
    console.log('--- Initialisation terminée avec succès ---');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Erreur lors de la création du compte admin :', err?.message || err);
    process.exit(1);
  });
