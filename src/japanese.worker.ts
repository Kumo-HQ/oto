/// <reference types="vite/client" />
import kuromoji, { type Tokenizer } from "@faanau/kuromoji";
import { annotate, spoken } from "./japanese";
// Serve gzip bytes as binary assets so the browser leaves decompression to Kuromoji.
if (!import.meta.env.DEV) {
  const fetchAsset = self.fetch.bind(self);
  self.fetch = (input, init) =>
    fetchAsset(
      typeof input === "string" && input.startsWith("/japanese/dict/")
        ? input.replace(/\.gz$/, ".bin")
        : input,
      init,
    );
}
const dictionary = new Promise<Tokenizer>((resolve, reject) => {
  kuromoji
    .builder({
      dicPath: import.meta.env.DEV
        ? "/node_modules/@faanau/kuromoji/dict"
        : "/japanese/dict",
    })
    .build((err, t) => (err ? reject(err) : resolve(t)));
});
self.onmessage = async ({ data: { title, texts, id } }) => {
  try {
    const tokenizer = await dictionary;
    const parse = (s: string) => annotate(s, (v) => tokenizer.tokenize(v));
    const lines = texts.map(parse);
    self.postMessage({
      id,
      result: {
        title,
        lines,
        kana: spoken(parse(title)),
        search: lines.map(spoken).join(" "),
      },
    });
  } catch {
    self.postMessage({ id });
  }
};
