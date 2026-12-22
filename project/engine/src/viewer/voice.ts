// owldex-impl: viewer.silent-voice
import type { Clock } from "./clock.ts";

/** これより小さいずれ（場面の時刻の秒）は、時計を動かさない */
const DRIFT = 0.05;

type Audio = Pick<
  HTMLAudioElement,
  "currentTime" | "playbackRate" | "preservesPitch" | "play" | "pause"
>;
type SpokenLine = { clip: number; start: number; seconds: number };

/** 場面の文のクリップを、時計に合わせて順に鳴らす。ずれたら、時計の方を声に合わせる。 */
export class Voice {
  #clips: ArrayLike<Audio>;
  /** 鳴らしている文 */
  #line: SpokenLine | null = null;
  #heard = 0;
  /** 次に鳴らす文の番号。移動か停止の後は、時刻から決め直すので null */
  #next: number | null = null;
  /** 最後に鳴らそうとした声が、鳴らなかったか */
  silent = false;

  constructor(clips: ArrayLike<Audio>) {
    this.#clips = clips;
  }

  /** 描くたびに呼ぶ。lines は、今の場面のすべての文 */
  follow(clock: Clock, lines: SpokenLine[]) {
    if (!clock.playing) return this.stop();
    const flowing = this.#next !== null;
    this.#next ??= lines.filter(({ start, seconds }) => start + seconds <= clock.now()).length;
    if (this.#line) {
      const at = clock.now() - this.#line.start;
      if (at < this.#line.seconds) return this.#keep(clock, this.#line, at);
      this.#silence();
    }
    const line = lines[this.#next];
    if (!line || clock.now() < line.start) return;
    // 裏のタブでは気づくのが遅れる。文を飛ばさず、頭も欠かさないよう、時計の方を文の始まりに戻す
    if (flowing) clock.seek(line.start);
    this.#next++;
    this.#line = line;
    const audio = this.#audio(line);
    if (!audio) return;
    this.#heard = audio.currentTime = clock.now() - line.start;
    audio.playbackRate = clock.rate;
    audio.preservesPitch = true;
    // 自動再生を止めるブラウザーでは失敗する。声なしで進める
    audio.play().then(() => {
      this.silent = false;
    }, (error: DOMException) => {
      // 鳴り始める前に、こちらから止めたときにも失敗する
      if (error.name !== "AbortError") this.silent = true;
    });
  }

  /** 時計を別の時刻に移す前にも呼ぶ。次は、その時刻から鳴らす */
  stop() {
    this.#silence();
    this.#next = null;
  }

  /** 声のない文では undefined */
  #audio = ({ clip }: SpokenLine): Audio | undefined => this.#clips[clip];

  #keep(clock: Clock, line: SpokenLine, at: number) {
    const audio = this.#audio(line);
    if (!audio) return;
    audio.playbackRate = clock.rate;
    // 声が進んでいなければ（止められた、まだ鳴り始めていない）、時計だけで進める
    const moved = audio.currentTime !== this.#heard;
    this.#heard = audio.currentTime;
    if (moved && Math.abs(audio.currentTime - at) > DRIFT) {
      clock.seek(line.start + audio.currentTime);
    }
  }

  #silence() {
    if (this.#line) this.#audio(this.#line)?.pause();
    this.#line = null;
  }
}
