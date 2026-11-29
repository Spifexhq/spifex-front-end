// src/lib/i18n/index.ts
import i18n, { type Resource } from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";

/* -------------------------------------------------------------------------- */
/* Languages                                                                   */
/* -------------------------------------------------------------------------- */

export const LANGS = ["pt-BR", "pt-PT", "en", "fr", "de"] as const;
export type AppLang = (typeof LANGS)[number];

/* -------------------------------------------------------------------------- */
/* Namespaces                                                                   */
/* -------------------------------------------------------------------------- */

const NAMESPACES = [
  "financial",
  "personal",
  "common",
  "financeEntries",

  "signIn",
  "signUp",
  "passwordValidation",
  "forgotPassword",
  "resetPassword",
  "passwordVerification",
  "emailVerification",

  "navbar",
  "sidebar",
  "settingsSidebar",
  "userMenu",

  "subscription",
  "limits",

  "cashFlow",
  "settled",
  "profitLoss",

  "select",

  "filterBar",
  "kpiCards",
  "entriesModal",
  "transferenceModal",
  "settlementModal",
  "banksTable",
  "statements",

  "help",
  "cookies",
  "overview",

  "notificationSettings",
  "formatSettings",
  "personalLocaleSetup",
  "onboarding",
  "personalSettings",
  "organizationSettings",
  "groupSettings",
  "groupPermissionsTable",
  "currencySettings",
  "securityAndPrivacy",
  "aiConnections",

  "memberSettings",
  "bankSettings",
  "departmentSettings",
  "projectSettings",
  "accountingSettings",
  "ledgerAccounts",
  "categorySettings",
  "inventorySettings",
  "inventory",
  "entitySettings",

  "statusComingSoon",
  "statusMaintenance",
  "status404",
  "status500",

  "permissionMiddleware",
  "ownerMiddleware",
  "subscriptionMiddleware",
] as const;

/* -------------------------------------------------------------------------- */
/* Resources                                                                    */
/* -------------------------------------------------------------------------- */

type LocaleModule = Record<string, unknown>;

/**
 * Load every locale/namespace JSON eagerly. The bundles were already imported
 * eagerly before this split; this keeps the same runtime behaviour while making
 * new languages a data-only addition.
 */
const localeModules = import.meta.glob<LocaleModule>("./locales/*/*.json", {
  eager: true,
  import: "default",
});

const resources: Resource = {};
for (const [path, data] of Object.entries(localeModules)) {
  const match = /^\.\/locales\/([^/]+)\/([^/]+)\.json$/.exec(path);
  if (!match) continue;
  const [, language, namespace] = match;
  if (!resources[language]) resources[language] = {};
  (resources[language] as Record<string, LocaleModule>)[namespace] = data;
}

// Legacy sessions may still persist the old generic Portuguese code.
if (resources["pt-BR"]) resources["pt"] = resources["pt-BR"];

/* -------------------------------------------------------------------------- */
/* Init                                                                         */
/* -------------------------------------------------------------------------- */

i18n
  // .use(Backend)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    fallbackLng: { default: ["en"] },
    supportedLngs: [...LANGS, "pt"],
    nonExplicitSupportedLngs: true,

    resources,
    ns: [...NAMESPACES],
    defaultNS: "common",

    interpolation: {
      escapeValue: false,
    },

    detection: {
      order: ["querystring", "localStorage", "navigator"],
      caches: ["localStorage"],
    },

    react: {
      useSuspense: false,
    },
  });

export default i18n;
