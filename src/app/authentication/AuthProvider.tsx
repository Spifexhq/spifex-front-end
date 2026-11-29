// contexts/AuthProvider.tsx
import { useMemo, useCallback, type ReactNode } from "react";
import { useSelector } from "react-redux";
import { useAuth as useAuthHook } from "@/app/authentication/api";
import { AuthContext } from "@/app/authentication/AuthContext";
import type { RootState } from "@/redux/store";
import type { User, UserOrganizationDetail } from "@/models/auth/user";
import { LiveSyncBridge } from "@/lib/ws/LiveSyncBridge";

interface UserInfo {
  user: User | null;
  organization: UserOrganizationDetail | null;

  isLogged: boolean;
  isSuperUser: boolean;
  isOwner: boolean;
  isStaff: boolean;
  isActive: boolean;
  isEmailVerified: boolean;
  permissions: string[];
  
  isSubscribed: boolean;
}

const useCombinedUserInfo = (): UserInfo => {
  const auth = useSelector((state: RootState) => state.auth);

  return {
    user: auth.user,
    organization: auth.organization,

    isLogged: auth.user !== null,
    isSuperUser: auth.user?.is_superuser ?? false,
    isOwner: auth.organization?.is_owner ?? false,
    isStaff: auth.user?.is_staff ?? false,
    isActive: auth.user?.is_active ?? false,
    isEmailVerified: auth.user?.is_email_verified ?? false,
    permissions: auth.permissions ?? [],

    isSubscribed: Boolean(auth.isSubscribed),
  };
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const {
    handleInitUser,
    handleSignIn,
    handleVerifyTwoFactor,
    handleResendTwoFactor,
    handleSignOut,
    syncAuth,
    isAuthResolved,
  } = useAuthHook();
  const userInfo = useCombinedUserInfo();

  const handlePermissionExists = useCallback(
    (codename: string) => userInfo.isSuperUser || (userInfo.isOwner || (userInfo.permissions || []).includes(codename)),
    [userInfo.isOwner, userInfo.isSuperUser, userInfo.permissions],
  );

  const authContextValue = useMemo(
    () => ({
      ...userInfo,
      isAuthResolved,
      handleInitUser,
      handleSignIn,
      handleVerifyTwoFactor,
      handleResendTwoFactor,
      handleSignOut,
      handlePermissionExists,
      syncAuth,
    }),
    [
      userInfo,
      isAuthResolved,      handleInitUser,
      handleSignIn,
      handleVerifyTwoFactor,
      handleResendTwoFactor,
      handleSignOut,
      handlePermissionExists,
      syncAuth,
    ],
  );

  const orgExternalId = userInfo.organization?.organization?.id ?? null;

  return (
    <AuthContext.Provider value={authContextValue}>
      <LiveSyncBridge
        enabled={userInfo.isLogged}
        orgExternalId={orgExternalId}
        syncAuth={syncAuth}
      />
      {children}
    </AuthContext.Provider>
  );
};
