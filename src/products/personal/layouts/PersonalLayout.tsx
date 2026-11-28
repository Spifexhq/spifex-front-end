import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Menu, LayoutDashboard, ArrowDownLeft, ArrowUpRight, ArrowLeftRight, CircleGauge, Target, ChartNoAxesCombined, CircleCheck, FileUp, Settings2, Wallet } from "lucide-react";
import { useAuthContext } from "@/hooks/useAuth";
import { productPathname } from "@/app/routing/productPaths";
import SidebarFrame from "@/shared/layout/Sidebar/SidebarFrame";
import SidebarUserConfiguration from "@/shared/layout/Sidebar/SidebarUserConfiguration";
import NotificationsMenu from "@/shared/layout/NotificationsMenu";
import ThemeToggle from "@/shared/layout/ThemeToggle";
import WorkspaceSwitcher from "@/features/workspaces/components/WorkspaceSwitcher";
import WorkspaceLifecycleBanner from "@/features/workspaces/components/WorkspaceLifecycleBanner";
import PageSkeleton from "@/shared/ui/Loaders/PageSkeleton";
import SidebarTooltip from "@/shared/ui/SidebarTooltip";
import PersonalSettingsSidebar from "../components/PersonalSettingsSidebar";
import PersonalRecordDialog from "../components/PersonalRecordDialog";
import { notifyPersonalFinanceChanged } from "../events";
import { PersonalAccessProvider, usePersonalAccess } from "../access/PersonalAccessProvider";
import { PERSONAL_PERMISSION } from "../access/permissions";

const groups = [
  { id: "overview", items: [{ key: "overview", label: "overview", to: "/p/overview", Icon: LayoutDashboard }] },
  { id: "money", items: [
    { key: "cashFlow", label: "cashFlow", to: "/p/transactions", Icon: Wallet },
    { key: "settled", label: "settledTransactions", to: "/p/transactions/settled", Icon: CircleCheck },
    { key: "imports", label: "imports", to: "/p/imports", Icon: FileUp },
  ] },
  { id: "planning", items: [
    { key: "budgets", label: "budgets", to: "/p/budgets", Icon: CircleGauge },
    { key: "goals", label: "goals", to: "/p/goals", Icon: Target },
    { key: "reports", label: "reports", to: "/p/reports", Icon: ChartNoAxesCombined },
  ] },
];

function PersonalLayoutContent() {
  const { t } = useTranslation(["personal", "personalSettings", "sidebar"]);
  const { organization } = useAuthContext();
  const access = usePersonalAccess();
  const location = useLocation();
  const pathname = productPathname(location.pathname);
  const section = pathname.split("/")[2] || "overview";
  const transactionView = section === "transactions"
    ? (pathname.split("/")[3] === "settled" ? "settledTransactions" : "cashFlow")
    : null;
  const sectionLabelKey = transactionView ?? section;
  const inSettings = section === "settings";
  const isTransactionsPage = section === "transactions";
  const workspace = organization?.organization;
  const currency = workspace?.currency || "EUR";
  const readOnly = !!workspace?.lifecycle && workspace.lifecycle !== "active";
  const canCreateEntries = !readOnly && access.can(PERSONAL_PERMISSION.addTransaction);
  const canCreateTransfers = !readOnly && access.can(PERSONAL_PERMISSION.addTransfer);
  const [actionDialog, setActionDialog] = useState<{ kind: "transactions"; transactionKind: "income" | "expense" } | { kind: "transfer" } | null>(null);
  const [mobile, setMobile] = useState(false);
  const [desktop, setDesktop] = useState(() => matchMedia("(min-width: 768px)").matches);
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem("spifex.personal.collapsed") === "true"; } catch { return false; } });
  const main = useRef<HTMLDivElement>(null);
  const closeMobile = useCallback(() => setMobile(false), []);
  const toggle = useCallback(() => {
    if (!desktop) { setMobile(value => !value); return; }
    setCollapsed(value => { const next = !value; try { localStorage.setItem("spifex.personal.collapsed", String(next)); } catch { /* Optional persistence. */ } return next; });
  }, [desktop]);
  useEffect(() => { closeMobile(); document.title = `${t(inSettings ? (pathname.split("/")[3] === "personal" ? "personalSettings:title" : "settings") : sectionLabelKey)} · Spifex Personal`; }, [pathname, location.search, section, sectionLabelKey, inSettings, t, closeMobile]);
  useEffect(() => {
    const media = matchMedia("(min-width: 768px)");
    const update = () => { setDesktop(media.matches); if (media.matches) closeMobile(); };
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [closeMobile]);
  useEffect(() => { main.current?.toggleAttribute("inert", !desktop && mobile); }, [desktop, mobile]);
  if (organization?.organization?.product_category !== "personal") return <Navigate to="/b/overview" replace/>;
  const railCollapsed = desktop && collapsed;
  return <div className="h-dvh overflow-hidden bg-white text-gray-900">
    <div className="fixed inset-y-0 left-0 z-40">
      {inSettings ? <PersonalSettingsSidebar open={desktop ? !collapsed : mobile} mobile={!desktop} collapsed={collapsed} onToggle={toggle} onMobileClose={closeMobile}/> : <SidebarFrame open={desktop ? !collapsed : mobile} mobile={!desktop} onToggle={toggle} product="Personal" label={t("navigation")} toggleLabel={t(!desktop && mobile ? "close" : "toggleNavigation")} workspace={<WorkspaceSwitcher compact={railCollapsed}/>} footer={<><div className="shrink-0 border-t border-gray-200 p-3"><SidebarTooltip label={t("settings")} collapsed={railCollapsed}><NavLink to="/p/settings/personal" aria-label={t("settings")} onClick={closeMobile} className={({isActive})=>`sidebar-row rounded-md text-xs ${isActive?"bg-white font-semibold text-gray-900 shadow-sm ring-1 ring-gray-200":"text-gray-600 hover:bg-gray-200/50 hover:text-gray-900"}`}><Settings2 size={16} className="sidebar-icon" aria-hidden="true" /><span className="sidebar-label">{t("settings")}</span></NavLink></SidebarTooltip></div><SidebarUserConfiguration collapsed={railCollapsed} onNavigate={closeMobile} destinations={{ personal: "/p/settings/personal", notifications: "/p/settings/notifications", help: "/p/help" }}/></>}>
        {groups.slice(0, 2).map(group => <section key={group.id} className="mb-5" aria-label={t(`navigationSections.${group.id}`)}><div className="sidebar-section-title text-[11px] font-medium text-gray-500"><span className="sidebar-label">{t(`navigationSections.${group.id}`)}</span></div><ul className="space-y-1">{group.items.map(({key,label,to,Icon})=><li key={key}><SidebarTooltip label={t(label)} collapsed={railCollapsed}><NavLink to={to} end={to !== "/p/imports"} aria-label={t(label)} onClick={closeMobile} className={({ isActive }) => `sidebar-row rounded-md text-[13px] transition-colors ${isActive ? "bg-white font-semibold text-gray-900 shadow-sm ring-1 ring-gray-200" : "text-gray-600 hover:bg-gray-200/50 hover:text-gray-900"}`}><Icon size={16} className="sidebar-icon" aria-hidden="true"/><span className="sidebar-label">{t(label)}</span></NavLink></SidebarTooltip></li>)}</ul></section>)}
        {(canCreateEntries || canCreateTransfers) && <section className="mb-5" aria-label={t("sidebar:sidebar.sections.actions")}>
          <div className="sidebar-section-title text-[11px] font-medium text-gray-500"><span className="sidebar-label">{t("sidebar:sidebar.sections.actions")}</span></div>
          <ul className="space-y-1">
            {canCreateEntries && <>
              <li><SidebarTooltip label={t("sidebar:sidebar.items.credit")} collapsed={railCollapsed}><button type="button" aria-label={t("sidebar:sidebar.items.credit")} onClick={() => { setActionDialog({ kind: "transactions", transactionKind: "income" }); closeMobile(); }} className="sidebar-row rounded-md text-left text-[13px] text-gray-600 transition-colors hover:bg-gray-200/50 hover:text-gray-900"><ArrowDownLeft size={16} className="sidebar-icon" aria-hidden="true" /><span className="sidebar-label">{t("sidebar:sidebar.items.credit")}</span></button></SidebarTooltip></li>
              <li><SidebarTooltip label={t("sidebar:sidebar.items.debit")} collapsed={railCollapsed}><button type="button" aria-label={t("sidebar:sidebar.items.debit")} onClick={() => { setActionDialog({ kind: "transactions", transactionKind: "expense" }); closeMobile(); }} className="sidebar-row rounded-md text-left text-[13px] text-gray-600 transition-colors hover:bg-gray-200/50 hover:text-gray-900"><ArrowUpRight size={16} className="sidebar-icon" aria-hidden="true" /><span className="sidebar-label">{t("sidebar:sidebar.items.debit")}</span></button></SidebarTooltip></li>
            </>}
            {canCreateTransfers && <li><SidebarTooltip label={t("sidebar:sidebar.items.transfer")} collapsed={railCollapsed}><button type="button" aria-label={t("sidebar:sidebar.items.transfer")} onClick={() => { setActionDialog({ kind: "transfer" }); closeMobile(); }} className="sidebar-row rounded-md text-left text-[13px] text-gray-600 transition-colors hover:bg-gray-200/50 hover:text-gray-900"><ArrowLeftRight size={16} className="sidebar-icon" aria-hidden="true" /><span className="sidebar-label">{t("sidebar:sidebar.items.transfer")}</span></button></SidebarTooltip></li>}
          </ul>
        </section>}
        {groups.slice(2).map(group => <section key={group.id} className="mb-5" aria-label={t(`navigationSections.${group.id}`)}><div className="sidebar-section-title text-[11px] font-medium text-gray-500"><span className="sidebar-label">{t(`navigationSections.${group.id}`)}</span></div><ul className="space-y-1">{group.items.map(({key,label,to,Icon})=><li key={key}><SidebarTooltip label={t(label)} collapsed={railCollapsed}><NavLink to={to} end={to !== "/p/imports"} aria-label={t(label)} onClick={closeMobile} className={({ isActive }) => `sidebar-row rounded-md text-[13px] transition-colors ${isActive ? "bg-white font-semibold text-gray-900 shadow-sm ring-1 ring-gray-200" : "text-gray-600 hover:bg-gray-200/50 hover:text-gray-900"}`}><Icon size={16} className="sidebar-icon" aria-hidden="true"/><span className="sidebar-label">{t(label)}</span></NavLink></SidebarTooltip></li>)}</ul></section>)}
      </SidebarFrame>}
    </div>
    <div ref={main} className={`flex h-full min-w-0 flex-col transition-[margin-left] duration-[220ms] ease-out motion-reduce:transition-none ${collapsed ? "md:ml-[72px]" : "md:ml-[248px]"}`}>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-4 sm:px-6"><button type="button" aria-label={t("navigation")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 md:hidden" onClick={toggle}><Menu size={18} aria-hidden="true" /></button><p className="min-w-0 flex-1 truncate text-xs text-gray-500">Personal <span className="mx-2 text-gray-300">/</span>{inSettings && <><span className="text-gray-500">{t("settings")}</span><span className="mx-2 text-gray-300">/</span></>}<span className="font-medium text-gray-800">{inSettings ? (pathname.split("/")[3] === "personal" ? t("personalSettings:title") : t(`settingsPages.${pathname.split("/")[3] || "workspaces"}.title`)) : t(sectionLabelKey)}</span></p><div className="flex shrink-0 items-center gap-2"><ThemeToggle /><NotificationsMenu manageTo="/p/settings/notifications" /></div></header>
      <WorkspaceLifecycleBanner/>
      <main className={`min-h-0 flex-1 px-4 py-6 sm:px-7 ${isTransactionsPage ? "flex flex-col overflow-hidden" : "overflow-y-auto"}`}><div className={`mx-auto max-w-[1440px] ${isTransactionsPage ? "flex min-h-0 w-full flex-1 flex-col" : ""}`}><Suspense fallback={<PageSkeleton rows={7}/>}><Outlet/></Suspense></div></main>
    </div>
    {actionDialog && <PersonalRecordDialog
      key={actionDialog.kind === "transactions" ? `transactions:${actionDialog.transactionKind}` : "transfer"}
      kind={actionDialog.kind}
      transactionKind={actionDialog.kind === "transactions" ? actionDialog.transactionKind : undefined}
      currency={currency}
      multiCurrencyEnabled={Boolean(workspace?.multi_currency_enabled)}
      onClose={() => setActionDialog(null)}
      onSaved={() => { setActionDialog(null); notifyPersonalFinanceChanged(); }}
    />}
  </div>;
}

export default function PersonalLayout() {
  return <PersonalAccessProvider><PersonalLayoutContent/></PersonalAccessProvider>;
}
