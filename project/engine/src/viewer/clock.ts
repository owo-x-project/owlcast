// owldex-impl: viewer.speed
/** 場面の時刻を進める時計。source は、実際の時間を秒で返す。 */
export class Clock {
  #source: () => number;
  #time = 0;
  /** 最後に #time を決めたときの、実際の時間。止めている間は null */
  #since: number | null = null;
  /** 再生したまま進みを止めた、実際の時間。止めていなければ null */
  #waiting: number | null = null;
  #rate = 1;

  constructor(source: () => number) {
    this.#source = source;
  }

  now(): number {
    if (this.#since === null || this.#waiting !== null) return this.#time;
    return this.#time + (this.#source() - this.#since) * this.#rate;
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
    this.#waiting = null;
  }

  seek(time: number) {
    this.#time = time;
    this.#waiting = null;
    if (this.playing) this.#since = this.#source();
  }

  /** 再生したまま、今の時刻で進みを止める。seek か go で、また進む */
  wait() {
    if (!this.playing) return;
    this.#time = this.now();
    this.#waiting = this.#source();
  }

  go() {
    if (this.#waiting !== null) this.seek(this.#time);
  }

  /** wait で止めてから過ぎた、実際の秒。止めていなければ null */
  get waited(): number | null {
    return this.#waiting === null ? null : this.#source() - this.#waiting;
  }

  get rate(): number {
    return this.#rate;
  }

  set rate(rate: number) {
    // 待っている間に変えても、待つのをやめない
    if (this.#waiting === null) this.seek(this.now());
    this.#rate = rate;
  }
}
