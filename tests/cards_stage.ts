// cards_test.ts が、カードだけをブラウザーに出すための入口
import { Cards } from "../src/viewer/cards.ts";
import type { Page } from "../src/viewer/page.ts";

const { page } = globalThis as unknown as { page: Page };
const log: string[] = [];
const root = document.getElementById("figure")!;
const cards = new Cards(root, page.guides[0], page.icons, {
  hold: () => log.push("hold"),
  release: () => log.push("release"),
  openScene: (scene) => log.push(scene),
  draw: () => {},
});
Object.assign(globalThis, { cards, log });
