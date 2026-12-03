import JSZip from "jszip";

function normalize(path: string) {
  const parts: string[] = [];
  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

export async function live2dSettingsFromZip(data: ArrayBuffer) {
  const zip = await JSZip.loadAsync(data);
  const urls = new Map<string, string>();

  for (const [path, entry] of Object.entries(zip.files)) {
    if (entry.dir || /\.(cmo3|can3)$/i.test(path)) continue;
    const bytes = await entry.async("arraybuffer");
    const type = path.endsWith(".json") ? "application/json" : "application/octet-stream";
    urls.set(normalize(path), URL.createObjectURL(new Blob([bytes], { type })));
  }

  const modelPath = [...urls.keys()].find((path) => path.endsWith(".model3.json"));
  if (!modelPath) throw new Error("The zip does not contain a model3.json file.");

  const settings = (await (await fetch(urls.get(modelPath)!)).json()) as {
    FileReferences: {
      Moc?: string;
      Textures?: string[];
      Physics?: string;
      Pose?: string;
      UserData?: string;
      DisplayInfo?: string;
      Expressions?: { Name?: string; File: string }[];
      Motions?: Record<string, { File: string }[]>;
    };
  };

  const base = modelPath.includes("/") ? modelPath.slice(0, modelPath.lastIndexOf("/") + 1) : "";
  const rewrite = (relative: string) => urls.get(normalize(base + relative)) ?? urls.get(normalize(relative)) ?? relative;
  const refs = settings.FileReferences;
  if (refs.Moc) refs.Moc = rewrite(refs.Moc);
  if (refs.Physics) refs.Physics = rewrite(refs.Physics);
  if (refs.Pose) refs.Pose = rewrite(refs.Pose);
  if (refs.UserData) refs.UserData = rewrite(refs.UserData);
  if (refs.DisplayInfo) refs.DisplayInfo = rewrite(refs.DisplayInfo);
  refs.Textures = (refs.Textures ?? []).map(rewrite);
  refs.Expressions = (refs.Expressions ?? []).map((expression) => ({ ...expression, File: rewrite(expression.File) }));
  if (refs.Motions) {
    for (const group of Object.keys(refs.Motions)) {
      refs.Motions[group] = refs.Motions[group].map((motion) => ({ ...motion, File: rewrite(motion.File) }));
    }
  }

  return Object.assign(settings, { url: modelPath });
}
