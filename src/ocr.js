import { createWorker } from "tesseract.js";
import { parseScorecardText } from "./parser.js";

const BASE = import.meta.env.BASE_URL || "/";

async function fileToBitmap(file) {
  if (window.createImageBitmap) return createImageBitmap(file);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function preprocessImage(file) {
  const source = await fileToBitmap(file);
  const max = 1800;
  const scale = Math.min(1, max / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, width, height);
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  const contrast = 1.28;
  const intercept = 128 * (1 - contrast);
  for (let i = 0; i < data.length; i += 4) {
    let gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    gray = Math.max(0, Math.min(255, gray * contrast + intercept));
    data[i] = data[i + 1] = data[i + 2] = gray;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export async function recognizeScorecard(file, { completed = false } = {}) {
  const canvas = await preprocessImage(file);
  const preview = canvas.toDataURL("image/jpeg", 0.84);
  const worker = await createWorker("eng", 1, {
    workerPath: `${BASE}tesseract/worker.min.js`,
    corePath: `${BASE}tesseract/tesseract-core-simd-lstm.wasm.js`,
    langPath: `${BASE}tesseract`,
    gzip: true,
  });
  try {
    const { data } = await worker.recognize(canvas);
    const text = data.text || "";
    return {
      preview,
      text,
      parsed: parseScorecardText(text, { completed }),
    };
  } finally {
    await worker.terminate();
  }
}
