// owldex-impl: viewer.subtitle
// owldex-impl: viewer.self-evident
// owldex-impl: discussion.growing-page
// owldex-impl: discussion.no-interruption
// owldex-impl: discussion.keep-place
import type { Line } from "../model/types.ts";
import { choicesOf, listedItems, optionsOf } from "../timeline/events.ts";
import { type Look, lookAt } from "../timeline/look.ts";
import { hasNotes, SCENE_GAP } from "../timeline/timeline.ts";
import { BoardView, html } from "./board.ts";
import { Cards, openedMarks } from "./cards.ts";
import { Clock } from "./clock.ts";
import { FigureView, iconElement } from "./figure.ts";
import {
  afterAsking,
  nextFigure,
  readSaved,
  resume,
  SAVED,
  type Saved,
  versionChanged,
} from "./live.ts";
import type { Page, PageScene } from "./page.ts";
import { Playback } from "./playback.ts";
import type { Player } from "./player.ts";
import { Voice } from "./voice.ts";

const { page } = globalThis as unknown as { page: Page };
const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => find<HTMLButtonElement>(id);
const figure = find("figure");
const notes = find("notes");
const bar = find("bar");
const play = button("play");
const rate = find<HTMLSelectElement>("rate");
const BASIS: Record<string, string> = {
  decision: "決め事",
  estimate: "見込み",
  unknown: "資料なし",
};

const clock = new Clock(() => performance.now() / 1000);
const playback = new Playback(
  page.guides,
  clock,
  new Voice(document.querySelectorAll("audio")),
  !!page.live,
);
let view: FigureView | BoardView | null = null;
let board: BoardView | null = null;
/** 今描いてある図と、重ねた表の名前。場面を移ったら、どちらも作り直す */
let drawn: { visit: number; figure: string; board?: string } | null = null;
/** 今の場面の、すべての文を出しているか */
let all = false;
/** 壁打ちで、開いたことのある図と、そのときの版 */
let opened: Saved["opened"] = {};

const player: Player = {
  hold() {
    playback.hold();
    draw();
  },
  release() {
    playback.release();
    draw();
    // 閉じるのに続けて再生や移動をすることがあるので、押したときの動きが済んでから確かめる
    queueMicrotask(followUp);
  },
  openScene(name) {
    const { scenes, place } = playback;
    move(
      scenes.findIndex(
        ({ guide, item, scene }) => guide === place.guide && `${item}/${scene.id}` === name,
      ),
    );
  },
  draw,
};
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let shownGuide = 0;
let cards = new Cards(figure, page.guides[0], page.icons, player);
/** 目次の行 */
let toc: Row[] = [];

/** 図を描き、図の右に重ねるものを出す。出す図が替わったときだけ、作り直す */
function build(state: Look) {
  const { visit, place } = playback;
  const guide = page.guides[place.guide];
  const same = drawn?.visit === visit;
  if (!same || drawn?.figure !== state.figure) {
    view?.element.remove();
    const shown = guide.figures[state.figure];
    if (shown.type === "diagram") {
      const [base] = state.figure.split(".");
      const marks = guide.marks.map((mark) => ({
        ...mark,
        at: mark.at.flatMap((at) => (at.startsWith(`${base}.`) ? [at.slice(base.length + 1)] : [])),
      }));
      const icons = { ...page.icons, ...guide.images };
      view = new FigureView(shown, icons, marks, "図", cards.input(state.figure));
    } else {
      view = new BoardView(shown, true);
    }
    figure.prepend(view.element);
  }
  if (!same || drawn?.board !== state.board?.figure) {
    board?.element.remove();
    const over = state.board && guide.figures[state.board.figure];
    board = over && over.type !== "diagram" ? new BoardView(over, false) : null;
    if (board) figure.append(board.element);
  }
  drawn = { visit, figure: state.figure, board: state.board?.figure };
}

function draw() {
  const state = lookAt(playback.compiled, clock.now(), calm.matches);
  const { place } = playback;
  if (page.live) opened[place.item] = page.live[place.item];
  if (place.guide !== shownGuide) {
    shownGuide = place.guide;
    cards.remove();
    cards = new Cards(figure, page.guides[shownGuide], page.icons, player);
    toc = buildGuide();
  }
  build(state);
  const noted = hasNotes(playback.compiled);
  if (view instanceof FigureView) {
    view.show(state, figure.clientWidth, figure.clientHeight, noted, cards.width);
  } else view?.show(state, 1, noted, cards.width);
  if (state.board) board?.show(state, state.board.shown, false, cards.width);

  notes.className = state.board ? "beside" : "";
  notes.replaceChildren(
    ...state.notes.map(({ title, text, stamp, shown }) => {
      const note = html(
        "div",
        stamp ? "note stamp" : "note",
        ...(stamp ? [iconElement(page.icons.ban, {})] : []),
        html("b", "", title),
        text ?? "",
      );
      note.style.opacity = `${shown}`;
      note.style.translate = `0 ${(1 - shown) * 8}px`;
      return note;
    }),
  );

  if (clock.playing) all = false;
  drawLine(place.scene, state.line);
  drawControls(state);
}

const made = new WeakMap<Element, string>();
/** key が前と替わったかを返す。毎回作り直すと、押したことにならず、フォーカスも失う */
function changed(element: Element, key: unknown): boolean {
  if (made.get(element) === `${key}`) return false;
  made.set(element, `${key}`);
  return true;
}

function drawLine({ lines, evidence }: PageScene, index: number) {
  button("all").disabled = clock.playing;
  if (!changed(bar, [playback.visit, index, all])) return;
  bar.classList.toggle("all", all);
  button("all").ariaExpanded = `${all}`;
  button("all").replaceChildren(iconElement(page.icons[all ? "chevron-down" : "chevron-up"], {}));
  const { faq, basis } = lines[index];
  find("subtitle").replaceChildren(
    ...(all ? lines : [lines[index]]).map((line) =>
      html("p", `${line.speaker} ${line === lines[index] ? "now" : ""}`, ...words(line)),
    ),
  );
  find("basis").textContent = BASIS[basis ?? ""] ?? "";
  find("basis").style.visibility = basis ? "" : "hidden";
  button("ask").style.visibility = faq ? "" : "hidden";
  button("ask").onclick = () => faq && cards.open({ kind: "faq", id: faq });
  button("proof").hidden = !evidence?.length;
  button("proof").onclick = () => cards.open({ kind: "evidence", ids: evidence ?? [] });
}

/** 用語を押せるようにした文 */
function words({ text, terms = [] }: Line): (Node | string)[] {
  let rest = text;
  const parts: (Node | string)[] = [];
  for (const { phrase, term } of terms.toSorted(
    (a, b) => text.indexOf(a.phrase) - text.indexOf(b.phrase),
  )) {
    const at = rest.indexOf(phrase);
    if (at < 0) continue; // 前の用語と重なっている
    const open = html("button", "term", phrase);
    open.onclick = () => cards.open({ kind: "term", id: term });
    parts.push(rest.slice(0, at), open);
    rest = rest.slice(at + phrase.length);
  }
  return [...parts, rest];
}

type Row = { item: string; row: HTMLButtonElement };

/** 解説が替わったときに、目次と上の段を作る */
function buildGuide(): Row[] {
  const guide = page.guides[shownGuide];
  const rows: Row[] = [];
  const list = (items: string[]) =>
    html(
      "ul",
      "",
      ...items.map((item) => {
        const row = html(
          "button",
          "",
          html("span"),
          html("span", "", guide.items[item].title),
          html("span", "", timeText(item)),
        );
        row.onclick = () => go(firstOf(shownGuide, item));
        rows.push({ item, row });
        return html("li", "", row);
      }),
    );
  const names = page.guides.map(({ title }, i) => {
    const name = html("button", "", title);
    name.ariaPressed = `${i === shownGuide}`;
    name.onclick = () => {
      if (i === shownGuide) return;
      const focused = document.activeElement === name;
      cards.close();
      playback.pause();
      move(firstOf(i, page.guides[i].main[0]));
      // 目次を作り直したので、フォーカスを戻す
      if (focused) find("toc").querySelector<HTMLElement>("[aria-pressed=true]")?.focus();
    };
    return html("li", "", name);
  });
  const deep = guide["deep-dives"] ?? [];
  find("toc").replaceChildren(
    names.length > 1 ? html("ul", "guides", ...names) : html("h1", "", guide.title),
    html("h2", "", "本編"),
    list(guide.main),
    ...(deep.length ? [html("h2", "", "深掘り")] : []),
    ...deep.flatMap(({ group, items }) => [html("h3", "", group), list(items)]),
  );

  const open = Object.keys(guide["open-items"]).length;
  button("open-items").hidden = !open;
  button("open-items").textContent = `未決事項 ${open}`;
  return rows;
}

const firstOf = (guide: number, item: string) =>
  playback.scenes.findIndex((scene) => scene.guide === guide && scene.item === item);
const scenesOf = (guide: number, item: string) =>
  playback.scenes.filter((scene) => scene.guide === guide && scene.item === item);

function timeText(item: string) {
  const scenes = scenesOf(shownGuide, item);
  const seconds = Math.round(
    scenes.reduce((sum, scene) => sum + scene.seconds, SCENE_GAP * (scenes.length - 1)),
  );
  return `${Math.floor(seconds / 60)}:${`${seconds % 60}`.padStart(2, "0")}`;
}

/** 案のボタンを、今の項目の案で作り直す */
function buildOptions() {
  const { guide, item } = playback.place;
  const choices = choicesOf(page.guides[guide], page.guides[guide].items[item]);
  find("options").hidden = !choices.length;
  find("options").replaceChildren(
    ...choices.map(({ id, name }) => {
      const option = html("button", "", name);
      option.value = id;
      option.onclick = () => {
        playback.choose(id);
        draw();
      };
      return option;
    }),
  );
}

function drawControls(state: Look) {
  const { place, scenes, current, seen } = playback;
  if (changed(find("options"), playback.optionKey)) buildOptions();
  for (const id of ["options", "open-items", "premises"]) {
    find(id).style.setProperty("--pulse", `${state.pulses[id] ?? 0}`);
  }
  for (const option of find("options").querySelectorAll("button")) {
    option.ariaPressed = `${option.value === state.option}`;
  }
  for (const { item, row } of toc) {
    const now = item === place.item;
    const done = seen.has(`${place.guide}/${item}`);
    const look = now ? "play" : done ? "circle-check" : "circle";
    if (!changed(row, [look, done])) continue;
    row.dataset.look = look;
    row.ariaCurrent = `${now}`;
    row.ariaDescription = done ? "見終わった項目" : "";
    row.firstElementChild!.replaceChildren(iconElement(page.icons[look], {}));
    if (now) row.scrollIntoView({ block: "nearest" });
  }

  const first = firstOf(place.guide, place.item);
  const inItem = scenesOf(place.guide, place.item);
  const ticks = find("ticks");
  if (changed(ticks, first)) {
    ticks.replaceChildren(
      ...inItem.map(({ seconds }, i) => {
        const tick = html("button", "", html("i"));
        tick.style.flexGrow = `${seconds}`;
        tick.ariaLabel = `場面 ${i + 1} / ${inItem.length}`;
        tick.onclick = () => go(first + i);
        return tick;
      }),
    );
  }
  for (const [i, tick] of [...ticks.children].entries()) {
    const at = first + i;
    const passed = at < current ? 1 : at > current ? 0 : clock.now() / place.seconds;
    (tick as HTMLElement).style.setProperty("--done", `${Math.min(1, passed)}`);
    tick.ariaCurrent = at === current ? "step" : "false";
  }

  button("previous").ariaDisabled = `${scenes[current - 1]?.guide !== place.guide}`;
  button("next").ariaDisabled = `${scenes[current + 1]?.guide !== place.guide}`;
  button("unmute").hidden = !playback.silent;
  if (changed(play, clock.playing)) {
    play.replaceChildren(iconElement(page.icons[clock.playing ? "pause" : "play"], {}));
    play.ariaLabel = clock.playing ? "停止" : "再生";
  }
}

function move(index: number) {
  playback.open(index);
  draw();
}

/** 見る人が、目次、目盛り、前と次で場面を移る。再生しているかは変えない */
function go(index: number) {
  if (playback.scenes[index]?.guide !== playback.place.guide) return;
  cards.close();
  move(index);
}

function toggle() {
  // カードが開いていれば、閉じて再生する
  if (cards.close() || !clock.playing) playback.play();
  else playback.pause();
  draw();
}

play.onclick = toggle;
button("previous").append(iconElement(page.icons["skip-back"], {}));
button("previous").onclick = () => go(playback.current - 1);
button("next").append(iconElement(page.icons["skip-forward"], {}));
button("next").onclick = () => go(playback.current + 1);
button("unmute").prepend(iconElement(page.icons["volume-x"], {}));
button("unmute").onclick = () => {
  cards.close();
  playback.replayLine();
  draw();
};
button("premises").onclick = () => cards.open({ kind: "premises" });
button("open-items").onclick = () => cards.open({ kind: "open-items" });
button("all").onclick = () => {
  all = !all;
  draw();
};
rate.onchange = () => {
  clock.rate = Number(rate.value);
};

const on = (event: Event, selector: string) =>
  event.target instanceof Element && !!event.target.closest(selector);
// マウスで押したボタンにフォーカスを残すと、次のスペースが、再生と停止でなく、そのボタンに効く
addEventListener("mousedown", (event) => {
  if (on(event, "button, [role=button]")) event.preventDefault();
});
addEventListener("keydown", (event) => {
  if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.key === " ") {
    // ボタンの上では、そのボタンを押すキーとして働く
    if (on(event, "button, [role=button], a")) return;
    event.preventDefault(); // 画面を送らず、速さの一覧も開かない
    if (!event.repeat) toggle();
  } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault(); // 速さの上でも、速さは変えない
    go(playback.current + (event.key === "ArrowLeft" ? -1 : 1));
  } else if (event.key === "Escape" && !cards.close()) {
    all = false;
    draw();
  }
});

function tick() {
  if (!clock.playing) return;
  playback.tick();
  draw();
  if (playback.ended) followUp();
}
function animate() {
  tick();
  requestAnimationFrame(animate);
}
addEventListener("resize", draw);
// 裏に回したタブでは requestAnimationFrame が止まるので、声が途切れないよう別に進める
setInterval(tick, 200);

/** マウスか指で押しているか。読み込み直すと、つかんでいるものを失う */
let pressed = false;
let asking = false;
/** 壁打ちのページで、版が変わったかを聞き、切りのよい所なら、読み込み直すか次の図へ続ける */
async function followUp() {
  if (!page.live || asking) return;
  asking = true;
  const changed = await versionChanged(document.documentElement.dataset.version ?? "");
  const now = { playing: clock.playing, card: cards.isOpen, hidden: document.hidden, pressed };
  const next = nextFigure(page.live, listedItems(page.guides[0]), opened);
  const { reload, play } = afterAsking(now, changed, playback.ended, next);
  // 読み込み直しを呼んだ後も、しばらく動く。asking を戻さず、2 度目を呼ばない
  if (reload) return reloadPage();
  asking = false;
  if (play !== null) autoplay(play);
}

function autoplay(item: string) {
  playback.autoplay(firstOf(0, item));
  draw();
}

function reloadPage() {
  const saved: Saved = {
    ...playback.saved,
    own: view instanceof FigureView ? view.ownNow() : { zoom: 1, x: 0, y: 0 },
    all,
    cards: [...openedMarks(page.guides[0])],
    opened,
  };
  try {
    sessionStorage.setItem(SAVED, JSON.stringify(saved));
  } catch {
    // 使えなければ、初めて開いたときと同じに出る
  }
  location.reload();
}

function takeSaved(): Saved | null {
  try {
    const text = sessionStorage.getItem(SAVED);
    sessionStorage.removeItem(SAVED);
    return readSaved(text);
  } catch {
    return null;
  }
}

/** 壁打ちのページを、読み込み直す前の続きから出す */
function resumePage(live: Record<string, string>) {
  const saved = takeSaved();
  const to = resume(live, listedItems(page.guides[0]), saved);
  opened = to.opened;
  playback.restore(to, saved);
  for (const mark of saved?.cards ?? []) openedMarks(page.guides[0]).add(mark);
  all = saved?.all ?? false;
  for (const option of rate.options) option.selected = Number(option.value) === clock.rate;
  draw();
  if (saved && to.at === "kept" && view instanceof FigureView) view.moveTo(saved.own);
  if (to.play) {
    const start = () => autoplay(to.item);
    // 読み込み直す間に隠れたら、出るまで始めない
    if (document.hidden) document.addEventListener("visibilitychange", start, { once: true });
    else start();
  }

  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const) {
    addEventListener(type, ({ buttons }) => {
      pressed = !!(buttons & 1);
    });
  }
  setInterval(followUp, 1000);
  document.addEventListener("visibilitychange", followUp);
}

toc = buildGuide();
if (page.live) resumePage(page.live);
else draw();
animate();

// 見た目を確かめる道具が、決まった時刻の姿を出すのに使う
Object.assign(globalThis, {
  owlcast: {
    clock,
    /** 描き終えたら、続きに進む */
    async show(scene: number, time: number, option?: string) {
      document.body.classList.add("shot");
      playback.open(scene);
      const guide = page.guides[playback.place.guide];
      playback.choose(option ?? optionsOf(guide, guide.items[playback.place.item])[0]);
      playback.open(scene, time);
      draw();
      await Promise.all([...document.images].map((image) => image.decode()));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    },
  },
});
