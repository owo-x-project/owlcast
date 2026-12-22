import type { Clock } from "./clock.ts";

/** これより小さいずれ（場面の時刻の秒）は、時計を動かさない */
const DRIFT = 0.05;

type Audio = Pick<
  HTMLAudioElement,
  "currentTime" | "playbackRate" | "preservesPitch" | "play" | "pause"
>;
type SpokenLine = { clip: number; start: number; seconds: number };

/** 今の文のクリップを時計に合わせて鳴らす。ずれたら、時計の方を声に合わせる。 */
export class Voice {
  #clips: ArrayLike<Audio>;
  #line: SpokenLine | null = null;
  #heard = 0;

  constructor(clips: ArrayLike<Audio>) {
    this.#clips = clips;
  }

  /** 描くたびに呼ぶ */
  follow(clock: Clock, line: SpokenLine) {
    const at = clock.now() - line.start;
    if (this.#line && (this.#line !== line || !clock.playing || at >= line.seconds)) this.stop();
    if (!clock.playing || at >= line.seconds) return;

    const audio = this.#clips[line.clip];
    audio.playbackRate = clock.rate;
    if (!this.#line) {
      this.#line = line;
      this.#heard = audio.currentTime = at;
      audio.preservesPitch = true;
      // 自動再生を止めるブラウザーでは失敗する。声なしで進める
      audio.play().catch(() => {});
      return;
    }
    // 声が進んでいなければ（止められた、まだ鳴り始めていない）、時計だけで進める
    const moved = audio.currentTime !== this.#heard;
    this.#heard = audio.currentTime;
    if (moved && Math.abs(audio.currentTime - at) > DRIFT) {
      clock.seek(line.start + audio.currentTime);
    }
  }

  /** 時計を別の時刻に移す前にも呼ぶ */
  stop() {
    if (this.#line) this.#clips[this.#line.clip].pause();
    this.#line = null;
  }
}
