import { Buffer } from "node:buffer";
import { Encoder } from "@evan/opus/wasm/index.mjs";
import { ArrayBufferTarget, Muxer } from "webm-muxer";

export const SAMPLE_RATE = 24000;
export const BITRATE = 32000;
const FRAME = SAMPLE_RATE / 50; // 20 ミリ秒
/** エンコーダーの遅れ。始めのこの分は、再生のときに捨てられる */
const PRE_SKIP = 156;

/** 48 kHz で数えた PRE_SKIP（312）の入った、モノラルの OpusHead */
const OPUS_HEAD = new Uint8Array(
  Buffer.from("4f707573486561640101380180bb0000000000", "hex"),
);

// shortcut: webm-muxer が空きを約 8 KB 残すので、短いクリップは割高になる。
// エクスポートの大きさが困るほどになったら、空きを詰める
/** 24 kHz、モノラルの音を、Opus にして WebM に入れる */
export function encodeWebm(pcm: Int16Array): Uint8Array<ArrayBuffer> {
  const encoder = new Encoder({ channels: 1, sample_rate: SAMPLE_RATE, application: "voip" });
  encoder.bitrate = BITRATE;
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    audio: { codec: "A_OPUS", numberOfChannels: 1, sampleRate: 48000 },
  });
  // 遅れの分だけ長く入れないと、文の終わりが切れる。さらに 1 コマ足すのは、webm-muxer が
  // 最後のコマの始まりの時刻を、全体の長さとして書くため
  const frames = Math.ceil((pcm.length + PRE_SKIP) / FRAME) + 1;
  const padded = new Int16Array(frames * FRAME);
  padded.set(pcm);
  for (let i = 0; i < frames; i++) {
    const packet = encoder.encode(padded.subarray(i * FRAME, (i + 1) * FRAME));
    muxer.addAudioChunkRaw(packet, "key", i * 20_000, {
      decoderConfig: {
        codec: "opus",
        numberOfChannels: 1,
        sampleRate: 48000,
        description: OPUS_HEAD,
      },
    });
  }
  muxer.finalize();
  return new Uint8Array(target.buffer);
}

/** encodeWebm で作った WebM に書いてある長さ（秒） */
export function webmSeconds(webm: Uint8Array<ArrayBuffer>): number {
  // Duration の ID（0x4489）と大きさ（8 バイト）の並び。値はミリ秒の float64
  const at = webm.findIndex((_, i) =>
    webm[i] === 0x44 && webm[i + 1] === 0x89 && webm[i + 2] === 0x88
  );
  if (at < 0) throw new Error("WebM に長さがありません");
  return new DataView(webm.buffer, webm.byteOffset).getFloat64(at + 3) / 1000;
}
