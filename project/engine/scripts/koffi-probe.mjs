// koffi の構造体の値渡しで VOICEVOX CORE から声が出るかを、Node.js だけで確かめる。確かめ終えたら消す
import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import process from "node:process";

const [dir, file] = process.argv.slice(2);
const koffi = createRequire(import.meta.url)(file);
const lib = (name) =>
  `${dir}/${name}/lib/` +
  readdirSync(`${dir}/${name}/lib`).find((file) =>
    /^(lib)?voicevox_(core|onnxruntime)\.(so|dll|dylib|1)/.test(file) ||
    file.startsWith("libvoicevox_onnxruntime.")
  );

function speak() {
  const core = koffi.load(lib("core-0.17.1"));
  const slot = koffi.out(koffi.pointer("void *"));
  const code = (name, ...parameters) => {
    const call = core.func(name, "int32_t", parameters);
    return (...args) => {
      const result = call(...args);
      if (result) {
        const message = core.func("voicevox_error_result_to_message", "str", ["int32_t"]);
        throw new Error(`${name}: ${message(result)}`);
      }
    };
  };
  const out = (call, ...args) => {
    const slot = [null];
    call(...args, slot);
    return slot[0];
  };
  const runtime = out(
    code("voicevox_onnxruntime_load_once", koffi.struct({ filename: "str" }), slot),
    { filename: lib("onnxruntime-1.17.3") },
  );
  const dictionary = out(
    code("voicevox_open_jtalk_rc_new", "str", slot),
    `${dir}/dictionary-1.11`,
  );
  const init = koffi.struct({ acceleration_mode: "int32_t", cpu_num_threads: "uint16_t" });
  const synthesizer = out(
    code("voicevox_synthesizer_new", "void *", "void *", init, slot),
    ...[runtime, dictionary, { acceleration_mode: 1, cpu_num_threads: 0 }],
  );
  const model = out(
    code("voicevox_voice_model_file_open", "str", slot),
    `${dir}/model-0.17.1/0.vvm`,
  );
  const load = koffi.struct({ on_existing: "int32_t" });
  code("voicevox_synthesizer_load_voice_model", "void *", "void *", load)(
    ...[synthesizer, model, { on_existing: 0 }],
  );
  core.func("voicevox_voice_model_file_delete", "void", ["void *"])(model);
  const json = out(
    code("voicevox_synthesizer_create_audio_query", "void *", "str", "uint32_t", slot),
    ...[synthesizer, "テストです", 2],
  );
  const query = koffi.decode(json, "char", -1);
  core.func("voicevox_string_free", "void", ["void *"])(json);
  const options = koffi.struct({ enable_interrogative_upspeak: "bool" });
  const size = [0];
  const wav = out(
    code(
      "voicevox_synthesizer_synthesis",
      ...["void *", "str", "uint32_t", options, koffi.out(koffi.pointer("uintptr_t")), slot],
    ),
    ...[synthesizer, query, 2, { enable_interrogative_upspeak: true }, size],
  );
  const pcm = koffi.decode(wav, 44, koffi.array("int16_t", (Number(size[0]) - 44) / 2, "Typed"));
  core.func("voicevox_bytes_free", "void", ["void *"])(wav);
  core.func("voicevox_synthesizer_delete", "void", ["void *"])(synthesizer);
  core.func("voicevox_open_jtalk_rc_delete", "void", ["void *"])(dictionary);
  return pcm;
}

// 2 回目も、型の名前が重なるなどで失敗しない
const [first, second] = [speak(), speak()];
const seconds = first.length / 24000;
const loudest = first.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
console.log(process.version, process.platform, process.arch, { seconds, loudest });
process.exitCode = first instanceof Int16Array && seconds > 0.3 && loudest > 0 &&
    second.length === first.length
  ? 0
  : 1;
