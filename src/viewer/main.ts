// owldex-impl: viewer.subtitle
import { listedItems, optionsOf } from "../timeline/events.ts";
import { lookAt } from "../timeline/look.ts";
import { compileScene, SCENE_GAP, stateAt } from "../timeline/timeline.ts";
import { BoardView } from "./board.ts";
import { Cards } from "./cards.ts";
import { Clock } from "./clock.ts";
import { FigureView, iconElement } from "./figure.ts";
import type { Page } from "./page.ts";
import type { Player } from "./player.ts";
import { Voice } from "./voice.ts";
import type { State } from "../timeline/timeline.ts";

const { page } = globalThis as unknown as { page: Page };
const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const figure = find("figure");
const notes = find("notes");
const subtitle = find("subtitle");
const play = find<HTMLButtonElement>("play");
const rate = find<HTMLInputElement>("rate");

const clock = new Clock(() => performance.now() / 1000);
const voice = new Voice(document.querySelectorAll("audio"));
/** 始めは、最初の案を選んでいる */
const openScenes = (option?: string) =>
  page.guides.flatMap((guide) =>
    listedItems(guide).flatMap((item) =>
      guide.items[item].scenes.map((scene) => ({ guide, item, scene }))
    )
  ).map(({ guide, item, scene }) => {
    const compiled = compileScene(
      guide,
      scene,
      option ?? optionsOf(guide)[0],
      (line) => line.seconds,
    );
    return {
      guide,
      item,
      name: `${item}/${scene.id}`,
      compiled,
      lines: scene.lines.map((line, i) => ({ ...line, ...compiled.lines[i] })),
      hasNotes: compiled.events.some(({ motion }) => "note" in motion || "stamp" in motion),
    };
  });
let scenes = openScenes();
let current = 0;
let view: FigureView | BoardView | null = null;
let board: BoardView | null = null;
/** 今描いてある図と、重ねた表の名前。場面を替えたら null にして、どちらも作り直す */
let drawn: { figure: string; board?: string } | null = null;
/** カードを開く前に再生していたか */
let held = false;
const player: Player = {
  hold() {
    held = clock.playing;
    setPlaying(false);
  },
  release() {
    if (held) setPlaying(true);
  },
  openScene(name) {
    const { guide } = scenes[current];
    openScene(
      scenes.findIndex((scene) => scene.guide === guide && scene.name === name),
      0,
    );
    draw();
  },
  draw,
};
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let cards = new Cards(figure, page.guides[0], page.icons, player);

function openScene(index: number, time: number) {
  voice.stop();
  if (scenes[index].guide !== scenes[current].guide) {
    cards.remove();
    cards = new Cards(figure, scenes[index].guide, page.icons, player);
  }
  current = index;
  clock.seek(time);
  drawn = null;
}

/** 出す図が替わったときだけ、作り直す */
function build(state: State) {
  const { guide } = scenes[current];
  if (drawn?.figure !== state.figure) {
    view?.element.remove();
    const shown = guide.figures[state.figure];
    if (shown.type === "diagram") {
      const [base] = state.figure.split(".");
      const marks = guide.marks.map((mark) => ({
        ...mark,
        at: mark.at.flatMap((at) => at.startsWith(`${base}.`) ? [at.slice(base.length + 1)] : []),
      }));
      const icons = { ...page.icons, ...guide.images };
      view = new FigureView(shown, icons, marks, "図", cards.input(state.figure));
    } else {
      view = new BoardView(shown, true);
    }
    figure.prepend(view.element);
  }
  if (!drawn || drawn.board !== state.board?.figure) {
    board?.element.remove();
    const over = state.board && guide.figures[state.board.figure];
    board = over && over.type !== "diagram" ? new BoardView(over, false) : null;
    if (board) figure.append(board.element);
  }
  drawn = { figure: state.figure, board: state.board?.figure };
}

function draw() {
  const { compiled, lines, hasNotes } = scenes[current];
  const state = lookAt(compiled, clock.now(), calm.matches);
  build(state);
  if (view instanceof FigureView) {
    view.show(state, figure.clientWidth, figure.clientHeight, hasNotes, cards.width);
  } else view?.show(state, 1, hasNotes, cards.width);
  if (state.board) board?.show(state, state.board.shown, false, cards.width);

  const line = lines[state.line];
  subtitle.className = line.speaker;
  if (subtitle.textContent !== line.text) subtitle.textContent = line.text;

  notes.className = state.board ? "beside" : "";
  notes.replaceChildren(...state.notes.map(({ title, text, stamp, shown }) => {
    const note = document.createElement("div");
    note.className = stamp ? "note stamp" : "note";
    if (stamp) note.append(iconElement(page.icons.ban, {}));
    note.style.opacity = `${shown}`;
    note.style.translate = `0 ${(1 - shown) * 8}px`;
    const heading = document.createElement("b");
    heading.textContent = title;
    note.append(heading, text ?? "");
    return note;
  }));
}

function tick() {
  if (!clock.playing) return;
  const end = scenes[current].compiled.seconds;
  const next = scenes[current + 1];
  // 本編の後の深掘りは、続けて流さない
  if (next?.guide.main.includes(next.item)) {
    if (clock.now() >= end + SCENE_GAP) openScene(current + 1, 0);
  } else if (clock.now() >= end) {
    clock.seek(end);
    setPlaying(false);
  }
  // 次の場面に移ったら、時刻が進む前に鳴らし始める
  const { compiled, lines } = scenes[current];
  voice.follow(clock, lines[stateAt(compiled, clock.now()).line]);
  draw();
}

function setPlaying(playing: boolean) {
  if (playing) clock.play();
  else {
    clock.pause();
    voice.stop();
  }
  play.replaceChildren(iconElement(page.icons[playing ? "pause" : "play"], {}));
  play.setAttribute("aria-label", playing ? "停止" : "再生");
}

play.onclick = () => {
  const next = scenes[current + 1];
  const last = !next?.guide.main.includes(next.item);
  if (last && clock.now() >= scenes[current].compiled.seconds) openScene(0, 0);
  setPlaying(!clock.playing);
  draw();
};

rate.oninput = () => {
  clock.rate = rate.valueAsNumber;
  find("rate-text").textContent = `${clock.rate.toFixed(2)}×`;
};

addEventListener("resize", draw);
function animate() {
  tick();
  requestAnimationFrame(animate);
}
// 裏に回したタブでは requestAnimationFrame が止まるので、声が途切れないよう別に進める
setInterval(tick, 200);

openScene(0, 0);
setPlaying(false);
draw();
animate();

// 見た目を確かめる道具が、決まった時刻の姿を出すのに使う
Object.assign(globalThis, {
  owlcast: {
    clock,
    /** 描き終えたら、続きに進む */
    async show(scene: number, time: number, option?: string) {
      scenes = openScenes(option);
      openScene(scene, time);
      draw();
      await Promise.all([...document.images].map((image) => image.decode()));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    },
  },
});
