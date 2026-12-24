// owldex-impl: viewer.main-and-deep-dives
// owldex-impl: viewer.options
// owldex-impl: discussion.no-interruption
// owldex-impl: discussion.keep-place
// owldex-impl: discussion.voice-together
// 場面の送り、案、止めると続けるを受け持つ。DOM を使わない。
import { type Event, listedItems, optionsOf } from "../timeline/events.ts";
import { type CompiledScene, compileScene, SCENE_GAP } from "../timeline/timeline.ts";
import type { Clock } from "./clock.ts";
import type { resume, Saved } from "./live.ts";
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
  /** 終わりまで再生して止まっているか。人が止めたときは、終わりの時刻でも含めない */
  ended = false;
  /** 人が押さずに始めた再生か */
  #auto = false;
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
  open(index: number, time = 0, auto = false) {
    this.#voice.stop();
    this.ended = false;
    this.#auto = auto;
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
      this.open(this.#firstOf(guide, first));
    }
    this.#start();
  }

  /** 人が押さずに、図を頭から再生する。声を断られたら、図の頭で止まる */
  autoplay(index: number) {
    this.open(index);
    this.#start(true);
  }

  /** 壁打ちのページを読み込み直しても引き継ぐもの */
  get saved(): Omit<Saved, "own" | "all" | "cards" | "opened"> {
    const { item, scene } = this.place;
    const time = this.clock.now();
    const options = [...this.#options].filter((chosen): chosen is [string, string] => !!chosen[1]);
    return {
      item,
      scene: scene.id,
      time,
      ended: this.ended,
      switched: this.compiled.events.some((event) => isPastOption(event, time)),
      rate: this.clock.rate,
      options: Object.fromEntries(options),
      seen: [...this.seen].map((name) => name.slice("0/".length)),
    };
  }

  /** 壁打ちのページを開いたときに、出す図を、止めた姿で出す */
  restore({ item, at, seen }: ReturnType<typeof resume>, saved: Saved | null) {
    for (const name of seen) this.seen.add(`0/${name}`);
    this.#options = new Map(Object.entries(saved?.options ?? {}));
    if (saved) this.clock.rate = saved.rate;
    const scene = this.scenes.findIndex((s) => s.item === item && s.scene.id === saved?.scene);
    if (!saved || at === "start" || scene < 0) return this.open(this.#firstOf(0, item));
    const { seconds } = this.scenes[scene];
    // 声だけを作り直すと、図の版は同じでも、場面の長さが変わる
    this.open(scene, saved.ended ? seconds : Math.min(saved.time, seconds));
    this.ended = saved.ended;
    if (!saved.switched) this.#dropOptions();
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
    if (this.#auto && this.#voice.refused) {
      this.pause();
      // 声なしでは流していないので、声を鳴らし直すボタンは出さない
      this.#voice.silent = false;
      return this.open(this.#firstOf(this.place.guide, this.place.item));
    }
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
      this.ended = true;
      this.#dropOptions();
    } else if (this.clock.now() >= end + SCENE_GAP) this.open(this.current + 1, 0, this.#auto);
  }

  /** 次に描くまで待つと、文の頭が欠ける */
  #start(auto = false) {
    this.ended = false;
    this.#auto = auto;
    this.clock.play();
    this.#voice.follow(this.clock, this.lines);
  }

  #firstOf = (guide: number, item: string) =>
    this.scenes.findIndex((scene) => scene.guide === guide && scene.item === item);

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
    const options = optionsOf(guide, guide.items[item]);
    const chosen = this.#options.get(this.optionKey);
    // 選んだ案は、壁打ちで図を直した後には、もうないことがある
    const option = options.find((id) => id === chosen) ?? options[0];
    this.compiled = compileScene(guide, scene, option, (line) => line.seconds);
    this.lines = scene.lines.map((line, i) => ({ ...line, ...this.compiled.lines[i] }));
  }

  /** もう済んだ、台詞による案の切り替えを除き、見る人が選んだ案を見せる */
  #dropOptions() {
    const now = this.clock.now();
    this.compiled.events = this.compiled.events.filter((event) => !isPastOption(event, now));
  }
}

const isPastOption = ({ start, motion }: Event, now: number) => "option" in motion && start <= now;
