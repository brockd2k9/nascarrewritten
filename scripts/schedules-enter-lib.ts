/** Shared by the schedule loaders. */
/** "Ebenezer "Slick" Smith Jr." and "Jim Clark (Texas)" into the fields of a Person. */
export function personName(name: string) {
  const place = /\s*\(([^)]+)\)$/.exec(name);
  let rest = place ? name.slice(0, place.index) : name;
  const nick = /\s"([^"]+)"/.exec(rest);
  if (nick) rest = rest.replace(nick[0], "");
  const suffix = /,?\s(Jr\.?|Sr\.?|II|III|IV)$/.exec(rest);
  if (suffix) rest = rest.slice(0, suffix.index);
  const words = rest.trim().split(/\s+/);
  const particle = words.findIndex((w, i) => i > 0 && /^(Van|Von|De|Del|La|Le|St\.?)$/i.test(w));
  const at = particle > 0 ? particle : words.length - 1;
  return {
    firstName: words.slice(0, at).join(" ") || words[at]!,
    lastName: words.slice(at).join(" "),
    suffix: suffix ? suffix[1]!.replace(/^(Jr|Sr)$/, "$1.") : null,
    nickname: nick?.[1] ?? null,
    notes: place ? `Listed as "${name}" to tell this driver from another of the same name.` : null,
  };
}

