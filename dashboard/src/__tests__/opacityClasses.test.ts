// @vitest-environment node
/// <reference types="vite/client" />
import postcss from 'postcss';
import tailwindcss, { type Config } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

/** Every source file except tests, whose strings may name broken classes on purpose. */
const SOURCES = import.meta.glob<string>(['../**/*.{ts,tsx}', '!./**'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
const CONFIG_PATH = new URL('../../tailwind.config.js', import.meta.url).pathname;

const OPACITY_CLASS =
  /(?<![\w/.#-])(?:[a-z][\w-]*(?:\[[^\]\s]*\])?:)*(?:bg|text|border|ring|shadow|from|via|to|divide|outline|fill|stroke|accent|caret|decoration|placeholder)-(?:[a-z][\w-]*|\[[^\]\s]+\])\/(?:\[[^\]\s]+\]|\d+(?:\.\d+)?)(?![\w/.-])/g;

function findOpacityClasses(source: string): string[] {
  return [...new Set(source.match(OPACITY_CLASS) ?? [])];
}

/** The classes Tailwind quietly produces no CSS for. */
async function findDropped(classes: string[], config: Config | string): Promise<string[]> {
  const { css } = await postcss([tailwindcss(config)]).process('@tailwind utilities;', {
    from: undefined,
  });
  const generated = css.replace(/\\/g, '');
  return classes.filter((name) => !generated.includes(`.${name}`));
}

describe('Tailwind opacity classes', () => {
  it('generates CSS for every opacity class in src/', async () => {
    const byFile = Object.entries(SOURCES).map(([file, source]) => ({
      file,
      classes: findOpacityClasses(source),
    }));
    const all = [...new Set(byFile.flatMap(({ classes }) => classes))];
    expect(byFile.length).toBeGreaterThan(20);
    expect(all.length).toBeGreaterThan(20);

    const dropped = new Set(await findDropped(all, CONFIG_PATH));
    const report = byFile.flatMap(({ file, classes }) =>
      classes.filter((name) => dropped.has(name)).map((name) => `${file}: ${name}`),
    );
    expect(report).toEqual([]);
  });

  it('would catch the classes that once left the panels see-through', async () => {
    const source = 'className="bg-[#101620]/84 border-white/12 hover:bg-white/10"';
    const classes = findOpacityClasses(source);
    expect(classes).toEqual(['bg-[#101620]/84', 'border-white/12', 'hover:bg-white/10']);
    const stockTailwind: Config = { content: [{ raw: source }] };
    expect(await findDropped(classes, stockTailwind)).toEqual(['bg-[#101620]/84', 'border-white/12']);
  });
});
