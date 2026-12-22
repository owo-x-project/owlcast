// owldex-impl: viewer.subtitle
import { compileScene, SCENE_GAP, stateAt } from "../timeline/timeline.ts";
import { Clock } from "./clock.ts";
import { FigureView, iconElement } from "./figure.ts";
import type { Page } from "./page.ts";
import { Voice } from "./voice.ts";

const { page } = globalThis as unknown as { page: Page };
const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const figure = find("figure");
const notes = find("notes");
const subtitle = find("subtitle");
const play = find<HTMLButtonElement>("play");
const rate = find<HTMLInputElement>("rate");

const clock = new Clock(() => performance.now() / 1000);
const voice = new Voice(document.querySelectorAll("audio"));
const scenes = page.scenes.map((scene) => {
  const compiled = compileScene(page, scene, null, (line) => line.seconds);
  return {
    compiled,
    lines: scene.lines.map((line, i) => ({ ...line, ...compiled.lines[i] })),
    hasNotes: scene.lines.some(({ motion }) => motion.some((part) => "note" in part)),
  };
});
let current = 0;
let view: FigureView;

function openScene(index: number, time: number) {
  voice.stop();
  current = index;
  clock.seek(time);
  view?.element.remove();
  view = new FigureView(scenes[index].compiled.figure, page.icons, "図");
  figure.prepend(view.element);
}

function draw() {
  const { compiled, lines, hasNotes } = scenes[current];
  const state = stateAt(compiled, clock.now());
  view.show(state, figure.clientWidth, figure.clientHeight, hasNotes);

  const line = lines[state.line];
  subtitle.className = line.speaker;
  if (subtitle.textContent !== line.text) subtitle.textContent = line.text;

  notes.replaceChildren(...state.notes.map(({ title, text, shown }) => {
    const note = document.createElement("div");
    note.className = "note";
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
  if (current + 1 < scenes.length) {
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
  const last = scenes.length - 1;
  if (current === last && clock.now() >= scenes[last].compiled.seconds) openScene(0, 0);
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
    show(scene: number, time: number) {
      openScene(scene, time);
      draw();
    },
  },
});
