import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { parseScorecardText } from "./parser.js";

function runTesseract(imagePath) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "tesseract",
      [imagePath, "stdout", "-l", "eng", "--psm", "6"],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => {
      out += d.toString();
    });
    child.stderr.on("data", (d) => {
      err += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(err || `tesseract exited ${code}`));
    });
  });
}

async function tesseractJs(imagePath) {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng");
  try {
    const { data } = await worker.recognize(imagePath);
    return data.text || "";
  } finally {
    await worker.terminate();
  }
}

export async function preprocessImage(inputPath, outputPath) {
  await sharp(inputPath)
    .rotate()
    .resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
    .grayscale()
    .normalize()
    .linear(1.25, -12)
    .sharpen()
    .png()
    .toFile(outputPath);
}

export async function recognizeScorecard(inputPath, { completed = false } = {}) {
  const tmp = path.join(
    os.tmpdir(),
    `clay-ocr-${Date.now()}-${Math.random().toString(16).slice(2)}.png`
  );
  await preprocessImage(inputPath, tmp);
  let text = "";
  let engine = "tesseract";
  try {
    try {
      text = await runTesseract(tmp);
    } catch {
      engine = "tesseract.js";
      text = await tesseractJs(tmp);
    }
    const parsed = parseScorecardText(text, { completed });
    return { engine, text, parsed };
  } finally {
    fs.promises.unlink(tmp).catch(() => {});
  }
}
