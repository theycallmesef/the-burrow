/**
 * The skin-literal scan: finds words a person reads (strings, template pieces,
 * JSX text joined across elements) that a client file writes instead of
 * reading from the skin. verify-custom guards GUARDED_WORDS with it; the
 * look-phrases census counts LOOK_PHRASES with it.
 */
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { GUARDED_WORDS } from '../shared/skin.ts';
import * as skinLookups from '../client/src/skin.ts';

/**
 * The skin lookups: every function client/src/skin.ts exports but setSkin.
 * Read from the module itself, so a new lookup is guarded the day it lands.
 */
export const SKIN_READERS: readonly string[] = Object.entries(skinLookups)
  .filter(([name, value]) => typeof value === 'function' && name !== 'setSkin')
  .map(([name]) => name);

type GuardPattern = readonly [name: string, pattern: RegExp];

/**
 * Each word as a whole-word pattern (case-sensitive unless `ignoreCase`): `Keeper` matches "the
 * Keeper", never `KeeperMap`. A word joined to an identifier, class name,
 * route or header by `-`, `_`, `/` or a leading `.` (`map-spell-button`,
 * `/api/perch`, `X-Burrow-Wall-Session`) is code, not a word a person reads.
 */
function guardPatterns(words: readonly string[], ignoreCase: boolean): GuardPattern[] {
  return words.map((w) => [w, new RegExp(`(?<![A-Za-z_\\-/.])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z_\\-/])`, ignoreCase ? 'i' : '')] as const);
}

/** JSX text keeps its entities and line breaks; read it the way a person does. */
function asRead(text: string): string {
  return text
    .replace(/&apos;|&#39;|&rsquo;|’/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
}

/** The guarded names a piece of text holds. */
function guardHits(text: string, patterns: readonly GuardPattern[]): string[] {
  const read = asRead(text);
  return patterns.filter(([, pattern]) => pattern.test(read)).map(([name]) => name);
}

/** A skin key handed to a lookup (`word('spells')`): a key, not a word a person reads. */
function isSkinKey(node: ts.Node): boolean {
  const call = node.parent;
  return ts.isCallExpression(call) && ts.isIdentifier(call.expression) && SKIN_READERS.includes(call.expression.text);
}

/** The text a person reads in one node: a string (never an import path), a template piece or JSX text. */
function userTextOf(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    const parent = node.parent;
    const specifier = ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent);
    return specifier || isSkinKey(node) ? null : node.text;
  }
  if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node)) return node.text;
  return null;
}

/**
 * JSX text as a person reads it across elements: "The <b>Burrow</b>" reads
 * "The Burrow". Nested elements join in; an expression breaks the run.
 */
function jsxRunText(node: ts.JsxElement | ts.JsxFragment): string {
  return node.children
    .map((c) => (ts.isJsxText(c) ? c.text : ts.isJsxElement(c) || ts.isJsxFragment(c) ? jsxRunText(c) : '\u0000'))
    .join('');
}

/** The names an element's joined text holds that none of its own pieces holds alone (those are reported where they sit). */
function jsxRunHits(node: ts.JsxElement | ts.JsxFragment, patterns: readonly GuardPattern[]): string[] {
  const pieces = node.children.flatMap((c) =>
    ts.isJsxText(c) ? [c.text] : ts.isJsxElement(c) || ts.isJsxFragment(c) ? [jsxRunText(c)] : [],
  );
  const alone = new Set(pieces.flatMap((piece) => guardHits(piece, patterns)));
  return guardHits(jsxRunText(node), patterns).filter((name) => !alone.has(name));
}

/**
 * The module and role names a client file writes as literals: every string,
 * template piece and JSX text (joined across elements) that holds a
 * GUARDED_WORDS name, whole word and case-sensitive. Class names
 * (`map-spells`), routes and identifiers (`KeeperMap`) never match. Comments
 * are not text a person reads.
 */
export function findSkinLiterals(
  filePath: string,
  source = readFileSync(filePath, 'utf8'),
  words: readonly string[] = GUARDED_WORDS,
  { ignoreCase = false } = {},
): string[] {
  const patterns = guardPatterns(words, ignoreCase);
  const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, scriptKindOf(filePath));
  const hits: string[] = [];
  const report = (node: ts.Node, name: string, text: string) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    hits.push(`${line + 1}: "${name}" in ${JSON.stringify(asRead(text).trim().slice(0, 80))}`);
  };
  const visit = (node: ts.Node): void => {
    const text = userTextOf(node);
    if (text) for (const name of guardHits(text, patterns)) report(node, name, text);
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      for (const name of jsxRunHits(node, patterns)) report(node, name, jsxRunText(node));
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

export function scriptKindOf(filePath: string): ts.ScriptKind {
  return filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
}
