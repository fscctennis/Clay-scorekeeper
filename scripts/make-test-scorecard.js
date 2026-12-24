import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const outDir = process.argv[2] || "/tmp/clay-test-sheets";
fs.mkdirSync(outDir, { recursive: true });

function svgSheet({ title, date, course, city, rows, completed }) {
  const lineH = 36;
  const top = 210;
  const height = top + rows.length * lineH + 80;
  const header = completed
    ? `<text x="40" y="190" font-size="22" font-family="Arial">STA</text>
       <text x="140" y="190" font-size="22" font-family="Arial">BIRDS</text>
       <text x="280" y="190" font-size="22" font-family="Arial">HITS</text>`
    : `<text x="40" y="190" font-size="22" font-family="Arial">STATION</text>
       <text x="220" y="190" font-size="22" font-family="Arial">BIRDS</text>`;
  const body = rows
    .map((r, i) => {
      const y = top + i * lineH + 24;
      if (completed) {
        return `<text x="50" y="${y}" font-size="24" font-family="Arial">${r.n}</text>
                <text x="160" y="${y}" font-size="24" font-family="Arial">${r.birds}</text>
                <text x="300" y="${y}" font-size="24" font-family="Arial">${r.hits}</text>`;
      }
      return `<text x="70" y="${y}" font-size="24" font-family="Arial">${r.n}</text>
              <text x="250" y="${y}" font-size="24" font-family="Arial">${r.birds}</text>`;
    })
    .join("\n");
  const totalBirds = rows.reduce((n, r) => n + r.birds, 0);
  const totalHits = rows.reduce((n, r) => n + (r.hits || 0), 0);
  return `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${height}">
  <rect width="100%" height="100%" fill="#fffef8"/>
  <text x="40" y="50" font-size="32" font-family="Arial" font-weight="700">${title}</text>
  <text x="40" y="90" font-size="22" font-family="Arial">DATE: ${date}</text>
  <text x="40" y="122" font-size="22" font-family="Arial">COURSE: ${course}</text>
  <text x="40" y="154" font-size="22" font-family="Arial">CITY: ${city}</text>
  ${header}
  ${body}
  <text x="40" y="${height - 30}" font-size="22" font-family="Arial">TOTAL ${totalBirds}${completed ? "  " + totalHits : ""}</text>
</svg>`;
}

const fiveRows = [1, 2, 3, 4, 5].map((n) => ({ n, birds: 5, hits: 4 }));
const sportingBirds = [4, 6, 5, 8, 4, 7, 6, 5, 8, 7, 6, 8, 5, 6, 15];
const sportingRows = sportingBirds.map((birds, i) => ({
  n: i + 1,
  birds,
  hits: Math.max(0, birds - (i % 3)),
}));

const sheets = [
  {
    name: "five-stand-blank.png",
    svg: svgSheet({
      title: "5-STAND SCORECARD",
      date: "12/19/2026",
      course: "Oak Ridge Clays",
      city: "Tulsa",
      rows: fiveRows,
      completed: false,
    }),
  },
  {
    name: "sporting-100-blank.png",
    svg: svgSheet({
      title: "SPORTING CLAYS SCORECARD",
      date: "12/19/2026",
      course: "Redbud Range",
      city: "Edmond",
      rows: sportingRows,
      completed: false,
    }),
  },
  {
    name: "sporting-completed.png",
    svg: svgSheet({
      title: "SPORTING CLAYS SCORECARD",
      date: "09/14/2024",
      course: "Redbud Range",
      city: "Edmond",
      rows: sportingRows,
      completed: true,
    }),
  },
];

for (const sheet of sheets) {
  const dest = path.join(outDir, sheet.name);
  await sharp(Buffer.from(sheet.svg)).png().toFile(dest);
  console.log(dest);
}
