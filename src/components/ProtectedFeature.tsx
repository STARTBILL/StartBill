import React from 'react';
import { useAuth } from '../context/AuthContext';
import { checkFeatureAccess, normalizeUserPlan, UserPlan, FeatureKey } from '../lib/planAccess';
import UpgradePrompt from './UpgradePrompt';

export interface ProtectedFeatureProps {
  plan?: UserPlan;
  feature?: FeatureKey | string;
  currentPlan?: UserPlan | string;
  children: React.ReactNode;
  fallback?: React.ReactNode;
  onUpgradeClick?: () => void;
  compact?: boolean;
}

export const ProtectedFeature: React.FC<ProtectedFeatureProps> = ({
  plan,
  feature,
  currentPlan,
  children,
  fallback,
  onUpgradeClick,
  compact = false
}) => {
  const { user, userPlan } = useAuth();

  let storedPlan: UserPlan | null = null;
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('startbill_user_plan') : null;
    if (saved) {
      const normalized = normalizeUserPlan(saved);
      if (normalized !== 'free' || saved.trim().toLowerCase() === 'free') {
        storedPlan = normalized;
      }
    }
  } catch {}

  const activePlan: UserPlan = normalizeUserPlan(currentPlan || user?.plan || userPlan || storedPlan);
  const canAccess = checkFeatureAccess(activePlan, feature, plan);

  if (!canAccess) {
    if (fallback !== undefined) {
      return <>{fallback}</>;
    }
    return (
      <UpgradePrompt 
        feature={feature} 
        plan={plan}
        currentPlan={activePlan}
        onUpgradeClick={onUpgradeClick}
        compact={compact}
      />
    );
  }

  return <>{children}</>;
};

export default ProtectedFeature;
