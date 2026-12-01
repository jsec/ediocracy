import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { Grammar, Loop } from '../src/loops/types.js';
import type { RouteEntry } from '../src/profiles/271/routes/index.js';
import type { Transaction, X12Document } from '../src/reader/types.js';

import { readX12, X12SyntaxError } from '../src/index.js';
import { buildLoops } from '../src/loops/loops.js';
import { read271s, type Response271 } from '../src/profiles/271/index.js';

export const fixtureDirectory = path.resolve(import.meta.dirname, 'fixtures');

type LoopSummary = {
    id: string;
    loops: LoopSummary[];
    tags: string[];
};

// Each finding as its code and the tag of its segment, for example `unlisted-error AAA`.
export function codesAndTags(findings: { code: string; segment: { tag: string } }[]): string[] {
    return findings.map(finding => `${finding.code} ${finding.segment.tag}`);
}

// A 271 with ST, BHT and SE around the HL levels. `component` is ISA16.
export function entry271(levels: string, component = ':'): RouteEntry {
    const body = `ST*271*0001*005010X279A1~BHT*0022*11*1*20260101*1200~${levels}`;
    const count = body.split('~').filter(segment => segment !== '').length + 1;
    const text = wrap(`${body}SE*${count}*0001~`).replace('*P*:~', () => `*P*${component}~`);

    return firstEntry(text);
}

export function envelopeLines(document: X12Document): string[] {
    const lines: string[] = [];

    for (const interchange of document.interchanges) {
        lines.push(`ISA ${interchange.header.element(13) ?? '-'} IEA ${interchange.trailer.element(2) ?? '-'}`);

        for (const group of interchange.groups) {
            lines.push(`GS ${group.header.element(6) ?? '-'} GE ${group.trailer.element(2) ?? '-'}`);

            for (const transaction of group.transactions) {
                lines.push(`ST ${transaction.header.element(1) ?? '-'} ${transaction.header.element(2) ?? '-'} SE ${transaction.trailer.element(2) ?? '-'}`);
            }
        }
    }

    return lines;
}

export function findingCodes(body: string, grammar: Grammar): string[] {
    return buildLoops(transactionOf(body), grammar).findings.map(finding => finding.code);
}

// The first item `read271s` returns for the text.
export function firstEntry(text: string): RouteEntry {
    const [entry] = read271s(readX12(text));

    if (!entry) {
        throw new Error('No 271 transaction set in the text');
    }

    return entry;
}

export function firstTransaction(text: string): Transaction {
    const transaction = readX12(text).interchanges[0]?.groups[0]?.transactions[0];

    if (!transaction) {
        throw new Error('No transaction set in the text');
    }

    return transaction;
}

export function only271(text: string): Response271 {
    return firstEntry(text).response;
}

export function readFixture(name: string): string {
    return readFileSync(path.resolve(fixtureDirectory, name), 'utf8');
}

export function singleEnvelope(control: number, transactionSet = '000'): string[] {
    const isa13 = String(control).padStart(9, '0');
    const st02 = String(control).padStart(4, '0');

    return [`ISA ${isa13} IEA ${isa13}`, `GS ${control} GE ${control}`, `ST ${transactionSet} ${st02} SE ${st02}`];
}

export function summaries(body: string, grammar: Grammar): LoopSummary[] {
    return buildLoops(transactionOf(body), grammar).loops.map(loop => summarize(loop));
}

export function summarize(loop: Loop): LoopSummary {
    return {
        id: loop.id,
        loops: loop.loops.map(child => summarize(child)),
        tags: loop.segments.map(segment => segment.tag),
    };
}

export function thrown(text: string): X12SyntaxError {
    try {
        readX12(text);
    } catch (error) {
        if (error instanceof X12SyntaxError) {
            return error;
        }

        throw error;
    }

    throw new Error('readX12 did not throw');
}

// Wraps body segments in an interchange, group, and transaction set with correct counts.
export function transactionOf(body: string): Transaction {
    return firstTransaction(wrap999(body));
}

// Wraps an ST…SE transaction set in an interchange and group.
export function wrap(transactionSet: string, repetition = '^'): string {
    const isa = `ISA*00*          *00*          *ZZ*SENDER         *ZZ*RECEIVER       *060501*1319*${repetition}*00501*000000001*0*P*:~`;

    return `${isa}GS*HB*S*R*20060501*1319*1*X*005010X279A1~${transactionSet.trim()}GE*1*1~IEA*1*000000001~`;
}

// Wraps 999 body segments in an interchange, group and ST…SE. SE01 counts the ST and SE too.
export function wrap999(body: string, versions: { gs08?: string; st03?: string } = {}): string {
    const isa = 'ISA*00*          *00*          *ZZ*CMS            *ZZ*SUBMITTERID    *261102*1200*^*00501*000000001*0*P*:~';
    const count = body.split('~').filter(segment => segment !== '').length + 2;
    const gs = `GS*FA*CMS*SUBMITTERID*20261102*1200*1*X*${versions.gs08 ?? '005010X231A1'}~`;
    const st = `ST*999*0001*${versions.st03 ?? '005010X231A1'}~`;

    return `${isa}${gs}${st}${body}SE*${count}*0001~GE*1*1~IEA*1*000000001~`;
}
