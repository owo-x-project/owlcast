// owldex-impl: viewer.main-and-deep-dives
// owldex-impl: viewer.options
// owldex-impl: discussion.no-interruption
// 場面の送り、案、止めると続けるを受け持つ。DOM を使わない。
import { listedItems, optionsOf } from "../timeline/events.ts";
import { type CompiledScene, compileScene, SCENE_GAP } from "../timeline/timeline.ts";
import type { Clock } from "./clock.ts";
import type { PageGuide, PageLine, PageScene } from "./page.ts";
import type { Voice } from "./voice.ts";

/** guide は解説の番号。まとめると項目や案の名前が重なるので、必ず一緒に使う */
type Place = { guide: number; item: string; scene: PageScene; seconds: number };

export class Playback {
  readonly clock: Clock;
  /** すべての解説の場面を、目次の順に並べたもの */
  readonly scenes: Place[];
  /** 今の場面の番号 */
  current = 0;
  /** 場面を移るたびに増える */
  visit = 0;
  compiled!: CompiledScene;
  lines!: (PageLine & { start: number })[];
  /** 見終わった項目。「<解説の番号>/<項目>」 */
  readonly seen = new Set<string>();
  #guides: PageGuide[];
  #voice: Voice;
  #live: boolean;
  /** 見る人が選んだ案。案のある項目では「<解説の番号>/<項目>」、ほかでは「<解説の番号>」から引く */
  #options = new Map<string, string | null>();
  /** カードを開く前に再生していたか。開いていなければ null */
  #held: boolean | null = null;

  /** live は、壁打ちのページか */
  constructor(guides: PageGuide[], clock: Clock, voice: Voice, live = false) {
    this.clock = clock;
    this.#voice = voice;
    this.#live = live;
    this.#guides = guides;
    this.scenes = guides.flatMap((guide, i) =>
      listedItems(guide).flatMap((item) =>
        guide.items[item].scenes.map((scene) => ({
          guide: i,
          item,
          scene,
          seconds: compileScene(guide, scene, null, (line) => line.seconds).seconds,
        })),
      ),
    );
    this.open(0);
  }

  get place(): Place {
    return this.scenes[this.current];
  }

  /** 今の項目の案を、覚える単位。同じなら、選べる案も同じ */
  get optionKey(): string {
    const { guide, item } = this.place;
    return this.#guides[guide].items[item].options ? `${guide}/${item}` : `${guide}`;
  }

  /** 場面を移る。再生しているかは変えない */
  open(index: number, time = 0) {
    this.#voice.stop();
    this.current = index;
    this.visit++;
    this.#compile();
    this.clock.seek(time);
    this.#voice.follow(this.clock, this.lines);
  }

  choose(option: string | null) {
    this.#options.set(this.optionKey, option);
    this.#compile();
    this.#dropOptions();
  }

  play() {
    if (this.clock.now() >= this.compiled.seconds && !this.#continues()) {
      const { guide, item } = this.place;
      const first = this.#inMain() ? this.#guides[guide].main[0] : item;
      this.open(this.scenes.findIndex((s) => s.guide === guide && s.item === first));
    }
    this.#start();
  }

  /** 最後の声が鳴らなかったか */
  get silent(): boolean {
    return this.#voice.silent;
  }

  /** 今の文を、頭から鳴らし直す */
  replayLine() {
    const now = this.clock.now();
    this.#voice.stop();
    this.clock.seek(this.lines.findLast(({ start }) => start <= now)?.start ?? 0);
    this.#start();
  }

  pause() {
    this.clock.pause();
    this.#voice.stop();
  }

  hold() {
    this.#held ??= this.clock.playing;
    this.pause();
  }

  release() {
    if (this.#held) this.#start();
    this.#held = null;
  }

  /** 描く前に呼ぶ */
  tick() {
    if (!this.clock.playing) return;
    // 場面を送る前に、まだ鳴らしていない文があれば、時計がそこへ戻る
    this.#voice.follow(this.clock, this.lines);
    const end = this.compiled.seconds;
    if (this.clock.now() < end) return;
    const { guide, item } = this.place;
    const next = this.scenes[this.current + 1];
    if (next?.guide !== guide || next.item !== item) this.seen.add(`${guide}/${item}`);
    if (!this.#continues()) {
      this.clock.seek(end);
      this.pause();
      this.#dropOptions();
    } else if (this.clock.now() >= end + SCENE_GAP) this.open(this.current + 1);
  }

  /** 次に描くまで待つと、文の頭が欠ける */
  #start() {
    this.clock.play();
    this.#voice.follow(this.clock, this.lines);
  }

  /** 続けて流す本編の項目か。壁打ちでは、図ごとに止める */
  #inMain = (place = this.place) =>
    !this.#live && this.#guides[place.guide].main.includes(place.item);

  /** 次の場面へ続けて流すか。本編から深掘りへ、深掘りから次の深掘りへは続けない */
  #continues() {
    const { guide, item } = this.place;
    const next = this.scenes[this.current + 1];
    return next?.guide === guide && (next.item === item || this.#inMain(next));
  }

  #compile() {
    const { item, scene } = this.place;
    const guide = this.#guides[this.place.guide];
    const option = this.#options.get(this.optionKey) ?? optionsOf(guide, guide.items[item])[0];
    this.compiled = compileScene(guide, scene, option, (line) => line.seconds);
    this.lines = scene.lines.map((line, i) => ({ ...line, ...this.compiled.lines[i] }));
  }

  /** もう済んだ、台詞による案の切り替えを除き、見る人が選んだ案を見せる */
  #dropOptions() {
    const now = this.clock.now();
    const { events } = this.compiled;
    this.compiled.events = events.filter(
      ({ start, motion }) => !("option" in motion && start <= now),
    );
  }
}
