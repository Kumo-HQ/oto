<script lang="ts">
  export let sources: string[];
  export let kind: "cover" | "thumbnail" | "mini" | "card";
  export let pixel = false;
  export let sampleCover: ((data: Uint8ClampedArray) => void) | undefined =
    undefined;
  let index = 0;
  $: identity = JSON.stringify(sources);
  $: if (identity) index = 0;
  function loaded(img: HTMLImageElement) {
    if ((!pixel && !sampleCover) || img.src.startsWith("blob:")) return;
    const c = document.createElement("canvas");
    const size = { cover: 96, mini: 22, thumbnail: 19, card: 64 }[kind];
    c.width = c.height = pixel ? size : 32;
    const g = c.getContext("2d");
    if (!g) return;
    g.drawImage(img, 0, 0, c.width, c.height);
    if (sampleCover && img.isConnected)
      sampleCover(g.getImageData(0, 0, c.width, c.height).data);
    if (pixel && img.naturalWidth > size)
      c.toBlob((blob) => {
        if (!blob || !img.isConnected) return;
        const url = URL.createObjectURL(blob);
        const release = () => URL.revokeObjectURL(url);
        img.addEventListener("load", release, { once: true });
        img.addEventListener("error", release, { once: true });
        img.src = url;
      });
  }
</script>

{#key identity + index + pixel}
  <img
    class={kind}
    class:pixel
    class:placeholder={sources[index] === "/oto.png"}
    loading={kind === "thumbnail" || kind === "card" ? "lazy" : "eager"}
    crossorigin="anonymous"
    src={sources[index]}
    alt={kind === "cover" ? "Album artwork" : ""}
    onload={(e) => loaded(e.currentTarget as HTMLImageElement)}
    onerror={() => {
      if (index + 1 < sources.length) index++;
    }}
  />
{/key}

<style>
  img.card {
    display: block;
    width: 100%;
    aspect-ratio: 1;
    object-fit: cover;
    border-radius: inherit;
  }
  img.placeholder {
    background: #301e29;
    object-fit: contain;
    padding: 12%;
    image-rendering: pixelated;
  }
  img.thumbnail {
    display: block;
    width: 38px;
    height: 38px;
    border-radius: 5px;
    object-fit: cover;
    flex: none;
  }
  img.thumbnail.placeholder,
  img.mini.placeholder {
    padding: 4px;
  }
</style>
