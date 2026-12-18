import type { Part } from "./japanese.ts";

export function islandLine(
  line: string,
  parts: Part[] | undefined,
  title: string,
  artist: string,
) {
  if (!line)
    return {
      text: [title, artist].filter(Boolean).join(" · "),
      parts: undefined,
    };
  return {
    text: line,
    parts:
      parts?.map((part) => part.text).join("") === line ? parts : undefined,
  };
}
