import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { PreferenceSection as SectionCard, PreferenceRow as Row } from "@/shared/ui/Settings/PreferenceSection";
/* -------------------------------------------------------------------------- */
/* File: src/pages/Settings/SecurityAndPrivacy/index.tsx                                     */
/* -------------------------------------------------------------------------- */

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { format } from "date-fns";
import { ptBR, pt as ptPT, enUS, fr, de } from "date-fns/locale";
import { useTranslation } from "react-i18next";

import PageSkeleton, { PageSkeletonShell } from "@/shared/ui/Loaders/PageSkeleton";
import TopProgress from "@/shared/ui/Loaders/TopProgress";

import Button from "@/shared/ui/Button";
import Snackbar from "@/shared/ui/Snackbar";
import Checkbox from "@/shared/ui/Checkbox";

import { api } from "@/core/api/requests";
import { useAuthContext } from "@/hooks/useAuth";
import { validatePassword } from "@/lib";
import type { ApiErrorBody } from "@/models/Api";
import type { SecurityStatusResponse } from "@/models/auth/security";
import { PermissionMiddleware } from "src/middlewares";
import SecurityAndPrivacyModal from "./SecurityAndPrivacyModal";

/* ------------------------------- Types ----------------------------------- */
type Snack =
  | { message: React.ReactNode; severity: "success" | "error" | "warning" | "info" }
  | null;

type ModalMode = "password" | "email" | "twofactor" | null;

/* -------------------------------- Helpers -------------------------------- */




/**
 * Type guard for ApiErrorBody thrown by our `request<T>` helper.
 */
const isApiErrorBody = (value: unknown): value is ApiErrorBody => {
  return typeof value === "object" && value !== null && "code" in value;
};

/**
 * Try to extract a human-readable message from ApiErrorBody
 * (message, detail, or detail.detail).
 */
const getApiErrorMessage = (error: ApiErrorBody): string | undefined => {
  if (typeof error.message === "string" && error.message.trim()) {
    return error.message;
  }

  const detail = error.detail;

  if (typeof detail === "string" && detail.trim()) {
    return detail;
  }

  if (
    detail &&
    typeof detail === "object" &&
    "detail" in detail &&
    typeof (detail as { detail: unknown }).detail === "string"
  ) {
    const inner = (detail as { detail: string }).detail;
    if (inner.trim()) return inner;
  }

  return undefined;
};

/* -------------------------------------------------------------------------- */
const SecurityAndPrivacy: React.FC = () => {
  const { t, i18n } = useTranslation("securityAndPrivacy");
  const { user: authUser, organization } = useAuthContext();
  const personal = organization?.organization?.product_category === "personal";

  useEffect(() => {
    document.title = t("title");
  }, [t]);

  useEffect(() => {
    document.documentElement.lang = i18n.language;
  }, [i18n.language]);

  const dateLocale = useMemo(() => {
    const lower = (i18n.language || "en").toLowerCase();
    if (lower === "pt-pt") return ptPT;
    switch (lower.split("-")[0]) {
      case "pt":
        return ptBR;
      case "fr":
        return fr;
      case "de":
        return de;
      default:
        return enUS;
    }
  }, [i18n.language]);

  const datePattern = useMemo(() => {
    const base = (i18n.language || "en").split("-")[0];
    if (base === "pt") return "d 'de' MMM, yyyy";
    if (base === "fr") return "d MMM yyyy";
    if (base === "de") return "d. MMM yyyy";
    return "MMM d, yyyy";
  }, [i18n.language]);

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [security, setSecurity] = useState<SecurityStatusResponse | null>(null);

  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [snack, setSnack] = useState<Snack>(null);

  const [pwData, setPwData] = useState({
    current_password: "",
    new_password: "",
    confirm: "",
  });

  const [emailData, setEmailData] = useState({
    current_email: "",
    new_email: "",
    current_password: "",
  });

  const [twoFactorIntentEnabled, setTwoFactorIntentEnabled] = useState<boolean | null>(null);
  const [twoFactorConfirm, setTwoFactorConfirm] = useState({ email: "", password: "" });
  const [isTwoFactorSubmitting, setIsTwoFactorSubmitting] = useState(false);

  const pwValidation = useMemo(() => {
    if (!pwData.new_password) return { isValid: false, message: "" as React.ReactNode };
    return validatePassword(pwData.new_password);
  }, [pwData.new_password]);

  const pwMismatch = useMemo(() => {
    if (!pwData.confirm) return false;
    return pwData.new_password !== pwData.confirm;
  }, [pwData.new_password, pwData.confirm]);

  const pwSameAsCurrent = useMemo(() => {
    if (!pwData.current_password || !pwData.new_password) return false;
    return pwData.current_password === pwData.new_password;
  }, [pwData.current_password, pwData.new_password]);

  const canSubmitPassword = useMemo(() => {
    if (!pwData.current_password || !pwData.new_password || !pwData.confirm) return false;
    if (pwMismatch) return false;
    if (pwSameAsCurrent) return false;
    if (!pwValidation.isValid) return false;
    return true;
  }, [
    pwData.current_password,
    pwData.new_password,
    pwData.confirm,
    pwMismatch,
    pwSameAsCurrent,
    pwValidation.isValid,
  ]);

  const canSubmitEmail = useMemo(() => {
    const currentEmail = (emailData.current_email || "").trim();
    const nextEmail = (emailData.new_email || "").trim();
    const password = (emailData.current_password || "").trim();

    if (!currentEmail || !nextEmail || !password) return false;
    if (currentEmail.toLowerCase() === nextEmail.toLowerCase()) return false;
    return true;
  }, [emailData.current_email, emailData.new_email, emailData.current_password]);

  const currentTwoFactorEnabled = !!security?.two_factor_enabled;

  useEffect(() => {
    let mounted = true;

    (async () => {
      try {
        const response = await api.getSecurityStatus();
        if (!mounted) return;
        setSecurity(response.data);
      } finally {
        if (mounted) setIsInitialLoading(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  const refreshSecurity = useCallback(async () => {
    try {
      const response = await api.getSecurityStatus();
      setSecurity(response.data);
    } catch {
      // silent
    }
  }, []);

  const openPasswordModal = useCallback(() => {
    setPwData({ current_password: "", new_password: "", confirm: "" });
    setModalMode("password");
  }, []);

  const openEmailModal = useCallback(() => {
    const currentEmail = (security?.email ?? authUser?.email ?? "").trim();
    setEmailData({
      current_email: currentEmail,
      new_email: "",
      current_password: "",
    });
    setModalMode("email");
  }, [security?.email, authUser?.email]);

  const openTwoFactorConfirmModal = useCallback((nextEnabled: boolean) => {
    setTwoFactorIntentEnabled(nextEnabled);
    setTwoFactorConfirm({ email: "", password: "" });
    setModalMode("twofactor");
  }, []);

  const closeModal = useCallback(() => {
    setPwData({ current_password: "", new_password: "", confirm: "" });

    setEmailData((prev) => ({
      current_email: (security?.email ?? authUser?.email ?? prev.current_email).trim(),
      new_email: "",
      current_password: "",
    }));

    setTwoFactorIntentEnabled(null);
    setTwoFactorConfirm({ email: "", password: "" });

    setModalMode(null);
  }, [security?.email, authUser?.email]);

  const handlePasswordChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setPwData((prev) => ({ ...prev, [name]: value }));
  }, []);

  const handleEmailChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setEmailData((prev) => ({ ...prev, [name]: value }));
  }, []);

  const handlePasswordSubmit = useCallback(async () => {
    const { current_password, new_password, confirm } = pwData;

    if (new_password !== confirm) {
      setSnack({ message: t("toast.passwordMismatch"), severity: "error" });
      return;
    }

    if (current_password === new_password) {
      setSnack({ message: t("toast.samePassword"), severity: "error" });
      return;
    }

    const validation = validatePassword(new_password);
    if (!validation.isValid) {
      setSnack({
        message: validation.message || t("toast.weakPassword"),
        severity: "error",
      });
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await api.passwordChange({ current_password, new_password });

      closeModal();
      setSnack({
        message:
          (response as { data?: { message?: string } })?.data?.message ||
          t("toast.passwordChangeRequested"),
        severity: "success",
      });

      await refreshSecurity();
    } catch (error: unknown) {
      if (isApiErrorBody(error)) {
        const message =
          error.code === "invalid_password"
            ? t("toast.invalidCurrentPassword")
            : getApiErrorMessage(error) ?? t("toast.changeError");

        setSnack({ message, severity: "error" });
      } else if (error instanceof Error) {
        setSnack({ message: apiErrorMessage(error, error.message), severity: "error" });
      } else {
        setSnack({ message: apiErrorMessage(error, t("toast.unexpected")), severity: "error" });
      }
    } finally {
      setIsSubmitting(false);
    }
  }, [pwData, t, closeModal, refreshSecurity]);

  const handleEmailSubmit = useCallback(async () => {
    const { current_email, new_email, current_password } = emailData;

    if (!current_email || !new_email || !current_password) {
      setSnack({ message: t("toast.missingFields"), severity: "error" });
      return;
    }

    if (current_email.trim().toLowerCase() === new_email.trim().toLowerCase()) {
      setSnack({ message: t("toast.sameEmail"), severity: "error" });
      return;
    }

    setIsSubmitting(true);

    try {
      await api.emailChange({ current_email, new_email, current_password });

      closeModal();
      setSnack({ message: t("toast.emailChangeRequested"), severity: "success" });

      await refreshSecurity();
    } catch (error: unknown) {
      if (isApiErrorBody(error)) {
        let message: string;

        switch (error.code) {
          case "email_unavailable":
            message = getApiErrorMessage(error) ?? t("toast.emailInUse");
            break;
          case "same_email":
            message = getApiErrorMessage(error) ?? t("toast.sameEmail");
            break;
          case "invalid_credentials":
            message = t("toast.invalidCurrentPassword");
            break;
          case "current_email_mismatch":
            message = t("toast.currentEmailMismatch");
            break;
          default:
            message = getApiErrorMessage(error) ?? t("toast.emailChangeError");
        }

        setSnack({ message, severity: "error" });
      } else if (error instanceof Error) {
        setSnack({ message: apiErrorMessage(error, error.message), severity: "error" });
      } else {
        setSnack({ message: apiErrorMessage(error, t("toast.unexpected")), severity: "error" });
      }
    } finally {
      setIsSubmitting(false);
    }
  }, [emailData, t, closeModal, refreshSecurity]);

  const handleTwoFactorCheckboxChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const nextEnabled = e.target.checked;
      openTwoFactorConfirmModal(nextEnabled);
    },
    [openTwoFactorConfirmModal]
  );

  const handleTwoFactorConfirmChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setTwoFactorConfirm((prev) => (name === "email" ? { ...prev, email: value } : { ...prev, password: value }));
  }, []);

  const handleTwoFactorSubmit = useCallback(async () => {
    if (twoFactorIntentEnabled === null) return;

    const expectedEmail = (security?.email ?? authUser?.email ?? "").trim().toLowerCase();
    const providedEmail = (twoFactorConfirm.email || "").trim().toLowerCase();
    const password = twoFactorConfirm.password || "";

    if (!providedEmail || !password) {
      setSnack({ message: t("toast.missingFields"), severity: "error" });
      return;
    }

    if (!expectedEmail || providedEmail !== expectedEmail) {
      setSnack({ message: t("toast.emailMismatch"), severity: "error" });
      return;
    }

    setIsTwoFactorSubmitting(true);

    try {
      await api.updateTwoFactorSettings({
        enabled: twoFactorIntentEnabled,
        current_password: password,
      });

      closeModal();

      setSnack({
        message: twoFactorIntentEnabled ? t("toast.twoFactorEnabled") : t("toast.twoFactorDisabled"),
        severity: "success",
      });

      await refreshSecurity();
    } catch (error: unknown) {
      if (isApiErrorBody(error)) {
        const message =
          error.code === "invalid_password"
            ? t("toast.invalidCurrentPassword")
            : getApiErrorMessage(error) ?? t("toast.changeError");

        setSnack({ message, severity: "error" });
      } else if (error instanceof Error) {
        setSnack({ message: apiErrorMessage(error, error.message), severity: "error" });
      } else {
        setSnack({ message: apiErrorMessage(error, t("toast.unexpected")), severity: "error" });
      }
    } finally {
      setIsTwoFactorSubmitting(false);
    }
  }, [
    twoFactorIntentEnabled,
    twoFactorConfirm.email,
    twoFactorConfirm.password,
    security?.email,
    authUser?.email,
    t,
    closeModal,
    refreshSecurity,
  ]);

  if (isInitialLoading) {
    return (
      <>
        {personal ? <PageSkeleton variant="panel" rows={3} /> : <PageSkeletonShell variant="panel" rows={3} />}
      </>
    );
  }

  const lastChangeLabel = security?.last_password_change
    ? format(new Date(security.last_password_change), datePattern, { locale: dateLocale })
    : t("field.never");

  const primaryEmail = security?.email ?? authUser?.email ?? "";

  return (
    <>
      <TopProgress active={isSubmitting || isTwoFactorSubmitting} variant="top" />

      <main className={personal ? "min-w-0" : "min-w-0 px-4 pb-10 pt-6 sm:px-7"}>
        <div className={personal ? "w-full space-y-5" : "mx-auto w-full max-w-[1440px] space-y-5"}>
          

          <PermissionMiddleware codeName={"view_security_and_privacy_page"} behavior="lock">
            <section>
              <SectionCard title={t("section.access")}>
                <div className="flex flex-col">
                  <Row
                    label={t("field.primaryEmail")}
                    value={primaryEmail}
                    action={
                      <Button
                        variant="secondary"
                        onClick={openEmailModal}
                        disabled={isSubmitting || isTwoFactorSubmitting}
                      >
                        {t("btn.changeEmail")}
                      </Button>
                    }
                    disabled={isSubmitting || isTwoFactorSubmitting}
                  />

                  <Row
                    label={t("field.password")}
                    value={
                      <>
                        {t("field.lastChange")} {lastChangeLabel}
                      </>
                    }
                    action={
                      <Button
                        variant="secondary"
                        onClick={openPasswordModal}
                        disabled={isSubmitting || isTwoFactorSubmitting}
                      >
                        {t("btn.changePassword")}
                      </Button>
                    }
                    disabled={isSubmitting || isTwoFactorSubmitting}
                  />

                  <Row
                    label={t("field.twoFactor")}
                    value={
                      security
                        ? currentTwoFactorEnabled
                          ? t("field.enabled")
                          : t("field.disabled")
                        : t("field.unavailable")
                    }
                    action={
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={currentTwoFactorEnabled}
                          onChange={handleTwoFactorCheckboxChange}
                          disabled={!security || isSubmitting || isTwoFactorSubmitting}
                        />
                      </div>
                    }
                    disabled={!security || isSubmitting || isTwoFactorSubmitting}
                  />
                </div>
              </SectionCard>
            </section>
          </PermissionMiddleware>
        </div>

        <SecurityAndPrivacyModal
          isOpen={!!modalMode}
          modalMode={modalMode}
          isSubmitting={isSubmitting}
          isTwoFactorSubmitting={isTwoFactorSubmitting}
          pwData={pwData}
          emailData={emailData}
          twoFactorConfirm={twoFactorConfirm}
          twoFactorIntentEnabled={twoFactorIntentEnabled}
          pwValidation={pwValidation}
          pwMismatch={pwMismatch}
          pwSameAsCurrent={pwSameAsCurrent}
          canSubmitPassword={canSubmitPassword}
          canSubmitEmail={canSubmitEmail}
          onClose={closeModal}
          onPasswordChange={handlePasswordChange}
          onEmailChange={handleEmailChange}
          onTwoFactorConfirmChange={handleTwoFactorConfirmChange}
          onPasswordSubmit={handlePasswordSubmit}
          onEmailSubmit={handleEmailSubmit}
          onTwoFactorSubmit={handleTwoFactorSubmit}
        />
      </main>

      <Snackbar
        notificationKey={snack}
        open={!!snack}
        onClose={() => setSnack(null)}
        autoHideDuration={5000}
        message={snack?.message}
        severity={snack?.severity}
        anchor={{ vertical: "bottom", horizontal: "center" }}
        pauseOnHover
        showCloseButton
      />
    </>
  );
};

export default SecurityAndPrivacy;