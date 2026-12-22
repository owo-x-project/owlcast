// owldex-impl: viewer.speed
/** 場面の時刻を進める時計。source は、実際の時間を秒で返す。 */
export class Clock {
  #source: () => number;
  #time = 0;
  /** 最後に #time を決めたときの、実際の時間。止めている間は null */
  #since: number | null = null;
  #rate = 1;

  constructor(source: () => number) {
    this.#source = source;
  }

  now(): number {
    return this.#time + (this.#since === null ? 0 : (this.#source() - this.#since) * this.#rate);
  }

  get playing(): boolean {
    return this.#since !== null;
  }

  play() {
    this.#since ??= this.#source();
  }

  pause() {
    this.#time = this.now();
    this.#since = null;
  }

  seek(time: number) {
    this.#time = time;
    if (this.playing) this.#since = this.#source();
  }

  get rate(): number {
    return this.#rate;
  }

  set rate(rate: number) {
    this.seek(this.now());
    this.#rate = rate;
  }
}
