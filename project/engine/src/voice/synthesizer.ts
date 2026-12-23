// owldex-impl: voice.no-extra-install
import { createRequire } from "node:module";
import process from "node:process";
import type { Speaker } from "../model/types.ts";
import { KOFFI, VERSIONS } from "./fetch.ts";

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

/** koffi（C の動的ライブラリを呼び出す部品）のうち、使うもの */
type Koffi = {
  load(file: string): {
    // deno-lint-ignore no-explicit-any -- 引数と結果の形は、C の関数ごとに違う
    func(name: string, result: string, parameters: unknown[]): (...args: unknown[]) => any;
  };
  struct(fields: Record<string, string>): unknown;
  pointer(type: string): unknown;
  out(type: unknown): unknown;
  array(type: string, length: number, hint: "Typed"): unknown;
  decode(pointer: unknown, type: "char", length: -1): string;
  decode(pointer: unknown, offset: number, type: unknown): Int16Array;
};
/** C の側が書き込む場所。1 つ目の要素に入って返る */
type Slot<T = unknown> = [T];

/** VOICEVOX CORE の関数。引数の形は、配布物の include/voicevox_core.h に合わせる */
function bind(koffi: Koffi, file: string) {
  const library = koffi.load(file);
  const code = (name: string, ...parameters: unknown[]) =>
    library.func(name, "int32_t", parameters) as (...args: unknown[]) => number;
  const free = (name: string) => library.func(name, "void", ["void *"]);
  const slot = koffi.out(koffi.pointer("void *"));
  const size = koffi.out(koffi.pointer("uintptr_t"));
  return {
    loadRuntime: code("voicevox_onnxruntime_load_once", koffi.struct({ filename: "str" }), slot),
    newDictionary: code("voicevox_open_jtalk_rc_new", "str", slot),
    deleteDictionary: free("voicevox_open_jtalk_rc_delete"),
    newSynthesizer: code(
      "voicevox_synthesizer_new",
      "void *",
      "void *",
      koffi.struct({ acceleration_mode: "int32_t", cpu_num_threads: "uint16_t" }),
      slot,
    ),
    deleteSynthesizer: free("voicevox_synthesizer_delete"),
    openModel: code("voicevox_voice_model_file_open", "str", slot),
    deleteModel: free("voicevox_voice_model_file_delete"),
    loadModel: code(
      "voicevox_synthesizer_load_voice_model",
      "void *",
      "void *",
      koffi.struct({ on_existing: "int32_t" }),
    ),
    createQuery: code("voicevox_synthesizer_create_audio_query", "void *", "str", "uint32_t", slot),
    synthesize: code(
      "voicevox_synthesizer_synthesis",
      "void *",
      "str",
      "uint32_t",
      koffi.struct({ enable_interrogative_upspeak: "bool" }),
      size,
      slot,
    ),
    freeString: free("voicevox_string_free"),
    freeBytes: free("voicevox_bytes_free"),
    messageOf: library.func("voicevox_error_result_to_message", "str", ["int32_t"]),
  };
}

const FILES = {
  linux: ["libvoicevox_core.so", `libvoicevox_onnxruntime.so.${VERSIONS.onnxruntime}`],
  darwin: ["libvoicevox_core.dylib", `libvoicevox_onnxruntime.${VERSIONS.onnxruntime}.dylib`],
  win32: ["voicevox_core.dll", "voicevox_onnxruntime.dll"],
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

/**
 * dir は fetchVoicevox が返した場所。
 */
export function openSynthesizer(dir: string): Synthesizer {
  const koffi: Koffi = createRequire(import.meta.url)(
    `${dir}/koffi-${KOFFI}/${process.platform}_${process.arch}/koffi.node`,
  );
  const [core, onnxruntime] = FILES[process.platform as keyof typeof FILES];
  const c = bind(koffi, `${dir}/core-${VERSIONS.core}/lib/${core}`);

  function check(code: number, doing: string) {
    if (code === 0) return;
    throw new Error(`VOICEVOX で${doing}できませんでした：${c.messageOf(code) ?? code}`);
  }
  /** C の側が書き込むポインター 1 つ分の場所を渡し、書き込まれたものを返す */
  function out(doing: string, call: (slot: Slot) => number) {
    const slot: Slot = [null];
    check(call(slot), doing);
    return slot[0];
  }

  const runtime = out("ONNX Runtime を用意", (slot) =>
    c.loadRuntime(
      { filename: `${dir}/onnxruntime-${VERSIONS.onnxruntime}/lib/${onnxruntime}` },
      slot,
    ));
  const dictionary = out(
    "辞書を用意",
    (slot) => c.newDictionary(`${dir}/dictionary-${VERSIONS.dictionary}`, slot),
  );
  // 1 は CPU を使う。0 はスレッドの数を任せる。数を変えると、波形がわずかに変わる
  const options = { acceleration_mode: 1, cpu_num_threads: 0 };
  const synthesizer = out(
    "音声合成を用意",
    (slot) => c.newSynthesizer(runtime, dictionary, options, slot),
  );
  const model = out(
    "音声モデルを用意",
    (slot) => c.openModel(`${dir}/model-${VERSIONS.model}/0.vvm`, slot),
  );
  check(c.loadModel(synthesizer, model, { on_existing: 0 }), "音声モデルを用意");
  c.deleteModel(model);

  /** 合成の設計図。それぞれの音の長さと高さが入っている */
  function queryOf(text: string, speaker: Speaker) {
    const json = out(
      `「${text}」の読み上げを用意`,
      (slot) => c.createQuery(synthesizer, text, STYLES[speaker], slot),
    );
    const query = JSON.parse(koffi.decode(json, "char", -1));
    c.freeString(json);
    return { ...query, ...QUERY };
  }

  return {
    speak(text, speaker) {
      const query = JSON.stringify(queryOf(text, speaker));
      const size: Slot<number | bigint> = [0];
      const wav = out(`「${text}」を合成`, (slot) =>
        c.synthesize(
          synthesizer,
          query,
          STYLES[speaker],
          { enable_interrogative_upspeak: true },
          size,
          slot,
        ));
      // 先頭の 44 バイトは WAV の見出し
      const samples = (Number(size[0]) - 44) / 2;
      const pcm = koffi.decode(wav, 44, koffi.array("int16_t", samples, "Typed"));
      c.freeBytes(wav);
      return pcm;
    },
    samples: (text, speaker) => samplesOf(queryOf(text, speaker)),
    close() {
      c.deleteSynthesizer(synthesizer);
      c.deleteDictionary(dictionary);
      // ライブラリは閉じない。この直後に、プロセスごと終わる
    },
  };
}
