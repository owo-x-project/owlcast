import process from "node:process";
import { main, Stop } from "./cli.ts";

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  // process.exit で止めると、パイプに出している途中の文が切れる
  process.exitCode = error instanceof Stop ? error.code : 1;
}
