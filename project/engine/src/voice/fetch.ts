// owldex-impl: distribution.voicevox-consent
// owldex-impl: distribution.verified-download
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import process from "node:process";
import { untar, unzip } from "./archive.ts";

export type Package = {
  /** 置くフォルダの名前。バージョンを含める */
  name: string;
  url: string;
  sha256: string;
  /** 規約への同意なしで取得してよいもの */
  free?: true;
};

export type Host = { platform: string; arch: string; glibc?: string };

export const VERSIONS = {
  core: "0.17.1",
  onnxruntime: "1.17.3",
  model: "0.17.1",
  dictionary: "1.11",
};

/**
 * VOICEVOX CORE を呼び出す部品のバージョン。
 * クリップの名前は VERSIONS のすべてから決まるので、声を変えないこれは、VERSIONS に入れない
 */
export const KOFFI = "3.5.1";

/**
 * VOICEVOX CORE、ONNX Runtime、koffi は、OS と CPU ごとに違う。
 * koffi はチェックサム、ほかは [配布物の名前, チェックサム]
 */
const PLATFORMS: Record<
  string,
  { koffi: string; core: [string, string]; onnxruntime: [string, string] }
> = {
  "linux-x64": {
    koffi: "fd06114d060c7ad5856c12d7562787073d8ed56675c57dd485c87cfbaf2e0f25",
    core: ["linux-x64", "844b49ce48040ecd85c8b2baaf75f77855277a0f92f6e87ea7ec45c820943323"],
    onnxruntime: ["linux-x64", "72b5287fdd48dc833a9929f6e9e3826e793b54ce1202181be93f63823a222f58"],
  },
  "linux-arm64": {
    koffi: "b1686e32bafbcf58869c09bffec082accb4008621e881c84e505883f731a8c3a",
    core: ["linux-arm64", "3a5e9876df26fdece0ddb8de9be09f438b4c884dfd0b58d248b27c91e0e6c807"],
    onnxruntime: [
      "linux-arm64",
      "276eedc007b694324f59bc35c2cf9041724eb786608437a649f096edea3943a9",
    ],
  },
  "darwin-x64": {
    koffi: "4851b1affc7b298b7366e653e3af42815930f68e2da5fc66ae63ab9fdd72dabb",
    core: ["osx-x64", "8bbf3c7ff790a787b8cf6db1f654ec39155b1401831ff46051448a8a670e89ce"],
    onnxruntime: ["osx-x86_64", "59edc860252dbb7f64cc2eb72bd4b2904a6df7c35f33dc8082435b9f15a505df"],
  },
  "darwin-arm64": {
    koffi: "6ecf86348be5302bb2edc6c1defc03daffb392e7212ee0512715485ffaae2040",
    core: ["osx-arm64", "b3959b18d64f0039e402b4f70f14291a182910bd739eeb6130d1a0324742644d"],
    onnxruntime: ["osx-arm64", "96d7ea1928a0a15485492d37621387df50f40a792e2a6817d4df73ecd18571f2"],
  },
  "win32-x64": {
    koffi: "1261fef8911fd2507733bab0d1d3e4a975beb936e5b86f116fdd55630cdd2ecb",
    core: ["windows-x64", "7e6a4f6d39c0a083e694a9191289df3b09725abfa676027228a72c01a2ae565b"],
    onnxruntime: ["win-x64", "32b07e7c6c59030434b54eb0255912510942faf193c7a14e0e1a168db5796265"],
  },
};

/** 今のパソコン。glibc は、Linux のほかと、glibc でない Linux（musl）では undefined */
export function host(): Host {
  const { platform, arch } = process;
  if (platform !== "linux") return { platform, arch };
  // 付けないと、開いている接続の相手の名前を調べるのを待つことがある。Deno の型にはない
  Object.assign(process.report, { excludeNetwork: true });
  const { header } = process.report.getReport() as { header: { glibcVersionRuntime?: string } };
  return { platform, arch, glibc: header.glibcVersionRuntime };
}

// owldex-impl: distribution.platforms
/** 対応しない環境なら、対応する環境を示して投げる */
export function voicevoxPackages({ platform: os, arch, glibc } = host()): Package[] {
  const key = `${os}-${arch}`;
  const platform = PLATFORMS[key];
  if (!platform || os === "linux" && !(Number(glibc?.split(".")[1]) >= 34)) {
    const libc = os === "linux" ? `（${glibc ? `glibc ${glibc}` : "glibc ではない"}）` : "";
    throw new Error(
      `声を作るのに要る VOICEVOX CORE が対応していない環境です：${os} ${arch}${libc}\n` +
        "対応しているのは、Linux（glibc 2.34 以降）と macOS の x64 と arm64、Windows の x64 です。",
    );
  }
  const { core, onnxruntime, model, dictionary } = VERSIONS;
  const github = "https://github.com";
  const models = `${github}/VOICEVOX/voicevox_vvm/releases/download/${model}`;
  const runtime = `voicevox_onnxruntime-${onnxruntime}`;
  return [
    {
      name: `core-${core}`,
      url: `${github}/VOICEVOX/voicevox_core/releases/download/${core}/` +
        `voicevox_core-${platform.core[0]}-${core}.zip`,
      sha256: platform.core[1],
    },
    {
      name: `onnxruntime-${onnxruntime}`,
      url: `${github}/VOICEVOX/onnxruntime-builder/releases/download/${runtime}/` +
        `voicevox_onnxruntime-${platform.onnxruntime[0]}-${onnxruntime}.tgz`,
      sha256: platform.onnxruntime[1],
    },
    {
      name: `model-${model}`,
      url: `${models}/0.vvm`,
      sha256: "ecd35374d4182cd883cba5040376f7f888cc6ba248b1c2f4cea07cdb34bb1318",
    },
    {
      name: `model-terms-${model}`,
      url: `${models}/TERMS.txt`,
      sha256: "9c0caf98b31ef82e3686e8fca39d53c85965059d2206be3c83efc3751d32c83a",
    },
    {
      name: `dictionary-${dictionary}`,
      url: `${github}/r9y9/open_jtalk/releases/download/v1.11.1/` +
        `open_jtalk_dic_utf_8-${dictionary}.tar.gz`,
      sha256: "fe6ba0e43542cef98339abdffd903e062008ea170b04e7e2a35da805902f382a",
    },
    {
      name: `koffi-${KOFFI}`,
      url: `https://registry.npmjs.org/@koromix/koffi-${key}/-/koffi-${key}-${KOFFI}.tgz`,
      sha256: platform.koffi,
      free: true,
    },
  ];
}

const CONSENT = `VOICEVOX を取得していません。取得するには、次の利用規約への同意が要ります。
  音声モデルと、四国めたん、ずんだもんの声
    https://github.com/VOICEVOX/voicevox_vvm/releases/download/${VERSIONS.model}/TERMS.txt
    https://zunko.jp/con_ongen_kiyaku.html
  VOICEVOX ONNX Runtime
    https://github.com/VOICEVOX/onnxruntime-builder/releases/tag/voicevox_onnxruntime-${VERSIONS.onnxruntime}
取得する量は約 92 MB です。公式の配布元から、このパソコンのキャッシュに置きます。
同意するときは、--accept-voicevox-terms を付けて呼んでください。`;

/** OS のキャッシュの場所の中の、owlcast のフォルダ */
export function cacheDir(env: Record<string, string | undefined> = process.env): string {
  const { HOME, LOCALAPPDATA, XDG_CACHE_HOME } = env;
  const base = {
    win32: LOCALAPPDATA,
    darwin: HOME && `${HOME}/Library/Caches`,
  }[process.platform as string] ?? (XDG_CACHE_HOME || HOME && `${HOME}/.cache`);
  if (!base) throw new Error("キャッシュの場所が分かりません（HOME か LOCALAPPDATA がない）");
  return `${base}/owlcast`;
}

const missing = (packages: Package[], cache: string) =>
  packages.filter(({ name }) => !existsSync(`${cache}/voicevox/${name}`));

export function voicevoxReady(): boolean {
  return missing(voicevoxPackages(), cacheDir()).length === 0;
}

/** 足りない配布物だけを取得し、置いた場所を返す。同意は、要るものが足りないときだけ確かめる */
export async function fetchVoicevox(
  accepted: boolean,
  packages = voicevoxPackages(),
  cache = cacheDir(),
): Promise<string> {
  const dir = `${cache}/voicevox`;
  const wanted = missing(packages, cache);
  if (!accepted && wanted.some(({ free }) => !free)) throw new Error(CONSENT);
  if (wanted.length) await mkdir(dir, { recursive: true });
  for (const pack of wanted) {
    // 途中で止まっても使いかけが残らないよう、別の名前で置き終えてから替える
    const temporary = await mkdtemp(`${dir}/.part-`);
    try {
      await unpack(pack.url, await download(pack), temporary);
      await rename(temporary, `${dir}/${pack.name}`).catch((error) => {
        // 取得している間に、ほかの voice が先に置いた
        if (!existsSync(`${dir}/${pack.name}`)) throw error;
      });
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }
  return dir;
}

async function download({ url, sha256 }: Package): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url);
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`取得できませんでした（${response.status}）：${url}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== sha256) {
    throw new Error(
      `取得したもののチェックサムが合わないため、消しました：${url}\n  期待 ${sha256}\n  実際 ${actual}`,
    );
  }
  return bytes;
}

async function unpack(url: string, bytes: Uint8Array<ArrayBuffer>, dir: string) {
  const write = async (path: string, body: Uint8Array) => {
    await mkdir(dirname(`${dir}/${path}`), { recursive: true });
    await writeFile(`${dir}/${path}`, body);
  };
  const files = url.endsWith(".zip")
    ? unzip(bytes)
    : /\.(tgz|tar\.gz)$/.test(url)
    ? untar(new Blob([bytes]).stream())
    : null;
  if (!files) return await write(url.split("/").at(-1)!, bytes);
  // どの配布物も、バージョンの付いたフォルダ 1 つに入っているので、その 1 段を外す
  for await (const { name, body } of files) await write(name.replace(/^[^/]+\//, ""), body);
}
