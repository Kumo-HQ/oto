export type Tags = Record<string, string[]>;
export type Aliases = Record<string, string>;
export const keyOf = (text: string) =>
  text.trim().normalize("NFKC").toLowerCase();
export function cleanTags(names: string[], aliases: Aliases = {}) {
  const result = new Map<string, string>();
  for (const name of names) {
    const key = keyOf(name);
    if (!key) continue;
    const target = Object.hasOwn(aliases, key) ? aliases[key] : name.trim();
    if (!result.has(keyOf(target))) result.set(keyOf(target), target);
  }
  return Array.from(result.values());
}
export function renameTag(
  tags: Tags,
  aliases: Aliases,
  source: string,
  value: string,
) {
  const from = keyOf(source),
    to = keyOf(value);
  const links = Object.fromEntries(
    Object.entries(aliases)
      .filter(([alias]) => alias !== to)
      .map(([alias, tag]) => [alias, keyOf(tag) === from ? value.trim() : tag]),
  );
  if (from !== to) links[from] = value.trim();
  return {
    tags: Object.fromEntries(
      Object.entries(tags).map(([id, names]) => [
        id,
        cleanTags(
          names.map((n) => (keyOf(n) === from ? value : n)),
          links,
        ),
      ]),
    ),
    aliases: links as Aliases,
  };
}
export function updateTags(
  tags: Tags,
  aliases: Aliases,
  ids: string[],
  name: string,
  remove: boolean,
) {
  const next = { ...tags },
    target = cleanTags([name], aliases)[0];
  if (!target) return next;
  for (const id of ids) {
    const names = tags[id] || [];
    next[id] = remove
      ? names.filter((n) => keyOf(n) !== keyOf(target))
      : cleanTags([...names, target]);
  }
  return next;
}

export function resolveFilter<T extends { include: string; exclude: string }>(
  rule: T,
  aliases: Aliases,
) {
  if (!rule || !Object.keys(aliases).length) return rule;
  const resolve = (text: string) =>
    cleanTags(text.split(","), aliases).join(", ");
  return {
    ...rule,
    include: resolve(rule.include),
    exclude: resolve(rule.exclude),
  };
}
