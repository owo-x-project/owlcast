// owldex-impl: distribution.voicevox-consent
// owldex-impl: distribution.verified-download
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { untar, unzip } from "./archive.ts";

export type Package = {
  /** 置くフォルダの名前。バージョンを含める */
  name: string;
  url: string;
  sha256: string;
};

export const VERSIONS = {
  core: "0.17.1",
  onnxruntime: "1.17.3",
  model: "0.17.1",
  dictionary: "1.11",
};

/** VOICEVOX CORE と ONNX Runtime は OS ごとに違う。[配布物の名前, チェックサム] */
const PLATFORMS: Record<string, { core: [string, string]; onnxruntime: [string, string] }> = {
  "linux-x86_64": {
    core: ["linux-x64", "844b49ce48040ecd85c8b2baaf75f77855277a0f92f6e87ea7ec45c820943323"],
    onnxruntime: ["linux-x64", "72b5287fdd48dc833a9929f6e9e3826e793b54ce1202181be93f63823a222f58"],
  },
  "linux-aarch64": {
    core: ["linux-arm64", "3a5e9876df26fdece0ddb8de9be09f438b4c884dfd0b58d248b27c91e0e6c807"],
    onnxruntime: [
      "linux-arm64",
      "276eedc007b694324f59bc35c2cf9041724eb786608437a649f096edea3943a9",
    ],
  },
  "darwin-x86_64": {
    core: ["osx-x64", "8bbf3c7ff790a787b8cf6db1f654ec39155b1401831ff46051448a8a670e89ce"],
    onnxruntime: ["osx-x86_64", "59edc860252dbb7f64cc2eb72bd4b2904a6df7c35f33dc8082435b9f15a505df"],
  },
  "darwin-aarch64": {
    core: ["osx-arm64", "b3959b18d64f0039e402b4f70f14291a182910bd739eeb6130d1a0324742644d"],
    onnxruntime: ["osx-arm64", "96d7ea1928a0a15485492d37621387df50f40a792e2a6817d4df73ecd18571f2"],
  },
  "windows-x86_64": {
    core: ["windows-x64", "7e6a4f6d39c0a083e694a9191289df3b09725abfa676027228a72c01a2ae565b"],
    onnxruntime: ["win-x64", "32b07e7c6c59030434b54eb0255912510942faf193c7a14e0e1a168db5796265"],
  },
};

function voicevoxPackages(): Package[] {
  const { os, arch } = Deno.build;
  const platform = PLATFORMS[`${os}-${arch}`];
  if (!platform) throw new Error(`VOICEVOX CORE が対応していない環境です：${os} ${arch}`);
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
export function cacheDir(env: Record<string, string | undefined> = Deno.env.toObject()): string {
  const { HOME, LOCALAPPDATA, XDG_CACHE_HOME } = env;
  const base = {
    windows: LOCALAPPDATA,
    darwin: HOME && `${HOME}/Library/Caches`,
  }[Deno.build.os as string] ?? (XDG_CACHE_HOME || HOME && `${HOME}/.cache`);
  if (!base) throw new Error("キャッシュの場所が分かりません（HOME か LOCALAPPDATA がない）");
  return `${base}/owlcast`;
}

const missing = (packages: Package[], cache: string) =>
  packages.filter(({ name }) => !existsSync(`${cache}/voicevox/${name}`));

export function voicevoxReady(): boolean {
  return missing(voicevoxPackages(), cacheDir()).length === 0;
}

/** 足りない配布物だけを取得し、置いた場所を返す。 */
export async function fetchVoicevox(
  accepted: boolean,
  packages = voicevoxPackages(),
  cache = cacheDir(),
): Promise<string> {
  const dir = `${cache}/voicevox`;
  const wanted = missing(packages, cache);
  if (wanted.length && !accepted) throw new Error(CONSENT);
  if (wanted.length) await Deno.mkdir(dir, { recursive: true });
  for (const pack of wanted) {
    // 途中で止まっても使いかけが残らないよう、別の名前で置き終えてから替える
    const temporary = await Deno.makeTempDir({ dir, prefix: ".part-" });
    try {
      await unpack(pack.url, await download(pack), temporary);
      await Deno.rename(temporary, `${dir}/${pack.name}`).catch((error) => {
        // 取得している間に、ほかの voice が先に置いた
        if (!existsSync(`${dir}/${pack.name}`)) throw error;
      });
    } finally {
      if (existsSync(temporary)) await Deno.remove(temporary, { recursive: true });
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
  const bytes = await response.bytes();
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
    await Deno.mkdir(dirname(`${dir}/${path}`), { recursive: true });
    await Deno.writeFile(`${dir}/${path}`, body);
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
