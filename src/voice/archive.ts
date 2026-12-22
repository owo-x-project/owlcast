type File = { name: string; body: Uint8Array<ArrayBuffer> };

/** tar.gz の中のふつうのファイルを順に返す。フォルダとリンクは飛ばす。 */
export async function* untar(gzip: ReadableStream<Uint8Array<ArrayBuffer>>): AsyncGenerator<File> {
  const reader = gzip.pipeThrough(new DecompressionStream("gzip")).getReader();
  let rest = new Uint8Array(0);
  async function take(size: number) {
    const out = new Uint8Array(size);
    let at = 0;
    while (at < size) {
      if (rest.length === 0) {
        const { done, value } = await reader.read();
        if (done) throw new Error("tar が途中で切れています");
        rest = value;
      }
      const part = rest.subarray(0, size - at);
      out.set(part, at);
      at += part.length;
      rest = rest.subarray(part.length);
    }
    return out;
  }
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes).replace(/\0.*$/s, "");
  try {
    while (true) {
      const head = await take(512);
      if (head[0] === 0) return;
      const size = parseInt(text(head.subarray(124, 136)), 8);
      const body = await take(Math.ceil(size / 512) * 512);
      const [name, type, prefix] = [[0, 100], [156, 157], [345, 500]].map(([a, b]) =>
        text(head.subarray(a, b))
      );
      if (type === "0" || type === "") {
        yield { name: prefix ? `${prefix}/${name}` : name, body: body.subarray(0, size) };
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
