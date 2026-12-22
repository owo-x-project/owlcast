// 渡された文の声を作り、それぞれの長さ（秒）を返す
import type { Speaker } from "../src/model/types.ts";
import { fetchVoicevox } from "../src/voice/fetch.ts";
import { openSynthesizer } from "../src/voice/synthesizer.ts";
import { SAMPLE_RATE } from "../src/voice/webm.ts";

globalThis.onmessage = async ({ data }: MessageEvent<[string, Speaker][]>) => {
  const synthesizer = openSynthesizer(await fetchVoicevox(false), 1);
  const seconds = data.map(([text, speaker]) =>
    synthesizer.speak(text, speaker).length / SAMPLE_RATE
  );
  synthesizer.close();
  postMessage(seconds);
};
