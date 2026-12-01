import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createMarkdownRenderer } from 'vitepress';
import { describe, expect, it } from 'vitest';

import { ediocracyMarkdown } from '../.vitepress/markdown.ts';
import { checkDocument, checkDownloadLinks, checkSidebarSlugs } from '../scripts/check-content.mjs';
import { segmentRole } from '../src/lib/walkthrough.mjs';

const guideRoot = fileURLToPath(new URL('..', import.meta.url));

const examplePages = [
  ['guide/examples/single-eb.md', 'single-eb.edi'],
  ['guide/examples/medicare-secondary-payer.md', 'medicare-secondary-payer.edi'],
  ['guide/examples/medicare-primary-commercial-secondary.md', 'medicare-primary-commercial-secondary.edi'],
  ['guide/examples/medicare-advantage.md', 'medicare-advantage.edi'],
  ['guide/examples/multiple-interchanges.md', 'multiple-interchanges.edi'],
];

const coordinationPages = [
  'guide/examples/medicare-secondary-payer.md',
  'guide/examples/medicare-primary-commercial-secondary.md',
];

const validDocument = `---
title: Valid page
---

Introductory paragraph.

## Section

Content with a [local page](/reference/segments).
`;
const validRoutes = ['', 'reference/segments'];

function readGuideFile(relativePath) {
  return readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8');
}

describe('guide pages', () => {
  it('should define every cross-page domain and X12 term in the terminology table', () => {
    const source = readGuideFile('guide/reference/terminology.md');
    const requiredTerms = [
      'HSD',
      '2120',
      'LS',
      'LE',
      'ISA',
      'IEA',
      'GS',
      'GE',
      'ST',
      'SE',
      'BHT',
      'API',
      'JSON',
      'RFI',
    ];
    const missingTerms = requiredTerms.filter((term) => !new RegExp('\\|\\s*`?' + term + '`?\\s*\\|').test(source));

    expect(missingTerms).toEqual([]);
  });
});

describe('example pages', () => {
  it.each(examplePages)('should render %s with X12Example for %s and no imports', (relativePath, filename) => {
    const source = readGuideFile(relativePath);

    expect(source).not.toMatch(/^import /m);
    expect(source).toContain(`<X12Example file="${filename}" />`);
  });

  it.each(examplePages)('should give %s the Scenario, Complete response, and Sources sections in order', (relativePath) => {
    const source = readGuideFile(relativePath);
    const sectionPositions = ['Scenario', 'Complete response', 'Sources'].map((section) => source.indexOf(`## ${section}`));
    const sortedPositions = sectionPositions.toSorted((left, right) => left - right);

    expect(sectionPositions.every((position) => position >= 0)).toBe(true);
    expect(sectionPositions).toEqual(sortedPositions);
  });

  it('should state the example scope in the example index', () => {
    const index = readGuideFile('guide/reference/examples.md');

    expect(index).toMatch(/written for this guide/i);
  });

  it.each(coordinationPages)('should not document unsupported SBR segments in %s', (relativePath) => {
    const source = readGuideFile(relativePath);

    expect(source).not.toMatch(/\bSBR\b/);
  });
});

describe('segmentRole', () => {
  it.each([
    ['EB01=1', 'benefit'],
    ['NM103', 'hierarchy'],
    ['ISA13', 'envelope'],
    ['BHT', 'context'],
  ])('should give %s the %s role', (text, role) => {
    expect(segmentRole(text)).toBe(role);
  });

  it.each(['STATUS', 'readX12', '2120'])('should give %s no role', (text) => {
    expect(segmentRole(text)).toBeUndefined();
  });
});

describe('ediocracyMarkdown', () => {
  const source = `Intro.

## With notes

::: tip Reads as
A limit of five visits.
:::

Section text with \`EB01\`.

## Without notes

Plain text.
`;

  it('should put the notes of an H2 section in a margin column after the section text', async () => {
    const md = await createMarkdownRenderer(guideRoot, { config: ediocracyMarkdown });
    const html = md.render(source);
    const mainStart = html.indexOf('<div class="edi-columns-main">');
    const textPosition = html.indexOf('Section text');
    const marginStart = html.indexOf('<div class="edi-columns-margin">');
    const notePosition = html.indexOf('<p class="edi-note-label">Reads as</p>');

    expect(mainStart).toBeGreaterThan(html.indexOf('With notes'));
    expect(textPosition).toBeGreaterThan(mainStart);
    expect(marginStart).toBeGreaterThan(textPosition);
    expect(notePosition).toBeGreaterThan(marginStart);
    expect(html.match(/edi-columns-main/g)).toHaveLength(1);
  });

  it('should give inline code that starts with a segment ID its role class', async () => {
    const md = await createMarkdownRenderer(guideRoot, { config: ediocracyMarkdown });
    const html = md.render(source);

    expect(html).toContain('<code class="edi-role-benefit">EB01</code>');
  });
});

describe('checkDocument', () => {
  it('should accept a valid document', () => {
    const findings = checkDocument(validDocument, 'guide/valid.md');

    expect(findings).toEqual([]);
  });

  it('should report a missing frontmatter title', () => {
    const source = validDocument.replace('title: Valid page', 'description: Missing title');
    const findings = checkDocument(source, 'guide/valid.md');

    expect(findings).toMatchObject([{ code: 'missing-title' }]);
  });

  it('should report a Markdown H1', () => {
    const source = validDocument.replace('Introductory paragraph.', '# Duplicate title\n\nIntroductory paragraph.');
    const findings = checkDocument(source, 'guide/valid.md');

    expect(findings).toMatchObject([{ code: 'duplicate-h1' }]);
  });

  it('should report skipped heading levels', () => {
    const source = validDocument.replace('## Section', '#### Skipped section');
    const findings = checkDocument(source, 'guide/valid.md');

    expect(findings).toMatchObject([{ code: 'skipped-heading' }]);
  });

  it('should ignore banned phrases inside fenced code', () => {
    const source = `${validDocument}\n\`\`\`text\nPlease note: this is fixture text.\n\`\`\`\n`;
    const findings = checkDocument(source, 'guide/valid.md');

    expect(findings).toEqual([]);
  });

  it.each([
    'Please note this prose.',
    'This is easy prose.',
  ])('should report the banned phrase in "%s"', (paragraph) => {
    const source = validDocument.replace('Introductory paragraph.', paragraph);
    const findings = checkDocument(source, 'guide/valid.md');

    expect(findings).toMatchObject([{ code: 'banned-phrase' }]);
  });
});

describe('checkSidebarSlugs', () => {
  it('should accept slugs that match content routes', () => {
    const findings = checkSidebarSlugs(['', 'reference/segments'], validRoutes);

    expect(findings).toEqual([]);
  });

  it('should report a slug with no content route', () => {
    const findings = checkSidebarSlugs(['reference/missing'], validRoutes);

    expect(findings).toMatchObject([{ code: 'missing-sidebar-target' }]);
  });
});

describe('checkDownloadLinks', () => {
  it('should report a download link to a file missing from public', () => {
    const source = 'Download [the example](/examples/single-eb.edi) or [another](/examples/missing.edi).\n';
    const findings = checkDownloadLinks(source, 'guide/valid.md', ['examples/single-eb.edi']);

    expect(findings).toMatchObject([{ code: 'missing-download', line: 1 }]);
  });
});
