// Writes a Word file: a ZIP with a few XML parts in it. Word, Google Docs and LibreOffice open it.
import { strToU8, zipSync } from 'fflate';

export type DocPart =
  | { kind: 'title' | 'h1' | 'h2' | 'text' | 'item' | 'note'; text: string }
  | { kind: 'table'; head: string[]; rows: string[][]; widths: number[] } // widths: shares of the page
  | { kind: 'picture'; bytes: Uint8Array; width: number; height: number; label: string };

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const run = (text: string, bold = false) => `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
const paragraph = (text: string, style = '', bold = false) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${text.split('\n').map((l) => run(l.replaceAll('`', ''), bold)).join('<w:r><w:br/></w:r>')}</w:p>`;
const PAGE = 9026; // the width between the margins of an A4 page, in twentieths of a point

function part(p: DocPart, i: number): string {
  if (p.kind === 'table') {
    const all = p.widths.reduce((n, w) => n + w, 0);
    const widths = p.widths.map((w) => Math.round((w / all) * PAGE));
    const row = (cells: string[], head: boolean) => `<w:tr>${head ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.map((c, n) => `<w:tc><w:tcPr><w:tcW w:w="${widths[n]}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="ECEFE8"/>' : ''}</w:tcPr>${paragraph(c, 'Cell', head)}</w:tc>`).join('')}</w:tr>`;
    const edges = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((e) => `<w:${e} w:val="single" w:sz="4" w:space="0" w:color="B9C2B3"/>`).join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="${PAGE}" w:type="dxa"/><w:tblBorders>${edges}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${row(p.head, true)}${p.rows.map((r) => row(r, false)).join('')}</w:tbl><w:p/>`;
  }
  if (p.kind === 'picture') {
    // English metric units: 635 for a twentieth of a point, 9525 for a pixel.
    const fit = Math.min(1, (PAGE * 635) / (p.width * 9525), 7_600_000 / (p.height * 9525));
    const [cx, cy] = [Math.round(p.width * 9525 * fit), Math.round(p.height * 9525 * fit)];
    return `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${i + 1}" name="Picture ${i + 1}" descr="${esc(p.label)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${i + 1}" name="picture${i}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="pic${i}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>${paragraph(p.label, 'Note')}`;
  }
  return p.kind === 'item' ? paragraph(`•  ${p.text}`, 'Item') : paragraph(p.text, { title: 'Title', h1: 'Heading1', h2: 'Heading2', note: 'Note', text: '' }[p.kind]);
}

const style = (id: string, name: string, para: string, letters: string) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:pPr>${para}</w:pPr><w:rPr>${letters}</w:rPr></w:style>`;
const STYLES = `${HEAD}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${[
  style('Title', 'Title', '<w:spacing w:after="240"/>', '<w:b/><w:sz w:val="44"/>'), style('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/>', '<w:b/><w:color w:val="0B664A"/><w:sz w:val="30"/>'),
  style('Heading2', 'heading 2', '<w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/>', '<w:b/><w:sz w:val="24"/>'), style('Item', 'Item', '<w:spacing w:after="60"/><w:ind w:left="340" w:hanging="220"/>', ''),
  style('Note', 'Note', '', '<w:i/><w:color w:val="546159"/><w:sz w:val="20"/>'), style('Cell', 'Cell', '<w:spacing w:before="40" w:after="40"/>', '<w:sz w:val="20"/>'),
].join('')}</w:styles>`;

export function makeDocx(parts: DocPart[]): Uint8Array {
  const pictures = parts.flatMap((p, i) => (p.kind === 'picture' ? [{ i, bytes: p.bytes }] : []));
  const body = parts.map(part).join('');
  const xml = (text: string) => strToU8(text);
  const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  return zipSync({
    '[Content_Types].xml': xml(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${type}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${type}.styles+xml"/></Types>`),
    '_rels/.rels': xml(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="doc" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': xml(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="styles" Type="${R}/styles" Target="styles.xml"/>${pictures.map((p) => `<Relationship Id="pic${p.i}" Type="${R}/image" Target="media/picture${p.i}.png"/>`).join('')}</Relationships>`),
    'word/styles.xml': xml(STYLES),
    'word/document.xml': xml(`${HEAD}<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`),
    ...Object.fromEntries(pictures.map((p) => [`word/media/picture${p.i}.png`, p.bytes])),
  });
}
