import SegmentedControl from "@/shared/ui/SegmentedControl";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import FloatingDialog, { DialogSkeleton } from "@/components/Modal/FloatingDialog";
import Button from "@/shared/ui/Button";
import Checkbox from "@/shared/ui/Checkbox";
import Input from "@/shared/ui/Input";
import { Select } from "@/shared/ui/Select";
import { useShiftSelect } from "@/hooks/useShiftSelect";
import { api } from "@/core/api/requests";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { formatCurrency, formatDateFromISO } from "@/lib";
import type { BankAccount } from "@/models/settings/banking";
import type { SettlementSource } from "@/models/entries/settlements";
import { useSettlementDraft } from "./useSettlementDraft";
import { applySettlementDate, applyPercentage, bankSummary, cents, draftIssue, localToday, settlementPayload, type SettlementDraft } from "./settlementDraft";

export type SettlementTarget = { id: string };
type SettlementAdapter = {
  loadDrafts(ids: string[]): Promise<SettlementSource[]>;
  settle(items: ReturnType<typeof settlementPayload>, atomic: boolean): Promise<{ errors?: unknown[] }>;
};
type Props = { isOpen: boolean; onClose(): void; onSave(): void; selectedEntries: SettlementTarget[]; banksData: { banks: BankAccount[]; loading: boolean; error: string | null }; onRetryBanks?(): void; adapter?: SettlementAdapter };
const PAGE_SIZE = 20;
export default function SettlementModal({ isOpen, onClose, onSave, selectedEntries, banksData, onRetryBanks, adapter }: Props) {
  const { t } = useTranslation("settlementModal");
  const draft = useSettlementDraft(isOpen, selectedEntries, adapter?.loadDrafts);
  const { rows, setRows } = draft;
  const banks = useMemo(() => banksData.banks.filter(bank => bank.is_active !== false).sort((a,b) => a.institution.localeCompare(b.institution)), [banksData.banks]);
  const [tab, setTab] = useState<"prepare" | "review">("prepare"), [search, setSearch] = useState(""), [filter, setFilter] = useState("all"), [bankFilter, setBankFilter] = useState("all"), [page, setPage] = useState(0);
  const [bankId, setBankId] = useState(""), [date, setDate] = useState(localToday), [percent, setPercent] = useState("50");
  const [dateMode, setDateMode] = useState<"custom" | "due">("custom");
  const [dirty, setDirty] = useState(false), [discard, setDiscard] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState<SettlementDraft | null>(null);
  const submitting = useRef(false), formRef = useRef<HTMLFormElement>(null), alertRef = useRef<HTMLDivElement>(null);
  const filterOptions = useMemo(() => [
    { id: "all", label: t("batch.filter.all") },
    { id: "unassigned", label: t("batch.filter.unassigned") },
    { id: "credit", label: t("batch.filter.credit") },
    { id: "debit", label: t("batch.filter.debit") },
    { id: "issues", label: t("batch.filter.issues") },
  ], [t]);
  const bankFilterOptions = useMemo(() => [
    { id: "all", label: t("batch.allBanks") },
    ...banks.map(bank => ({ id: bank.id, label: `${bank.institution} · ${bank.currency}` })),
  ], [banks, t]);
  const filtered = useMemo(() => rows.filter(row => {
    if (search && !`${row.description} ${row.dueDate}`.toLowerCase().includes(search.toLowerCase())) return false;
    if (bankFilter !== "all" && row.bankId !== bankFilter) return false;
    if (filter === "all") return true;
    if (filter === "issues") return Boolean(draftIssue(row, banks));
    if (filter === "unassigned") return !row.bankId;
    return row.tx === filter;
  }), [rows, search, filter, bankFilter, banks]);
  const selection = useShiftSelect(filtered, row => row.id);
  const checked = new Set(selection.selectedIds);
  const resetSelection = useRef(selection.clearSelection); resetSelection.current = selection.clearSelection;
  const target = selection.selectedIds.length ? rows.filter(row => checked.has(row.id)) : filtered;
  const pageIndex = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE)-1));
  const visible = filtered.slice(pageIndex * PAGE_SIZE, (pageIndex+1) * PAGE_SIZE);
  const issues = rows.filter(row => draftIssue(row, banks));
  const partials = rows.filter(row => (cents(row.amount) ?? 0n) < (cents(row.remaining) ?? 0n)).length;
  const chosen = banks.find(bank => bank.id === bankId) ?? (banks.length === 1 ? banks[0] : undefined);
  const loading = draft.loading || banksData.loading;
  const supportsReferenceRate = Boolean(adapter);
  const invalid = loading || draft.error || Boolean(banksData.error) || !rows.length || issues.length > 0;
  const close = useCallback(() => { if (submitting.current) return; if (dirty) setDiscard(true); else onClose(); }, [dirty,onClose]);
  useEffect(() => { if (!isOpen) return; setTab("prepare"); setSearch(""); setFilter("all"); setBankFilter("all"); setPage(0); setDirty(false); setDiscard(false); setError(null); setRemoved(null); setBankId(""); setDate(localToday()); setDateMode("custom"); setPercent("50"); resetSelection.current(); }, [isOpen]);
  useEffect(() => { setPage(0); }, [search,filter,bankFilter]);
  useEffect(() => { if (error) alertRef.current?.focus(); }, [error]);
  useEffect(() => {
    if (!isOpen) return;
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('[data-select-open="true"],[data-popover-open="true"]')) return;
      if (event.key === "Escape") { event.preventDefault(); if (discard) setDiscard(false); else close(); }
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !discard && !submitting.current) { event.preventDefault(); formRef.current?.requestSubmit(); }
    };
    document.addEventListener("keydown",key);
    return () => document.removeEventListener("keydown",key);
  }, [isOpen, close, discard]);
  const edit = (id: string, changes: Partial<SettlementDraft>) => { setRows(previous => previous.map(row => row.id === id ? {...row,...changes} : row)); setDirty(true); setError(null); };
  const apply = (change: (row: SettlementDraft) => SettlementDraft) => { const ids = new Set(target.map(row => row.id)); setRows(previous => previous.map(row => ids.has(row.id) ? change(row) : row)); setDirty(true); setError(null); };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current || loading || discard) return;
    if (tab === "prepare") { setTab("review"); return; }
    if (invalid) return;
    submitting.current = true; setBusy(true); setError(null);
    try {
      const payload = settlementPayload(rows,banks);
      const result = adapter ? await adapter.settle(payload, true) : (await api.addSettlementsBulk(payload, true)).data;
      if ("errors" in result && result.errors?.length) throw new Error(t("batch.failed"));
      setDirty(false); onSave();
    } catch (cause) { setError(apiErrorMessage(cause,t("batch.failed"))); }
    finally { submitting.current = false; setBusy(false); }
  };
  const bankLabel = (bank: BankAccount) => `${bank.institution} · ${bank.account_number || bank.iban || bank.branch || bank.account_type} · ${bank.currency}`;
  const bankSelect = (value: BankAccount | undefined, change: (id: string) => void, label: string, error?: string) => (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2">
        <span className="select-none text-[11px] font-semibold text-gray-700">{label}</span>
        {error && <span className="text-[11px] leading-tight text-amber-700">{error}</span>}
      </div>
      <Select<BankAccount> items={banks} selected={value ? [value] : []} onChange={items => change(items[0]?.id || "")} getItemKey={bank => bank.id} getItemLabel={bankLabel} buttonLabel={t("footer.selectBank")} ariaLabel={label} singleSelect size="sm" virtualize />
    </div>
  );
  return <FloatingDialog isOpen={isOpen} title={t("batch.title",{count:rows.length || selectedEntries.length})} eyebrow={t("header.kind")} description={t("batch.intro")} width={1080} height={760} onClose={close} closeLabel={t("actions.close")} onSubmit={submit} formRef={formRef} busy={busy} loading={loading}
    tabs={<div role="tablist" aria-label={t("header.kind")} className="flex gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">{(["prepare","review"] as const).map((value,i) => <button key={value} id={`settlement-${value}`} type="button" role="tab" aria-selected={tab===value} aria-controls="settlement-panel" tabIndex={tab===value ? 0 : -1} disabled={busy} onClick={()=>setTab(value)} onKeyDown={event=>{if(["ArrowLeft","ArrowRight","Home","End"].includes(event.key)){event.preventDefault();const next=event.key==="Home"?"prepare":event.key==="End"?"review":value==="prepare"?"review":"prepare";setTab(next);document.getElementById(`settlement-${next}`)?.focus();}}} className="min-h-10 flex-1 rounded-md border border-transparent px-3 text-xs font-medium text-slate-500 aria-selected:border-slate-200 aria-selected:bg-white aria-selected:text-slate-800 sm:min-h-8">{i+1}. {t(`batch.${value}`)}</button>)}</div>}
    footer={<div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-slate-500">{t("batch.progress",{count:rows.length,ready:rows.length-issues.length})}</p><div className="ml-auto flex max-w-full flex-wrap justify-end gap-2">{tab==="review" && <Button type="button" variant="secondary" className="hidden sm:inline-flex" disabled={busy} onClick={()=>setTab("prepare")}>{t("batch.back")}</Button>}<Button type="button" variant="secondary" disabled={busy} onClick={close}>{t("actions.cancel")}</Button>{tab==="prepare" ? <Button type="button" disabled={loading || draft.error || !rows.length || Boolean(banksData.error)} onClick={()=>setTab("review")}>{t("batch.review")}</Button> : <Button type="submit" disabled={invalid || busy}>{busy?t("batch.saving"):t("batch.confirm",{count:rows.length})}</Button>}</div></div>}
    overlay={discard ? <div role="alertdialog" aria-modal="true" aria-labelledby="settlement-discard-title" className="absolute inset-0 z-20 grid place-items-center bg-slate-950/20 p-4"><div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-xl"><h3 id="settlement-discard-title" className="text-sm font-semibold">{t("batch.discardTitle")}</h3><p className="mt-2 text-xs leading-5 text-slate-500">{t("batch.discardText")}</p><div className="mt-5 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={()=>setDiscard(false)}>{t("batch.keep")}</Button><Button type="button" variant="danger" onClick={onClose}>{t("batch.discard")}</Button></div></div></div> : undefined}>
    {loading ? <DialogSkeleton fields={7} label={t("batch.loading")} /> : draft.error || banksData.error ? <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><p>{draft.error?t("batch.loadError"):banksData.error}</p><Button type="button" className="mt-3" variant="secondary" onClick={()=>{if(draft.error) draft.retry();onRetryBanks?.();}}>{t("batch.retry")}</Button></div> : <div id="settlement-panel" role="tabpanel" aria-labelledby={`settlement-${tab}`} className="space-y-4 [&_button]:min-h-11 [&_input:not([type=checkbox])]:min-h-11 sm:[&_button]:min-h-8 sm:[&_input:not([type=checkbox])]:min-h-8">
      {error && <div ref={alertRef} tabIndex={-1} role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-800">{error}<p>{t("batch.retained")}</p><Button type="button" variant="secondary" className="mt-2" onClick={()=>{draft.refreshBalances();onRetryBanks?.();setError(null);setTab("prepare");}}>{t("batch.reloadBalances")}</Button></div>}
      {tab==="prepare" ? <>
        <div className="space-y-4">
          <p className="text-xs font-medium text-slate-600">{t("batch.applyTo",{count:target.length})}</p>
          <div className="grid gap-3 lg:grid-cols-2">
            <section className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
              <h3 className="text-xs font-semibold text-slate-700">{t("batch.banksCard")}</h3>
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">{bankSelect(chosen,setBankId,t("batch.bankField"))}</div>
                <Button type="button" variant="secondary" disabled={!chosen || !target.length} onClick={()=>apply(row=>({...row,bankId:chosen!.id}))}>{t("batch.assignBank")}</Button>
              </div>
            </section>
            <section className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
              <h3 className="text-xs font-semibold text-slate-700">{t("batch.datesCard")}</h3>
              <SegmentedControl<"custom" | "due"> value={dateMode} onChange={setDateMode} label={t("batch.date")} items={[{value:"custom",label:t("batch.customDate")},{value:"due",label:t("batch.useDueDate")}]}/>
              <div className="flex items-end gap-2">
                {dateMode === "custom" ? <div className="min-w-0 flex-1"><Input kind="date" size="sm" value={date} onValueChange={setDate} aria-label={t("batch.date")}/></div> : <p className="min-w-0 flex-1 text-[11px] leading-5 text-slate-500">{t("batch.dueDateHelp")}</p>}
                <Button type="button" variant="secondary" disabled={(dateMode === "custom" && !date) || !target.length} onClick={()=>apply(row=>applySettlementDate(row,dateMode,date))}>{t("actions.bulkDate")}</Button>
              </div>
            </section>
          </div>
          <details className="text-xs text-slate-500"><summary className="cursor-pointer">{t("batch.partialTools")}</summary><div className="mt-3 flex flex-wrap items-end gap-2"><div className="w-28"><Input kind="text" size="sm" inputMode="decimal" label={t("batch.percent")} value={percent} onChange={event=>setPercent(event.target.value.replace(",","."))}/></div><Button type="button" variant="secondary" disabled={!target.length || (cents(percent)??0n)<=0n || (cents(percent)??0n)>10000n} onClick={()=>apply(row=>applyPercentage(row,percent))}>{t("batch.applyPercent")}</Button><Button type="button" variant="secondary" disabled={!target.length} onClick={()=>apply(row=>({...row,amount:row.remaining}))}>{t("batch.full")}</Button></div></details>
        </div>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_190px_190px]"><Input kind="text" size="sm" aria-label={t("batch.search")} placeholder={t("batch.search")} value={search} onChange={event=>setSearch(event.target.value)}/><Select<{id:string;label:string}> items={filterOptions} selected={[filterOptions.find(option=>option.id===filter) ?? filterOptions[0]]} onChange={items=>setFilter(items[0]?.id||"all")} getItemKey={item=>item.id} getItemLabel={item=>item.label} singleSelect hideFilter size="sm" /><Select<{id:string;label:string}> items={bankFilterOptions} selected={[bankFilterOptions.find(option=>option.id===bankFilter) ?? bankFilterOptions[0]]} onChange={items=>setBankFilter(items[0]?.id||"all")} getItemKey={item=>item.id} getItemLabel={item=>item.label} singleSelect hideFilter size="sm" /></div>
        {removed && <div className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-500"><span>{t("batch.removed")}</span><Button type="button" size="sm" variant="secondary" onClick={()=>{setRows(previous=>[...previous,removed]);setRemoved(null);}}>{t("batch.undo")}</Button></div>}
        <section className="overflow-hidden rounded-lg border border-slate-200"><div className="flex items-center gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500"><Checkbox checked={filtered.length>0 && filtered.every(row=>checked.has(row.id))} indeterminate={filtered.some(row=>checked.has(row.id)) && !filtered.every(row=>checked.has(row.id))} onChange={()=>selection.setSelectedIds(filtered.every(row=>checked.has(row.id))?selection.selectedIds.filter(id=>!filtered.some(row=>row.id===id)):[...new Set([...selection.selectedIds,...filtered.map(row=>row.id)])])} aria-label={t("batch.selectMatching")}/><span>{t("batch.matching",{count:filtered.length,selected:selection.selectedIds.length})}</span>{selection.selectedIds.length>0 && <button type="button" className="ml-auto min-h-8 underline" onClick={selection.clearSelection}>{t("batch.clear")}</button>}</div>
          <div className="divide-y divide-slate-100">
            {visible.map(row => {
              const issue = draftIssue(row, banks);
              const rowBank = banks.find(bank => bank.id === row.bankId);
              const cross = !!rowBank && !!row.currency && !!rowBank.currency && row.currency.toUpperCase() !== rowBank.currency.toUpperCase();
              const previewAmount = row.fxMode === "bank" ? row.bankAmount : row.fxMode === "rate" && Number(row.rate) > 0 ? (Number(row.amount) * Number(row.rate)).toFixed(2) : "";
              return (
                <div key={row.id} className="space-y-3 p-3">
                  <div className="grid gap-3 lg:grid-cols-[auto_minmax(0,1.2fr)_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
                    <div className="lg:pb-2.5"><Checkbox checked={checked.has(row.id)} onClick={event=>selection.handleSelectRow(row.id,event)} aria-label={t("batch.selectEntry",{name:row.description})}/></div>
                    <div className="min-w-0 lg:pb-1">
                      <p className="truncate text-xs font-medium text-slate-800">{row.description || t("batch.untitled")}</p>
                      <p className="mt-1 text-[11px] text-slate-500">{formatDateFromISO(row.dueDate)} · {t(row.tx === "credit" ? "batch.incoming" : "batch.outgoing")} · {t("batch.remaining")} {formatCurrency(row.remaining, row.currency || undefined)}</p>
                    </div>
                    {bankSelect(rowBank,id=>edit(row.id,{bankId:id,rate:"",bankAmount:""}),t("batch.bankField"),issue === "bank" ? t("batch.issue.bank") : undefined)}
                    <Input kind="date" size="sm" label={t("batch.date")} value={row.date} onValueChange={(value: string)=>edit(row.id,{date:value})}/>
                    <Input kind="amount" currency={row.currency || undefined} size="sm" label={t("batch.payAmount")} value={row.amount} onValueChange={(value: string)=>edit(row.id,{amount:value})}/>
                    <button type="button" aria-label={t("batch.remove")} title={t("batch.remove")} className="grid size-9 shrink-0 place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700" onClick={()=>{setRows(previous=>previous.filter(item=>item.id!==row.id));selection.setSelectedIds(previous=>previous.filter(id=>id!==row.id));setRemoved(row);setDirty(true);}}>
                      <Trash2 size={16} aria-hidden="true"/>
                    </button>
                  </div>
                  {cross && supportsReferenceRate && (
                    <div className="space-y-3 rounded-md border border-slate-200 bg-slate-50/60 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-medium text-slate-600">{t("batch.fx.title",{from:row.currency,to:rowBank.currency})}</p>
                        <SegmentedControl<"auto"|"rate"|"bank"> value={row.fxMode} onChange={value=>edit(row.id,{fxMode:value})} label={t("batch.fx.title",{from:row.currency,to:rowBank.currency})} items={[{value:"auto",label:t("batch.fx.auto")},{value:"rate",label:t("batch.fx.rate")},{value:"bank",label:t("batch.fx.bank")}]}/>
                      </div>
                      {row.fxMode === "rate" && (
                        <div className="max-w-56"><Input kind="text" inputMode="decimal" size="sm" label={t("batch.fx.rateLabel",{from:row.currency,to:rowBank.currency})} value={row.rate} onChange={event=>edit(row.id,{rate:event.target.value})}/></div>
                      )}
                      {row.fxMode === "bank" && (
                        <div className="max-w-56"><Input kind="amount" currency={rowBank.currency} size="sm" label={t("batch.fx.bankLabel",{to:rowBank.currency})} value={row.bankAmount} onValueChange={(value: string)=>edit(row.id,{bankAmount:value})}/></div>
                      )}
                      {issue === "fx" && <p className="text-[11px] text-amber-700">{t("batch.issue.fx")}</p>}
                      {row.fxMode === "auto"
                        ? <p className="text-[11px] text-slate-500">{t("batch.fx.autoHelp")}</p>
                        : previewAmount && (cents(previewAmount) ?? 0n) > 0n
                          ? <p className="text-[11px] font-medium text-slate-700">{t("batch.fx.preview",{amount:formatCurrency(row.amount,row.currency || undefined),bank:formatCurrency(previewAmount,rowBank.currency)})}</p>
                          : null}
                    </div>
                  )}
                  {issue && issue !== "bank" && issue !== "fx" && <p className="text-[11px] text-amber-700">{t(`batch.issue.${issue}`)}</p>}
                </div>
              );
            })}
            {!visible.length && <p className="p-6 text-center text-xs text-slate-400">{t("batch.noMatches")}</p>}
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-xs text-slate-500"><span>{t("batch.pageRange",{start:pageIndex*PAGE_SIZE+(visible.length?1:0),end:pageIndex*PAGE_SIZE+visible.length,count:filtered.length})}</span><div className="flex gap-1"><Button type="button" size="sm" variant="secondary" disabled={!pageIndex} aria-label={t("batch.previous")} onClick={()=>setPage(pageIndex-1)}><ChevronLeft size={15} aria-hidden="true" /></Button><Button type="button" size="sm" variant="secondary" disabled={(pageIndex+1)*PAGE_SIZE>=filtered.length} aria-label={t("batch.next")} onClick={()=>setPage(pageIndex+1)}><ChevronRight size={15} aria-hidden="true" /></Button></div></div>
        </section>
      </> : <><div className="rounded-lg border border-slate-200 bg-slate-50 p-4"><p className="text-sm font-semibold text-slate-800">{t("batch.reviewTitle",{count:rows.length})}</p><p className="mt-2 text-xs leading-5 text-slate-500">{t("batch.reviewHelp",{count:partials})}</p></div>{issues.length>0 && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><p>{t("batch.resolve",{count:issues.length})}</p><Button type="button" className="mt-2" variant="secondary" onClick={()=>{setFilter("issues");setSearch("");setTab("prepare");selection.clearSelection();}}>{t("batch.showIssues")}</Button></div>}{banks.map(bank=>{const group=bankSummary(rows,bank.id);return group.count>0 && <section key={bank.id} className="rounded-lg border border-slate-200 p-4"><h3 className="text-xs font-semibold text-slate-800">{bankLabel(bank)}</h3><p className="mt-1 text-[11px] text-slate-400">{t("batch.entriesCount",{count:group.count})}</p>{group.currencies.map(currency=><div key={currency.currency} className="mt-4"><p className="text-[11px] font-medium text-slate-600">{t("batch.inCurrency",{currency:currency.currency})}</p><div className="mt-2 grid grid-cols-3 gap-3">{([['incoming',currency.incoming],['outgoing',currency.outgoing],['net',currency.net]] as const).map(([label,value])=><div key={label}><p className="text-[11px] text-slate-500">{t(`batch.${label}`)}</p><p className="mt-1 break-words text-sm font-semibold tabular-nums text-slate-800">{formatCurrency(value,currency.currency)}</p></div>)}</div></div>)}</section>;})}</>}
    </div>}
  </FloatingDialog>;
}
