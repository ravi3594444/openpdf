import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
  decodePDFRawStream,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib';

interface TextShowOp {
  start: number;
  end: number;
  decodedText: string;
  op: 'Tj' | 'TJ' | "'" | '"';
  btBlockId: number;
}

function normalizeMatchText(raw: string): string {
  return raw
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodePdfLiteralString(inner: string): string {
  let out = '';
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i++;
    if (i >= inner.length) break;
    const esc = inner[i];
    if (esc === 'n') out += '\n';
    else if (esc === 'r') out += '\r';
    else if (esc === 't') out += '\t';
    else if (esc === 'b') out += '\b';
    else if (esc === 'f') out += '\f';
    else if (esc === '(' || esc === ')' || esc === '\\') out += esc;
    else if (esc === '\r') {
      if (inner[i + 1] === '\n') i++;
    } else if (esc === '\n') {
      // Line continuation
    } else if (esc >= '0' && esc <= '7') {
      let oct = esc;
      if (i + 1 < inner.length && inner[i + 1] >= '0' && inner[i + 1] <= '7') {
        oct += inner[++i];
        if (i + 1 < inner.length && inner[i + 1] >= '0' && inner[i + 1] <= '7') {
          oct += inner[++i];
        }
      }
      out += String.fromCharCode(parseInt(oct, 8) & 0xff);
    } else {
      out += esc;
    }
  }
  return out;
}

function decodePdfHexStringContent(hexRaw: string): string {
  const clean = hexRaw.replace(/[^0-9A-Fa-f]/g, '');
  if (clean.length === 0) return '';
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  // UTF-16BE BOM (<FEFF...>)
  if (padded.length >= 4 && padded.slice(0, 4).toUpperCase() === 'FEFF') {
    let out = '';
    for (let i = 4; i + 3 < padded.length; i += 4) {
      out += String.fromCharCode(parseInt(padded.slice(i, i + 4), 16));
    }
    return out;
  }
  let out = '';
  for (let i = 0; i < padded.length; i += 2) {
    out += String.fromCharCode(parseInt(padded.slice(i, i + 2), 16));
  }
  return out;
}

function isWhitespaceByte(code: number): boolean {
  return (
    code === 0x20 ||
    code === 0x0a ||
    code === 0x0d ||
    code === 0x09 ||
    code === 0x0c ||
    code === 0x00
  );
}

function isDelimiterByte(code: number): boolean {
  return (
    code === 0x28 || // (
    code === 0x29 || // )
    code === 0x3c || // <
    code === 0x3e || // >
    code === 0x5b || // [
    code === 0x5d || // ]
    code === 0x7b || // {
    code === 0x7d || // }
    code === 0x2f || // /
    code === 0x25 // %
  );
}

interface StreamToken {
  kind: 'lit' | 'hex' | 'array' | 'word' | 'dict';
  start: number;
  end: number;
  text: string;
}

function tokenizePdfContentStream(src: string): StreamToken[] {
  const tokens: StreamToken[] = [];
  const n = src.length;
  let i = 0;

  while (i < n) {
    const code = src.charCodeAt(i);
    if (isWhitespaceByte(code)) {
      i++;
      continue;
    }
    // Comment
    if (code === 0x25) {
      while (i < n && src.charCodeAt(i) !== 0x0a && src.charCodeAt(i) !== 0x0d) {
        i++;
      }
      continue;
    }
    // Literal string (...)
    if (code === 0x28) {
      const start = i;
      i++;
      let depth = 1;
      while (i < n && depth > 0) {
        const c = src.charCodeAt(i);
        if (c === 0x5c) {
          i += 2;
          continue;
        }
        if (c === 0x28) depth++;
        else if (c === 0x29) depth--;
        i++;
      }
      tokens.push({ kind: 'lit', start, end: i, text: src.slice(start + 1, Math.max(start + 1, i - 1)) });
      continue;
    }
    // Dict << ... >> or Hex string <...>
    if (code === 0x3c) {
      if (i + 1 < n && src.charCodeAt(i + 1) === 0x3c) {
        const start = i;
        i += 2;
        let depth = 1;
        while (i < n && depth > 0) {
          if (src.charCodeAt(i) === 0x3c && src.charCodeAt(i + 1) === 0x3c) {
            depth++;
            i += 2;
          } else if (src.charCodeAt(i) === 0x3e && src.charCodeAt(i + 1) === 0x3e) {
            depth--;
            i += 2;
          } else {
            i++;
          }
        }
        tokens.push({ kind: 'dict', start, end: i, text: src.slice(start, i) });
        continue;
      }
      const start = i;
      i++;
      while (i < n && src.charCodeAt(i) !== 0x3e) {
        i++;
      }
      if (i < n) i++;
      tokens.push({ kind: 'hex', start, end: i, text: src.slice(start + 1, Math.max(start + 1, i - 1)) });
      continue;
    }
    // Array [...]
    if (code === 0x5b) {
      const start = i;
      i++;
      let depth = 1;
      while (i < n && depth > 0) {
        const c = src.charCodeAt(i);
        if (c === 0x28) {
          // Literal string inside array
          i++;
          let pDepth = 1;
          while (i < n && pDepth > 0) {
            const pc = src.charCodeAt(i);
            if (pc === 0x5c) {
              i += 2;
              continue;
            }
            if (pc === 0x28) pDepth++;
            else if (pc === 0x29) pDepth--;
            i++;
          }
          continue;
        }
        if (c === 0x5b) depth++;
        else if (c === 0x5d) depth--;
        i++;
      }
      tokens.push({ kind: 'array', start, end: i, text: src.slice(start + 1, Math.max(start + 1, i - 1)) });
      continue;
    }
    // Name /Foo or operator/number
    const start = i;
    if (code === 0x2f) i++;
    while (i < n && !isWhitespaceByte(src.charCodeAt(i)) && !isDelimiterByte(src.charCodeAt(i))) {
      i++;
    }
    if (i === start) {
      i++;
      continue;
    }
    tokens.push({ kind: 'word', start, end: i, text: src.slice(start, i) });
  }

  return tokens;
}

function decodeTjArrayText(arrayInner: string): string {
  const innerTokens = tokenizePdfContentStream(arrayInner);
  let out = '';
  for (const tok of innerTokens) {
    if (tok.kind === 'lit') {
      out += decodePdfLiteralString(tok.text);
    } else if (tok.kind === 'hex') {
      out += decodePdfHexStringContent(tok.text);
    } else if (tok.kind === 'word') {
      const num = Number(tok.text);
      // Large negative TJ kerning offsets (<= -160 thousandths of em) typically act as word spaces
      if (Number.isFinite(num) && num <= -160 && out.length > 0 && !out.endsWith(' ')) {
        out += ' ';
      }
    }
  }
  return out;
}

function extractTextShowOps(src: string): TextShowOp[] {
  const tokens = tokenizePdfContentStream(src);
  const ops: TextShowOp[] = [];
  let btBlockId = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.kind !== 'word') continue;

    if (tok.text === 'BT') {
      btBlockId += 1;
      continue;
    }

    if (tok.text === 'Tj' && i >= 1) {
      const prev = tokens[i - 1];
      if (prev.kind === 'lit' || prev.kind === 'hex') {
        ops.push({
          start: prev.start,
          end: tok.end,
          decodedText:
            prev.kind === 'lit'
              ? decodePdfLiteralString(prev.text)
              : decodePdfHexStringContent(prev.text),
          op: 'Tj',
          btBlockId,
        });
      }
    } else if (tok.text === 'TJ' && i >= 1) {
      const prev = tokens[i - 1];
      if (prev.kind === 'array') {
        ops.push({
          start: prev.start,
          end: tok.end,
          decodedText: decodeTjArrayText(prev.text),
          op: 'TJ',
          btBlockId,
        });
      }
    } else if (tok.text === "'" && i >= 1) {
      const prev = tokens[i - 1];
      if (prev.kind === 'lit' || prev.kind === 'hex') {
        ops.push({
          start: prev.start,
          end: tok.end,
          decodedText:
            prev.kind === 'lit'
              ? decodePdfLiteralString(prev.text)
              : decodePdfHexStringContent(prev.text),
          op: "'",
          btBlockId,
        });
      }
    } else if (tok.text === '"' && i >= 3) {
      const prevStr = tokens[i - 1];
      const prevAc = tokens[i - 2];
      const prevAw = tokens[i - 3];
      if (
        (prevStr.kind === 'lit' || prevStr.kind === 'hex') &&
        prevAc.kind === 'word' &&
        prevAw.kind === 'word'
      ) {
        ops.push({
          start: prevAw.start,
          end: tok.end,
          decodedText:
            prevStr.kind === 'lit'
              ? decodePdfLiteralString(prevStr.text)
              : decodePdfHexStringContent(prevStr.text),
          op: '"',
          btBlockId,
        });
      }
    }
  }

  return ops;
}

function bytesToLatin1(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let out = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + CHUNK));
    out += String.fromCharCode(...slice);
  }
  return out;
}

function latin1ToBytes(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

/**
 * Pure content-stream scrubber that removes PDF text-show operators (`Tj`/`TJ`/`'`/`"`)
 * matching replaced `originalTexts` so edited or batch-replaced PDF text cannot be recovered
 * from the exported PDF's text layer.
 */
export function scrubReplacedTextFromPdfContentStreamBytes(
  rawStreamBytes: Uint8Array,
  originalTexts: string[]
): {
  bytes: Uint8Array;
  matchedIndices: Set<number>;
  modified: boolean;
} {
  const matchedIndices = new Set<number>();
  const targets = originalTexts.map((t) => normalizeMatchText(t));
  if (rawStreamBytes.byteLength === 0 || targets.every((t) => t.length === 0)) {
    return { bytes: rawStreamBytes, matchedIndices, modified: false };
  }

  const src = bytesToLatin1(rawStreamBytes);
  const ops = extractTextShowOps(src);
  if (ops.length === 0) {
    return { bytes: rawStreamBytes, matchedIndices, modified: false };
  }

  const opNorms = ops.map((op) => normalizeMatchText(op.decodedText));
  const opsToBlank = new Set<number>();

  for (let tIdx = 0; tIdx < targets.length; tIdx++) {
    const target = targets[tIdx];
    if (!target) {
      matchedIndices.add(tIdx);
      continue;
    }
    const targetLower = target.toLowerCase();
    const targetCompact = targetLower.replace(/\s+/g, '');

    // Pass 1: Exact or tightly matching single operator
    let found = false;
    for (let i = 0; i < ops.length; i++) {
      if (opsToBlank.has(i)) continue;
      const opNorm = opNorms[i];
      if (!opNorm) continue;
      const opLower = opNorm.toLowerCase();
      if (
        opLower === targetLower ||
        opLower.replace(/\s+/g, '') === targetCompact ||
        (targetLower.length >= 3 &&
          opLower.includes(targetLower) &&
          opLower.length <= Math.ceil(targetLower.length * 1.15) + 2)
      ) {
        opsToBlank.add(i);
        matchedIndices.add(tIdx);
        found = true;
        break;
      }
    }
    if (found) continue;

    // Pass 2: Sliding window of adjacent operators within the same BT..ET text block
    for (let i = 0; i < ops.length && !found; i++) {
      if (opsToBlank.has(i) || !opNorms[i]) continue;
      let joinedSpace = '';
      let joinedTight = '';
      const btId = ops[i].btBlockId;
      for (let j = i; j < Math.min(ops.length, i + 24); j++) {
        if (ops[j].btBlockId !== btId || opsToBlank.has(j)) break;
        const piece = opNorms[j];
        if (!piece) continue;
        joinedSpace = joinedSpace ? `${joinedSpace} ${piece}` : piece;
        joinedTight += piece;

        const spaceLower = joinedSpace.toLowerCase();
        const tightLower = joinedTight.toLowerCase().replace(/\s+/g, '');

        if (spaceLower === targetLower || tightLower === targetCompact) {
          for (let k = i; k <= j; k++) {
            opsToBlank.add(k);
          }
          matchedIndices.add(tIdx);
          found = true;
          break;
        }
        if (tightLower.length > targetCompact.length + 12) {
          break;
        }
      }
    }
  }

  if (opsToBlank.size === 0) {
    return { bytes: rawStreamBytes, matchedIndices, modified: false };
  }

  // Rebuild stream string in reverse span order so offsets remain exact
  const sortedIndices = Array.from(opsToBlank).sort((a, b) => ops[b].start - ops[a].start);
  let rebuilt = src;
  for (const idx of sortedIndices) {
    const op = ops[idx];
    const replacement = op.op === "'" || op.op === '"' ? 'T* () Tj' : '() Tj';
    rebuilt = rebuilt.slice(0, op.start) + replacement + rebuilt.slice(op.end);
  }

  return {
    bytes: latin1ToBytes(rebuilt),
    matchedIndices,
    modified: true,
  };
}

/**
 * Attempts to strip all replaced `originalTexts` from a copied PDFPage's vector content
 * streams in place. Returns whether every requested text was cleanly located & removed.
 */
export function scrubReplacedTextFromPdfPage(
  page: PDFPage,
  doc: PDFDocument,
  originalTexts: string[],
  opts?: { dryRun?: boolean }
): { allMatched: boolean; matchedCount: number } {
  const dryRun = Boolean(opts?.dryRun);
  const cleanedTargets = originalTexts.map((t) => normalizeMatchText(t)).filter(Boolean);
  if (cleanedTargets.length === 0) {
    return { allMatched: true, matchedCount: 0 };
  }

  const rawContentsEntry = page.node.get(PDFName.of('Contents'));
  const contentsObj = page.node.Contents();
  if (!contentsObj) {
    return { allMatched: false, matchedCount: 0 };
  }

  const streamEntries: Array<{
    ref?: PDFRef;
    stream: PDFRawStream;
    setInParent: (nextRef: PDFRef) => void;
  }> = [];

  if (contentsObj instanceof PDFRawStream) {
    streamEntries.push({
      ref: rawContentsEntry instanceof PDFRef ? rawContentsEntry : undefined,
      stream: contentsObj,
      setInParent: (nextRef) => {
        page.node.set(PDFName.of('Contents'), nextRef);
      },
    });
  } else if (contentsObj instanceof PDFArray) {
    for (let i = 0; i < contentsObj.size(); i++) {
      const entry = contentsObj.get(i);
      const resolved = doc.context.lookup(entry);
      if (resolved instanceof PDFRawStream) {
        streamEntries.push({
          ref: entry instanceof PDFRef ? entry : undefined,
          stream: resolved,
          setInParent: (nextRef) => {
            contentsObj.set(i, nextRef);
          },
        });
      }
    }
  }

  if (streamEntries.length === 0) {
    return { allMatched: false, matchedCount: 0 };
  }

  const overallMatched = new Set<number>();
  const replacedOldRefs: PDFRef[] = [];

  for (const entry of streamEntries) {
    const remainingTargets: string[] = [];
    const remainingToOrigIdx: number[] = [];
    for (let i = 0; i < cleanedTargets.length; i++) {
      if (!overallMatched.has(i)) {
        remainingTargets.push(cleanedTargets[i]);
        remainingToOrigIdx.push(i);
      }
    }
    if (remainingTargets.length === 0) break;

    let decodedBytes: Uint8Array;
    try {
      decodedBytes = decodePDFRawStream(entry.stream).decode();
    } catch {
      continue;
    }

    const res = scrubReplacedTextFromPdfContentStreamBytes(decodedBytes, remainingTargets);
    if (res.matchedIndices.size > 0) {
      for (const localIdx of res.matchedIndices) {
        overallMatched.add(remainingToOrigIdx[localIdx]);
      }
      if (res.modified && !dryRun) {
        const nextStream = doc.context.flateStream(res.bytes);
        const nextRef = doc.context.register(nextStream);
        entry.setInParent(nextRef);
        if (entry.ref) {
          replacedOldRefs.push(entry.ref);
        }
      }
    }
  }

  // Purge replaced original stream objects from doc.context whenever no other page still
  // references them — otherwise pdf-lib would still serialize the orphaned old text stream!
  if (!dryRun && replacedOldRefs.length > 0) {
    const liveStreamRefTags = new Set<string>();
    for (const p of doc.getPages()) {
      const rawC = p.node.get(PDFName.of('Contents'));
      if (rawC instanceof PDFRef) {
        liveStreamRefTags.add(rawC.toString());
      }
      const resolvedC = p.node.Contents();
      if (resolvedC instanceof PDFArray) {
        for (let i = 0; i < resolvedC.size(); i++) {
          const item = resolvedC.get(i);
          if (item instanceof PDFRef) {
            liveStreamRefTags.add(item.toString());
          }
        }
      }
    }
    for (const oldRef of replacedOldRefs) {
      if (!liveStreamRefTags.has(oldRef.toString())) {
        doc.context.delete(oldRef);
      }
    }
  }

  return {
    allMatched: overallMatched.size === cleanedTargets.length,
    matchedCount: overallMatched.size,
  };
}

/**
 * Remaps an explicit PDF destination array `[ <srcPageRef> /XYZ ... ]` to the matching
 * copied output page reference in `outDoc`. Returns null if the target page is not in `pageRefMap`.
 */
function cloneAndRemapDestArray(
  srcDoc: PDFDocument,
  outDoc: PDFDocument,
  destArr: PDFArray,
  pageRefMap: Map<string, PDFRef>
): PDFArray | null {
  if (destArr.size() === 0) return null;
  const first = destArr.get(0);
  if (!(first instanceof PDFRef)) return null;
  const mappedPageRef = pageRefMap.get(first.toString());
  if (!mappedPageRef) return null;

  const cloned = outDoc.context.obj([]) as PDFArray;
  cloned.push(mappedPageRef);
  for (let i = 1; i < destArr.size(); i++) {
    const item = srcDoc.context.lookup(destArr.get(i)) ?? destArr.get(i);
    if (item instanceof PDFName) {
      cloned.push(PDFName.of(item.decodeText()));
    } else if (item instanceof PDFNumber) {
      cloned.push(PDFNumber.of(item.asNumber()));
    } else if (item instanceof PDFString) {
      cloned.push(PDFString.of(item.decodeText()));
    } else if (item instanceof PDFHexString) {
      cloned.push(PDFHexString.of(item.asString()));
    } else {
      cloned.push(outDoc.context.obj(null));
    }
  }
  return cloned;
}

function resolveNamedDestInSource(srcDoc: PDFDocument, nameKey: string): PDFArray | null {
  try {
    // 1. Catalog /Dests dictionary (PDF 1.1 style)
    const destsDict = srcDoc.catalog.lookupMaybe(PDFName.of('Dests'), PDFDict);
    if (destsDict) {
      const target = destsDict.lookup(PDFName.of(nameKey));
      if (target instanceof PDFArray) return target;
      if (target instanceof PDFDict) {
        const d = target.lookup(PDFName.of('D'));
        if (d instanceof PDFArray) return d;
      }
    }
    // 2. Catalog /Names -> /Dests name tree (PDF 1.2+ style)
    const namesDict = srcDoc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
    const destsTree = namesDict?.lookupMaybe(PDFName.of('Dests'), PDFDict);
    if (destsTree) {
      const visited = new Set<PDFDict>();
      const searchTree = (node: PDFDict): PDFArray | null => {
        if (visited.has(node)) return null;
        visited.add(node);
        const namesArr = node.lookupMaybe(PDFName.of('Names'), PDFArray);
        if (namesArr) {
          for (let i = 0; i + 1 < namesArr.size(); i += 2) {
            const kObj = srcDoc.context.lookup(namesArr.get(i));
            const kStr =
              kObj instanceof PDFString || kObj instanceof PDFHexString
                ? kObj.decodeText()
                : kObj instanceof PDFName
                  ? kObj.decodeText()
                  : '';
            if (kStr === nameKey) {
              const vObj = srcDoc.context.lookup(namesArr.get(i + 1));
              if (vObj instanceof PDFArray) return vObj;
              if (vObj instanceof PDFDict) {
                const d = vObj.lookup(PDFName.of('D'));
                if (d instanceof PDFArray) return d;
              }
            }
          }
        }
        const kidsArr = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
        if (kidsArr) {
          for (let i = 0; i < kidsArr.size(); i++) {
            const kid = srcDoc.context.lookup(kidsArr.get(i));
            if (kid instanceof PDFDict) {
              const hit = searchTree(kid);
              if (hit) return hit;
            }
          }
        }
        return null;
      };
      return searchTree(destsTree);
    }
  } catch {
    // Malformed named destination table
  }
  return null;
}

function resolveOutlineDestArray(
  srcDoc: PDFDocument,
  outDoc: PDFDocument,
  destObj: PDFObject | undefined,
  pageRefMap: Map<string, PDFRef>
): PDFArray | null {
  if (!destObj) return null;
  const resolved = srcDoc.context.lookup(destObj);
  if (resolved instanceof PDFArray) {
    return cloneAndRemapDestArray(srcDoc, outDoc, resolved, pageRefMap);
  }
  if (resolved instanceof PDFString || resolved instanceof PDFHexString || resolved instanceof PDFName) {
    const targetArr = resolveNamedDestInSource(srcDoc, resolved.decodeText());
    if (targetArr) {
      return cloneAndRemapDestArray(srcDoc, outDoc, targetArr, pageRefMap);
    }
  }
  return null;
}

/**
 * Copies the `/Outlines` (bookmarks) tree from a source PDF into `outDoc`, remapping every
 * bookmark's `/Dest` and `/A -> /GoTo` page reference via `pageRefMap`.
 *
 * Security: Only invoke this for plain, unredacted full-document exports where every page
 * from `srcDoc` is present in `outDoc`. Never invoke when pages were redacted or excluded.
 */
export function copyPdfOutlinesWithPageMap(
  srcDoc: PDFDocument,
  outDoc: PDFDocument,
  pageRefMap: Map<string, PDFRef>
): boolean {
  const srcOutlines = srcDoc.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  if (!srcOutlines) return false;

  const visited = new Set<string>();
  const outRootDict = outDoc.context.obj({
    Type: PDFName.of('Outlines'),
  }) as PDFDict;
  const outRootRef = outDoc.context.register(outRootDict);

  const cloneSiblingChain = (
    firstRefObj: PDFObject | undefined,
    parentOutRef: PDFRef
  ): { firstRef: PDFRef; lastRef: PDFRef; totalVisible: number } | null => {
    const createdNodes: Array<{ ref: PDFRef; dict: PDFDict; visibleCount: number }> = [];
    let cursor = firstRefObj;
    let safety = 0;

    while (cursor && safety < 4096) {
      safety++;
      const token = cursor instanceof PDFRef ? cursor.toString() : `anon-${safety}`;
      if (visited.has(token)) break;
      visited.add(token);

      const srcNode = srcDoc.context.lookup(cursor);
      if (!(srcNode instanceof PDFDict)) break;

      const titleObj = srcNode.lookup(PDFName.of('Title'));
      const outNodeDict = outDoc.context.obj({}) as PDFDict;
      outNodeDict.set(PDFName.of('Parent'), parentOutRef);

      if (titleObj instanceof PDFHexString) {
        outNodeDict.set(PDFName.of('Title'), PDFHexString.of(titleObj.asString()));
      } else if (titleObj instanceof PDFString) {
        outNodeDict.set(PDFName.of('Title'), PDFString.of(titleObj.decodeText()));
      } else {
        outNodeDict.set(PDFName.of('Title'), PDFString.of('Bookmark'));
      }

      // Remap /Dest or /A (/S /GoTo) destination to copied output page
      const remappedDest = resolveOutlineDestArray(
        srcDoc,
        outDoc,
        srcNode.get(PDFName.of('Dest')),
        pageRefMap
      );
      if (remappedDest) {
        outNodeDict.set(PDFName.of('Dest'), remappedDest);
      } else {
        const action = srcNode.lookupMaybe(PDFName.of('A'), PDFDict);
        const actionType = action?.lookupMaybe(PDFName.of('S'), PDFName)?.decodeText();
        if (action && actionType === 'GoTo') {
          const actionDest = resolveOutlineDestArray(
            srcDoc,
            outDoc,
            action.get(PDFName.of('D')),
            pageRefMap
          );
          if (actionDest) {
            outNodeDict.set(PDFName.of('Dest'), actionDest);
          }
        }
      }

      // Preserve optional bookmark styling (/C color array, /F flags)
      const colorArr = srcNode.lookupMaybe(PDFName.of('C'), PDFArray);
      if (colorArr && colorArr.size() === 3) {
        const outColor = outDoc.context.obj([]) as PDFArray;
        for (let ci = 0; ci < 3; ci++) {
          const cn = srcDoc.context.lookup(colorArr.get(ci));
          outColor.push(PDFNumber.of(cn instanceof PDFNumber ? cn.asNumber() : 0));
        }
        outNodeDict.set(PDFName.of('C'), outColor);
      }
      const flagsNum = srcNode.lookupMaybe(PDFName.of('F'), PDFNumber);
      if (flagsNum) {
        outNodeDict.set(PDFName.of('F'), PDFNumber.of(flagsNum.asNumber()));
      }

      const outNodeRef = outDoc.context.register(outNodeDict);

      // Recursively clone child outline items
      let childVisible = 0;
      const srcFirstChild = srcNode.get(PDFName.of('First'));
      if (srcFirstChild) {
        const children = cloneSiblingChain(srcFirstChild, outNodeRef);
        if (children) {
          outNodeDict.set(PDFName.of('First'), children.firstRef);
          outNodeDict.set(PDFName.of('Last'), children.lastRef);
          const origCount = srcNode.lookupMaybe(PDFName.of('Count'), PDFNumber)?.asNumber();
          const isClosed = typeof origCount === 'number' && origCount < 0;
          outNodeDict.set(
            PDFName.of('Count'),
            PDFNumber.of(isClosed ? -children.totalVisible : children.totalVisible)
          );
          childVisible = isClosed ? 0 : children.totalVisible;
        }
      }

      createdNodes.push({ ref: outNodeRef, dict: outNodeDict, visibleCount: 1 + childVisible });
      cursor = srcNode.get(PDFName.of('Next'));
    }

    if (createdNodes.length === 0) return null;

    let totalVisible = 0;
    for (let i = 0; i < createdNodes.length; i++) {
      if (i > 0) {
        createdNodes[i].dict.set(PDFName.of('Prev'), createdNodes[i - 1].ref);
      }
      if (i + 1 < createdNodes.length) {
        createdNodes[i].dict.set(PDFName.of('Next'), createdNodes[i + 1].ref);
      }
      totalVisible += createdNodes[i].visibleCount;
    }

    return {
      firstRef: createdNodes[0].ref,
      lastRef: createdNodes[createdNodes.length - 1].ref,
      totalVisible,
    };
  };

  const topLevel = cloneSiblingChain(srcOutlines.get(PDFName.of('First')), outRootRef);
  if (!topLevel) return false;

  outRootDict.set(PDFName.of('First'), topLevel.firstRef);
  outRootDict.set(PDFName.of('Last'), topLevel.lastRef);
  outRootDict.set(PDFName.of('Count'), PDFNumber.of(topLevel.totalVisible));
  outDoc.catalog.set(PDFName.of('Outlines'), outRootRef);
  return true;
}
