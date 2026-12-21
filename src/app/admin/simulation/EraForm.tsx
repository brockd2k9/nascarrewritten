import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, TextArea, TextField } from "@/components/admin/fields";
import type { ActionState } from "@/lib/validation/form";
import { ERA_SETTINGS, type EraSettings } from "@/simulation/era";

const BASIS = [
  { value: "DOCUMENTED", label: "Documented" },
  { value: "ESTIMATED", label: "Estimated" },
  { value: "ALTERNATE_HISTORY", label: "Alternate history" },
];

/** An era and its settings. Every setting may be left unknown. */
export function EraForm({
  action,
  era,
}: {
  action: (p: ActionState, fd: FormData) => Promise<ActionState>;
  era?: { name: string; startYear: number; endYear: number; notes: string | null; settings: EraSettings };
}) {
  const s = era?.settings ?? {};
  const str = (key: string) => {
    const v = s[key]?.value;
    if (v === undefined || v === null) return "";
    if (typeof v === "boolean") return v ? "yes" : "no";
    return String(v);
  };
  return (
    <AdminForm action={action} submitLabel={era ? "Save era" : "Create era"} reasonField={!!era}>
      <FieldRow cols={3}>
        <TextField name="name" label="Name" required defaultValue={era?.name} />
        <NumberField name="startYear" label="First season" required defaultValue={era?.startYear} />
        <NumberField name="endYear" label="Last season" required defaultValue={era?.endYear} />
      </FieldRow>
      <TextArea name="notes" label="Notes and sources" rows={3} defaultValue={era?.notes} />
      <p className="text-sm text-ink-2">
        Leave a setting blank when it is not known. The engine then uses the model&apos;s neutral default and lists it among the run&apos;s simulation
        assumptions. Estimated and alternate-history values need a note saying why. Do not enter precise technical specifications unless they are documented.
      </p>
      <table className="agate" aria-label="Era settings">
        <thead><tr><th>Setting</th><th>Value</th><th>Basis</th><th>Note</th></tr></thead>
        <tbody>
          {ERA_SETTINGS.map((d) => (
            <tr key={d.key}>
              <td className="align-top">
                <span className="font-semibold">{d.label}</span>
                {!d.used && <span className="text-xs text-ink-3"> (documentation)</span>}
                <div className="text-xs text-ink-3">{d.help}{d.kind === "scale" ? " 1–100." : d.kind === "number" ? ` ${d.min}–${d.max}.` : ""}{d.used && ` Model default if unknown: ${String(d.default)}.`}</div>
              </td>
              <td className="align-top w-40">
                {d.kind === "choice" ? (
                  <select name={`s_${d.key}`} defaultValue={str(d.key)} className="field-input"><option value="">Unknown</option>{d.choices.map((c) => <option key={c} value={c}>{c.toLowerCase().replace(/_/g, " ")}</option>)}</select>
                ) : d.kind === "boolean" ? (
                  <select name={`s_${d.key}`} defaultValue={str(d.key)} className="field-input"><option value="">Unknown</option><option value="yes">Yes</option><option value="no">No</option></select>
                ) : d.kind === "text" ? (
                  <textarea name={`s_${d.key}`} defaultValue={str(d.key)} rows={2} className="field-input" />
                ) : (
                  <input name={`s_${d.key}`} defaultValue={str(d.key)} inputMode="decimal" placeholder="Unknown" className="field-input num" />
                )}
              </td>
              <td className="align-top w-40">
                <select name={`b_${d.key}`} defaultValue={s[d.key]?.basis ?? "ESTIMATED"} className="field-input">{BASIS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}</select>
              </td>
              <td className="align-top"><input name={`n_${d.key}`} defaultValue={s[d.key]?.note ?? ""} className="field-input" /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </AdminForm>
  );
}
