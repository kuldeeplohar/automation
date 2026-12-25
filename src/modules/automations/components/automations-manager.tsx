"use client";

import { OctagonX, Play, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useT } from "@/shared/i18n/i18n-provider";
import type { MessageKey } from "@/shared/i18n/messages";
import type { ActionResult, ErrorBody } from "@/shared/result";
import { Alert } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { cn } from "@/shared/ui/cn";
import { ErrorNotice } from "@/shared/ui/error-notice";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { Section } from "@/shared/ui/section";
import { ACTION_TYPES, MATCH_MODES, TRIGGER_TYPES, type Action, type ActionType, type MatchMode, type SimulationResult, type TriggerType } from "../domain/automation";
import type { RuleInput } from "../schemas/automation.schemas";

export interface RuleView {
  id: string;
  accountId: string;
  name: string;
  trigger: { type: TriggerType; keywords: string[]; match: MatchMode; postIds: string[] };
  conditions: { workingHours: { days: number[]; start: string; end: string } | null; oncePerContact: boolean };
  actions: Action[];
  enabled: boolean;
  priority: number;
}

interface SettingsView {
  stopped: boolean;
  optOutWords: string[];
  humanPauseHours: number;
  disclosureText: string;
  disclosureGapHours: number;
  perAccountPerMinute: number;
  humanAgentTagApproved: boolean;
  knowledgeBase: string;
}

interface Props {
  rules: RuleView[];
  accounts: Array<{ id: string; label: string; platform: "FACEBOOK" | "INSTAGRAM"; locked: string | null }>;
  runs: Array<{ id: string; ruleName: string; result: string; reason: string; at: string }>;
  settings: SettingsView;
  actions: {
    save: (input: RuleInput) => Promise<ActionResult<{ id: string; conflicts: Array<{ id: string; name: string }> }>>;
    remove: (id: string) => Promise<ActionResult<undefined>>;
    simulate: (input: { rule: RuleInput; kind: "message" | "comment"; text: string; isFirstMessage: boolean }) => Promise<ActionResult<SimulationResult>>;
    saveSettings: (input: Record<string, unknown>) => Promise<ActionResult<undefined>>;
    setStopped: (stopped: boolean) => Promise<ActionResult<undefined>>;
  };
}

const select = "block min-h-11 w-full rounded-md border border-input bg-surface px-3 text-base sm:text-sm";
const area = "block w-full rounded-md border border-input bg-surface p-3 text-base sm:text-sm";

function blank(accountId: string): RuleView {
  return { id: "", accountId, name: "", trigger: { type: "MESSAGE_KEYWORD", keywords: [], match: "ANY", postIds: [] }, conditions: { workingHours: null, oncePerContact: false }, actions: [{ type: "SEND_TEXT", text: "" }], enabled: true, priority: 100 };
}

export function AutomationsManager({ rules, accounts, runs, settings, actions }: Props) {
  const t = useT();
  const router = useRouter();
  const [editing, setEditing] = useState<RuleView | null>(rules[0] ?? (accounts[0] ? blank(accounts[0].id) : null));
  const [keywordsText, setKeywordsText] = useState(editing?.trigger.keywords.join(", ") ?? "");
  const [sample, setSample] = useState("");
  const [sim, setSim] = useState<SimulationResult | null>(null);
  const [conflicts, setConflicts] = useState<Array<{ id: string; name: string }>>([]);
  const [s, setS] = useState({ ...settings, optOutText: settings.optOutWords.join(", ") });
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<ErrorBody["error"] | null>(null);
  const fe = error?.fieldErrors ?? {};
  const dayNames = t("autopilot.dayNames").split(",");

  const pick = (r: RuleView) => {
    setEditing(r);
    setKeywordsText(r.trigger.keywords.join(", "));
    setSim(null);
    setConflicts([]);
    setError(null);
  };

  const toInput = (r: RuleView): RuleInput => ({
    ruleId: r.id || null,
    accountId: r.accountId,
    name: r.name,
    trigger: { ...r.trigger, keywords: keywordsText.split(",").map((x) => x.trim()).filter(Boolean) },
    conditions: r.conditions,
    actions: r.actions.map((a) => ({ type: a.type, text: a.text ?? null, mediaId: a.mediaId ?? null, tag: a.tag ?? null })),
    enabled: r.enabled,
    priority: r.priority,
  });

  const upd = (patch: Partial<RuleView>) => setEditing((cur) => (cur ? { ...cur, ...patch } : cur));
  const updAction = (i: number, patch: Partial<Action>) => setEditing((cur) => (cur ? { ...cur, actions: cur.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) } : cur));
  const isComment = editing?.trigger.type === "COMMENT_KEYWORD";
  const account = accounts.find((a) => a.id === editing?.accountId);
  const firstText = editing?.actions.find((a) => a.text)?.text ?? "";

  return (
    <div className="space-y-6">
      {settings.stopped ? (
        <Alert tone="danger" title={t("automations.stoppedBanner")}>
          <Button className="mt-2" size="sm" onClick={() => startTransition(async () => void ((await actions.setStopped(false)).ok && router.refresh()))}>
            <Play aria-hidden /> {t("automations.resumeAll")}
          </Button>
        </Alert>
      ) : (
        <Button variant="danger" onClick={() => startTransition(async () => void ((await actions.setStopped(true)).ok && router.refresh()))}>
          <OctagonX aria-hidden /> {t("automations.stopAll")}
        </Button>
      )}

      <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)_18rem]">
        <aside className="space-y-2">
          <Button block variant="secondary" disabled={!accounts.length} onClick={() => accounts[0] && pick(blank(accounts[0].id))}>
            <Plus aria-hidden /> {t("automations.new")}
          </Button>
          <ul className="space-y-1">
            {rules.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => pick(r)} className={cn("flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-3 text-left text-sm", editing?.id === r.id ? "bg-accent-soft font-medium" : "hover:bg-surface-muted")}>
                  <span className="truncate">{r.name}</span>
                  {!r.enabled ? <Badge>off</Badge> : null}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        {editing ? (
          <div className="min-w-0 space-y-4">
            <ErrorNotice error={error && !error.fieldErrors ? error : null} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="r-name" label={t("automations.name")} error={fe.name?.[0]}>
                <Input id="r-name" value={editing.name} onChange={(e) => upd({ name: e.target.value })} />
              </Field>
              <Field id="r-account" label={t("automations.account")}>
                <select id="r-account" className={select} value={editing.accountId} onChange={(e) => upd({ accountId: e.target.value })}>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {account?.locked && isComment ? <Alert tone="warning">{`${t("automations.locked")}: ${account.locked}`}</Alert> : null}
            <fieldset className="space-y-3 rounded-md border border-border p-3">
              <legend className="px-1 text-sm font-medium">{t("automations.trigger")}</legend>
              <select aria-label={t("automations.trigger")} className={select} value={editing.trigger.type} onChange={(e) => upd({ trigger: { ...editing.trigger, type: e.target.value as TriggerType } })}>
                {TRIGGER_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(`automations.trg_${x}` as MessageKey)}
                  </option>
                ))}
              </select>
              {editing.trigger.type === "MESSAGE_KEYWORD" || isComment ? (
                <>
                  <Field id="r-kw" label={t("automations.keywords")} hint={t("automations.keywordsHint")} error={fe["trigger.keywords"]?.[0]}>
                    <Input id="r-kw" value={keywordsText} onChange={(e) => setKeywordsText(e.target.value)} />
                  </Field>
                  <select aria-label={t("automations.match")} className={select} value={editing.trigger.match} onChange={(e) => upd({ trigger: { ...editing.trigger, match: e.target.value as MatchMode } })}>
                    {MATCH_MODES.map((m) => (
                      <option key={m} value={m}>
                        {t(`automations.m_${m}` as MessageKey)}
                      </option>
                    ))}
                  </select>
                </>
              ) : null}
              {isComment ? (
                <Field id="r-posts" label={t("automations.posts")}>
                  <Input id="r-posts" value={editing.trigger.postIds.join(", ")} onChange={(e) => upd({ trigger: { ...editing.trigger, postIds: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) } })} />
                </Field>
              ) : null}
            </fieldset>

            <fieldset className="space-y-3 rounded-md border border-border p-3">
              <legend className="px-1 text-sm font-medium">{t("automations.conditions")}</legend>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={!!editing.conditions.workingHours} onChange={(e) => upd({ conditions: { ...editing.conditions, workingHours: e.target.checked ? { days: [0, 1, 2, 3, 4, 5], start: "09:00", end: "18:00" } : null } })} />
                {t("automations.workingHours")}
              </label>
              {editing.conditions.workingHours ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1">
                    {dayNames.map((d, i) => {
                      const wh = editing.conditions.workingHours!;
                      const on = wh.days.includes(i);
                      return (
                        <Button key={d} size="sm" variant={on ? "primary" : "secondary"} aria-pressed={on} onClick={() => upd({ conditions: { ...editing.conditions, workingHours: { ...wh, days: on ? wh.days.filter((x) => x !== i) : [...wh.days, i] } } })}>
                          {d}
                        </Button>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    <Input aria-label={t("automations.from")} type="time" value={editing.conditions.workingHours.start} onChange={(e) => upd({ conditions: { ...editing.conditions, workingHours: { ...editing.conditions.workingHours!, start: e.target.value } } })} />
                    <Input aria-label={t("automations.to")} type="time" value={editing.conditions.workingHours.end} onChange={(e) => upd({ conditions: { ...editing.conditions, workingHours: { ...editing.conditions.workingHours!, end: e.target.value } } })} />
                  </div>
                </div>
              ) : null}
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={editing.conditions.oncePerContact} onChange={(e) => upd({ conditions: { ...editing.conditions, oncePerContact: e.target.checked } })} />
                {t("automations.oncePerContact")}
              </label>
            </fieldset>

            <fieldset className="space-y-3 rounded-md border border-border p-3">
              <legend className="px-1 text-sm font-medium">{t("automations.actions")}</legend>
              {editing.actions.map((a, i) => (
                <div key={i} className="space-y-2 border-b border-border pb-3 last:border-0">
                  <div className="flex gap-2">
                    <select aria-label={t("automations.actions")} className={select} value={a.type} onChange={(e) => updAction(i, { type: e.target.value as ActionType })}>
                      {ACTION_TYPES.filter((x) => (isComment ? !["SEND_TEXT", "SEND_IMAGE", "AI_REPLY"].includes(x) : !["PUBLIC_REPLY", "PRIVATE_REPLY"].includes(x))).map((x) => (
                        <option key={x} value={x}>
                          {t(`automations.act_${x}` as MessageKey)}
                        </option>
                      ))}
                    </select>
                    <Button variant="ghost" size="icon" aria-label={t("automations.remove")} onClick={() => upd({ actions: editing.actions.filter((_, j) => j !== i) })}>
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                  {["SEND_TEXT", "PUBLIC_REPLY", "PRIVATE_REPLY", "NOTIFY_TEAM"].includes(a.type) ? (
                    <textarea aria-label={t(`automations.act_${a.type}` as MessageKey)} rows={3} className={area} value={a.text ?? ""} onChange={(e) => updAction(i, { text: e.target.value })} />
                  ) : null}
                  {a.type === "SEND_IMAGE" ? <Input aria-label="Media ID" value={a.mediaId ?? ""} onChange={(e) => updAction(i, { mediaId: e.target.value })} /> : null}
                  {a.type === "ADD_TAG" ? <Input aria-label={t("inbox.tags")} value={a.tag ?? ""} onChange={(e) => updAction(i, { tag: e.target.value })} /> : null}
                  {Object.entries(fe)
                    .filter(([k]) => k.startsWith(`actions.${i}`))
                    .map(([k, v]) => (
                      <p key={k} className="text-sm text-danger">
                        {v[0]}
                      </p>
                    ))}
                </div>
              ))}
              {editing.actions.length < 5 ? (
                <Button size="sm" variant="secondary" onClick={() => upd({ actions: [...editing.actions, { type: isComment ? "PUBLIC_REPLY" : "SEND_TEXT", text: "" }] })}>
                  <Plus aria-hidden /> {t("automations.addAction")}
                </Button>
              ) : null}
            </fieldset>

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={editing.enabled} onChange={(e) => upd({ enabled: e.target.checked })} />
                {t("automations.enabled")}
              </label>
              <label className="flex items-center gap-2 text-sm">
                {t("automations.priority")}
                <Input type="number" min={0} max={1000} className="w-24" value={editing.priority} onChange={(e) => upd({ priority: Number(e.target.value) })} />
              </label>
            </div>
            {conflicts.length ? <Alert tone="warning">{`${t("automations.conflicts")}: ${conflicts.map((c) => c.name).join(", ")}`}</Alert> : null}
            <div className="flex flex-wrap gap-2">
              <Button
                loading={pending}
                onClick={() =>
                  startTransition(async () => {
                    setError(null);
                    const res = await actions.save(toInput(editing));
                    if (res.ok) {
                      setConflicts(res.data.conflicts);
                      upd({ id: res.data.id });
                      router.refresh();
                    } else setError(res.error);
                  })
                }
              >
                {t("automations.save")}
              </Button>
              {editing.id ? (
                <Button variant="ghost" disabled={pending} onClick={() => startTransition(async () => void ((await actions.remove(editing.id)).ok && (setEditing(null), router.refresh())))}>
                  <Trash2 aria-hidden /> {t("automations.delete")}
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("composer.noAccounts")}</p>
        )}

        <aside className="space-y-4">
          <div className="mx-auto w-full max-w-[18rem] rounded-[2rem] border-4 border-foreground/80 bg-background p-3" aria-label={t("automations.preview")}>
            <p className="mb-2 text-center text-xs text-muted-foreground">{account?.label ?? ""}</p>
            <div className="space-y-2 text-sm">
              <p className="max-w-[85%] rounded-lg bg-surface-muted px-3 py-2">{sample || keywordsText.split(",")[0] || "Hi!"}</p>
              {firstText ? (
                <p className="ml-auto max-w-[85%] rounded-lg bg-accent px-3 py-2 whitespace-pre-wrap text-accent-foreground">{sim?.actions[0]?.preview ?? firstText}</p>
              ) : null}
            </div>
          </div>
          {editing ? (
            <div className="space-y-2 rounded-md border border-border p-3">
              <p className="text-sm font-medium">{t("automations.test")}</p>
              <Input aria-label={t("automations.testText")} placeholder={t("automations.testText")} value={sample} onChange={(e) => setSample(e.target.value)} />
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    setError(null);
                    const res = await actions.simulate({ rule: toInput(editing), kind: isComment ? "comment" : "message", text: sample, isFirstMessage: editing.trigger.type === "FIRST_MESSAGE" });
                    if (res.ok) setSim(res.data);
                    else setError(res.error);
                  })
                }
              >
                {t("automations.testRun")}
              </Button>
              {sim ? (
                <div className="space-y-1 text-sm" aria-live="polite">
                  <Badge tone={sim.matched ? "success" : "neutral"}>{sim.matched ? t("automations.matched") : t("automations.notMatched")}</Badge>
                  <p className="text-muted-foreground">{sim.reason}</p>
                  {sim.actions.flatMap((a) => a.notes).map((n) => (
                    <p key={n} className="text-xs text-muted-foreground">
                      • {n}
                    </p>
                  ))}
                  {sim.conflicts.length ? <p className="text-xs text-warning-soft-foreground">{`${t("automations.conflicts")}: ${sim.conflicts.map((c) => c.name).join(", ")}`}</p> : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </aside>
      </div>

      <Section id="runs" title={t("automations.runs")}>
        {runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("automations.noRuns")}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border bg-surface text-sm">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <Badge tone={r.result === "FIRED" ? "success" : r.result === "FAILED" ? "danger" : "neutral"}>{r.result}</Badge>
                <span className="font-medium">{r.ruleName}</span>
                <span className="text-muted-foreground">{r.reason}</span>
                <span className="ml-auto text-xs text-muted-foreground">{r.at}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="settings" title={t("automations.settings")}>
        <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
          <Field id="s-optout" label={t("automations.optOutWords")} hint={t("automations.optOutHint")} className="sm:col-span-2">
            <Input id="s-optout" value={s.optOutText} onChange={(e) => setS({ ...s, optOutText: e.target.value })} />
          </Field>
          <Field id="s-disclosure" label={t("automations.disclosure")} className="sm:col-span-2" error={fe.disclosureText?.[0]}>
            <Input id="s-disclosure" value={s.disclosureText} onChange={(e) => setS({ ...s, disclosureText: e.target.value })} />
          </Field>
          <Field id="s-pause" label={t("automations.humanPause")}>
            <Input id="s-pause" type="number" min={1} max={168} value={s.humanPauseHours} onChange={(e) => setS({ ...s, humanPauseHours: Number(e.target.value) })} />
          </Field>
          <Field id="s-gap" label={t("automations.disclosureGap")}>
            <Input id="s-gap" type="number" min={1} max={720} value={s.disclosureGapHours} onChange={(e) => setS({ ...s, disclosureGapHours: Number(e.target.value) })} />
          </Field>
          <Field id="s-rate" label={t("automations.rate")}>
            <Input id="s-rate" type="number" min={1} max={60} value={s.perAccountPerMinute} onChange={(e) => setS({ ...s, perAccountPerMinute: Number(e.target.value) })} />
          </Field>
          <label className="flex min-h-11 items-center gap-2 self-end text-sm">
            <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={s.humanAgentTagApproved} onChange={(e) => setS({ ...s, humanAgentTagApproved: e.target.checked })} />
            {t("automations.humanTagApproved")}
          </label>
          <Field id="s-kb" label={t("automations.knowledge")} hint={t("automations.knowledgeHint")} className="sm:col-span-2">
            <textarea id="s-kb" rows={5} className={area} value={s.knowledgeBase} onChange={(e) => setS({ ...s, knowledgeBase: e.target.value })} />
          </Field>
        </div>
        <Button
          className="mt-4"
          loading={pending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const res = await actions.saveSettings({
                optOutWords: s.optOutText.split(",").map((x) => x.trim()).filter(Boolean),
                humanPauseHours: s.humanPauseHours,
                disclosureText: s.disclosureText,
                disclosureGapHours: s.disclosureGapHours,
                perAccountPerMinute: s.perAccountPerMinute,
                humanAgentTagApproved: s.humanAgentTagApproved,
                knowledgeBase: s.knowledgeBase,
              });
              if (res.ok) router.refresh();
              else setError(res.error);
            })
          }
        >
          {t("automations.saveSettings")}
        </Button>
      </Section>
    </div>
  );
}
