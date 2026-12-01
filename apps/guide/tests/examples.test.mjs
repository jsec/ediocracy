import { readFileSync } from 'node:fs';

import { readX12 } from '@ediocracy/parser';
import { describe, expect, it } from 'vitest';

import { EXAMPLE_FILENAMES } from '../src/lib/examples.mjs';
import { buildWalkthrough } from '../src/lib/walkthrough.mjs';

const LINE_BREAKS = /\r?\n/g;

const examplesDirectory = new URL('../public/examples/', import.meta.url);
const scenarioFiles = EXAMPLE_FILENAMES.filter((filename) => filename !== 'multiple-interchanges.edi');

function readExample(filename) {
  return readFileSync(new URL(filename, examplesDirectory), 'utf8');
}

function walkthroughSegments(filename) {
  const walkthrough = buildWalkthrough(readExample(filename));

  return walkthrough.interchanges.flatMap((interchange) => interchange.segments);
}

describe('example files', () => {
  it.each(scenarioFiles)('should contain one interchange in %s', (filename) => {
    const document = readX12(readExample(filename));

    expect(document.interchanges).toHaveLength(1);
  });

  it('should build multiple-interchanges.edi from single-eb.edi followed by medicare-advantage.edi', () => {
    const multiple = readExample('multiple-interchanges.edi');
    const singleEb = readExample('single-eb.edi');
    const medicareAdvantage = readExample('medicare-advantage.edi');
    const document = readX12(multiple);

    expect(multiple).toBe(singleEb + medicareAdvantage);
    expect(document.interchanges).toHaveLength(2);
  });

  describe('party names', () => {
    it.each(scenarioFiles)('should name a payer, a provider, and a subscriber with a first name in %s', (filename) => {
      const nameSegments = walkthroughSegments(filename).filter((segment) => segment.name === 'NM1');
      const fieldsByPosition = nameSegments.map((segment) => Object.fromEntries(
        segment.fields.map((field) => [field.position, field.rawValue]),
      ));
      const roles = fieldsByPosition.map((fields) => fields.NM101);
      const subscriber = fieldsByPosition.find((fields) => fields.NM101 === 'IL');

      expect(roles).toEqual(['PR', '1P', 'IL']);
      expect(subscriber.NM104).toBeTruthy();
    });

    it('should use different party names in each scenario', () => {
      const namesByRole = new Map([
        ['PR', new Set()],
        ['1P', new Set()],
        ['IL', new Set()],
      ]);

      for (const filename of scenarioFiles) {
        const nameSegments = walkthroughSegments(filename).filter((segment) => segment.name === 'NM1');

        for (const segment of nameSegments) {
          const fields = Object.fromEntries(segment.fields.map((field) => [field.position, field.rawValue]));

          namesByRole.get(fields.NM101).add(fields.NM103);
        }
      }

      const nameCounts = [...namesByRole.values()].map((names) => names.size);

      expect(nameCounts).toEqual([scenarioFiles.length, scenarioFiles.length, scenarioFiles.length]);
    });
  });
});

describe('buildWalkthrough', () => {
  describe('validation', () => {
    it('should reject an envelope the parser reports a finding for', () => {
      const malformed = readExample('single-eb.edi').replace('GE*1*101~', 'GE*2*101~');

      expect(() => buildWalkthrough(malformed)).toThrow(/gs-ge-transaction-count-mismatch/);
    });

    it('should reject an unknown segment', () => {
      const source = readExample('single-eb.edi').replace('EB*1**30**SILVER PPO~', 'ZZZ*value~');

      expect(() => buildWalkthrough(source)).toThrow(/Unsupported segment name: ZZZ/);
    });

    it('should reject an unknown field position', () => {
      const message = 'MSG*MEDICARE ADVANTAGE COVERAGE REPORTED~';
      const source = readExample('medicare-advantage.edi').replace(message, message.replace('~', '*extra~'));

      expect(() => buildWalkthrough(source)).toThrow(/Unsupported field position: MSG02/);
    });

    it.each([
      ['text that does not start with an ISA', 'GS*HB*CEDARVALLEYHP*OAKSTMEDGROUP~', 'unexpected-data'],
      ['an interchange with no IEA', readExample('single-eb.edi').replace('IEA*1*000000101~', ''), 'missing-iea'],
      ['text after the last interchange', `${readExample('single-eb.edi')}trailing-junk`, 'unexpected-data'],
      ['a truncated second ISA', `${readExample('single-eb.edi')}${readExample('single-eb.edi').slice(0, 105)}`, 'invalid-isa'],
    ])('should reject %s', (_description, source, code) => {
      expect(() => buildWalkthrough(source)).toThrow(expect.objectContaining({ code }));
    });
  });

  describe('segments', () => {
    it.each(EXAMPLE_FILENAMES)('should list every source segment of %s once, in order', (filename) => {
      const sourceSegments = readExample(filename)
        .replace(LINE_BREAKS, '')
        .split('~')
        .filter(Boolean)
        .map((segment) => `${segment}~`);
      const rawSegments = walkthroughSegments(filename).map((segment) => segment.raw);

      expect(rawSegments).toEqual(sourceSegments);
    });

    it('should keep the two interchanges of multiple-interchanges.edi in their own order', () => {
      const multiple = buildWalkthrough(readExample('multiple-interchanges.edi'));
      const singleEb = buildWalkthrough(readExample('single-eb.edi'));
      const medicareAdvantage = buildWalkthrough(readExample('medicare-advantage.edi'));
      const interchangeSegments = multiple.interchanges.map((interchange) => interchange.segments);

      expect(interchangeSegments).toEqual([
        singleEb.interchanges[0].segments,
        medicareAdvantage.interchanges[0].segments,
      ]);
    });
  });

  describe('fields', () => {
    it.each(EXAMPLE_FILENAMES)('should show empty fields in %s as (empty)', (filename) => {
      const emptyFields = walkthroughSegments(filename)
        .flatMap((segment) => segment.fields)
        .filter((field) => field.rawValue === '');

      expect(emptyFields.every((field) => field.displayValue === '(empty)')).toBe(true);
    });

    it('should explain coded values', () => {
      const secondary = walkthroughSegments('medicare-secondary-payer.edi');
      const fieldExplanation = (segments, segmentName, position) => segments
        .find((segment) => segment.name === segmentName)
        .fields.find((field) => field.position === position).explanation;

      expect(fieldExplanation(secondary, 'EB', 'EB01')).toMatch(/active coverage/);
    });

    it('should not use backticks in field explanations', () => {
      const explanations = walkthroughSegments('medicare-secondary-payer.edi')
        .flatMap((segment) => segment.fields)
        .map((field) => field.explanation)
        .join(' ');

      expect(explanations).not.toMatch(/`/);
    });
  });
});
