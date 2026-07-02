import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Download, Plus, Upload, X } from "lucide-react";
import {
  fetchMapping,
  fetchRoutingConfig,
  resetDefaultModelPool,
  resetRoutingTier,
  resetRoutingConfig,
  setDefaultModelPool,
  setDefaultRoutingMode,
  setRoutingTier,
  type DefaultModelPoolEntry,
  type Mapping,
  type RoutingConfigState,
  type RoutingTierConfig,
} from "../api";
import { useT } from "../i18n";
import type { Dictionary } from "../i18n/types";

const MODES = ["auto", "fast", "best"] as const;
const TIERS = ["SIMPLE", "MEDIUM", "COMPLEX"] as const;
const SERVED_QUALITIES = ["economy", "balanced", "premium"] as const;
type ModeName = (typeof MODES)[number];
type TierName = (typeof TIERS)[number];
type ServedQualityName = (typeof SERVED_QUALITIES)[number];

interface DraftState {
  primary: string;
  fallbackCsv: string;
  selectionMode: "adaptive" | "hard-pin";
}

interface ModelPoolDraft {
  key: string;
  model: string;
  tier: TierName;
  servedQuality: ServedQualityName;
  input: string;
  output: string;
  cacheRead: string;
  cacheWrite: string;
  toolCalling: boolean;
  vision: boolean;
  reasoning: boolean;
  free: boolean;
  local: boolean;
  responses: boolean;
}

interface NoticeState {
  text: string;
  tone: "success" | "error";
}

interface Props {
  onRefresh?: () => void;
}

export default function Routing({ onRefresh }: Props) {
  const t = useT();
  const [config, setConfig] = useState<RoutingConfigState | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftState>>({});
  const [poolDrafts, setPoolDrafts] = useState<ModelPoolDraft[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [editorMode, setEditorMode] = useState<ModeName>("auto");
  const [poolModalOpen, setPoolModalOpen] = useState(false);
  const [poolImportOpen, setPoolImportOpen] = useState(false);
  const [newPoolDraft, setNewPoolDraft] = useState<ModelPoolDraft>(() => createPoolDraft());
  const [poolImportText, setPoolImportText] = useState("");

  const load = useCallback(async () => {
    const [nextConfig, nextMapping] = await Promise.all([
      fetchRoutingConfig(),
      fetchMapping(),
    ]);
    if (nextConfig) {
      setConfig(nextConfig);
      setDrafts(buildDrafts(nextConfig));
      setPoolDrafts(buildPoolDrafts(nextConfig.default_model_pool ?? []));
      setEditorMode(nextConfig.default_mode as ModeName);
    }
    if (nextMapping) setMapping(nextMapping);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const timeoutId = window.setTimeout(() => setNotice(null), 2400);
    return () => window.clearTimeout(timeoutId);
  }, [notice]);

  const defaultMode = config?.default_mode ?? "auto";
  const editable = config?.editable ?? true;
  const modeMeta = getModeMeta(defaultMode, t);
  const editModeMeta = getModeMeta(editorMode, t);
  const selectedModeRows = config?.modes?.[editorMode]?.tiers ?? {};
  const modelOptions = mapping?.pool.map((model) => model.id) ?? [];
  const modeSwitchBusy = busyKey?.startsWith("mode:") ?? false;

  function applyConfig(next: RoutingConfigState) {
    setConfig(next);
    setDrafts(buildDrafts(next));
    setPoolDrafts(buildPoolDrafts(next.default_model_pool ?? []));
  }

  function showNotice(text: string, tone: NoticeState["tone"] = "success") {
    setNotice({ text, tone });
  }

  async function handleModeChange(nextMode: ModeName) {
    if (!editable || nextMode === defaultMode) return;
    setBusyKey(`mode:${nextMode}`);
    setNotice(null);
    const next = await setDefaultRoutingMode(nextMode);
    if (next) {
      applyConfig(next);
      showNotice(t.routing.msgDefaultSet(t.tags.mode(nextMode)));
      onRefresh?.();
    } else {
      showNotice(t.routing.msgDefaultFailed, "error");
    }
    setBusyKey(null);
  }

  async function handleReset() {
    if (!editable) return;
    setBusyKey("reset");
    setNotice(null);
    const next = await resetRoutingConfig();
    if (next) {
      applyConfig(next);
      showNotice(t.routing.msgResetAll);
      onRefresh?.();
    } else {
      showNotice(t.routing.msgResetAllFailed, "error");
    }
    setBusyKey(null);
  }

  function updateDraft(mode: ModeName, tier: TierName, patch: Partial<DraftState>) {
    const key = draftKey(mode, tier);
    setDrafts((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] ?? createDraft()),
        ...patch,
      },
    }));
  }

  async function handleSaveOverride(mode: ModeName, tier: TierName) {
    const draft = drafts[draftKey(mode, tier)] ?? createDraft();
    const primary = draft.primary.trim();
    if (!primary) {
      showNotice(t.routing.msgPrimaryRequired(t.tags.mode(mode), t.common.tierLabel(tier)), "error");
      return;
    }

    setBusyKey(`save:${mode}:${tier}`);
    setNotice(null);
    const next = await setRoutingTier(
      mode,
      tier,
      primary,
      parseCsv(draft.fallbackCsv),
      draft.selectionMode,
    );
    if (next) {
      applyConfig(next);
      showNotice(t.routing.msgSaved(t.tags.mode(mode), t.common.tierLabel(tier)));
      onRefresh?.();
    } else {
      showNotice(t.routing.msgSaveFailed(t.tags.mode(mode), t.common.tierLabel(tier)), "error");
    }
    setBusyKey(null);
  }

  async function handleResetOverride(mode: ModeName, tier: TierName) {
    setBusyKey(`reset:${mode}:${tier}`);
    setNotice(null);
    const next = await resetRoutingTier(mode, tier);
    if (next) {
      applyConfig(next);
      showNotice(t.routing.msgResetTier(t.tags.mode(mode), t.common.tierLabel(tier)));
      onRefresh?.();
    } else {
      showNotice(t.routing.msgResetTierFailed(t.tags.mode(mode), t.common.tierLabel(tier)), "error");
    }
    setBusyKey(null);
  }

  function handleAddPoolModel() {
    setNewPoolDraft(createPoolDraft());
    setPoolModalOpen(true);
  }

  function handleUpdatePoolModel(key: string, patch: Partial<ModelPoolDraft>) {
    setPoolDrafts((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function handleRemovePoolModel(key: string) {
    setPoolDrafts((prev) => prev.filter((row) => row.key !== key));
  }

  function handleUpdateNewPoolModel(patch: Partial<ModelPoolDraft>) {
    setNewPoolDraft((prev) => ({ ...prev, ...patch }));
  }

  function handleConfirmAddPoolModel() {
    const normalized = normalizePoolDrafts([newPoolDraft], t);
    if (typeof normalized === "string") {
      showNotice(normalized, "error");
      return;
    }
    const [entry] = normalized;
    if (!entry) {
      showNotice(t.routing.msgPoolModelRequired, "error");
      return;
    }
    const duplicate = poolDrafts.some((row) => row.model.trim() === entry.model);
    if (duplicate) {
      showNotice(t.routing.msgPoolDuplicate(entry.model), "error");
      return;
    }
    setPoolDrafts((prev) => [...prev, createPoolDraft(entry)]);
    setPoolModalOpen(false);
    setNewPoolDraft(createPoolDraft());
  }

  function handleImportPoolJson() {
    const imported = parsePoolImport(poolImportText, t);
    if (typeof imported === "string") {
      showNotice(imported, "error");
      return;
    }
    setPoolDrafts(buildPoolDrafts(imported));
    setPoolImportOpen(false);
    setPoolImportText("");
    showNotice(t.routing.msgPoolImportLoaded(imported.length));
  }

  function handleExportPoolJson() {
    const normalized = normalizePoolDrafts(poolDrafts, t);
    if (typeof normalized === "string") {
      showNotice(normalized, "error");
      return;
    }

    downloadJsonFile(
      "default-model-pool.json",
      JSON.stringify({ default_model_pool: normalized }, null, 2),
    );
    showNotice(t.routing.msgPoolExported);
  }

  async function handleSavePool() {
    const normalized = normalizePoolDrafts(poolDrafts, t);
    if (typeof normalized === "string") {
      showNotice(normalized, "error");
      return;
    }

    setBusyKey("pool:save");
    setNotice(null);
    const next = await setDefaultModelPool(normalized);
    if (next) {
      applyConfig(next);
      showNotice(t.routing.msgDefaultPoolSaved);
      onRefresh?.();
    } else {
      showNotice(t.routing.msgDefaultPoolSaveFailed, "error");
    }
    setBusyKey(null);
  }

  async function handleResetPool() {
    setBusyKey("pool:reset");
    setNotice(null);
    const next = await resetDefaultModelPool();
    if (next) {
      applyConfig(next);
      showNotice(t.routing.msgDefaultPoolReset);
      onRefresh?.();
    } else {
      showNotice(t.routing.msgDefaultPoolResetFailed, "error");
    }
    setBusyKey(null);
  }

  return (
    <>
      {notice ? (
        <div
          className="pointer-events-none fixed right-8 top-8 z-50"
          style={{ opacity: 1, transition: "opacity 200ms ease-out" }}
        >
          <div
            className={`max-w-[420px] rounded-compact border px-4 py-3 ${
              notice.tone === "error"
                ? "border-n-accent bg-n-surface text-n-accent"
                : "border-n-success bg-n-surface text-n-success"
            }`}
          >
            <div className="font-mono text-[13px]">{notice.text}</div>
          </div>
        </div>
      ) : null}

      {poolModalOpen ? (
        <PoolModelModal
          draft={newPoolDraft}
          editable={editable}
          t={t}
          onChange={handleUpdateNewPoolModel}
          onCancel={() => setPoolModalOpen(false)}
          onConfirm={handleConfirmAddPoolModel}
        />
      ) : null}

      {poolImportOpen ? (
        <PoolImportModal
          value={poolImportText}
          t={t}
          onChange={setPoolImportText}
          onCancel={() => setPoolImportOpen(false)}
          onConfirm={handleImportPoolJson}
        />
      ) : null}

      <div className="space-y-6 animate-fadeIn">
        <div>
          <h1 className="font-display text-[36px] text-n-display tracking-tight">{t.routing.title}</h1>
          <p className="mt-1 text-[13px] text-n-secondary">
            {t.routing.subtitle}
          </p>
        </div>

        <div className="rounded-card border border-n-border bg-n-surface p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-[720px]">
              <div className="label">{t.routing.defaultModelPool}</div>
              <h2 className="mt-2 text-[18px] font-semibold tracking-tight text-n-display">
                {t.routing.defaultModelPoolTitle}
              </h2>
              <p className="mt-1 text-[13px] text-n-secondary">
                {t.routing.defaultModelPoolDescription}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!editable || busyKey === "pool:save" || busyKey === "pool:reset"}
                onClick={handleAddPoolModel}
                className="inline-flex items-center gap-2 rounded-pill border border-n-border-vis px-4 py-2 font-mono text-[12px] uppercase tracking-wider text-n-secondary transition-colors hover:border-n-primary hover:text-n-primary disabled:opacity-40"
              >
                <Plus size={14} strokeWidth={1.8} />
                {t.routing.addPoolModel}
              </button>
              <button
                type="button"
                disabled={!editable || busyKey === "pool:save" || busyKey === "pool:reset"}
                onClick={() => setPoolImportOpen(true)}
                className="inline-flex items-center gap-2 rounded-pill border border-n-border-vis px-4 py-2 font-mono text-[12px] uppercase tracking-wider text-n-secondary transition-colors hover:border-n-primary hover:text-n-primary disabled:opacity-40"
              >
                <Upload size={14} strokeWidth={1.8} />
                {t.routing.importPoolJson}
              </button>
              <button
                type="button"
                disabled={busyKey === "pool:save" || busyKey === "pool:reset"}
                onClick={handleExportPoolJson}
                className="inline-flex items-center gap-2 rounded-pill border border-n-border-vis px-4 py-2 font-mono text-[12px] uppercase tracking-wider text-n-secondary transition-colors hover:border-n-primary hover:text-n-primary disabled:opacity-40"
              >
                <Download size={14} strokeWidth={1.8} />
                {t.routing.exportPoolJson}
              </button>
              <button
                type="button"
                disabled={!editable || busyKey === "pool:reset"}
                onClick={() => void handleResetPool()}
                className="rounded-pill border border-n-border-vis px-4 py-2 font-mono text-[12px] uppercase tracking-wider text-n-secondary transition-colors hover:border-n-primary hover:text-n-primary disabled:opacity-40"
              >
                {busyKey === "pool:reset" ? t.routing.resetting : t.routing.resetDefaultPool}
              </button>
              <button
                type="button"
                disabled={!editable || busyKey === "pool:save" || busyKey === "pool:reset"}
                onClick={() => void handleSavePool()}
                className="rounded-pill bg-n-display px-4 py-2 font-mono text-[12px] uppercase tracking-wider text-n-black transition-colors hover:bg-n-primary disabled:opacity-40"
              >
                {busyKey === "pool:save" ? t.routing.saving : t.routing.saveDefaultPool}
              </button>
            </div>
          </div>

          <ModelPoolEditor
            rows={poolDrafts}
            editable={editable && busyKey !== "pool:save" && busyKey !== "pool:reset"}
            t={t}
            onChange={handleUpdatePoolModel}
            onRemove={handleRemovePoolModel}
          />
        </div>

        <div className="rounded-card border border-n-border bg-n-surface p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-[640px]">
              <div className="label">{t.routing.defaultMode}</div>
              <h2 className="mt-2 text-[18px] font-semibold tracking-tight text-n-display">
                {t.routing.chooseBias}
              </h2>
              <p className="mt-1 text-[13px] text-n-secondary">
                {t.routing.explicitWins}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                disabled={!editable || busyKey === "reset"}
                onClick={handleReset}
                className="rounded-pill border border-n-border-vis px-4 py-2 font-mono text-[12px] uppercase tracking-wider text-n-secondary transition-colors hover:border-n-primary hover:text-n-primary disabled:opacity-40"
              >
                {t.routing.resetAll}
              </button>
            </div>
          </div>

          {/* Segmented control for mode selection */}
          <div className="mt-6 flex gap-[2px] rounded-compact bg-n-black p-[2px]">
            {MODES.map((mode) => {
              const active = mode === defaultMode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  disabled={!editable || modeSwitchBusy}
                  onClick={() => handleModeChange(mode)}
                  className={`flex-1 rounded-[6px] px-4 py-4 text-left transition-colors disabled:opacity-40 ${
                    active
                      ? "bg-n-raised text-n-display"
                      : "bg-transparent text-n-secondary hover:bg-n-surface hover:text-n-primary"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${active ? "bg-n-display" : "bg-n-disabled"}`} />
                        <span className="font-mono text-[13px] font-semibold uppercase tracking-wider">{t.tags.mode(mode)}</span>
                      </div>
                      <div className="mt-2 text-[12px] text-n-secondary">{getModeMeta(mode, t).description}</div>
                    </div>
                    {active ? (
                      <span className="label rounded-pill border border-n-border-vis px-2 py-0.5 text-[12px]">
                        {t.common.active}
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Current behavior summary */}
          <div className="mt-4 border-t border-n-border pt-4">
            <div className="flex items-start gap-3">
              <span className="mt-1 h-2 w-2 rounded-full bg-n-display" />
              <div>
                <div className="label">{t.routing.currentBehavior}</div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="font-mono text-[14px] font-semibold uppercase text-n-display">{t.tags.mode(defaultMode)}</span>
                  <span className="text-[12px] text-n-secondary">{modeMeta.description}</span>
                </div>
                <p className="mt-2 text-[13px] text-n-secondary">{modeMeta.summary}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-card border border-n-border bg-n-surface p-6">
          <div className="flex items-start justify-between gap-6">
            <div>
              <div className="label">{t.routing.advancedRouting}</div>
              <h2 className="mt-2 text-[18px] font-semibold tracking-tight text-n-display">
                {t.routing.overrideTier}
              </h2>
              <p className="mt-1 text-[13px] text-n-secondary">
                {t.routing.advancedDescription}
              </p>
            </div>
            <div className="border border-n-border rounded-compact px-4 py-3 text-right">
              <div className="label">{t.routing.modelSuggestions}</div>
              <div className="mt-1 font-mono text-[14px] font-semibold text-n-display">{modelOptions.length}</div>
              <div className="mt-1 text-[12px] text-n-secondary">
                {t.routing.suggestionsHelp(modelOptions.length)}
              </div>
            </div>
          </div>

          {/* Editor mode segmented control */}
          <div className="mt-6">
            <div className="label">{t.routing.editMode}</div>
            <div className="mt-2 inline-flex gap-[2px] rounded-compact bg-n-black p-[2px]">
              {MODES.map((mode) => {
                const active = mode === editorMode;
                return (
                  <button
                    key={mode}
                    onClick={() => setEditorMode(mode)}
                    className={`rounded-[6px] px-4 py-2.5 font-mono text-[12px] uppercase tracking-wider transition-colors ${
                      active ? "bg-n-raised text-n-display" : "text-n-secondary hover:text-n-primary"
                    }`}
                  >
                    {t.tags.mode(mode)}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 text-[13px] text-n-secondary">
              {t.routing.editingMode(t.tags.mode(editorMode), editModeMeta.description)}
            </div>
          </div>

          <datalist id="routing-model-options">
            {modelOptions.map((modelId) => (
              <option key={modelId} value={modelId} />
            ))}
          </datalist>

          <div className="mt-6 grid grid-cols-3 gap-3">
            {TIERS.map((tier) => (
              <EditableTierCard
                key={tier}
                mode={editorMode}
                tier={tier}
                row={selectedModeRows[tier]}
                draft={drafts[draftKey(editorMode, tier)] ?? createDraft(selectedModeRows[tier])}
                editable={editable}
                busyKey={busyKey}
                onChange={updateDraft}
                onSave={handleSaveOverride}
                onReset={handleResetOverride}
                t={t}
              />
            ))}
          </div>
        </div>

        <div className="rounded-card border border-n-border bg-n-surface p-6">
          <div className="label">{t.routing.cli}</div>
          <div className="mt-2 text-[18px] font-semibold tracking-tight text-n-display">{t.routing.cliHelp}</div>
          <pre className="mt-4 overflow-x-auto rounded-compact border border-n-border bg-n-black px-4 py-4 font-mono text-[12px] leading-relaxed text-n-secondary">
{`uncommon-route config show
uncommon-route config set-default-mode ${defaultMode}
uncommon-route config set-tier ${editorMode} SIMPLE openai/gpt-4o-mini --fallback anthropic/claude-haiku-4.5 --strategy hard-pin
uncommon-route config reset-tier ${editorMode} SIMPLE
uncommon-route route "hello"
uncommon-route route --mode best "design a distributed database"`}
          </pre>
        </div>
      </div>
    </>
  );
}

function EditableTierCard({
  mode,
  tier,
  row,
  draft,
  editable,
  busyKey,
  onChange,
  onSave,
  onReset,
  t,
}: {
  mode: ModeName;
  tier: TierName;
  row: RoutingTierConfig | undefined;
  draft: DraftState;
  editable: boolean;
  busyKey: string | null;
  onChange: (mode: ModeName, tier: TierName, patch: Partial<DraftState>) => void;
  onSave: (mode: ModeName, tier: TierName) => Promise<void>;
  onReset: (mode: ModeName, tier: TierName) => Promise<void>;
  t: Dictionary;
}) {
  const primary = row?.primary?.trim() || "";
  const fallback = row?.fallback ?? [];
  const overridden = row?.overridden ?? false;
  const selectionMode = row?.selection_mode ?? "adaptive";
  const discoveryManaged = primary.length === 0;
  const saveBusy = busyKey === `save:${mode}:${tier}`;
  const resetBusy = busyKey === `reset:${mode}:${tier}`;

  return (
    <div className="rounded-compact border border-n-border bg-n-raised px-4 py-4 transition-micro hover:border-n-border-vis">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[12px] font-semibold uppercase tracking-wider text-n-display">{tier}</span>
        {overridden ? (
          <span className="rounded-pill border border-n-accent px-2 py-0.5 font-mono text-[12px] uppercase tracking-wider text-n-accent">
            {t.common.override}
          </span>
        ) : (
          <span className="rounded-pill border border-n-border-vis px-2 py-0.5 font-mono text-[12px] uppercase tracking-wider text-n-secondary">
            {t.common.default}
          </span>
        )}
      </div>

      <div className="mt-4 font-mono text-[14px] font-semibold tracking-tight text-n-display">
        {discoveryManaged ? t.routing.discoveryManaged : primary}
      </div>
      <div className="mt-1 text-[12px] text-n-secondary">
        {discoveryManaged ? t.routing.chosenLive : t.routing.strategySuffix(selectionMode)}
      </div>

      <div className="mt-4 space-y-2">
        <Row label={t.routing.strategy} value={selectionMode} />
        <Row
          label={t.routing.fallback}
          value={t.routing.fallbackCount(fallback.length)}
        />
      </div>

      <div className="mt-5 border-t border-n-border pt-4">
        <div className="label">{t.routing.editOverride}</div>

        <div className="mt-3 space-y-3">
          <div>
            <label className="label mb-1.5 block">{t.routing.primaryModel}</label>
            <input
              list="routing-model-options"
              value={draft.primary}
              onChange={(e) => onChange(mode, tier, { primary: e.target.value })}
              placeholder={t.routing.primaryPlaceholder}
              disabled={!editable || saveBusy || resetBusy}
              className="w-full border-b border-n-border-vis bg-transparent px-0 py-2 font-mono text-[13px] text-n-primary placeholder-n-disabled focus:border-n-display focus:outline-none disabled:opacity-50"
            />
          </div>

          <div>
            <label className="label mb-1.5 block">{t.routing.fallbackModels}</label>
            <input
              value={draft.fallbackCsv}
              onChange={(e) => onChange(mode, tier, { fallbackCsv: e.target.value })}
              placeholder={t.routing.fallbackPlaceholder}
              disabled={!editable || saveBusy || resetBusy}
              className="w-full border-b border-n-border-vis bg-transparent px-0 py-2 font-mono text-[13px] text-n-primary placeholder-n-disabled focus:border-n-display focus:outline-none disabled:opacity-50"
            />
          </div>

          <div>
            <div className="label mb-1.5 block">{t.routing.strategy}</div>
            <div className="inline-flex gap-[2px] rounded-compact bg-n-black p-[2px]">
              {(["adaptive", "hard-pin"] as const).map((value) => {
                const active = draft.selectionMode === value;
                return (
                  <button
                    key={value}
                    onClick={() => onChange(mode, tier, { selectionMode: value })}
                    disabled={!editable || saveBusy || resetBusy}
                    className={`rounded-[6px] px-3 py-2 font-mono text-[12px] uppercase tracking-wider transition-colors disabled:opacity-40 ${
                      active ? "bg-n-raised text-n-display" : "text-n-secondary hover:text-n-primary"
                    }`}
                  >
                    {value}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            disabled={!editable || !draft.primary.trim() || saveBusy || resetBusy}
            onClick={() => void onSave(mode, tier)}
            className="rounded-pill bg-n-display px-4 py-2.5 font-mono text-[12px] uppercase tracking-wider text-n-black transition-colors hover:bg-n-primary disabled:opacity-40"
          >
            {saveBusy ? t.routing.saving : t.routing.saveOverride}
          </button>
          <button
            disabled={!editable || !overridden || saveBusy || resetBusy}
            onClick={() => void onReset(mode, tier)}
            className="rounded-pill border border-n-border-vis px-4 py-2.5 font-mono text-[12px] uppercase tracking-wider text-n-secondary transition-colors hover:border-n-primary hover:text-n-primary disabled:opacity-40"
          >
            {resetBusy ? t.routing.resetting : t.routing.resetToDiscovery}
          </button>
        </div>
      </div>
    </div>
  );
}

function PoolModelModal({
  draft,
  editable,
  t,
  onChange,
  onCancel,
  onConfirm,
}: {
  draft: ModelPoolDraft;
  editable: boolean;
  t: Dictionary;
  onChange: (patch: Partial<ModelPoolDraft>) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 px-4">
      <div className="max-h-[88vh] w-full max-w-[760px] overflow-y-auto rounded-compact border border-n-border bg-n-surface p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="label">{t.routing.defaultModelPool}</div>
            <h2 className="mt-2 text-[18px] font-semibold tracking-tight text-n-display">
              {t.routing.addPoolModelTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t.common.cancel}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-n-border bg-n-black text-n-secondary transition-colors hover:border-n-border-vis hover:text-n-primary"
          >
            <X size={15} strokeWidth={1.8} />
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-[1fr_160px_180px]">
          <PoolField label={t.routing.poolModel}>
            <input
              list="routing-model-options"
              value={draft.model}
              onChange={(e) => onChange({ model: e.target.value })}
              placeholder={t.routing.primaryPlaceholder}
              disabled={!editable}
              className="h-10 w-full border-b border-n-border-vis bg-transparent font-mono text-[13px] text-n-primary placeholder-n-disabled focus:border-n-display focus:outline-none disabled:opacity-50"
            />
          </PoolField>
          <PoolField label={t.routing.poolTier}>
            <select
              value={draft.tier}
              onChange={(e) => {
                const tier = e.target.value as TierName;
                onChange({ tier, servedQuality: defaultServedQualityForTier(tier) });
              }}
              disabled={!editable}
              className="h-10 w-full rounded-compact border border-n-border-vis bg-n-black px-3 font-mono text-[12px] text-n-primary focus:border-n-display focus:outline-none disabled:opacity-50"
            >
              {TIERS.map((tier) => (
                <option key={tier} value={tier}>
                  {tier}
                </option>
              ))}
            </select>
          </PoolField>
          <PoolField label={t.routing.poolServedQuality}>
            <ServedQualitySelect
              value={draft.servedQuality}
              editable={editable}
              t={t}
              onChange={(servedQuality) => onChange({ servedQuality })}
            />
          </PoolField>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
          <PoolField label={t.routing.poolInputPrice}>
            <PoolPriceInput value={draft.input} required editable={editable} onChange={(value) => onChange({ input: value })} />
          </PoolField>
          <PoolField label={t.routing.poolOutputPrice}>
            <PoolPriceInput value={draft.output} required editable={editable} onChange={(value) => onChange({ output: value })} />
          </PoolField>
          <PoolField label={t.routing.poolCacheRead}>
            <PoolPriceInput value={draft.cacheRead} editable={editable} onChange={(value) => onChange({ cacheRead: value })} />
          </PoolField>
          <PoolField label={t.routing.poolCacheWrite}>
            <PoolPriceInput value={draft.cacheWrite} editable={editable} onChange={(value) => onChange({ cacheWrite: value })} />
          </PoolField>
        </div>

        <div className="mt-5">
          <div className="label mb-2">{t.routing.poolCapabilities}</div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(142px,1fr))] gap-2">
            <CapabilityToggle label={t.models.tools} checked={draft.toolCalling} disabled={!editable} onChange={(checked) => onChange({ toolCalling: checked })} />
            <CapabilityToggle label={t.models.vision} checked={draft.vision} disabled={!editable} onChange={(checked) => onChange({ vision: checked })} />
            <CapabilityToggle label={t.models.reasoning} checked={draft.reasoning} disabled={!editable} onChange={(checked) => onChange({ reasoning: checked })} />
            <CapabilityToggle label={t.models.free} checked={draft.free} disabled={!editable} onChange={(checked) => onChange({ free: checked })} />
            <CapabilityToggle label={t.routing.poolLocal} checked={draft.local} disabled={!editable} onChange={(checked) => onChange({ local: checked })} />
            <CapabilityToggle label={t.routing.poolResponses} checked={draft.responses} disabled={!editable} onChange={(checked) => onChange({ responses: checked })} />
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-n-border pt-4">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-pill border border-n-border-vis px-4 py-2.5 font-mono text-[12px] uppercase tracking-wider text-n-secondary transition-colors hover:border-n-primary hover:text-n-primary"
          >
            {t.common.cancel}
          </button>
          <button
            type="button"
            disabled={!editable}
            onClick={onConfirm}
            className="rounded-pill bg-n-display px-4 py-2.5 font-mono text-[12px] uppercase tracking-wider text-n-black transition-colors hover:bg-n-primary disabled:opacity-40"
          >
            {t.routing.confirmAddPoolModel}
          </button>
        </div>
      </div>
    </div>
  );
}

function PoolImportModal({
  value,
  t,
  onChange,
  onCancel,
  onConfirm,
}: {
  value: string;
  t: Dictionary;
  onChange: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 px-4">
      <div className="w-full max-w-[760px] rounded-compact border border-n-border bg-n-surface p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="label">{t.routing.defaultModelPool}</div>
            <h2 className="mt-2 text-[18px] font-semibold tracking-tight text-n-display">
              {t.routing.importPoolJsonTitle}
            </h2>
            <p className="mt-1 text-[13px] text-n-secondary">{t.routing.importPoolJsonDescription}</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t.common.cancel}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-n-border bg-n-black text-n-secondary transition-colors hover:border-n-border-vis hover:text-n-primary"
          >
            <X size={15} strokeWidth={1.8} />
          </button>
        </div>

        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t.routing.importPoolJsonPlaceholder}
          className="mt-5 h-[360px] w-full resize-y rounded-compact border border-n-border-vis bg-n-black p-4 font-mono text-[12px] leading-relaxed text-n-primary placeholder-n-disabled focus:border-n-display focus:outline-none"
        />

        <div className="mt-4 flex justify-end gap-2 border-t border-n-border pt-4">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-pill border border-n-border-vis px-4 py-2.5 font-mono text-[12px] uppercase tracking-wider text-n-secondary transition-colors hover:border-n-primary hover:text-n-primary"
          >
            {t.common.cancel}
          </button>
          <button
            type="button"
            disabled={!value.trim()}
            onClick={onConfirm}
            className="rounded-pill bg-n-display px-4 py-2.5 font-mono text-[12px] uppercase tracking-wider text-n-black transition-colors hover:bg-n-primary disabled:opacity-40"
          >
            {t.routing.confirmImportPoolJson}
          </button>
        </div>
      </div>
    </div>
  );
}

function PoolField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label mb-1.5 block">{label}</span>
      {children}
    </label>
  );
}

function PoolPriceInput({
  value,
  required = false,
  editable,
  onChange,
}: {
  value: string;
  required?: boolean;
  editable: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="number"
      min="0"
      step="0.000001"
      value={value}
      required={required}
      onChange={(e) => onChange(e.target.value)}
      disabled={!editable}
      className="h-10 w-full border-b border-n-border-vis bg-transparent font-mono text-[13px] text-n-primary placeholder-n-disabled focus:border-n-display focus:outline-none disabled:opacity-50"
    />
  );
}

function ModelPoolEditor({
  rows,
  editable,
  t,
  onChange,
  onRemove,
}: {
  rows: ModelPoolDraft[];
  editable: boolean;
  t: Dictionary;
  onChange: (key: string, patch: Partial<ModelPoolDraft>) => void;
  onRemove: (key: string) => void;
}) {
  if (rows.length === 0) {
    return (
      <div className="mt-5 rounded-compact border border-dashed border-n-border-vis bg-n-black px-4 py-6 text-center">
        <div className="font-mono text-[13px] text-n-secondary">{t.routing.defaultPoolEmpty}</div>
      </div>
    );
  }

  return (
    <div className="mt-5 overflow-x-auto">
      <table className="min-w-[1240px] w-full border-separate border-spacing-0 text-left">
        <thead>
          <tr className="border-b border-n-border">
            <PoolHeader label={t.routing.poolModel} className="w-[260px]" />
            <PoolHeader label={t.routing.poolTier} className="w-[132px]" />
            <PoolHeader label={t.routing.poolServedQuality} className="w-[150px]" />
            <PoolHeader label={t.routing.poolInputPrice} className="w-[112px]" />
            <PoolHeader label={t.routing.poolOutputPrice} className="w-[112px]" />
            <PoolHeader label={t.routing.poolCacheRead} className="w-[112px]" />
            <PoolHeader label={t.routing.poolCacheWrite} className="w-[112px]" />
            <PoolHeader label={t.routing.poolCapabilities} className="w-[154px]" />
            <PoolHeader label="" className="w-[84px]" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-t border-n-border">
              <td className="border-t border-n-border py-3 pr-3 align-top">
                <input
                  list="routing-model-options"
                  value={row.model}
                  onChange={(e) => onChange(row.key, { model: e.target.value })}
                  placeholder={t.routing.primaryPlaceholder}
                  disabled={!editable}
                  className="h-10 w-full border-b border-n-border-vis bg-transparent font-mono text-[13px] text-n-primary placeholder-n-disabled focus:border-n-display focus:outline-none disabled:opacity-50"
                />
              </td>
              <td className="border-t border-n-border py-3 pr-3 align-top">
                <select
                  value={row.tier}
                  onChange={(e) => {
                    const tier = e.target.value as TierName;
                    onChange(row.key, { tier, servedQuality: defaultServedQualityForTier(tier) });
                  }}
                  disabled={!editable}
                  className="h-10 w-full rounded-compact border border-n-border-vis bg-n-black px-3 font-mono text-[12px] text-n-primary focus:border-n-display focus:outline-none disabled:opacity-50"
                >
                  {TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {tier}
                    </option>
                  ))}
                </select>
              </td>
              <td className="border-t border-n-border py-3 pr-3 align-top">
                <ServedQualitySelect
                  value={row.servedQuality}
                  editable={editable}
                  t={t}
                  onChange={(servedQuality) => onChange(row.key, { servedQuality })}
                />
              </td>
              <PoolPriceCell
                value={row.input}
                required
                editable={editable}
                onChange={(value) => onChange(row.key, { input: value })}
              />
              <PoolPriceCell
                value={row.output}
                required
                editable={editable}
                onChange={(value) => onChange(row.key, { output: value })}
              />
              <PoolPriceCell
                value={row.cacheRead}
                editable={editable}
                onChange={(value) => onChange(row.key, { cacheRead: value })}
              />
              <PoolPriceCell
                value={row.cacheWrite}
                editable={editable}
                onChange={(value) => onChange(row.key, { cacheWrite: value })}
              />
              <td className="relative border-t border-n-border py-3 pr-3 align-top">
                <CapabilityMenu
                  row={row}
                  editable={editable}
                  t={t}
                  onChange={(patch) => onChange(row.key, patch)}
                />
              </td>
              <td className="border-t border-n-border py-3 align-top">
                <button
                  type="button"
                  disabled={!editable}
                  onClick={() => onRemove(row.key)}
                  className="h-10 rounded-pill border border-n-border-vis px-3 font-mono text-[12px] uppercase tracking-wider text-n-secondary transition-colors hover:border-n-accent hover:text-n-accent disabled:opacity-40"
                >
                  {t.routing.removePoolModel}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PoolHeader({ label, className = "" }: { label: string; className?: string }) {
  return (
    <th className={`border-b border-n-border pb-2 pr-3 font-mono text-[11px] uppercase tracking-wider text-n-disabled ${className}`}>
      {label}
    </th>
  );
}

function ServedQualitySelect({
  value,
  editable,
  t,
  onChange,
}: {
  value: ServedQualityName;
  editable: boolean;
  t: Dictionary;
  onChange: (value: ServedQualityName) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as ServedQualityName)}
      disabled={!editable}
      className="h-10 w-full rounded-compact border border-n-border-vis bg-n-black px-3 font-mono text-[12px] uppercase text-n-primary focus:border-n-display focus:outline-none disabled:opacity-50"
    >
      {SERVED_QUALITIES.map((quality) => (
        <option key={quality} value={quality}>
          {servedQualityLabel(quality, t)}
        </option>
      ))}
    </select>
  );
}

function PoolPriceCell({
  value,
  required = false,
  editable,
  onChange,
}: {
  value: string;
  required?: boolean;
  editable: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <td className="border-t border-n-border py-3 pr-3 align-top">
      <input
        type="number"
        min="0"
        step="0.000001"
        value={value}
        required={required}
        onChange={(e) => onChange(e.target.value)}
        disabled={!editable}
        className="h-10 w-full border-b border-n-border-vis bg-transparent font-mono text-[13px] text-n-primary placeholder-n-disabled focus:border-n-display focus:outline-none disabled:opacity-50"
      />
    </td>
  );
}

function CapabilityMenu({
  row,
  editable,
  t,
  onChange,
}: {
  row: ModelPoolDraft;
  editable: boolean;
  t: Dictionary;
  onChange: (patch: Partial<ModelPoolDraft>) => void;
}) {
  const options: Array<{ key: keyof ModelPoolDraft; label: string; checked: boolean }> = [
    { key: "toolCalling", label: t.models.tools, checked: row.toolCalling },
    { key: "vision", label: t.models.vision, checked: row.vision },
    { key: "reasoning", label: t.models.reasoning, checked: row.reasoning },
    { key: "free", label: t.models.free, checked: row.free },
    { key: "local", label: t.routing.poolLocal, checked: row.local },
    { key: "responses", label: t.routing.poolResponses, checked: row.responses },
  ];
  const active = options.filter((item) => item.checked);
  const summary = active.length > 0 ? active.map((item) => item.label).join(" / ") : t.common.none;

  return (
    <div className="group w-[142px]">
      <button
        type="button"
        className="flex h-10 w-full items-center justify-between gap-2 rounded-compact border border-n-border bg-n-black px-3 text-left font-mono text-[11px] uppercase tracking-wider text-n-secondary transition-colors group-hover:border-n-border-vis group-hover:text-n-primary"
      >
        <span className="truncate">{active.length > 0 ? `${active.length} / 6` : t.common.none}</span>
        <span className="h-1.5 w-1.5 rounded-full bg-n-disabled group-hover:bg-n-display" />
      </button>
      <div className="max-h-0 overflow-hidden opacity-0 transition-all duration-150 group-hover:mt-2 group-hover:max-h-[270px] group-hover:opacity-100 group-focus-within:mt-2 group-focus-within:max-h-[270px] group-focus-within:opacity-100">
        <div className="rounded-compact border border-n-border-vis bg-n-surface p-2 shadow-2xl">
          <div className="mb-2 truncate border-b border-n-border pb-2 font-mono text-[11px] uppercase tracking-wider text-n-disabled">
            {summary}
          </div>
          <div className="space-y-1">
            {options.map((item) => (
              <CapabilityToggle
                key={item.key}
                label={item.label}
                checked={item.checked}
                disabled={!editable}
                onChange={(checked) => onChange({ [item.key]: checked } as Partial<ModelPoolDraft>)}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function CapabilityToggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex h-9 w-full items-center gap-2 rounded-compact border border-n-border bg-n-black px-2">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3.5 w-3.5 accent-current disabled:opacity-40"
      />
      <span className="whitespace-nowrap font-mono text-[11px] uppercase tracking-wider text-n-secondary">{label}</span>
    </label>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-[12px]">
      <span className="label">{label}</span>
      <span className="font-mono text-n-primary">{value}</span>
    </div>
  );
}

function getModeMeta(mode: string, t: Dictionary) {
  switch (mode) {
    case "best":
      return t.routing.modeBest;
    case "fast":
      return t.routing.modeFast;
    default:
      return t.routing.modeAuto;
  }
}

function draftKey(mode: ModeName, tier: TierName): string {
  return `${mode}:${tier}`;
}

function createDraft(row?: RoutingTierConfig): DraftState {
  if (!row?.overridden) {
    return {
      primary: "",
      fallbackCsv: "",
      selectionMode: row?.selection_mode ?? "adaptive",
    };
  }
  return {
    primary: row.primary,
    fallbackCsv: row.fallback.join(", "),
    selectionMode: row.selection_mode,
  };
}

function buildDrafts(config: RoutingConfigState): Record<string, DraftState> {
  const next: Record<string, DraftState> = {};
  for (const mode of MODES) {
    const rows = config.modes?.[mode]?.tiers ?? {};
    for (const tier of TIERS) {
      next[draftKey(mode, tier)] = createDraft(rows[tier]);
    }
  }
  return next;
}

function createPoolDraft(entry?: DefaultModelPoolEntry): ModelPoolDraft {
  const tier = entry?.tier ?? "SIMPLE";
  return {
    key: createPoolKey(),
    model: entry?.model ?? "",
    tier,
    servedQuality: normalizeServedQuality(entry?.served_quality) ?? defaultServedQualityForTier(tier),
    input: formatPriceDraft(entry?.pricing.input),
    output: formatPriceDraft(entry?.pricing.output),
    cacheRead: formatPriceDraft(entry?.pricing.cache_read),
    cacheWrite: formatPriceDraft(entry?.pricing.cache_write),
    toolCalling: entry?.capabilities.tool_calling ?? false,
    vision: entry?.capabilities.vision ?? false,
    reasoning: entry?.capabilities.reasoning ?? false,
    free: entry?.capabilities.free ?? false,
    local: entry?.capabilities.local ?? false,
    responses: entry?.capabilities.responses ?? false,
  };
}

function buildPoolDrafts(pool: DefaultModelPoolEntry[]): ModelPoolDraft[] {
  return pool.map((entry) => createPoolDraft(entry));
}

function normalizePoolDrafts(rows: ModelPoolDraft[], t: Dictionary): DefaultModelPoolEntry[] | string {
  const entries: DefaultModelPoolEntry[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const model = row.model.trim();
    if (!model && !row.input.trim() && !row.output.trim()) continue;
    if (!model) return t.routing.msgPoolModelRequired;
    if (!isTierName(row.tier)) return t.routing.msgPoolTierInvalid(model);
    if (seen.has(model)) return t.routing.msgPoolDuplicate(model);
    const input = parseRequiredPrice(row.input);
    if (input === null) return t.routing.msgPoolInputInvalid(model);
    const output = parseRequiredPrice(row.output);
    if (output === null) return t.routing.msgPoolOutputInvalid(model);
    const cacheRead = parseOptionalPrice(row.cacheRead);
    if (cacheRead === undefined) return t.routing.msgPoolCacheReadInvalid(model);
    const cacheWrite = parseOptionalPrice(row.cacheWrite);
    if (cacheWrite === undefined) return t.routing.msgPoolCacheWriteInvalid(model);

    seen.add(model);
    entries.push({
      model,
      tier: row.tier,
      served_quality: row.servedQuality,
      pricing: {
        input,
        output,
        ...(cacheRead === null ? {} : { cache_read: cacheRead }),
        ...(cacheWrite === null ? {} : { cache_write: cacheWrite }),
      },
      capabilities: {
        tool_calling: row.toolCalling,
        vision: row.vision,
        reasoning: row.reasoning,
        free: row.free,
        local: row.local,
        responses: row.responses,
      },
    });
  }
  return entries;
}

function parsePoolImport(value: string, t: Dictionary): DefaultModelPoolEntry[] | string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return t.routing.msgPoolImportInvalidJson;
  }

  const rawPool = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.default_model_pool)
      ? parsed.default_model_pool
      : null;
  if (!rawPool) return t.routing.msgPoolImportInvalidShape;

  const drafts: ModelPoolDraft[] = [];
  for (const item of rawPool) {
    const draft = createPoolDraftFromImport(item, t);
    if (typeof draft === "string") return draft;
    drafts.push(draft);
  }

  const normalized = normalizePoolDrafts(drafts, t);
  return normalized;
}

function downloadJsonFile(filename: string, text: string) {
  const blob = new Blob([`${text}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function createPoolDraftFromImport(item: unknown, t: Dictionary): ModelPoolDraft | string {
  if (!isRecord(item)) return t.routing.msgPoolImportInvalidShape;
  const pricing = isRecord(item.pricing) ? item.pricing : {};
  const capabilities = isRecord(item.capabilities) ? item.capabilities : {};
  const tier = stringifyDraftValue(item.tier).toUpperCase() as TierName;
  const servedQuality = normalizeServedQuality(
    stringifyDraftValue(item.served_quality ?? item.serve_quality),
  ) ?? defaultServedQualityForTier(tier);
  return {
    key: createPoolKey(),
    model: stringifyDraftValue(item.model),
    tier,
    servedQuality,
    input: stringifyDraftValue(pricing.input ?? pricing.input_price),
    output: stringifyDraftValue(pricing.output ?? pricing.output_price),
    cacheRead: stringifyDraftValue(pricing.cache_read ?? pricing.cached_input ?? pricing.cached_input_price),
    cacheWrite: stringifyDraftValue(pricing.cache_write ?? pricing.cache_write_price),
    toolCalling: parseBoolean(capabilities.tool_calling),
    vision: parseBoolean(capabilities.vision),
    reasoning: parseBoolean(capabilities.reasoning),
    free: parseBoolean(capabilities.free),
    local: parseBoolean(capabilities.local),
    responses: parseBoolean(capabilities.responses),
  };
}

function formatPriceDraft(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

function parseRequiredPrice(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

function parseOptionalPrice(value: string): number | null | undefined {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return parsed;
}

function parseCsv(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function createPoolKey(): string {
  return `pool:${Date.now()}:${Math.random().toString(16).slice(2)}`;
}

function defaultServedQualityForTier(tier: TierName): ServedQualityName {
  if (tier === "COMPLEX") return "premium";
  if (tier === "MEDIUM") return "balanced";
  return "economy";
}

function normalizeServedQuality(value: unknown): ServedQualityName | null {
  const normalized = String(value ?? "").trim().toLowerCase();
  return isServedQualityName(normalized) ? normalized : null;
}

function isServedQualityName(value: string): value is ServedQualityName {
  return (SERVED_QUALITIES as readonly string[]).includes(value);
}

function servedQualityLabel(value: ServedQualityName, t: Dictionary): string {
  switch (value) {
    case "premium":
      return t.routing.poolQualityPremium;
    case "balanced":
      return t.routing.poolQualityBalanced;
    default:
      return t.routing.poolQualityEconomy;
  }
}

function isTierName(value: unknown): value is TierName {
  return typeof value === "string" && TIERS.includes(value as TierName);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringifyDraftValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

function parseBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return ["1", "true", "yes", "y"].includes(value.trim().toLowerCase());
  if (typeof value === "number") return value !== 0;
  return false;
}
