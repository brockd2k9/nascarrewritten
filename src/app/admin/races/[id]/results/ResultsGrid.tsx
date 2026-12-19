"use client";

import { useActionState, useMemo, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { initialActionState, type ActionState } from "@/lib/validation/form";
import { NON_STARTER_STATUSES, RESULT_STATUSES, STATUS_LABELS, type ResultStatus } from "@/lib/validation/results";
import type { QuickResult } from "./actions";

export interface Option {
  id: string;
  label: string;
}
export interface ModelOption extends Option {
  manufacturerId: string;
}

/** A row as the grid edits it: every value is the text in the cell. */
export interface GridRow {
  key: string;
  id: string | null;
  finishPosition: string;
  startPosition: string;
  qualifyingPosition: string;
  driverId: string | null;
  driverText: string;
  substituteForId: string | null;
  substituteText: string;
  carNumber: string;
  teamId: string | null;
  teamText: string;
  manufacturerId: string;
  carModelId: string;
  crewChiefId: string | null;
  crewChiefText: string;
  qualifyingSpeedMph: string;
  lapsCompleted: string;
  lapsLed: string;
  /** "yes" / "no" / "" = not documented (used when the count is unknown). */
  ledLap: "" | "yes" | "no";
  entryOutcome: ResultStatus;
  finishStatusText: string;
  prizeMoney: string;
  pointsEligible: boolean;
  sponsor: string;
  notes: string;
  /** Calculated by the engine for saved rows (display only). */
  points: string;
}

type TextCol = Exclude<keyof GridRow, "key" | "id" | "driverId" | "substituteForId" | "teamId" | "crewChiefId" | "pointsEligible" | "entryOutcome" | "points" | "ledLap">;

const COLS = [
  "finishPosition",
  "startPosition",
  "driverText",
  "substituteText",
  "carNumber",
  "teamText",
  "manufacturerId",
  "carModelId",
  "crewChiefText",
  "qualifyingPosition",
  "qualifyingSpeedMph",
  "lapsCompleted",
  "lapsLed",
  "ledLap",
  "entryOutcome",
  "finishStatusText",
  "prizeMoney",
  "pointsEligible",
  "sponsor",
  "notes",
] as const;
type Col = (typeof COLS)[number];

/** Field name (server) behind each column, for error highlighting. */
const SERVER_FIELD: Partial<Record<Col, string>> = {
  driverText: "driverId",
  substituteText: "substituteForId",
  teamText: "teamId",
  crewChiefText: "crewChiefId",
};

let counter = 0;
const newKey = () => `new-${Date.now()}-${++counter}`;

export function emptyRow(): GridRow {
  return {
    key: newKey(),
    id: null,
    finishPosition: "",
    startPosition: "",
    qualifyingPosition: "",
    driverId: null,
    driverText: "",
    substituteForId: null,
    substituteText: "",
    carNumber: "",
    teamId: null,
    teamText: "",
    manufacturerId: "",
    carModelId: "",
    crewChiefId: null,
    crewChiefText: "",
    qualifyingSpeedMph: "",
    lapsCompleted: "",
    lapsLed: "",
    ledLap: "",
    entryOutcome: "FINISHED",
    finishStatusText: "",
    prizeMoney: "",
    pointsEligible: true,
    sponsor: "",
    notes: "",
    points: "",
  };
}

const isStarterStatus = (s: ResultStatus) => !NON_STARTER_STATUSES.has(s);

function SaveButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn" disabled={pending}>
      {pending ? "Saving…" : label}
    </button>
  );
}

export function ResultsGrid({
  action,
  initialRows,
  people,
  teams,
  manufacturers,
  models,
  published,
  locked,
  quickDriver,
  quickTeam,
}: {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>;
  initialRows: GridRow[];
  people: Option[];
  teams: Option[];
  manufacturers: Option[];
  models: ModelOption[];
  published: boolean;
  locked: boolean;
  quickDriver: (first: string, last: string) => Promise<QuickResult>;
  quickTeam: (name: string) => Promise<QuickResult>;
}) {
  const [rows, setRows] = useState<GridRow[]>(initialRows.length ? initialRows : [emptyRow()]);
  const [peopleOpts, setPeopleOpts] = useState(people);
  const [teamOpts, setTeamOpts] = useState(teams);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkField, setBulkField] = useState<string>("entryOutcome");
  const [bulkValue, setBulkValue] = useState<string>("");
  const [note, setNote] = useState<string | null>(null);
  const [state, formAction] = useActionState(action, initialActionState);
  const formRef = useRef<HTMLFormElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const dirty = useRef(false);

  const personByLabel = useMemo(() => new Map(peopleOpts.map((o) => [o.label, o.id])), [peopleOpts]);
  const teamByLabel = useMemo(() => new Map(teamOpts.map((o) => [o.label, o.id])), [teamOpts]);

  const update = (key: string, patch: Partial<GridRow>) => {
    dirty.current = true;
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const setCell = (r: GridRow, col: Col, value: string | boolean) => {
    const patch: Partial<GridRow> = { [col]: value } as Partial<GridRow>;
    if (col === "driverText") patch.driverId = personByLabel.get(String(value)) ?? null;
    if (col === "substituteText") patch.substituteForId = personByLabel.get(String(value)) ?? null;
    if (col === "crewChiefText") patch.crewChiefId = personByLabel.get(String(value)) ?? null;
    if (col === "teamText") patch.teamId = teamByLabel.get(String(value)) ?? null;
    if (col === "manufacturerId" && r.carModelId && models.find((m) => m.id === r.carModelId)?.manufacturerId !== value) patch.carModelId = "";
    if (col === "carModelId" && value) {
      const m = models.find((x) => x.id === value);
      if (m) patch.manufacturerId = m.manufacturerId;
    }
    if (col === "entryOutcome" && NON_STARTER_STATUSES.has(String(value))) {
      // Non-starters have no start, finish, laps or laps led.
      Object.assign(patch, { startPosition: "", finishPosition: "", lapsCompleted: "", lapsLed: "", ledLap: "" });
    }
    update(r.key, patch);
  };

  const focusCell = (row: number, col: string) => {
    requestAnimationFrame(() => {
      const el = tableRef.current?.querySelector<HTMLElement>(`[data-row="${row}"][data-col="${col}"]`);
      el?.focus();
      if (el instanceof HTMLInputElement) el.select();
    });
  };

  const insertRow = (at: number) => {
    dirty.current = true;
    setRows((rs) => [...rs.slice(0, at), emptyRow(), ...rs.slice(at)]);
  };
  const removeRow = (index: number) => {
    dirty.current = true;
    setRows((rs) => (rs.length === 1 ? [emptyRow()] : rs.filter((_, i) => i !== index)));
  };
  const moveRow = (index: number, delta: number) => {
    const to = index + delta;
    if (to < 0 || to >= rows.length) return;
    dirty.current = true;
    setRows((rs) => {
      const copy = [...rs];
      const [r] = copy.splice(index, 1);
      copy.splice(to, 0, r!);
      return copy;
    });
    return to;
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTableElement>) => {
    const t = e.target as HTMLElement;
    const row = Number(t.dataset.row);
    const col = t.dataset.col;
    if (!col || Number.isNaN(row)) return;
    if (e.key === "Enter" && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const next = row + (e.shiftKey ? -1 : 1);
      if (next >= rows.length) insertRow(rows.length);
      if (next >= 0) focusCell(next, col);
    } else if (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const to = moveRow(row, e.key === "ArrowDown" ? 1 : -1);
      if (to !== undefined) focusCell(to, col);
    } else if (e.altKey && (e.key === "n" || e.key === "N" || e.key === "Insert")) {
      e.preventDefault();
      insertRow(row + 1);
      focusCell(row + 1, "finishPosition");
    } else if (e.altKey && (e.key === "Backspace" || e.key === "Delete")) {
      e.preventDefault();
      removeRow(row);
      focusCell(Math.max(0, row - 1), col);
    }
  };

  const onFormKey = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      formRef.current?.requestSubmit();
    }
  };

  // ── Bulk tools
  const sortByFinish = () => {
    dirty.current = true;
    setRows((rs) =>
      [...rs].sort((a, b) => {
        const fa = a.finishPosition ? Number(a.finishPosition) : Infinity;
        const fb = b.finishPosition ? Number(b.finishPosition) : Infinity;
        if (fa !== fb) return fa - fb;
        return Number(isStarterStatus(b.entryOutcome)) - Number(isStarterStatus(a.entryOutcome));
      }),
    );
  };
  const numberFinishes = () => {
    dirty.current = true;
    let n = 0;
    setRows((rs) => rs.map((r) => (isStarterStatus(r.entryOutcome) ? { ...r, finishPosition: String(++n) } : r)));
    setNote(`Finish positions 1–${rows.filter((r) => isStarterStatus(r.entryOutcome)).length} assigned in row order to every starter.`);
  };
  const startsFromQualifying = () => {
    dirty.current = true;
    setRows((rs) => rs.map((r) => (isStarterStatus(r.entryOutcome) && !r.startPosition && r.qualifyingPosition ? { ...r, startPosition: r.qualifyingPosition } : r)));
  };
  const applyBulk = () => {
    if (selected.size === 0) return setNote("Tick the rows to change first.");
    rows.forEach((r) => {
      if (!selected.has(r.key)) return;
      if (bulkField === "pointsEligible") setCell(r, "pointsEligible", bulkValue === "yes");
      else setCell(r, bulkField as Col, bulkValue);
    });
    setNote(`Applied to ${selected.size} row${selected.size === 1 ? "" : "s"}.`);
  };
  const deleteSelected = () => {
    if (selected.size === 0) return;
    if (!window.confirm(`Remove ${selected.size} row(s) from the grid? (Nothing is deleted until you save.)`)) return;
    dirty.current = true;
    setRows((rs) => {
      const left = rs.filter((r) => !selected.has(r.key));
      return left.length ? left : [emptyRow()];
    });
    setSelected(new Set());
  };

  const createDriver = async (r: GridRow, which: "driver" | "substitute" | "crewChief") => {
    const text = which === "driver" ? r.driverText : which === "substitute" ? r.substituteText : r.crewChiefText;
    const parts = text.trim().split(/\s+/);
    const last = parts.length > 1 ? parts.pop()! : "";
    const first = parts.join(" ");
    if (!window.confirm(`Create a new person "${first} ${last}" in the database?`)) return;
    const res = await quickDriver(first, last);
    if (!res.ok) return setNote(res.message);
    setPeopleOpts((o) => [...o, { id: res.id, label: res.label }]);
    if (which === "driver") update(r.key, { driverId: res.id, driverText: res.label });
    if (which === "substitute") update(r.key, { substituteForId: res.id, substituteText: res.label });
    if (which === "crewChief") update(r.key, { crewChiefId: res.id, crewChiefText: res.label });
    setNote(`Created ${res.label}.`);
  };
  const createTeam = async (r: GridRow) => {
    if (!window.confirm(`Create a new team "${r.teamText.trim()}" in the database?`)) return;
    const res = await quickTeam(r.teamText.trim());
    if (!res.ok) return setNote(res.message);
    setTeamOpts((o) => [...o, { id: res.id, label: res.label }]);
    update(r.key, { teamId: res.id, teamText: res.label });
    setNote(`Created team ${res.label}.`);
  };

  const payload = JSON.stringify(
    rows.map((r) => ({
      id: r.id,
      finishPosition: r.finishPosition,
      startPosition: r.startPosition,
      qualifyingPosition: r.qualifyingPosition,
      driverId: r.driverId ?? "",
      recordedDriverName: r.driverId ? "" : r.driverText,
      substituteForId: r.substituteForId ?? "",
      carNumber: r.carNumber,
      teamId: r.teamId ?? "",
      manufacturerId: r.manufacturerId,
      carModelId: r.carModelId,
      crewChiefId: r.crewChiefId ?? "",
      sponsor: r.sponsor,
      qualifyingSpeedMph: r.qualifyingSpeedMph,
      lapsCompleted: r.lapsCompleted,
      lapsLed: r.lapsLed,
      ledLap: r.ledLap,
      entryOutcome: r.entryOutcome,
      finishStatusText: r.finishStatusText,
      prizeMoney: r.prizeMoney,
      pointsEligible: r.pointsEligible,
      notes: r.notes,
    })),
  );

  const err = (i: number, col: Col) => state.fieldErrors?.[`rows.${i}.${SERVER_FIELD[col] ?? col}`]?.[0];
  const starters = rows.filter((r) => isStarterStatus(r.entryOutcome)).length;

  const text = (r: GridRow, i: number, col: TextCol, width: string, opts: { list?: string; align?: "r"; placeholder?: string } = {}) => {
    const e = err(i, col as Col);
    const disabled = (col === "startPosition" || col === "finishPosition" || col === "lapsCompleted" || col === "lapsLed") && !isStarterStatus(r.entryOutcome);
    return (
      <input
        data-row={i}
        data-col={col}
        value={r[col]}
        list={opts.list}
        disabled={disabled}
        placeholder={opts.placeholder}
        onChange={(ev) => setCell(r, col as Col, ev.target.value)}
        aria-invalid={e ? true : undefined}
        title={e}
        aria-label={`${col} row ${i + 1}`}
        className={`grid-cell ${width} ${opts.align === "r" ? "text-right num" : ""}`}
      />
    );
  };
  const unresolved = (textValue: string, id: string | null) => textValue.trim() !== "" && !id;

  return (
    <form ref={formRef} action={formAction} onKeyDown={onFormKey} onSubmit={() => (dirty.current = false)} className="space-y-3">
      <input type="hidden" name="rows" value={payload} />
      {state.message && (
        <div role={state.ok ? "status" : "alert"} className={`border-l-4 px-3 py-2 text-sm whitespace-pre-line ${state.ok ? "border-ok bg-ok/10" : "border-red bg-red/10 text-red-2"}`}>
          {state.message}
        </div>
      )}
      {note && (
        <div role="status" className="border-l-4 border-ink-3 bg-paper-2 px-3 py-1.5 text-sm flex justify-between">
          <span>{note}</span>
          <button type="button" className="text-ink-3" onClick={() => setNote(null)} aria-label="Dismiss">×</button>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2 text-sm">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => { insertRow(rows.length); focusCell(rows.length, "finishPosition"); }}>+ Add row</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={sortByFinish}>Sort by finish</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={numberFinishes}>Number finishes in row order</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={startsFromQualifying}>Fill blank starts from qualifying</button>
        <span className="mx-2 h-6 border-l border-rule" />
        <label className="flex items-center gap-1">
          <span className="display text-xs tracking-wider text-ink-3">Bulk edit</span>
          <select className="field-input py-0.5! w-auto!" value={bulkField} onChange={(e) => { setBulkField(e.target.value); setBulkValue(""); }} aria-label="Bulk edit field">
            <option value="entryOutcome">Status</option>
            <option value="manufacturerId">Manufacturer</option>
            <option value="lapsCompleted">Laps completed</option>
            <option value="finishStatusText">Reason / status text</option>
            <option value="prizeMoney">Prize money</option>
            <option value="sponsor">Sponsor</option>
            <option value="pointsEligible">Points eligible</option>
          </select>
        </label>
        {bulkField === "entryOutcome" ? (
          <select className="field-input py-0.5! w-auto!" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} aria-label="Bulk value">
            <option value="">— choose —</option>
            {RESULT_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
        ) : bulkField === "manufacturerId" ? (
          <select className="field-input py-0.5! w-auto!" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} aria-label="Bulk value">
            <option value="">— unknown —</option>
            {manufacturers.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        ) : bulkField === "pointsEligible" ? (
          <select className="field-input py-0.5! w-auto!" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} aria-label="Bulk value">
            <option value="yes">Eligible</option>
            <option value="no">Not eligible</option>
          </select>
        ) : (
          <input className="field-input py-0.5! w-32!" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} aria-label="Bulk value" placeholder="value (blank = unknown)" />
        )}
        <button type="button" className="btn btn-secondary btn-sm" onClick={applyBulk}>Apply to {selected.size} selected</button>
        <button type="button" className="btn btn-danger btn-sm" onClick={deleteSelected} disabled={selected.size === 0}>Remove selected</button>
      </div>

      <datalist id="dl-people">{peopleOpts.map((o) => <option key={o.id} value={o.label} />)}</datalist>
      <datalist id="dl-teams">{teamOpts.map((o) => <option key={o.id} value={o.label} />)}</datalist>

      <div className="overflow-x-auto border border-ink">
        <table ref={tableRef} onKeyDown={onKeyDown} className="results-grid">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label="Select all rows"
                  checked={selected.size === rows.length && rows.length > 0}
                  onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.key)) : new Set())}
                />
              </th>
              <th>Row</th><th>Fin</th><th>St</th><th>Driver (credited starter)</th><th>Sub. for</th><th>Car</th><th>Team</th><th>Make</th><th>Model</th>
              <th>Crew chief</th><th>Q pos</th><th>Q speed</th><th>Laps</th><th>Led</th><th title="Documented as leading at least one lap, when the count is unknown">Led a lap?</th><th>Status</th><th>Reason</th><th>Prize $</th><th>Pts elig.</th><th>Points</th>
              <th>Sponsor</th><th>Notes</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const filteredModels = models.filter((m) => !r.manufacturerId || m.manufacturerId === r.manufacturerId);
              const statusErr = err(i, "entryOutcome");
              return (
                <tr key={r.key} className={selected.has(r.key) ? "bg-gold-2/20" : !isStarterStatus(r.entryOutcome) ? "bg-paper-2" : undefined}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select row ${i + 1}`}
                      checked={selected.has(r.key)}
                      onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(r.key); else n.delete(r.key); return n; })}
                    />
                  </td>
                  <td className="text-ink-3 num text-right pr-1">{i + 1}</td>
                  <td>{text(r, i, "finishPosition", "w-12", { align: "r" })}</td>
                  <td>{text(r, i, "startPosition", "w-12", { align: "r" })}</td>
                  <td className="whitespace-nowrap">
                    {text(r, i, "driverText", "w-48", { list: "dl-people", placeholder: "type to search" })}
                    {unresolved(r.driverText, r.driverId) && (
                      <span className="block text-[0.65rem] text-warn">
                        Not in database — saved as recorded name.{" "}
                        <button type="button" className="link" onClick={() => createDriver(r, "driver")}>Create driver</button>
                      </span>
                    )}
                  </td>
                  <td>
                    {text(r, i, "substituteText", "w-36", { list: "dl-people" })}
                    {unresolved(r.substituteText, r.substituteForId) && (
                      <button type="button" className="block link text-[0.65rem]" onClick={() => createDriver(r, "substitute")}>Create person</button>
                    )}
                  </td>
                  <td>{text(r, i, "carNumber", "w-12")}</td>
                  <td>
                    {text(r, i, "teamText", "w-40", { list: "dl-teams" })}
                    {unresolved(r.teamText, r.teamId) && (
                      <button type="button" className="block link text-[0.65rem]" onClick={() => createTeam(r)}>Create team</button>
                    )}
                  </td>
                  <td>
                    <select data-row={i} data-col="manufacturerId" value={r.manufacturerId} onChange={(e) => setCell(r, "manufacturerId", e.target.value)} className="grid-cell w-28" aria-label={`Manufacturer row ${i + 1}`}>
                      <option value="">—</option>
                      {manufacturers.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </select>
                  </td>
                  <td>
                    <select data-row={i} data-col="carModelId" value={r.carModelId} onChange={(e) => setCell(r, "carModelId", e.target.value)} className="grid-cell w-32" aria-label={`Car model row ${i + 1}`} aria-invalid={err(i, "carModelId") ? true : undefined}>
                      <option value="">—</option>
                      {filteredModels.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </select>
                  </td>
                  <td>
                    {text(r, i, "crewChiefText", "w-36", { list: "dl-people" })}
                    {unresolved(r.crewChiefText, r.crewChiefId) && (
                      <button type="button" className="block link text-[0.65rem]" onClick={() => createDriver(r, "crewChief")}>Create person</button>
                    )}
                  </td>
                  <td>{text(r, i, "qualifyingPosition", "w-12", { align: "r" })}</td>
                  <td>{text(r, i, "qualifyingSpeedMph", "w-20", { align: "r" })}</td>
                  <td>{text(r, i, "lapsCompleted", "w-14", { align: "r" })}</td>
                  <td>{text(r, i, "lapsLed", "w-12", { align: "r" })}</td>
                  <td>
                    <select data-row={i} data-col="ledLap" value={r.ledLap} disabled={!isStarterStatus(r.entryOutcome)} onChange={(e) => setCell(r, "ledLap", e.target.value)} className="grid-cell w-20" aria-label={`Led a lap row ${i + 1}`} aria-invalid={err(i, "ledLap") ? true : undefined} title={err(i, "ledLap") ?? "Blank = not documented (never read as no)"}>
                      <option value="">—</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </td>
                  <td>
                    <select data-row={i} data-col="entryOutcome" value={r.entryOutcome} onChange={(e) => setCell(r, "entryOutcome", e.target.value)} className="grid-cell w-36" aria-label={`Status row ${i + 1}`} aria-invalid={statusErr ? true : undefined} title={statusErr}>
                      {RESULT_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                    </select>
                  </td>
                  <td>{text(r, i, "finishStatusText", "w-28", { placeholder: "e.g. engine" })}</td>
                  <td>{text(r, i, "prizeMoney", "w-20", { align: "r" })}</td>
                  <td className="text-center">
                    <input type="checkbox" data-row={i} data-col="pointsEligible" checked={r.pointsEligible} onChange={(e) => setCell(r, "pointsEligible", e.target.checked)} aria-label={`Points eligible row ${i + 1}`} />
                  </td>
                  <td className="num text-right px-1 text-ink-2" title="Calculated by the statistics engine after saving">{r.id ? r.points || "—" : "…"}</td>
                  <td>{text(r, i, "sponsor", "w-36")}</td>
                  <td>{text(r, i, "notes", "w-40")}</td>
                  <td className="whitespace-nowrap">
                    <button type="button" className="grid-btn" onClick={() => moveRow(i, -1)} aria-label={`Move row ${i + 1} up`} title="Move up (Alt+↑)">↑</button>
                    <button type="button" className="grid-btn" onClick={() => moveRow(i, 1)} aria-label={`Move row ${i + 1} down`} title="Move down (Alt+↓)">↓</button>
                    <button type="button" className="grid-btn" onClick={() => insertRow(i + 1)} aria-label={`Insert row after ${i + 1}`} title="Insert row below (Alt+N)">+</button>
                    <button type="button" className="grid-btn text-red" onClick={() => removeRow(i)} aria-label={`Remove row ${i + 1}`} title="Remove row (Alt+Backspace)">×</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-3">
        {rows.length} rows · {starters} starters. Keyboard: Tab / Shift+Tab across, Enter / Shift+Enter down and up (Enter on the last row adds one),
        Alt+↑ / Alt+↓ move a row, Alt+N insert a row, Alt+Backspace remove a row, Ctrl+S save. Blank cells are saved as unknown, never as zero.
        Points are calculated by the statistics engine from the season&apos;s points system — they cannot be typed in.
      </p>
      {published && (
        <label className="block max-w-2xl">
          <span className="display text-xs font-semibold tracking-wider text-ink-2">Reason for the correction (required — these results are published)</span>
          <input name="_reason" className="field-input mt-1" placeholder="e.g. Corrected finishing order per official box score" aria-invalid={state.fieldErrors?._reason ? true : undefined} />
          {state.fieldErrors?._reason && <span className="text-xs text-red">{state.fieldErrors._reason[0]}</span>}
        </label>
      )}
      <div className="flex items-center gap-3">
        <SaveButton label={published ? "Save correction & recalculate" : "Save draft"} />
        {locked && <span className="text-sm text-red">The season is locked — saving will be refused.</span>}
      </div>
    </form>
  );
}
