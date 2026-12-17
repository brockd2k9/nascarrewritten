"use client";

import { useFieldError, useFieldValue, useFormState } from "./form-context";

interface Base {
  name: string;
  label: string;
  hint?: string;
  required?: boolean;
  className?: string;
}

function Wrap({ name, label, hint, required, className, children }: Base & { children: React.ReactNode }) {
  const error = useFieldError(name);
  return (
    <label className={`block ${className ?? ""}`}>
      <span className="display text-xs font-semibold tracking-wider text-ink-2">
        {label}
        {required && <span className="text-red"> *</span>}
      </span>
      <div className="mt-1">{children}</div>
      {error ? (
        <span className="block text-xs text-red mt-0.5">{error}</span>
      ) : hint ? (
        <span className="block text-xs text-ink-3 mt-0.5">{hint}</span>
      ) : null}
    </label>
  );
}

export function TextField(
  props: Base & { defaultValue?: string | number | null; placeholder?: string; type?: "text" | "email" | "password" | "date"; inputMode?: "numeric" | "decimal" },
) {
  const value = useFieldValue(props.name, props.defaultValue == null ? "" : String(props.defaultValue));
  const error = useFieldError(props.name);
  return (
    <Wrap {...props}>
      <input
        name={props.name}
        type={props.type ?? "text"}
        defaultValue={value}
        placeholder={props.placeholder}
        inputMode={props.inputMode}
        className="field-input num"
        aria-invalid={error ? true : undefined}
      />
    </Wrap>
  );
}

/** Numbers are text inputs: blank means unknown, and we never coerce blank to 0. */
export function NumberField(props: Base & { defaultValue?: string | number | null; decimal?: boolean; placeholder?: string }) {
  return <TextField {...props} inputMode={props.decimal ? "decimal" : "numeric"} placeholder={props.placeholder ?? "Unknown"} />;
}

/** Accepts YYYY, YYYY-MM or YYYY-MM-DD; the precision is stored with the date. */
export function PartialDateField(props: Base & { defaultValue?: string | null }) {
  return <TextField {...props} placeholder="YYYY, YYYY-MM or YYYY-MM-DD" hint={props.hint ?? "Enter only what is known. Blank = unknown."} />;
}

export function TextArea(props: Base & { defaultValue?: string | null; rows?: number; mono?: boolean }) {
  const value = useFieldValue(props.name, props.defaultValue);
  const error = useFieldError(props.name);
  return (
    <Wrap {...props}>
      <textarea
        name={props.name}
        defaultValue={value}
        rows={props.rows ?? 4}
        className={`field-input ${props.mono ? "font-mono text-sm" : ""}`}
        aria-invalid={error ? true : undefined}
      />
    </Wrap>
  );
}

export interface Option {
  value: string;
  label: string;
}

export function Select(props: Base & { options: Option[]; defaultValue?: string | null; placeholder?: string }) {
  const value = useFieldValue(props.name, props.defaultValue);
  const error = useFieldError(props.name);
  return (
    <Wrap {...props}>
      <select name={props.name} defaultValue={value} className="field-input" aria-invalid={error ? true : undefined}>
        {props.placeholder !== undefined && <option value="">{props.placeholder}</option>}
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Wrap>
  );
}

export function Checkbox({ name, label, hint, defaultChecked }: { name: string; label: string; hint?: string; defaultChecked?: boolean }) {
  const state = useFormState();
  const checked = state.values && state.submission ? state.values[name] === "on" : !!defaultChecked;
  const error = useFieldError(name);
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-1 accent-red" />
      <span>
        <span className="font-semibold">{label}</span>
        {hint && <span className="block text-xs text-ink-3">{hint}</span>}
        {error && <span className="block text-xs text-red">{error}</span>}
      </span>
    </label>
  );
}

export function CheckboxGroup({ name, label, options, defaultValues }: { name: string; label: string; options: Option[]; defaultValues?: string[] }) {
  const state = useFormState();
  const selected = new Set(
    state.values && state.submission ? ((state.values[name] as string[] | undefined) ?? []) : (defaultValues ?? []),
  );
  return (
    <fieldset>
      <legend className="display text-xs font-semibold tracking-wider text-ink-2">{label}</legend>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {options.map((o) => (
          <label key={o.value} className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" name={`${name}[]`} value={o.value} defaultChecked={selected.has(o.value)} className="accent-red" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Hidden({ name, value }: { name: string; value: string }) {
  return <input type="hidden" name={name} value={value} />;
}

/** Lays fields out in a responsive grid. */
export function FieldRow({ children, cols = 2 }: { children: React.ReactNode; cols?: 2 | 3 | 4 }) {
  const c = cols === 4 ? "md:grid-cols-4" : cols === 3 ? "md:grid-cols-3" : "md:grid-cols-2";
  return <div className={`grid gap-4 ${c}`}>{children}</div>;
}

export function Fieldset({ legend, children }: { legend: string; children: React.ReactNode }) {
  return (
    <fieldset className="border border-rule p-4 space-y-4 bg-paper">
      <legend className="display font-bold tracking-wider px-1 text-sm">{legend}</legend>
      {children}
    </fieldset>
  );
}
