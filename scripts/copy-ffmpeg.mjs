import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const core = require.resolve("@ffmpeg/core");
const wrapper = join(dirname(require.resolve("@ffmpeg/ffmpeg/worker")), "../umd");
const output = new URL("../public/ffmpeg/0.12.15-0.12.10/", import.meta.url);

await mkdir(output, { recursive: true });
await Promise.all([
  copyFile(core, new URL("ffmpeg-core.js", output)),
  copyFile(join(dirname(core), "ffmpeg-core.wasm"), new URL("ffmpeg-core.wasm", output)),
  copyFile(join(wrapper, "ffmpeg.js"), new URL("ffmpeg.js", output)),
  copyFile(join(wrapper, "814.ffmpeg.js"), new URL("814.ffmpeg.js", output)),
]);
