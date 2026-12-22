// owldex-impl: voice.no-extra-install
import type { Speaker } from "../model/types.ts";
import { VERSIONS } from "./fetch.ts";

export type Synthesizer = {
  /** 24 kHz、モノラルの音を返す */
  speak(text: string, speaker: Speaker): Int16Array;
  /** speak が返す音の数。合成しないので、ずっと速い */
  samples(text: string, speaker: Speaker): number;
  close(): void;
};

export const STYLES: Record<Speaker, number> = { metan: 2, zundamon: 3 };

export const QUERY = {
  speedScale: 1.5,
  intonationScale: 1.1,
  prePhonemeLength: 0.05,
  postPhonemeLength: 0.08,
};

const SYMBOLS = {
  voicevox_onnxruntime_load_once: {
    parameters: [{ struct: ["pointer"] }, "buffer"],
    result: "i32",
  },
  voicevox_open_jtalk_rc_new: { parameters: ["buffer", "buffer"], result: "i32" },
  voicevox_open_jtalk_rc_delete: { parameters: ["pointer"], result: "void" },
  voicevox_synthesizer_new: {
    parameters: ["pointer", "pointer", { struct: ["i32", "u16"] }, "buffer"],
    result: "i32",
  },
  voicevox_synthesizer_delete: { parameters: ["pointer"], result: "void" },
  voicevox_voice_model_file_open: { parameters: ["buffer", "buffer"], result: "i32" },
  voicevox_voice_model_file_delete: { parameters: ["pointer"], result: "void" },
  voicevox_synthesizer_load_voice_model: {
    parameters: ["pointer", "pointer", { struct: ["i32"] }],
    result: "i32",
  },
  voicevox_synthesizer_create_audio_query: {
    parameters: ["pointer", "buffer", "u32", "buffer"],
    result: "i32",
  },
  voicevox_synthesizer_synthesis: {
    parameters: ["pointer", "buffer", "u32", { struct: ["bool"] }, "buffer", "buffer"],
    result: "i32",
  },
  voicevox_string_free: { parameters: ["pointer"], result: "void" },
  voicevox_bytes_free: { parameters: ["pointer"], result: "void" },
  voicevox_error_result_to_message: { parameters: ["i32"], result: "pointer" },
} as const;

const FILES = {
  linux: ["libvoicevox_core.so", `libvoicevox_onnxruntime.so.${VERSIONS.onnxruntime}`],
  darwin: ["libvoicevox_core.dylib", `libvoicevox_onnxruntime.${VERSIONS.onnxruntime}.dylib`],
  windows: ["voicevox_core.dll", "voicevox_onnxruntime.dll"],
};

type Mora = { consonant_length: number | null; vowel_length: number; pitch: number };
type Query = typeof QUERY & {
  accent_phrases: { moras: Mora[]; pause_mora: Mora | null; is_interrogative: boolean }[];
};
/** VOICEVOX は、音ごとに 256 サンプルのコマの数へ丸めてから合成する。声のある疑問の句には 0.15 秒を足す */
function samplesOf(query: Query): number {
  const lengths = query.accent_phrases.flatMap(({ moras, pause_mora, is_interrogative }) => [
    ...moras.flatMap((mora) => [mora.consonant_length ?? 0, mora.vowel_length]),
    is_interrogative && moras.at(-1)!.pitch > 0 ? 0.15 : 0,
    pause_mora?.vowel_length ?? 0,
  ]);
  return 256 *
    [query.prePhonemeLength, ...lengths, query.postPhonemeLength]
      .map((length) => Math.round(Math.round(length * 24000 / 256) / query.speedScale))
      .reduce((sum, frames) => sum + frames);
}

const cString = (text: string) => new TextEncoder().encode(`${text}\0`);

/**
 * dir は fetchVoicevox が返した場所。
 * threads は、合成に使うスレッドの数。0 なら VOICEVOX に任せ、すべてのコアを使う。
 * 数を変えても長さは同じだが、波形がわずかに変わるので、配る声を作るときは変えない
 */
export function openSynthesizer(dir: string, threads = 0): Synthesizer {
  const [core, onnxruntime] = FILES[Deno.build.os as keyof typeof FILES];
  const library = Deno.dlopen(`${dir}/core-${VERSIONS.core}/lib/${core}`, SYMBOLS);
  const c = library.symbols;

  function check(code: number, doing: string) {
    if (code === 0) return;
    const message = c.voicevox_error_result_to_message(code);
    throw new Error(
      `VOICEVOX で${doing}できませんでした：${
        message ? Deno.UnsafePointerView.getCString(message) : code
      }`,
    );
  }
  /** C の側が書き込むポインター 1 つ分の場所を渡し、書き込まれたものを返す */
  function out(doing: string, call: (slot: BigUint64Array<ArrayBuffer>) => number) {
    const slot = new BigUint64Array(1);
    check(call(slot), doing);
    return Deno.UnsafePointer.create(slot[0]);
  }

  const runtime = out("ONNX Runtime を用意", (slot) => {
    const path = cString(`${dir}/onnxruntime-${VERSIONS.onnxruntime}/lib/${onnxruntime}`);
    const options = BigUint64Array.of(Deno.UnsafePointer.value(Deno.UnsafePointer.of(path)));
    return c.voicevox_onnxruntime_load_once(options, slot);
  });
  const dictionary = out(
    "辞書を用意",
    (slot) =>
      c.voicevox_open_jtalk_rc_new(cString(`${dir}/dictionary-${VERSIONS.dictionary}`), slot),
  );
  // 1 は CPU を使う
  const synthesizer = out(
    "音声合成を用意",
    (slot) =>
      c.voicevox_synthesizer_new(
        runtime,
        dictionary,
        new Uint8Array(Int32Array.of(1, threads).buffer),
        slot,
      ),
  );
  const model = out(
    "音声モデルを用意",
    (slot) =>
      c.voicevox_voice_model_file_open(cString(`${dir}/model-${VERSIONS.model}/0.vvm`), slot),
  );
  check(
    c.voicevox_synthesizer_load_voice_model(synthesizer, model, Int32Array.of(0)),
    "音声モデルを用意",
  );
  c.voicevox_voice_model_file_delete(model);

  /** 合成の設計図。それぞれの音の長さと高さが入っている */
  function queryOf(text: string, speaker: Speaker) {
    const json = out(
      `「${text}」の読み上げを用意`,
      (slot) =>
        c.voicevox_synthesizer_create_audio_query(
          synthesizer,
          cString(text),
          STYLES[speaker],
          slot,
        ),
    )!;
    const query = JSON.parse(Deno.UnsafePointerView.getCString(json));
    c.voicevox_string_free(json);
    return { ...query, ...QUERY };
  }

  return {
    speak(text, speaker) {
      const query = queryOf(text, speaker);
      const size = new BigUint64Array(1);
      const wav = out(`「${text}」を合成`, (slot) =>
        c.voicevox_synthesizer_synthesis(
          synthesizer,
          cString(JSON.stringify(query)),
          STYLES[speaker],
          Uint8Array.of(1), // 疑問文の終わりを上げる
          size,
          slot,
        ))!;
      // 先頭の 44 バイトは WAV の見出し
      const pcm = new Int16Array(
        Deno.UnsafePointerView.getArrayBuffer(wav, Number(size[0]) - 44, 44).slice(0),
      );
      c.voicevox_bytes_free(wav);
      return pcm;
    },
    samples: (text, speaker) => samplesOf(queryOf(text, speaker)),
    close() {
      c.voicevox_synthesizer_delete(synthesizer);
      c.voicevox_open_jtalk_rc_delete(dictionary);
      library.close();
    },
  };
}
