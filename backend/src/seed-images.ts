import { lstat, readFile, readdir } from "node:fs/promises";
import sharp from "sharp";
import { hash } from "./common.js";

export const branches = Array.from({ length: 20 }, (_, i) => "b" + (i + 1));
export const slots = ["cover", "detail-1", "detail-2", "detail-3"];
export const sourceDir = "../../지점이미지_v2";
const options = { limitInputPixels: 40_000_000, failOn: "warning" as const };

export async function inspect(bytes: Buffer) {
  const decoder = sharp(bytes, options);
  const meta = await decoder.metadata();
  if (!["jpeg", "png", "webp"].includes(meta.format) || (meta.pages ?? 1) !== 1)
    throw Error("unsupported format or animation");
  const {
    data,
    info: { width, height },
  } = await decoder
    .rotate()
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pixels = hash(data);
  const gray = await sharp(data, { raw: { width, height, channels: 4 } })
    .resize(9, 8, { fit: "fill" })
    .greyscale()
    .removeAlpha()
    .raw()
    .toBuffer();
  let dhash = "";
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const i = y * 9 + x;
      dhash += gray[i] > gray[i + 1] ? "1" : "0";
    }
  return {
    format: meta.format,
    width,
    height,
    size: bytes.length,
    digest: hash(bytes),
    pixels,
    dhash,
  };
}
export type ImageStats = Awaited<ReturnType<typeof inspect>>;
export type Asset = {
  branch: string;
  slot: string;
  name: string;
  source: ImageStats;
  webp: ImageStats;
};
export type Prepared = { asset: Asset; bytes: Buffer };
export type Report = { errors: string[]; warnings: string[] };

export function duplicates(assets: Asset[], report: Report) {
  for (const [i, a] of assets.entries())
    for (const b of assets.slice(0, i)) {
      const label = a.branch + "/" + a.slot + " ↔ " + b.branch + "/" + b.slot;
      for (const kind of ["source", "webp"] as const) {
        const x = a[kind],
          y = b[kind];
        if (x.digest === y.digest)
          report.errors.push(kind + " identical bytes " + label);
        else if (
          x.pixels === y.pixels &&
          x.width === y.width &&
          x.height === y.height
        )
          report.errors.push(kind + " identical pixels " + label);
        else {
          const distance = x.dhash
            .split("")
            .filter((bit, j) => bit !== y.dhash[j]).length;
          if (distance <= 6)
            report.warnings.push(
              kind + " similar dHash=" + distance + " " + label,
            );
        }
      }
    }
}

async function directory(path: string) {
  if (!(await lstat(path)).isDirectory())
    throw Error("expected directory, no symlinks");
  return readdir(path);
}
async function original(path: string) {
  const stat = await lstat(path);
  if (!stat.isFile() || !stat.size || stat.size > 64_000_000)
    throw Error("invalid source file/size");
  return readFile(path);
}
export async function prepare(ids: string[], root = sourceDir) {
  const entries: Prepared[] = [];
  const report: Report = { errors: [], warnings: [] };
  const folders = await directory(root).catch((e) => {
    report.errors.push(String(e));
    return [] as string[];
  });
  for (const branch of ids) {
    try {
      if (!branches.includes(branch) || !folders.includes(branch))
        throw Error("missing exact branch directory");
      const dir = root + "/" + branch,
        files = (await directory(dir)).filter((n) => !n.startsWith("."));
      const used = new Set<string>();
      for (const slot of slots) {
        try {
          const matches = files.filter(
            (n) =>
              n.slice(0, n.lastIndexOf(".")) === slot && n.lastIndexOf(".") > 0,
          );
          if (matches.length !== 1)
            throw Error("expected 1 file, found " + matches.length);
          const name = matches[0];
          used.add(name);
          const raw = await original(dir + "/" + name);
          const source = await inspect(raw);
          const ext = name.split(".").at(-1)!.toLowerCase();
          const label = branch + "/" + name;
          if ((ext === "jpg" ? "jpeg" : ext) !== source.format)
            report.warnings.push(label + " decoded as " + source.format);
          if (source.size > 5_000_000)
            report.warnings.push(label + " local master exceeds 5 MB");
          if (source.width < 800 || source.height < 450)
            report.warnings.push(label + " low resolution");
          const bytes = await sharp(raw, options)
            .rotate()
            .resize({
              width: slot === "cover" ? 1280 : 1920,
              height: 1440,
              fit: "inside",
              withoutEnlargement: true,
            })
            .webp({ quality: 86, effort: 5, smartSubsample: true })
            .toBuffer();
          const webp = await inspect(bytes);
          if (
            webp.format !== "webp" ||
            webp.size > 5_000_000 ||
            webp.width > source.width ||
            webp.height > source.height
          )
            throw Error("invalid webp size or dimensions");
          entries.push({ asset: { branch, slot, name, source, webp }, bytes });
        } catch (e) {
          report.errors.push(branch + "/" + slot + " " + String(e));
        }
      }
      for (const n of files)
        if (!used.has(n)) report.errors.push(branch + " unexpected " + n);
    } catch (e) {
      report.errors.push(branch + " " + String(e));
    }
  }
  return { entries, report };
}

// Repeat immediately before commit so partially replaced input directories never become a batch.
export async function recheck(entries: Prepared[], root = sourceDir) {
  await directory(root);
  for (const branch of new Set(entries.map((x) => x.asset.branch))) {
    const dir = root + "/" + branch;
    const files = (await directory(dir)).filter((n) => !n.startsWith("."));
    if (files.length !== 4) throw Error(branch + " changed file count");
    for (const { asset: a } of entries.filter(
      (x) => x.asset.branch === branch,
    )) {
      if (
        !files.includes(a.name) ||
        hash(await original(dir + "/" + a.name)) !== a.source.digest
      )
        throw Error(branch + " changed source");
    }
  }
}
