import Link from "next/link";
import type { Finding, Ref } from "@/canon/continuity";
import { STAGE_LABEL, type Stage, type StepState } from "@/canon/stages";
import { Pill } from "./ui";

export function StagePill({ stage }: { stage: Stage }) {
  const tone = stage === "COMPLETE" ? "ok" : stage === "NOT_STARTED" ? "muted" : stage === "VERIFICATION" || stage === "EDITORIAL" ? "warn" : "ink";
  return <Pill tone={tone}>{STAGE_LABEL[stage]}</Pill>;
}

const MARK: Record<StepState, { ch: string; cls: string; label: string }> = {
  done: { ch: "■", cls: "text-ok", label: "done" },
  partial: { ch: "◧", cls: "text-warn", label: "partly done" },
  todo: { ch: "□", cls: "text-ink-3", label: "not done" },
  blocked: { ch: "✕", cls: "text-red", label: "conflict" },
};

export function StepMark({ state, title }: { state: StepState; title?: string }) {
  const m = MARK[state];
  return (
    <span className={`${m.cls} font-mono`} title={title ? `${title}: ${m.label}` : m.label} aria-label={title ? `${title}: ${m.label}` : m.label}>
      {m.ch}
    </span>
  );
}

export function StepLegend() {
  return (
    <p className="text-xs text-ink-3">
      {(Object.keys(MARK) as StepState[]).map((k) => (
        <span key={k} className="mr-3">
          <StepMark state={k} /> {MARK[k].label}
        </span>
      ))}
    </p>
  );
}

export function LevelPill({ level }: { level: Finding["level"] }) {
  return <Pill tone={level === "error" ? "bad" : level === "warning" ? "warn" : "muted"}>{level}</Pill>;
}

export function DecisionPill({ decision }: { decision: string }) {
  return <Pill tone={decision === "APPROVED" ? "ok" : decision === "REJECTED" ? "bad" : "warn"}>{decision.toLowerCase()}</Pill>;
}

export const CONFIDENCE_LABEL: Record<string, string> = {
  VERIFIED: "Verified",
  SINGLE_SOURCE: "Single source",
  CONFLICTING: "Conflicting",
  UNVERIFIED: "Unverified",
  ALTERNATE_HISTORY: "Deliberate alternate history",
};

export function ConfidencePill({ confidence }: { confidence: string }) {
  const tone = confidence === "VERIFIED" ? "ok" : confidence === "CONFLICTING" ? "bad" : confidence === "ALTERNATE_HISTORY" ? "ink" : "warn";
  return <Pill tone={tone}>{CONFIDENCE_LABEL[confidence] ?? confidence}</Pill>;
}

const REF_HREF: Partial<Record<Ref["kind"], (id: string) => string>> = {
  person: (id) => `/admin/people/${id}`,
  team: (id) => `/admin/teams/${id}`,
  track: (id) => `/admin/tracks/${id}`,
  manufacturer: (id) => `/admin/manufacturers/${id}`,
  race: (id) => `/admin/races/${id}`,
  season: (id) => `/admin/seasons/${id}`,
  divergence: (id) => `/admin/divergence/${id}`,
  content: (id) => `/admin/content/${id}`,
  storyline: (id) => `/admin/storylines/${id}`,
};

export function RefLinks({ refs }: { refs: Ref[] }) {
  return (
    <span className="text-xs">
      {refs.map((r, i) => {
        const href = REF_HREF[r.kind]?.(r.id);
        return (
          <span key={`${r.kind}${r.id}`}>
            {i > 0 && " · "}
            {href ? <Link className="link" href={href}>{r.label}</Link> : r.label}
          </span>
        );
      })}
    </span>
  );
}

export const STORYLINE_KIND_LABEL: Record<string, string> = { RIVALRY: "Rivalry", STORYLINE: "Storyline", DEVELOPMENT: "Development" };
