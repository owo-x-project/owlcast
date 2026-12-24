// owldex-impl: viewer.silent-voice
// owldex-impl: discussion.voice-together
import type { Clock } from "./clock.ts";

/** これより小さいずれ（場面の時刻の秒）は、時計を動かさない */
const DRIFT = 0.05;
/** これより大きいずれは、時計を一度に合わせる。間のずれは、戻って見えないよう、進む速さを変えて縮める */
const JUMP = 0.4;
/** ずれを縮めるときに、時計の速さを変える割合 */
const PULL = 0.15;
/** 声が鳴り始めるのを待つ、最も長い実際の秒 */
const MAX_WAIT = 3;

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
  /** 前にずれを見たときの、時計の時刻 */
  #checked = 0;
  /** 次に鳴らす文の番号。移動か停止の後は、時刻から決め直すので null */
  #next: number | null = null;
  /** 最後に鳴らそうとした声が、鳴らなかったか */
  silent = false;
  /** 最後に鳴らそうとした声を、ブラウザーが自動再生として断ったか */
  refused = false;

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
    this.refused = false;
    const audio = this.#audio(line);
    if (!audio) return;
    audio.currentTime = clock.now() - line.start;
    this.#heard = audio.currentTime; // ブラウザーが丸めるので、読み直す
    audio.playbackRate = clock.rate;
    audio.preservesPitch = true;
    // 鳴り始めるまでの遅れの分だけ先に進むと、後で図を戻すことになる
    clock.wait();
    // 自動再生を止めるブラウザーでは失敗する。声なしで進める
    audio.play().then(
      () => {
        this.silent = false;
      },
      (error: DOMException) => {
        // 鳴り始める前に、こちらから止めたときにも失敗する
        if (error.name === "AbortError") return;
        this.silent = true;
        if (this.#line !== line) return;
        this.refused = error.name === "NotAllowedError";
        clock.go();
      },
    );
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
    const moved = audio.currentTime !== this.#heard;
    this.#heard = audio.currentTime;
    const { waited } = clock;
    if (waited !== null) {
      if (!moved && waited < MAX_WAIT) return;
      clock.go();
    }
    const now = line.start + at;
    const passed = now - this.#checked;
    this.#checked = now;
    // 声が進んでいなければ（途中で止められた、待っても鳴らない）、時計だけで進める
    if (!moved) return;
    const gap = audio.currentTime - at;
    if (Math.abs(gap) <= DRIFT) return;
    if (waited !== null || Math.abs(gap) > JUMP) this.#checked = line.start + audio.currentTime;
    else this.#checked = now + Math.sign(gap) * Math.min(Math.abs(gap), passed * PULL);
    clock.seek(this.#checked);
  }

  #silence() {
    if (this.#line) this.#audio(this.#line)?.pause();
    this.#line = null;
  }
}
