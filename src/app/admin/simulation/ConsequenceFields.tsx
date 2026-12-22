import { TextArea, TextField } from "@/components/admin/fields";

export interface ConsequenceDefaults {
  title?: string;
  whatHappened?: string;
  rationale?: string;
  immediateEffects?: string | null;
  futureEffects?: string | null;
  editorialNotes?: string | null;
  affectedYears?: number[];
  payload?: unknown;
}

/** The review fields every consequence carries. */
export function ConsequenceFields({ d }: { d?: ConsequenceDefaults }) {
  return (
    <>
      <TextField name="title" label="Title" required defaultValue={d?.title} />
      <TextArea name="whatHappened" label="1. What happened" required rows={3} defaultValue={d?.whatHappened} />
      <TextArea name="rationale" label="2. Why it is proposed" required rows={3} defaultValue={d?.rationale} />
      <TextArea name="immediateEffects" label="4. Immediate effects" rows={2} defaultValue={d?.immediateEffects} />
      <TextArea name="futureEffects" label="5. Potential future effects" rows={2} defaultValue={d?.futureEffects} />
      <TextField name="affectedYears" label="6. Seasons affected" required defaultValue={d?.affectedYears?.join(", ")} placeholder="1987, 1988" />
      <TextArea name="editorialNotes" label="8. Editorial content to review" rows={2} defaultValue={d?.editorialNotes} />
      <TextArea
        name="payload"
        label="Change to apply on approval (JSON)"
        rows={4}
        mono
        defaultValue={d?.payload ? JSON.stringify(d.payload, null, 2) : ""}
        hint='Only for relationship changes, new relationships, rating changes and lineup changes (made on the Silly Season page). Example rating change: {"subjectType":"DRIVER","subjectId":"…","attribute":"confidence","value":62,"seasonFrom":1988}. Other kinds become a proposed decision in Decisions & Divergence.'
      />
    </>
  );
}
