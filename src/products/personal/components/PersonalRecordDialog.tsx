import TransactionAttachments from "./TransactionAttachments";
import PendingAttachments, { type PendingAttachment } from "@/shared/financial/components/PendingAttachments";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import FloatingDialog, { DialogSkeleton } from "@/components/Modal/FloatingDialog";
import Input from "@/shared/ui/Input";
import Button from "@/shared/ui/Button";
import Checkbox from "@/shared/ui/Checkbox";
import ToggleSwitch from "@/shared/ui/ToggleSwitch";
import { ErrorState } from "@/shared/ui/State";
import { Select } from "@/shared/ui/Select";
import SegmentedControl from "@/shared/ui/SegmentedControl";
import { personalApi } from "@/products/personal/services/api";
import { api } from "@/core/api/requests";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { formatCurrency, formatDateFromISO } from "@/lib";
import type { PersonalAccount, PersonalCategory, PersonalCollection, PersonalGoal, PersonalGoalContribution, PersonalRecord, PersonalTransaction } from "@/products/personal/types";
import type { RecurrenceEntry } from "@/models/entries/entries";
import { allPersonal, today } from "../services/personalData";
import type { CurrencyOption } from "@/lib/currency/currencies";
import { getCurrencies } from "@/lib/currency/currencies";

type DialogKind = Exclude<PersonalCollection, "accounts" | "transfers"> | "settle" | "contribute" | "contribution" | "transfer";
type Props = { kind: DialogKind; record?: PersonalRecord | PersonalGoalContribution | null; goal?: PersonalGoal | null; currency: string; multiCurrencyEnabled?: boolean; transactionKind?: "income" | "expense"; onClose(): void; onSaved(): void; onEditRelated?(id: string): Promise<void> };
const SERIES_PAGE_SIZE = 10;
const ATTACHMENT_LIMITS = { maxFiles: 10, maxBytes: 10 * 1024 * 1024 };

export default function PersonalRecordDialog({ kind, record, goal, currency, multiCurrencyEnabled = false, transactionKind, onClose, onSaved, onEditRelated }: Props) {
  const { t, i18n } = useTranslation(["personal", "entriesModal"]);
  const editLocked = kind === "transactions" && !!record && "status" in record && record.status !== "pending";
  const [form, setForm] = useState<Record<string, string>>(() => ({
    name: "", description: "", amount: kind === "settle" && record && "open_amount" in record ? record.open_amount : kind === "contribution" && record && "amount" in record ? String(record.amount) : "",
    kind: transactionKind || "expense", due_date: today(), value_date: today(), month: today().slice(0, 7) + "-01",
    category_id: "", bank_id: "", notes: kind === "contribution" && record && "note" in record ? String(record.note) : "",
    currency: (record && "currency" in record && record.currency) || currency,
    limit: "", target: "", target_date: "", recurrence_enabled: "false", installment_count: "2", interval_months: "1", weekend_action: "0",
    ...(kind === "settle" || kind === "contribute" || kind === "contribution" ? {} : Object.fromEntries(Object.entries(record || {}).map(([key, value]) => [key, value == null ? "" : String(value)]))),
  }));
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [optionsFailed, setOptionsFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [accounts, setAccounts] = useState<PersonalAccount[]>([]);
  const sourceAccount = kind === "transfer" ? accounts.find(account => account.id === form.source_bank_id) : undefined;
  const destinationAccount = kind === "transfer" ? accounts.find(account => account.id === form.destination_bank_id) : undefined;
  const transferSourceCurrency = (sourceAccount?.currency || currency).toUpperCase();
  const transferDestinationCurrency = (destinationAccount?.currency || currency).toUpperCase();
  const transferCrossCurrency = Boolean(sourceAccount && destinationAccount && transferSourceCurrency !== transferDestinationCurrency);
  const transferAccounts = accounts.map(account => ({ id: account.id, name: `${account.name} · ${account.currency}` }));
  const [categories, setCategories] = useState<PersonalCategory[]>([]);
  const [series, setSeries] = useState<{ loading: boolean; error: string; rows: RecurrenceEntry[] }>({ loading: false, error: "", rows: [] });
  const [scope, setScope] = useState<"single" | "selected">("single");
  const [selectedSeries, setSelectedSeries] = useState<string[]>([]);
  const [seriesPage, setSeriesPage] = useState(0);
  const [seriesRetry, setSeriesRetry] = useState(0);
  const [activeTab, setActiveTab] = useState<"details" | "currency" | "recurrence">("details");
  const [fxMode, setFxMode] = useState<"rate" | "base">("rate");
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [fxRate, setFxRate] = useState("");
  const [fxTarget, setFxTarget] = useState("");
  const [transferFxMode, setTransferFxMode] = useState<"auto" | "rate" | "destination">("auto");
  const [transferRate, setTransferRate] = useState("");
  const [transferDestination, setTransferDestination] = useState("");
  const fxRequestRef = useRef(0);
  // The auth snapshot can briefly lag behind a mode toggle. Confirm the mode
  // with the server so a foreign-currency entry is never blocked by stale UI
  // state, and keep existing foreign records editable.
  const [multiCurrency, setMultiCurrency] = useState(multiCurrencyEnabled);
  useEffect(() => {
    setMultiCurrency(multiCurrencyEnabled);
    if (kind !== "transactions") return;
    let active = true;
    void api.getOrgCurrency().then(({ data }) => {
      if (!active) return;
      const serverAllows = Boolean(data.multi_currency_enabled)
        && (data as { foreign_writes_allowed?: boolean }).foreign_writes_allowed !== false;
      const foreignRecord = !!record && "currency" in record && !!record.currency && record.currency.toUpperCase() !== currency.toUpperCase();
      setMultiCurrency(serverAllows || foreignRecord);
    }).catch(() => { /* Keep the provided value when the probe fails. */ });
    return () => { active = false; };
  }, [kind, multiCurrencyEnabled, record, currency]);
  useEffect(() => {
    if (kind !== "transfer") return;
    setTransferFxMode("auto");
    setTransferRate("");
    setTransferDestination("");
  }, [kind, form.source_bank_id, form.destination_bank_id]);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const createdRef = useRef<string[] | null>(null);
  const key = useRef(crypto.randomUUID());
  const lock = useRef(false);
  const baselineRef = useRef<string | null>(null);
  if (baselineRef.current === null) baselineRef.current = JSON.stringify(form);
  const currencyOptions = useMemo<CurrencyOption[]>(
    () => getCurrencies(i18n.language || "en"),
    [i18n.language]
  );
  useEffect(() => {
    let active = true;
    setLoading(true);
    setOptionsFailed(false);
    setError("");
    void Promise.all([
      kind === "transfer" ? allPersonal<PersonalAccount>("accounts") : Promise.resolve([]),
      (kind === "budgets" || (kind === "transactions" && !editLocked)) ? allPersonal<PersonalCategory>("categories") : Promise.resolve([]),
    ]).then(([bankRows, categoryRows]) => {
      if (active) {
        setAccounts(bankRows.filter(item => item.is_active));
        setCategories(categoryRows.filter(item => item.is_active));
      }
    }).catch(cause => {
      if (active) { setOptionsFailed(true); setError(apiErrorMessage(cause, t("optionsError"))); }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [kind, record, editLocked, retry, t]);

  const recurrenceCount = kind === "transactions" && record && "installment_count" in record ? record.installment_count : 0;
  useEffect(() => {
    if (kind !== "transactions" || !record || recurrenceCount <= 1) {
      setSeries({ loading: false, error: "", rows: [] });
      setScope("single");
      setSelectedSeries([]);
      setSeriesPage(0);
      return;
    }
    let active = true;
    setSeries({ loading: true, error: "", rows: [] });
    setScope("single");
    setSelectedSeries([]);
    setSeriesPage(0);
    void personalApi.recurrence(record.id).then(({ data }) => {
      if (active) setSeries({ loading: false, error: "", rows: data.results ?? [] });
    }).catch(cause => {
      if (active) setSeries({ loading: false, error: apiErrorMessage(cause, t("seriesLoadError")), rows: [] });
    });
    return () => { active = false; };
  }, [kind, record, recurrenceCount, seriesRetry, t]);

  const eligibleSeries = series.rows.filter(row => row.id !== record?.id && !row.financial_locked);
  const allSeriesSelected = eligibleSeries.length > 0 && eligibleSeries.every(row => selectedSeries.includes(row.id));
  const toggleSeries = (id: string) => setSelectedSeries(previous => previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id]);
  const toggleAllSeries = () => setSelectedSeries(allSeriesSelected ? [] : eligibleSeries.map(row => row.id));
  const seriesPages = Math.max(1, Math.ceil(series.rows.length / SERIES_PAGE_SIZE));
  const page = Math.min(seriesPage, seriesPages - 1);
  const pageRows = series.rows.slice(page * SERIES_PAGE_SIZE, (page + 1) * SERIES_PAGE_SIZE);
  const seriesStart = pageRows.length ? page * SERIES_PAGE_SIZE + 1 : 0;
  const seriesEnd = pageRows.length ? seriesStart + pageRows.length - 1 : 0;

  useEffect(() => {
    setSeriesPage(previous => Math.min(previous, Math.max(0, Math.ceil(series.rows.length / SERIES_PAGE_SIZE) - 1)));
  }, [series.rows.length]);

  const seriesStatus = (row: RecurrenceEntry) => row.is_settled ? t("settled") : row.settled_count > 0 || row.last_settled_on ? t("partial") : row.financial_locked ? t("seriesPosted") : t("seriesOpen");

  useEffect(() => { createdRef.current = null; setPendingAttachments([]); }, [kind, record?.id]);

  const addAttachmentFiles = (selected: File[]) => {
    const oversized = selected.filter(file => file.size > ATTACHMENT_LIMITS.maxBytes);
    if (oversized.length) setError(t("fileTooLarge", { size: ATTACHMENT_LIMITS.maxBytes / 1024 / 1024 }));
    const accepted = selected.filter(file => file.size > 0 && file.size <= ATTACHMENT_LIMITS.maxBytes);
    setPendingAttachments(previous => {
      const next = [...previous];
      for (const file of accepted) {
        if (next.length >= ATTACHMENT_LIMITS.maxFiles) break;
        if (!next.some(item => item.file.name === file.name && item.file.size === file.size)) next.push({ file, shareToSeries: true });
      }
      return next;
    });
  };

  const closeDialog = () => {
    if (busy) return;
    if (createdRef.current) {
      createdRef.current = null;
      onSaved();
    }
    onClose();
  };

  const update = (name: string, value: string) => setForm(previous => ({ ...previous, [name]: value }));
  const baseCurrency = currency.toUpperCase();
  const selectedCurrency = (form.currency || currency).toUpperCase();
  const recordCurrency = (
    record && "currency" in record && record.currency
      ? record.currency
      : baseCurrency
  ).toUpperCase();
  const currencyChanged = !!record && selectedCurrency !== recordCurrency;
  const amountCurrency = record && currencyChanged ? recordCurrency : selectedCurrency;
  const recordBaseAmount = record && "base_amount" in record && record.base_amount != null
    ? Number(record.base_amount)
    : recordCurrency === baseCurrency
      ? Number((record && "amount" in record ? record.amount : form.amount) || 0)
      : Number(form.amount || 0);
  const fxSourceAmount = recordBaseAmount > 0 ? recordBaseAmount : Number(form.amount || 0);
  const fxRateValue = Number(fxRate || 0);
  const fxTargetValue = Number(fxTarget || 0);
  const fxConverted = fxMode === "rate"
    ? (fxRateValue > 0 && fxSourceAmount > 0 ? fxSourceAmount * fxRateValue : null)
    : (fxTargetValue > 0 ? fxTargetValue : null);
  const fxNeedsTarget = !!record && currencyChanged && selectedCurrency !== baseCurrency;
  const transferRateValue = Number(transferRate || 0);
  const transferDestinationValue = Number(transferDestination || 0);
  const transferPreview = transferCrossCurrency
    ? transferFxMode === "rate" && transferRateValue > 0
      ? Number(form.amount || 0) * transferRateValue
      : transferFxMode === "destination" && transferDestinationValue > 0
        ? transferDestinationValue
        : null
    : null;
  const isDirty = useMemo(
    () => JSON.stringify(form) !== baselineRef.current || pendingAttachments.length > 0,
    [form, pendingAttachments]
  );
  const attemptClose = () => {
    if (busy) return;
    if (isDirty) {
      setShowCloseConfirm(true);
      return;
    }
    closeDialog();
  };
  const text = (name: string, required = true) => <Input key={name} kind="text" label={t(name)} value={form[name] || ""} required={required} maxLength={name === "notes" ? 500 : 120} disabled={busy} onChange={event => update(name, event.target.value)} />;
  const amount = (name: string, required = true) => <Input key={name} kind="amount" allowNegative={name === "initial_balance" || kind === "contribute" || kind === "contribution"} currency={kind === "transactions" ? amountCurrency : kind === "transfer" ? transferSourceCurrency : currency} label={t(name)} value={form[name] || ""} required={required} disabled={busy || (kind === "transactions" && !!record && currencyChanged)} onValueChange={(value: string) => update(name, value)} />;
  const date = (name: string, required = true) => <Input key={name} kind="date" label={t(name)} value={form[name] || ""} required={required} disabled={busy} onValueChange={(value: string) => update(name, value)} />;
  const options = (name: string, values: { id: string; name: string }[], optional = false) => {
    const items = optional ? [{ id: "", name: t(name === "category_id" ? "allCategories" : "choose") }, ...values] : values;
    return <Select key={name} label={t(name)} items={items} selected={items.filter(value => value.id === form[name])} onChange={items => update(name, items[0]?.id || "")} getItemKey={item => item.id} getItemLabel={item => item.name} buttonLabel={t("choose")} singleSelect hideCheckboxes disabled={busy} />;
  };
  const choices = (name: string, values: string[]) => options(name, values.map(value => ({ id: value, name: t(value) })));
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || lock.current || loading || optionsFailed) return;
    if (kind === "transactions" && !editLocked && !form.category_id) { setError(t("chooseCategory")); return; }
    if (kind === "transfer" && transferCrossCurrency) {
      const rate = Number(transferRate);
      const destinationAmount = Number(transferDestination);
      if (transferFxMode === "rate" && !(rate > 0)) { setError(t("transferFxRequired")); return; }
      if (transferFxMode === "destination" && !(destinationAmount > 0)) { setError(t("transferFxRequired")); return; }
    }
    let transactionAmount = form.amount;
    const fxPayload: Record<string, string> = {};
    if (kind === "transactions" && record && !editLocked && currencyChanged) {
      if (selectedCurrency === baseCurrency) {
        transactionAmount = (fxSourceAmount > 0 ? fxSourceAmount : Number(form.amount || 0)).toFixed(2);
      } else {
        const converted = fxMode === "rate"
          ? (fxRateValue > 0 ? fxSourceAmount * fxRateValue : null)
          : (fxTargetValue > 0 ? fxTargetValue : null);
        if (converted == null || converted <= 0) {
          setError(t("fxRequired"));
          return;
        }
        transactionAmount = converted.toFixed(2);
        fxPayload.base_amount = fxSourceAmount.toFixed(2);
      }
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (kind === "settle") await personalApi.settle(record!.id, { bank_id: form.bank_id, amount: form.amount || undefined, value_date: form.value_date, idempotency_key: key.current });
      else if (kind === "contribute") await personalApi.contribute(record!.id, { amount: form.amount, note: form.notes, idempotency_key: key.current });
      else if (kind === "contribution") {
        if (!goal || !record) throw new Error(t("error"));
        await personalApi.editContribution(goal.id, record.id, { amount: form.amount, note: form.notes });
      }
      else if (kind === "transfer") await personalApi.transfer({
        source_bank_id: form.source_bank_id,
        destination_bank_id: form.destination_bank_id,
        amount: form.amount,
        value_date: form.value_date,
        notes: form.notes,
        idempotency_key: key.current,
        ...(transferCrossCurrency && transferFxMode === "rate" ? { exchange_rate: transferRate } : {}),
        ...(transferCrossCurrency && transferFxMode === "destination" ? { destination_amount: transferDestination } : {}),
      });
      else {
        let payload: Record<string, unknown> = {};
        if (kind === "transactions") payload = {
          description: form.description, notes: form.notes,
          ...(!editLocked ? { amount: transactionAmount, kind: form.kind, due_date: form.due_date, category_id: form.category_id || null } : {}),
          ...(multiCurrency || record ? { currency: selectedCurrency } : {}),
          ...fxPayload,
          ...(!record ? {
            installment_count: form.recurrence_enabled === "true" ? Number(form.installment_count) : 1,
            interval_months: Number(form.interval_months),
            weekend_action: Number(form.weekend_action),
            idempotency_key: key.current,
          } : {}),
        };
        if (kind === "categories") payload = { name: form.name, kind: form.kind || null, is_active: form.is_active === "true" };
        if (kind === "budgets") payload = { name: form.name, month: form.month.slice(0, 7) + "-01", category_id: form.category_id || null, limit: form.limit };
        if (kind === "goals") payload = { name: form.name, target: form.target, target_date: form.target_date || null };
        if (kind === "transactions" && record && scope === "selected" && series.rows.length > 1) {
          if (!selectedSeries.length) {
            setError(t("chooseAtLeastOne"));
            return;
          }
          const versions = Object.fromEntries(series.rows.map(row => [row.id, row.version]));
          const data: Record<string, unknown> = { description: form.description, notes: form.notes };
          if (!editLocked) {
            data.amount = transactionAmount;
            data.due_date = form.due_date;
            if (form.category_id) data.cashflow_category = form.category_id;
            if (multiCurrency) data.currency = selectedCurrency;
            if (fxPayload.base_amount) data.base_amount = fxPayload.base_amount;
          }
          await personalApi.editRecurrence(record.id, {
            ids: [record.id, ...selectedSeries],
            versions,
            data,
            select_all: false,
            exclude_ids: [],
          });
          onSaved();
          onClose();
          return;
        }
        if (record) await personalApi.edit(kind, record.id, payload);
        else if (kind === "transactions") {
          if (!createdRef.current) {
            const { data: created } = await personalApi.create(kind, payload);
            const rows = "transactions" in created ? created.transactions : [created as PersonalTransaction];
            createdRef.current = rows.map(row => row.id);
          }
          const ids = createdRef.current;
          if (ids && ids.length && pendingAttachments.length) {
            const [anchor, ...siblings] = ids;
            const uploaded: { id: string; shareToSeries: boolean }[] = [];
            for (const item of pendingAttachments) {
              const { data } = await personalApi.uploadAttachment(anchor, item.file);
              uploaded.push({ id: data.id, shareToSeries: item.shareToSeries });
            }
            const shared = uploaded.filter(item => item.shareToSeries).map(item => item.id);
            if (shared.length && siblings.length) {
              await personalApi.shareAttachments(anchor, shared, siblings);
            }
          }
        } else await personalApi.create(kind, payload);
      }
      createdRef.current = null;
      onSaved();
      onClose();
    } catch (cause) { setError(apiErrorMessage(cause, createdRef.current ? t("uploadFailed") : t("error"))); }
    finally { lock.current = false; setBusy(false); }
  };

  return <FloatingDialog isOpen title={kind === "contribution" ? t("editContribution") : kind === "transactions" && !record && transactionKind ? t(transactionKind === "income" ? "createCreditEntry" : "createDebitEntry") : t(["settle", "contribute", "transfer"].includes(kind) ? kind : record ? "edit" : "create")} description={t(record && kind === "transactions" ? "editDialogHint" : kind === "contribution" ? "contributionEditHint" : `${kind}DialogHint`)} closeLabel={t("close")} onClose={attemptClose} onSubmit={save} busy={busy} loading={loading} width={600} height={650} tabs={kind === "transactions" ? <SegmentedControl<"details" | "currency" | "recurrence"> id="personal-record-tabs" value={activeTab} onChange={setActiveTab} label={t("tabs")} items={[{ value: "details", label: t("tabDetails"), panelId: "personal-record-panel" }, { value: "recurrence", label: t("tabRecurrence"), panelId: "personal-record-panel" }, { value: "currency", label: t("tabCurrency"), panelId: "personal-record-panel" }]} /> : undefined} overlay={showCloseConfirm ? <div className="absolute inset-0 z-20 flex items-end justify-center bg-black/20 p-0 backdrop-blur-[2px] md:items-center md:p-4" role="alertdialog" aria-modal="true" aria-labelledby="personal-close-confirm-title" aria-describedby="personal-close-confirm-desc">
    <div className="w-full rounded-t-2xl border border-gray-200 bg-white shadow-2xl md:max-w-md md:rounded-lg">
      <div className="border-b border-gray-100 px-5 py-4">
        <h2 id="personal-close-confirm-title" className="text-[15px] font-semibold text-gray-900">{t("entriesModal:confirmDiscard.title")}</h2>
        <p id="personal-close-confirm-desc" className="mt-1 text-xs text-gray-600">{t("entriesModal:confirmDiscard.message")}</p>
      </div>
      <div className="flex flex-col-reverse items-stretch justify-end gap-2 px-5 py-4 md:flex-row md:items-center" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        <Button variant="secondary" className="w-full md:w-auto !border-gray-200 !text-gray-700 hover:!bg-gray-50" onClick={() => setShowCloseConfirm(false)}>{t("entriesModal:actions.back")}</Button>
        <Button variant="danger" className="w-full md:w-auto !bg-red-500 hover:!bg-red-600" onClick={closeDialog}>{t("entriesModal:actions.discard")}</Button>
      </div>
    </div>
  </div> : undefined} footer={<div className="flex justify-end gap-2"><Button type="button" variant="secondary" disabled={busy} onClick={attemptClose}>{t("cancel")}</Button><Button type="submit" disabled={busy || loading || optionsFailed} isLoading={busy}>{t("save")}</Button></div>}>
    {error && <ErrorState message={error} size="sm" className="mb-5 leading-6" action={optionsFailed ? <Button type="button" variant="secondary" size="xs" onClick={() => setRetry(value => value + 1)}>{t("retry")}</Button> : undefined} />}
    {loading ? <DialogSkeleton label={t("loading")} /> : <div id="personal-record-panel" role="tabpanel" aria-labelledby={`personal-record-tabs-${activeTab}`} className="grid gap-5 sm:grid-cols-2">
      {activeTab === "details" && <>
        {kind === "transactions" && <>
          <div className="sm:col-span-2">{text("description")}</div>
          {!editLocked && <>{(record || !transactionKind) && choices("kind", ["income", "expense"])}{amount("amount")}{date("due_date")}{options("category_id", categories.filter(item => !item.kind || item.kind === form.kind))}</>}
          <div className="sm:col-span-2">{text("notes", false)}{record ? <TransactionAttachments entryId={record.id} editable/> : kind === "transactions" ? <PendingAttachments
            files={pendingAttachments}
            maxFiles={ATTACHMENT_LIMITS.maxFiles}
            maxBytes={ATTACHMENT_LIMITS.maxBytes}
            namespace="personal"
            seriesCount={form.recurrence_enabled === "true" && Number(form.installment_count) > 1 ? Number(form.installment_count) : 1}
            onAdd={addAttachmentFiles}
            onRemove={index => setPendingAttachments(previous => previous.filter((_, position) => position !== index))}
            onToggleShare={(index, checked) => setPendingAttachments(previous => previous.map((item, position) => position === index ? { ...item, shareToSeries: checked } : item))}
          /> : null}</div>
          {editLocked && <p className="text-xs leading-6 text-slate-500 sm:col-span-2">{t("lockedTransaction")}</p>}
        </>}
        {kind === "categories" && <>{text("name")}{choices("kind", ["income", "expense"])}</>}
        {kind === "categories" && <ToggleSwitch checked={form.is_active === "true"} onChange={value => update("is_active", String(value))} label={t("active")} />}
        {kind === "budgets" && <>{text("name")}{date("month")}{options("category_id", categories.filter(item => item.kind !== "income"), true)}{amount("limit")}</>}
        {kind === "goals" && <>{text("name")}{amount("target")}{date("target_date", false)}</>}
        {kind === "settle" && <><div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs leading-6 text-gray-600 sm:col-span-2">{t("partialPaymentHint")}<p className="mt-1 font-medium text-gray-800">{t("open_amount")}: {formatCurrency(record && "open_amount" in record ? record.open_amount : "0", currency)}</p></div>{options("bank_id", accounts)}{amount("amount")}{date("value_date")}</>}
        {kind === "transfer" && <>
          {options("source_bank_id", transferAccounts)}
          {options("destination_bank_id", transferAccounts.filter(item => item.id !== form.source_bank_id))}
          {amount("amount")}
          {date("value_date")}
          {text("notes", false)}
          {transferCrossCurrency && <section className="space-y-4 rounded-lg border border-slate-200 p-4 sm:col-span-2">
            <h3 className="text-xs font-semibold text-slate-700">{t("transferFxTitle", { from: transferSourceCurrency, to: transferDestinationCurrency })}</h3>
            <SegmentedControl<"auto" | "rate" | "destination">
              value={transferFxMode}
              onChange={setTransferFxMode}
              label={t("transferFxTitle", { from: transferSourceCurrency, to: transferDestinationCurrency })}
              items={[
                { value: "auto", label: t("transferFxSystem") },
                { value: "rate", label: t("transferFxRate") },
                { value: "destination", label: t("transferFxDestination") },
              ]}
            />
            {transferFxMode === "rate" && <Input kind="text" inputMode="decimal" label={t("fxRateLabel", { from: transferSourceCurrency, to: transferDestinationCurrency })} value={transferRate} onChange={event => setTransferRate(event.target.value)} disabled={busy}/>}
            {transferFxMode === "destination" && <Input kind="amount" currency={transferDestinationCurrency} label={t("fxBaseAmountLabel", { currency: transferDestinationCurrency })} value={transferDestination} onValueChange={(value: string) => setTransferDestination(value)} disabled={busy}/>}
            {transferFxMode === "auto" && <p className="text-xs leading-5 text-slate-500">{t("transferFxAutoHelp")}</p>}
            {transferFxMode === "destination" && transferDestinationValue > 0 && Number(form.amount || 0) > 0 && <p className="text-xs text-slate-600">{t("fxImplicitRate", { from: transferSourceCurrency, to: transferDestinationCurrency, rate: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 8 }).format(transferDestinationValue / Number(form.amount || 1)) })}</p>}
            {transferPreview != null && Number(form.amount || 0) > 0 && <p className="text-xs font-medium text-slate-700">{t("fxPreview", { amount: formatCurrency(form.amount, transferSourceCurrency), from: transferSourceCurrency, base: formatCurrency(String(transferPreview), transferDestinationCurrency), to: transferDestinationCurrency })}</p>}
          </section>}
        </>}
        {(kind === "contribute" || kind === "contribution") && <>{amount("amount")}{text("notes", false)}{kind === "contribute" && <p className="text-xs leading-6 text-slate-500 sm:col-span-2">{t("contributionHint")}</p>}</>}
      </>}
      {activeTab === "currency" && kind === "transactions" && <div className="space-y-5 sm:col-span-2">
        {!multiCurrency && <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">{t("currencySingleHint")}</p>}
        <Select<CurrencyOption>
          label={t("currency")}
          items={currencyOptions}
          selected={currencyOptions.filter(option => option.value === selectedCurrency)}
          onChange={items => {
            const next = items[0]?.value;
            if (!next) return;
            update("currency", next);
            setFxRate("");
            setFxTarget("");
            setFxMode("rate");
            const target = next.toUpperCase();
            if (record && target !== baseCurrency && fxSourceAmount > 0) {
              const requestId = ++fxRequestRef.current;
              void api.convertCurrency(baseCurrency, target, fxSourceAmount.toFixed(2))
                .then(({ data }) => {
                  if (requestId !== fxRequestRef.current) return;
                  setFxRate(String(data.rate));
                })
                .catch(() => { /* Leave blank; the user can enter it manually. */ });
            }
          }}
          getItemKey={option => option.value}
          getItemLabel={option => option.label}
          singleSelect
          hideCheckboxes
          buttonLabel={t("currency")}
          disabled={busy || !multiCurrency || editLocked}
        />
        {editLocked && <p className="text-xs leading-6 text-slate-500">{t("lockedTransaction")}</p>}
        {!editLocked && multiCurrency && fxNeedsTarget && <section className="space-y-4 rounded-lg border border-slate-200 p-4">
          <h3 className="text-xs font-semibold text-slate-700">{t("fxTitle", { currency: selectedCurrency })}</h3>
          <p className="text-xs text-slate-600">{t("fxSource", { amount: formatCurrency(fxSourceAmount, baseCurrency), currency: baseCurrency })}</p>
          <SegmentedControl<"rate" | "base">
            id="personal-fx-mode"
            value={fxMode}
            onChange={setFxMode}
            label={t("fxMode")}
            items={[
              { value: "rate", label: t("fxByRate"), panelId: "personal-record-panel" },
              { value: "base", label: t("fxByAmount", { currency: selectedCurrency }), panelId: "personal-record-panel" },
            ]}
          />
          {fxMode === "rate"
            ? <Input kind="text" type="number" step="0.0000000001" min="0" label={t("fxRateLabel", { from: baseCurrency, to: selectedCurrency })} value={fxRate} onChange={event => setFxRate(event.target.value)} disabled={busy} />
            : <Input kind="amount" currency={selectedCurrency} label={t("fxBaseAmountLabel", { currency: selectedCurrency })} value={fxTarget} onValueChange={(value: string) => setFxTarget(value)} disabled={busy} />}
          {fxMode === "base" && fxTargetValue > 0 && fxSourceAmount > 0 && <p className="text-xs text-slate-600">{t("fxImplicitRate", { from: baseCurrency, to: selectedCurrency, rate: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 8 }).format(fxTargetValue / fxSourceAmount) })}</p>}
          {fxConverted != null && fxSourceAmount > 0 && <p className="text-xs font-medium text-slate-700">{t("fxPreview", { amount: formatCurrency(fxSourceAmount, baseCurrency), from: baseCurrency, base: formatCurrency(fxConverted, selectedCurrency), to: selectedCurrency })}</p>}
        </section>}
      </div>}
      {activeTab === "recurrence" && kind === "transactions" && <div className="space-y-5 sm:col-span-2">
        {!record ? <>
          <ToggleSwitch checked={form.recurrence_enabled === "true"} onChange={enabled => { update("recurrence_enabled", String(enabled)); if (enabled && Number(form.installment_count) < 2) update("installment_count", "2"); }} label={t("repeatTransaction")} description={t("recurrenceHelp")} disabled={busy}/>
          {form.recurrence_enabled === "true" && <div className="grid gap-4 sm:grid-cols-2">
            <Input kind="text" type="number" min={2} max={1500} step={1} label={t("installment_count")} value={form.installment_count} onChange={event => update("installment_count", event.target.value)} />
            <Select<{id:string;name:string}> label={t("interval_months")} items={[0,1,2,3,6,12].map(value => ({id:String(value),name:t(`recurrenceIntervals.${value}`)}))} selected={[{id:form.interval_months,name:t(`recurrenceIntervals.${form.interval_months}`)}]} onChange={items => update("interval_months", items[0]?.id || "1")} getItemKey={item => item.id} getItemLabel={item => item.name} buttonLabel={t("choose")} singleSelect hideFilter disabled={busy}/>
            <Select<{id:string;name:string}> label={t("weekend_action")} items={[0,1,-1].map(value => ({id:String(value),name:t(`weekendActions.${value}`)}))} selected={[{id:form.weekend_action,name:t(`weekendActions.${form.weekend_action}`)}]} onChange={items => update("weekend_action", items[0]?.id || "0")} getItemKey={item => item.id} getItemLabel={item => item.name} buttonLabel={t("choose")} singleSelect hideFilter disabled={busy}/>
          </div>}
        </> : series.loading ? <p className="text-xs text-slate-500">{t("loadingSeries")}</p> : series.error ? <div role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><p>{series.error}</p><Button type="button" size="xs" variant="secondary" className="mt-2" onClick={() => setSeriesRetry(value => value + 1)}>{t("retry")}</Button></div> : series.rows.length > 1 ? <>
          <details className="mb-3 border-b border-slate-100 pb-2">
            <summary className="cursor-pointer py-1 text-[11px] font-medium text-slate-500">{t("entriesModal:series.applyTo")}</summary>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
              <label className="flex min-h-10 items-center gap-1.5 sm:min-h-7"><input type="radio" className="size-3 accent-[var(--accentPrimary)]" name="personal-recurrence-scope" checked={scope === "single"} onChange={() => { setScope("single"); setSelectedSeries([]); }} disabled={busy}/>{t("entriesModal:series.onlyThis")}</label>
              <label className="flex min-h-10 items-center gap-1.5 sm:min-h-7"><input type="radio" className="size-3 accent-[var(--accentPrimary)]" name="personal-recurrence-scope" checked={scope === "selected"} onChange={() => setScope("selected")} disabled={busy}/>{t("entriesModal:series.selected", { count: selectedSeries.length + 1 })}</label>
            </div>
            {scope === "selected" && <details className="mt-1 text-[11px] leading-5 text-slate-500"><summary className="cursor-pointer">{t("entriesModal:series.scopeDetails")}</summary><p>{t("entriesModal:series.explain")}</p></details>}
          </details>
          <section className="overflow-hidden rounded-lg border border-slate-200">
            <div className="flex min-h-11 items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2">
              <h3 className="text-xs font-semibold text-slate-700">{t("recurringSeries")} <span className="font-normal text-slate-400">({series.rows.length})</span></h3>
              {scope === "selected" && <div className="flex items-center gap-2 text-xs text-slate-500"><Checkbox checked={allSeriesSelected} indeterminate={selectedSeries.length > 0 && !allSeriesSelected} onChange={toggleAllSeries} disabled={busy || !eligibleSeries.length} aria-label={t("selectAll")} />{t("selectAll")}</div>}
            </div>
            <div className="max-h-60 overflow-y-auto overscroll-contain">
              <div className="divide-y divide-slate-100">
                {pageRows.map(row => <div key={row.id} className={`flex items-center gap-3 px-3 py-2 ${row.id === record.id ? "bg-slate-50/70" : "bg-white"}`}>
                  {scope === "selected" && <Checkbox checked={row.id === record.id || selectedSeries.includes(row.id)} disabled={busy || row.id === record.id || row.financial_locked} onChange={() => toggleSeries(row.id)} aria-label={`${row.installment_index}/${row.installment_count}`} />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-slate-700">{row.installment_index}/{row.installment_count} · {formatDateFromISO(row.due_date)}{row.id === record.id && <span className="ml-2 text-[10px] text-slate-400">{t("currentTransaction")}</span>}</p>
                    <p className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500"><span className={`size-1.5 rounded-full ${row.financial_locked ? "bg-amber-500" : "bg-emerald-500"}`} />{seriesStatus(row)}</p>
                  </div>
                  <span className="text-xs font-medium tabular-nums text-slate-700">{formatCurrency(row.amount, currency)}</span>
                  {row.id !== record.id && <Button type="button" size="sm" variant="secondary" className="min-h-10 sm:min-h-8" disabled={busy} onClick={async () => { if (!onEditRelated) return; setError(""); try { await onEditRelated(row.id); } catch (cause) { setError(apiErrorMessage(cause, t("error"))); } }}>{t("edit")}</Button>}
                </div>)}
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-3 py-2 text-[11px] text-slate-500">
              <span>{t("seriesPageRange", { start: seriesStart, end: seriesEnd, total: series.rows.length })}</span>
              <div className="flex items-center gap-1">
                <Button type="button" variant="secondary" size="sm" disabled={busy || page <= 0} aria-label={t("seriesPrevious")} onClick={() => setSeriesPage(value => Math.max(0, value - 1))}><ChevronLeft size={15} aria-hidden="true" /></Button>
                <Button type="button" variant="secondary" size="sm" disabled={busy || page >= seriesPages - 1} aria-label={t("seriesNext")} onClick={() => setSeriesPage(value => Math.min(seriesPages - 1, value + 1))}><ChevronRight size={15} aria-hidden="true" /></Button>
              </div>
            </div>
            <p className="border-t border-slate-100 px-3 py-2 text-[11px] leading-5 text-slate-500">{t("entriesModal:series.protection")}</p>
          </section>
        </> : <p className="text-xs leading-6 text-slate-500">{t("notRecurring")}</p>}
      </div>}
    </div>}
  </FloatingDialog>;
}
