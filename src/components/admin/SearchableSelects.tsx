"use client";

import { useEffect } from "react";

/**
 * Makes every long drop-down in the admin searchable: type part of a name and
 * pick from the matches. The original <select> stays in the form (hidden), so
 * forms submit exactly as before; choosing a match sets the select's value
 * and fires its normal change event.
 *
 * Applies to single-choice selects with more than MIN_OPTIONS options. A
 * select can opt out with data-plain-select.
 */
const MIN_OPTIONS = 15;
const MAX_SHOWN = 80;
const DONE = "data-ss";
/** Pages can change a select's value in code without an event; these keep the boxes in step. */
const syncers = new Set<() => void>();

/** Lower-case, accents removed, punctuation as spaces. */
const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9#.]+/g, " ").trim();

function enhance(select: HTMLSelectElement) {
  select.setAttribute(DONE, "1");
  const wrap = document.createElement("div");
  wrap.className = "ss-wrap";
  const input = document.createElement("input");
  input.type = "text";
  input.className = select.className || "field-input";
  input.classList.add("ss-input");
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.autocomplete = "off";
  input.spellcheck = false;
  const list = document.createElement("ul");
  list.className = "ss-list";
  list.setAttribute("role", "listbox");
  list.id = `ss-${Math.random().toString(36).slice(2)}`;
  list.hidden = true;
  input.setAttribute("aria-controls", list.id);
  wrap.append(input, list);
  select.after(wrap);

  // A <label> for the select now names the search box: its text before the select
  // (a label wrapping the select would otherwise read out every option).
  const label = select.labels?.[0] ?? null;
  let labelText = "";
  if (label) {
    for (const node of label.childNodes) {
      if (node === select || (node instanceof Element && node.contains(select))) break;
      labelText += node.textContent ?? "";
    }
    labelText = labelText.replace(/\s+/g, " ").replace(/\s*\*$/, "").trim();
  }
  input.setAttribute("aria-label", labelText || select.getAttribute("aria-label") || select.name);
  label?.addEventListener("click", (e) => {
    if (wrap.contains(e.target as Node)) return;
    e.preventDefault();
    input.focus();
  });

  let items: { value: string; text: string; group: string; key: string; disabled: boolean }[] = [];
  const read = () => {
    items = [...select.options].map((o) => {
      const group = o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : "";
      const text = o.textContent?.trim() ?? "";
      // "Last, First" also matches "First Last".
      const flipped = text.includes(",") ? text.split(",").reverse().join(" ") : "";
      return { value: o.value, text, group, key: norm(`${text} ${flipped} ${group}`), disabled: o.disabled };
    });
  };
  const current = () => select.options[select.selectedIndex];
  const showCurrent = () => {
    const o = current();
    input.value = o && o.value !== "" ? (o.textContent?.trim() ?? "") : "";
    input.placeholder = o && o.value === "" ? (o.textContent?.trim() || "Type to search") : "Type to search";
    input.disabled = select.disabled;
    input.required = select.required;
    if (select.getAttribute("aria-invalid") === "true") input.setAttribute("aria-invalid", "true");
  };

  let shown: typeof items = [];
  let active = -1;
  const close = () => {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  };
  const paint = () => {
    list.replaceChildren(
      ...shown.map((it, i) => {
        const li = document.createElement("li");
        li.id = `${list.id}-${i}`;
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(i === active));
        if (it.disabled) li.setAttribute("aria-disabled", "true");
        li.className = "ss-item";
        li.textContent = it.text || "—";
        if (it.group) {
          const g = document.createElement("span");
          g.className = "ss-group";
          g.textContent = it.group;
          li.append(g);
        }
        li.addEventListener("mousedown", (e) => {
          e.preventDefault(); // keep focus in the box
          choose(it);
        });
        return li;
      }),
    );
    if (shown.length === 0) {
      const li = document.createElement("li");
      li.className = "ss-empty";
      li.textContent = "No match";
      list.append(li);
    }
    if (active >= 0) {
      input.setAttribute("aria-activedescendant", `${list.id}-${active}`);
      list.children[active]?.scrollIntoView({ block: "nearest" });
    }
  };
  const open = (query: string) => {
    read();
    const words = norm(query).split(" ").filter(Boolean);
    const all = words.length ? items.filter((it) => words.every((w) => it.key.includes(w))) : items;
    // Names that start with what was typed come first.
    if (words.length) {
      const q = norm(query);
      all.sort((a, b) => Number(!norm(a.text).startsWith(q)) - Number(!norm(b.text).startsWith(q)));
    }
    shown = all.slice(0, MAX_SHOWN);
    active = words.length && shown.length ? 0 : shown.findIndex((it) => it.value === select.value);
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    paint();
  };
  const choose = (it: (typeof items)[number]) => {
    if (it.disabled) return;
    if (select.value !== it.value) {
      select.value = it.value;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    showCurrent();
    close();
  };

  input.addEventListener("focus", () => {
    input.select();
    open("");
  });
  input.addEventListener("input", () => open(input.value));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (list.hidden) return open("");
      if (!shown.length) return;
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
      paint();
    } else if (e.key === "Enter") {
      if (!list.hidden) {
        e.preventDefault(); // choosing, not submitting the form
        if (active >= 0 && shown[active]) choose(shown[active]!);
      }
    } else if (e.key === "Escape") {
      if (!list.hidden) {
        e.preventDefault();
        showCurrent();
        close();
      }
    }
  });
  input.addEventListener("blur", () => {
    // Typed text that was not chosen does not change the value.
    showCurrent();
    close();
  });

  // Keep the box in step when the page changes the select itself.
  select.addEventListener("change", showCurrent);
  select.form?.addEventListener("reset", () => setTimeout(showCurrent));
  new MutationObserver(showCurrent).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "required", "aria-invalid"] });
  // A required, empty select cannot show its own message while hidden.
  select.addEventListener("invalid", (e) => {
    e.preventDefault();
    input.setAttribute("aria-invalid", "true");
    input.focus();
  });
  select.addEventListener("change", () => input.removeAttribute("aria-invalid"));

  let lastIndex = select.selectedIndex;
  const sync = () => {
    if (!select.isConnected) {
      wrap.remove();
      syncers.delete(sync);
      return;
    }
    if (select.selectedIndex !== lastIndex && document.activeElement !== input) {
      lastIndex = select.selectedIndex;
      showCurrent();
    }
  };
  syncers.add(sync);
  select.addEventListener("change", () => (lastIndex = select.selectedIndex));

  read();
  showCurrent();
}

function scan(root: ParentNode) {
  root.querySelectorAll<HTMLSelectElement>(`select:not([${DONE}]):not([multiple]):not([data-plain-select]):not(.grid-cell):not([data-col])`).forEach((s) => {
    if (s.options.length > MIN_OPTIONS && s.isConnected) enhance(s);
  });
}

export function SearchableSelects() {
  useEffect(() => {
    scan(document);
    let queued = false;
    const mo = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        scan(document);
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
    const timer = setInterval(() => syncers.forEach((f) => f()), 400);
    return () => {
      mo.disconnect();
      clearInterval(timer);
    };
  }, []);
  return null;
}
