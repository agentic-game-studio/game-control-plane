import { createPlatformerSpec } from "@game-studio/config";

// Each course pairs an opening jump with a different landing-to-landing rhythm.
// Keeping the theme and physics fixed lets a batch compare layouts with the same character.
const courses = [
  { name: "short-hops", firstGap: 72, secondGap: 88 },
  { name: "long-opener", firstGap: 172, secondGap: 80 },
  { name: "long-finish", firstGap: 88, secondGap: 170 },
  { name: "even-strides", firstGap: 132, secondGap: 132 },
  { name: "wide-crossing", firstGap: 166, secondGap: 150 },
];

export function createBatchVariants(count: number) {
  if (!Number.isInteger(count) || count < 10 || count > 50) throw new Error("Choose 10 to 50 variants.");
  return Array.from({ length: count }, (_, index) => {
    const course = courses[Math.floor(index / 2) % courses.length];
    const extended = index % 2 === 1;
    const round = Math.floor(index / (2 * courses.length));
    const name = [course.name, extended ? "three-jumps" : "two-jumps", round + 1].join("-");
    const spec = createPlatformerSpec(name, false);
    const gaps = [course.firstGap, course.secondGap + 8 * round];
    if (extended) gaps.push(112 + 8 * round);
    let x = 0;
    spec.level.platforms = Array.from({ length: gaps.length + 1 }, (_, i) => {
      const width = i === 0 ? 320 : i === gaps.length ? 360 : 260;
      const platform = { id: `p${i + 1}`, type: "solid" as const, x, y: 360, width, height: 48 };
      x += width + (gaps[i] ?? 0);
      return platform;
    });
    spec.level.widthPx = x;
    spec.level.goalPoint.x = x - 80;
    spec.level.collectibles = spec.level.platforms.map(platform => ({
      id: `coin-${platform.id}`, points: 1, x: platform.x + Math.floor(platform.width / 2), y: platform.y - 14,
    }));
    return { name, spec };
  });
}
