export const STATUS_TONE: Record<string, "ok" | "warn" | "bad" | "muted" | "ink"> = {
  UPLOADED: "muted",
  ANALYZED: "warn",
  COMMITTED: "ok",
  FAILED: "bad",
  CANCELLED: "muted",
  ROLLED_BACK: "ink",
};

export const STATUS_LABEL: Record<string, string> = {
  UPLOADED: "uploaded — not analysed",
  ANALYZED: "dry run ready — awaiting approval",
  COMMITTED: "committed",
  FAILED: "failed — nothing written",
  CANCELLED: "cancelled",
  ROLLED_BACK: "rolled back",
};
