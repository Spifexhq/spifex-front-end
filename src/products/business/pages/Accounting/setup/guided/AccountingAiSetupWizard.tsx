import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, Loader2, Sparkles } from "lucide-react";
import { api } from "@/core/api/requests";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import Button from "@/shared/ui/Button";
import Card from "@/shared/ui/Card";
import Checkbox from "@/shared/ui/Checkbox";
import Textarea from "@/shared/ui/Input/Textarea";
import PageSkeleton from "@/shared/ui/Loaders/PageSkeleton";
import { Select } from "@/shared/ui/Select";
import { useAccountingSetup } from "../useAccountingSetup";
import { useAccountingAiSetup } from "./AccountingAiSetupState";
import type { AiSetupApplyResponse, AiSetupAssumptionFeedback, AiSetupContext, AiSetupLanguage, AiSetupLevel, AiSetupPreviewResponse, AiSetupQuestion, AiSetupSection } from "@/models/settings/accountingAiSetup";
import GuidedSetupStepper from "./GuidedSetupStepper";
import QuestionField from "./QuestionField";
import BlueprintPreview from "./BlueprintPreview";
import SetupAnalysisReview from "./SetupAnalysisReview";
import { clearAiSetupScratch, readAiSetupScratch, writeAiSetupScratch } from "./AccountingAiSetupScratch";

type Answer = string | string[] | boolean;
type Answers = Record<string, Answer>;

const languages: AiSetupLanguage[] = ["en", "pt-BR", "pt-PT", "fr", "de"];
const levels: AiSetupLevel[] = ["none", "basic", "average", "accountant"];

function isEmpty(value: Answer | undefined) {
  return value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
}

function selectsOther(value: Answer | undefined) {
  return value === "other" || (Array.isArray(value) && value.includes("other"));
}

function countryOptionValue(value: unknown, options: { value: string; label_key: string }[], translate: (key: string) => string) {
  if (typeof value !== "string" || !value.trim()) return "";
  const raw = value.trim();
  const direct = options.find(option => option.value === raw);
  if (direct) return direct.value;
  const normalized = raw.toLowerCase();
  const byLabel = options.find(option => translate(option.label_key).toLowerCase() === normalized);
  return byLabel?.value || "";
}

export default function AccountingAiSetupWizard({ onClose }: { source: string; onClose(): void }) {
  const { t } = useTranslation("accountingSettings");
  const { refresh } = useAccountingSetup();
  const { setHasProgress, busy, setBusy } = useAccountingAiSetup();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const inFlight = useRef(false);
  const [context, setContext] = useState<AiSetupContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [contextError, setContextError] = useState("");
  const [scratch] = useState(() => readAiSetupScratch());
  // Always start at the expertise level so the user makes an explicit choice,
  // even when the assistant is opened from a specific accounting page.
  const [step, setStep] = useState(0);
  const [level, setLevel] = useState<AiSetupLevel>(scratch?.level || "basic");
  const [language, setLanguage] = useState<AiSetupLanguage>(scratch?.language || "en");
  const [answers, setAnswers] = useState<Answers>(scratch?.answers || {});
  const [preview, setPreview] = useState<AiSetupPreviewResponse | null>(null);
  const [assumptionFeedback, setAssumptionFeedback] = useState<Record<string, string>>({});
  const [improvementFeedback, setImprovementFeedback] = useState("");
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [countrySections, setCountrySections] = useState<AiSetupSection[] | null>(null);
  const [questionnaireLoading, setQuestionnaireLoading] = useState(false);
  const [result, setResult] = useState<AiSetupApplyResponse | null>(null);
  const [error, setError] = useState("");
  const questionnaireCache = useRef(new Map<string, AiSetupSection[]>());
  const countryOptions = useMemo(() => context?.country_options || [], [context]);
  const defaultCountry = useMemo(
    () => countryOptionValue(context?.defaults.country, countryOptions, key => t(key)),
    [context?.defaults.country, countryOptions, t],
  );

  const loadContext = useCallback(async () => {
    setLoading(true);
    setContextError("");
    try {
      const { data } = await api.getAccountingAiSetupContext();
      setContext(data);
      if (!scratch) setLanguage(data.language);
    } catch (cause) {
      setContextError(apiErrorMessage(cause, t("guidedSetup.loadError")));
    } finally {
      setLoading(false);
    }
  }, [t, scratch]);

  useEffect(() => { void loadContext(); }, [loadContext]);
  useEffect(() => {
    const keys = Object.keys(answers);
    const onlyDefaultCountry = keys.length === 1 && Boolean(defaultCountry) && answers.country === defaultCountry;
    setHasProgress(step < 4 && keys.length > 0 && !onlyDefaultCountry);
  }, [answers, defaultCountry, step, setHasProgress]);
  useEffect(() => {
    const keys = Object.keys(answers);
    const onlyDefaultCountry = keys.length === 1 && Boolean(defaultCountry) && answers.country === defaultCountry;
    if (step < 4 && keys.length > 0 && !onlyDefaultCountry) writeAiSetupScratch({ level, language, answers, step: Math.min(step, 2) });
  }, [answers, defaultCountry, language, level, step]);
  useEffect(() => {
    setAnswers(previous => {
      const current = countryOptionValue(previous.country, countryOptions, key => t(key));
      const normalized = current || defaultCountry;
      if (!normalized || previous.country === normalized) return previous;
      return { ...previous, country: normalized };
    });
  }, [countryOptions, defaultCountry, t]);
  const go = (target: string) => { onClose(); navigate(target); };

  const selectedCountry = useMemo(
    () => countryOptionValue(answers.country, countryOptions, key => t(key)),
    [answers.country, countryOptions, t],
  );
  const questionnaireKey = `${level}:${selectedCountry}`;
  useEffect(() => {
    if (!selectedCountry) { setCountrySections(null); return; }
    const cached = questionnaireCache.current.get(questionnaireKey);
    if (cached) { setCountrySections(cached); return; }
    let active = true;
    setQuestionnaireLoading(true);
    api.getAccountingAiSetupQuestionnaire({ level, country: selectedCountry })
      .then(({ data }) => {
        if (!active) return;
        questionnaireCache.current.set(questionnaireKey, data.sections);
        setCountrySections(data.sections);
        // Switching country must not submit answers that belong to another
        // country's closed schema.
        const allowed = new Set<string>(["country"]);
        for (const section of data.sections) {
          for (const question of section.questions) {
            allowed.add(question.key);
            if (question.options.some(option => option.value === "other")) allowed.add(`${question.key}_other`);
          }
        }
        setAnswers(previous => Object.fromEntries(
          Object.entries(previous).filter(([key]) => allowed.has(key)),
        ) as Answers);
      })
      .catch(() => { if (active) setCountrySections(null); })
      .finally(() => { if (active) setQuestionnaireLoading(false); });
    return () => { active = false; };
  }, [level, questionnaireKey, selectedCountry]);

  const countryQuestion = useMemo<AiSetupQuestion>(() => ({
    key: "country",
    type: "single",
    required: true,
    options: countryOptions,
  }), [countryOptions]);
  const countryOnlySection = useMemo<AiSetupSection[]>(() => [{
    id: "company",
    title_key: "guidedSetup.sections.company.title",
    description_key: "guidedSetup.sections.country.description",
    questions: [countryQuestion],
  }], [countryQuestion]);
  const questionnaire = useMemo<AiSetupSection[]>(() => {
    if (!selectedCountry) return countryOnlySection;
    if (countrySections) return countrySections;
    return questionnaireLoading ? countryOnlySection : context?.questionnaires[level] || countryOnlySection;
  }, [countryOnlySection, countrySections, context, level, questionnaireLoading, selectedCountry]);
  const questions = useMemo(() => questionnaire.flatMap(section => section.questions), [questionnaire]);
  const missingRequired = questions.filter(question =>
    (question.required && isEmpty(answers[question.key]))
    || (selectsOther(answers[question.key]) && isEmpty(answers[`${question.key}_other`]))
  );
  const blocker = context?.blockers[0];
  const blocked = Boolean(blocker) || (context && !context.provider_configured);

  const changeLevel = (next: AiSetupLevel) => {
    setLevel(next);
    const retainedCountry = selectedCountry || defaultCountry;
    setAnswers(retainedCountry ? { country: retainedCountry } : {});
    setCountrySections(null);
    setPreview(null);
    setAssumptionFeedback({});
    setReviewConfirmed(false);
    setError("");
  };
  const changeAnswer = (question: AiSetupQuestion, value: Answer) => {
    setAnswers(previous => {
      const next = { ...previous, [question.key]: value };
      if (!selectsOther(value)) delete next[`${question.key}_other`];
      return next;
    });
    if (question.key === "country") setCountrySections(null);
    setPreview(null);
    setAssumptionFeedback({});
    setReviewConfirmed(false);
  };
  const labelFor = (question: AiSetupQuestion, value: Answer | undefined) => {
    if (value === undefined) return t("guidedSetup.notAnswered");
    if (typeof value === "boolean") return value ? t("guidedSetup.yes") : t("guidedSetup.no");
    if (question.key === "country" && typeof value === "string") return value;
    const options = question.options;
    const base = Array.isArray(value)
      ? value.map(item => t(options.find(option => option.value === item)?.label_key || item)).join(", ")
      : t(options.find(option => option.value === value)?.label_key || String(value));
    const other = answers[`${question.key}_other`];
    return selectsOther(value) && typeof other === "string" && other.trim() ? `${base} — ${other}` : base;
  };

  const generate = async (feedback: AiSetupAssumptionFeedback[] = []) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setPreview(null);
    setStep(3);
    try {
      const improvement = improvementFeedback.trim();
      const { data } = await api.previewAccountingAiSetup({
        level,
        language,
        answers,
        ...(feedback.length ? { assumption_feedback: feedback } : {}),
        ...(improvement.length >= 3 ? { improvement_feedback: [improvement] } : {}),
      });
      setPreview(data);
      setAssumptionFeedback({});
      setReviewConfirmed(false);
      if (!data.blueprint) setError(data.blockers[0]?.message || t("guidedSetup.generateError"));
    } catch (cause) {
      setError(apiErrorMessage(cause, t("guidedSetup.generateError")));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const assumptionCorrections = (): AiSetupAssumptionFeedback[] =>
    (preview?.assumptions || []).flatMap(assumption => {
      const correction = (assumptionFeedback[assumption.code] || "").trim();
      return correction.length >= 3
        ? [{ code: assumption.code, message: assumption.message, correction }]
        : [];
    });
  const hasAssumptionCorrections = assumptionCorrections().length > 0;

  const apply = async () => {
    if (inFlight.current || !preview?.blueprint) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const { data } = await api.applyAccountingAiSetup({
        level,
        language,
        answers,
        blueprint: preview.blueprint,
        revision: preview.revision,
        activate: true,
      });
      setResult(data);
      clearAiSetupScratch();
      await refresh();
      setStep(4);
    } catch (cause) {
      setError(apiErrorMessage(cause, t("guidedSetup.applyError")));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (loading) return <PageSkeleton variant="form" rows={7}/>;
  if (contextError || !context) {
    return <Card as="section" radius="xl" tone="slate" padding="default" className="mx-auto max-w-2xl space-y-3" role="alert">
      <h1 className="text-base font-semibold text-gray-900">{t("guidedSetup.unavailableTitle")}</h1>
      <p className="text-sm leading-6 text-gray-600">{contextError || t("guidedSetup.unavailableBody")}</p>
      <Button variant="secondary" onClick={() => void loadContext()}>{t("guidedSetup.retry")}</Button>
    </Card>;
  }
  if (blocked) {
    const target = blocker?.code === "profile_required"
      ? "/b/settings"
      : blocker?.code === "bank_accounts_required"
        ? "/b/settings/banks"
        : "/b/accounting/chart-of-accounts";
    return <Card as="section" radius="xl" tone="slate" padding="default" className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-gray-500"><Sparkles size={16} aria-hidden="true" /></span>
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-gray-900">{t("guidedSetup.blockedTitle")}</h1>
          <p className="mt-1.5 text-sm leading-6 text-gray-600">{blocker?.message || t("guidedSetup.providerUnavailable")}</p>
        </div>
      </div>
      <Button variant="primary" onClick={() => go(target)}>{t("guidedSetup.continueSetup")}</Button>
    </Card>;
  }

  const levelItems = levels.map(value => ({ value, label: t(`guidedSetup.levels.${value}.title`), description: t(`guidedSetup.levels.${value}.description`) }));
  const stepBody = step === 0 ? <>
    <div>
      <h2 className="text-base font-semibold text-gray-900">{t("guidedSetup.levelTitle")}</h2>
      <p className="mt-1 text-sm leading-6 text-gray-500">{t("guidedSetup.levelBody")}</p>
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      {levelItems.map(item => <button key={item.value} type="button" aria-pressed={level === item.value} onClick={() => changeLevel(item.value)} className={`rounded-lg border px-3 py-3 text-left transition-colors ${level === item.value ? "border-gray-900 bg-gray-50" : "border-gray-200 bg-white hover:border-gray-300"}`}>
        <span className="block text-[13px] font-medium text-gray-900">{item.label}</span>
        <span className="mt-1 block text-xs leading-5 text-gray-500">{item.description}</span>
      </button>)}
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Select<{ value: string; label: string }>
          label={t("guidedSetup.questions.country.label")}
          buttonLabel={t("guidedSetup.questions.country.label")}
          items={countryOptions.map(option => ({ value: option.value, label: t(option.label_key) }))}
          selected={countryOptions.filter(option => option.value === selectedCountry).map(option => ({ value: option.value, label: t(option.label_key) }))}
          onChange={items => changeAnswer(countryQuestion, items[0]?.value || "")}
          getItemKey={item => item.value}
          getItemLabel={item => item.label}
          singleSelect
          hideCheckboxes
          required
        />
        <p className="text-xs leading-5 text-gray-500">{t("guidedSetup.questions.country.help")}</p>
      </div>
      <Select<{ value: AiSetupLanguage; label: string }>
        label={t("guidedSetup.accountLanguage")}
        buttonLabel={t("guidedSetup.accountLanguage")}
        items={languages.map(value => ({ value, label: t(`guidedSetup.languages.${value}`) }))}
        selected={languages.filter(value => value === language).map(value => ({ value, label: t(`guidedSetup.languages.${value}`) }))}
        onChange={items => setLanguage(items[0]?.value || "en")}
        getItemKey={item => item.value}
        getItemLabel={item => item.label}
        singleSelect
        hideCheckboxes
      />
    </div>
  </> : step === 1 ? <>
    <div>
      <h2 className="text-base font-semibold text-gray-900">{t("guidedSetup.questionsTitle")}</h2>
      <p className="mt-1 text-sm leading-6 text-gray-500">{t("guidedSetup.questionsBody")}</p>
    </div>
    {questionnaireLoading && selectedCountry && !countrySections ? <p role="status" className="flex items-center gap-2 text-xs text-gray-500"><Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true"/>{t("guidedSetup.loadingQuestions")}</p> : null}
    <div className="space-y-5">
      {questionnaire.map(section => {
        // Country is chosen in the first step; do not ask it again here.
        const sectionQuestions = section.questions.filter(question => question.key !== "country");
        if (!sectionQuestions.length) return null;
        return <fieldset key={section.id} className="space-y-3">
          <legend className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t(section.title_key)}</legend>
          <p className="-mt-1.5 text-xs leading-5 text-gray-500">{t(section.description_key)}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {sectionQuestions.map(question => <div key={question.key} className={question.type === "boolean" ? "sm:col-span-2" : ""}><QuestionField question={question} value={answers[question.key]} onChange={value => changeAnswer(question, value)} otherValue={typeof answers[`${question.key}_other`] === "string" ? String(answers[`${question.key}_other`]) : ""} onOtherChange={value => setAnswers(previous => ({ ...previous, [`${question.key}_other`]: value }))} /></div>)}
          </div>
        </fieldset>;
      })}
    </div>
  </> : step === 2 ? <>
    <div>
      <h2 className="text-base font-semibold text-gray-900">{t("guidedSetup.reviewTitle")}</h2>
      <p className="mt-1 text-sm leading-6 text-gray-500">{t("guidedSetup.reviewBody")}</p>
    </div>
    <dl className="grid gap-x-6 gap-y-3 rounded-lg border border-gray-200 bg-white p-4 sm:grid-cols-2">
      <div><dt className="text-[11px] text-gray-500">{t("guidedSetup.levelLabel")}</dt><dd className="mt-0.5 text-[13px] font-medium text-gray-900">{t(`guidedSetup.levels.${level}.title`)}</dd></div>
      <div><dt className="text-[11px] text-gray-500">{t("guidedSetup.accountLanguage")}</dt><dd className="mt-0.5 text-[13px] font-medium text-gray-900">{t(`guidedSetup.languages.${language}`)}</dd></div>
      <div><dt className="text-[11px] text-gray-500">{t("guidedSetup.currencyLabel")}</dt><dd className="mt-0.5 text-[13px] font-medium text-gray-900">{context.defaults.currency}</dd></div>
      {questions.filter(question => !isEmpty(answers[question.key])).map(question => <div key={question.key}><dt className="text-[11px] text-gray-500">{t(`guidedSetup.questions.${question.key}.label`)}</dt><dd className="mt-0.5 text-[13px] font-medium text-gray-900">{labelFor(question, answers[question.key])}</dd></div>)}
    </dl>
  </> : step === 3 ? <>
    {busy && !preview ? <div role="status" aria-busy="true" className="space-y-4 py-4">
      <div className="flex items-center gap-2 text-sm font-medium text-gray-700"><Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />{t("guidedSetup.generating")}</div>
      {[92, 78, 86].map((width, index) => <motion.div key={width} initial={{ opacity: 0.35, x: reduced ? 0 : -4 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: reduced ? 0 : 0.2, delay: indexedDelay(index, reduced) }} className="h-3 rounded-full bg-gray-100"><div className="h-3 rounded-full bg-gray-200" style={{ width: `${width}%` }} /></motion.div>)}
    </div> : preview?.blueprint ? <>
      <div>
        <h2 className="text-base font-semibold text-gray-900">{t("guidedSetup.previewTitle")}</h2>
        <p className="mt-1 text-sm leading-6 text-gray-500">{t("guidedSetup.previewBody")}</p>
      </div>
      {preview.analysis ? <SetupAnalysisReview analysis={preview.analysis}/> : null}
      <BlueprintPreview preview={preview} banks={context.existing.bank_accounts}/>
      {preview.assumptions.length > 0 ? <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">{t("guidedSetup.assumptionsTitle")}</h3>
          <p className="mt-1 text-xs leading-5 text-gray-500">{t("guidedSetup.assumptionsHelp")}</p>
        </div>
        <div className="space-y-3">
          {preview.assumptions.map((assumption, index) => <div key={`${assumption.code}-${index}`} className="space-y-1.5">
            <p className="text-xs leading-5 text-gray-700">{assumption.message}</p>
            <Textarea
              value={assumptionFeedback[assumption.code] || ""}
              onChange={event => setAssumptionFeedback(previous => ({ ...previous, [assumption.code]: event.target.value }))}
              placeholder={t("guidedSetup.assumptionPlaceholder")}
              aria-label={`${t("guidedSetup.assumptionPlaceholder")} ${assumption.message}`}
              rows={2}
            />
          </div>)}
        </div>
        {hasAssumptionCorrections ? <div className="flex justify-end">
          <Button type="button" variant="secondary" onClick={() => void generate(assumptionCorrections())} disabled={busy}>{t("guidedSetup.regenerateWithCorrections")}</Button>
        </div> : null}
      </section> : null}
      <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">{t("guidedSetup.improvementsTitle")}</h3>
          <p className="mt-1 text-xs leading-5 text-gray-500">{t("guidedSetup.improvementsHelp")}</p>
        </div>
        <Textarea
          value={improvementFeedback}
          onChange={event => setImprovementFeedback(event.target.value)}
          placeholder={t("guidedSetup.improvementsPlaceholder")}
          aria-label={t("guidedSetup.improvementsTitle")}
          rows={3}
          maxLength={600}
        />
        <div className="flex justify-end">
          <Button type="button" variant="secondary" onClick={() => void generate(assumptionCorrections())} disabled={busy || improvementFeedback.trim().length < 3}>{t("guidedSetup.regenerateWithFeedback")}</Button>
        </div>
      </section>
      {preview.can_apply ? <div className="flex items-start gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2.5">
        <Checkbox checked={reviewConfirmed} aria-label={t("guidedSetup.analysis.confirmReview")} onChange={event => setReviewConfirmed(event.target.checked)} />
        <span className="min-w-0">
          <span className="block text-[13px] font-medium text-gray-900">{t("guidedSetup.analysis.confirmReview")}</span>
          <span className="mt-0.5 block text-xs leading-5 text-gray-500">{t("guidedSetup.analysis.confirmReviewHelp")}</span>
        </span>
      </div> : null}
    </> : null}
  </> : result ? <div className="space-y-4 py-2 text-center">
    <motion.span initial={{ scale: reduced ? 1 : 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: reduced ? 0 : 0.2 }} className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><Check size={20} aria-hidden="true" /></motion.span>
    <div><h2 className="text-base font-semibold text-gray-900">{t("guidedSetup.successTitle")}</h2><p className="mt-1 text-sm leading-6 text-gray-500">{t("guidedSetup.successBody", { accounts: result.created.accounts, books: result.created.books, rules: result.created.category_rules })}</p></div>
    <Button variant="primary" onClick={() => go("/b/accounting/overview")}>{t("guidedSetup.openAccounting")}</Button>
  </div> : null;

  const primary = step === 0 ? { label: t("guidedSetup.continue"), action: () => setStep(1), disabled: !selectedCountry || (questionnaireLoading && !countrySections) }
    : step === 1 ? { label: t("guidedSetup.continue"), action: () => setStep(2), disabled: missingRequired.length > 0 || (Boolean(selectedCountry) && questionnaireLoading && !countrySections) }
    : step === 2 ? { label: t("guidedSetup.generate"), action: () => void generate(), disabled: busy }
    : step === 3 ? preview?.can_apply && !hasAssumptionCorrections ? { label: t("guidedSetup.apply"), action: () => void apply(), disabled: busy || !reviewConfirmed } : { label: hasAssumptionCorrections ? t("guidedSetup.regenerateWithCorrections") : t("guidedSetup.regenerate"), action: () => void generate(assumptionCorrections()), disabled: busy }
    : null;

  return <section className="space-y-4">
    <GuidedSetupStepper step={step}/>
    {error ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-5 text-red-700">{error}</div> : null}
    <Card as="section" radius="xl" tone="slate" padding="default" className="min-h-56" aria-busy={busy}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} initial={{ opacity: 0, y: reduced ? 0 : 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduced ? 0 : -4 }} transition={{ duration: reduced ? 0 : 0.15, ease: "easeOut" }} className="space-y-5">
          {stepBody}
        </motion.div>
      </AnimatePresence>
    </Card>
    {step < 4 ? <footer className="flex flex-wrap items-center justify-between gap-3">
      <div>{step > 0 && step < 4 ? <Button variant="secondary" className="gap-2" onClick={() => setStep(value => value - 1)} disabled={busy}><ArrowLeft size={15} aria-hidden="true" />{t("guidedSetup.back")}</Button> : null}</div>
      {primary ? <Button variant="primary" className="gap-2" onClick={primary.action} disabled={primary.disabled || busy} isLoading={busy}>{primary.label}{step < 2 ? <ArrowRight size={15} aria-hidden="true" /> : null}</Button> : null}
    </footer> : null}
  </section>;
}

function indexedDelay(index: number, reduced: boolean | null) {
  return reduced ? 0 : index * 0.08;
}
