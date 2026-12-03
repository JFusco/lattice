import { parse } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import { PDFParse } from 'pdf-parse';
import { readWord } from './docx.ts';
import { extracted, type Evidence, type Extraction } from '../../engines/intake/types.ts';

export async function extractDocument(bytes: Buffer, extension: string): Promise<Extraction> {
  if (['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.tiff'].includes(extension)) {
    const { default: sharp } = await import('sharp');
    const { width, height, format } = await sharp(bytes).metadata();
    return {
      status: 'partial',
      evidence: [{ locator: 'image', text: format + ' image, ' + width + ' × ' + height + ' pixels' }],
      warnings: ['Visual content needs inspection of the original image.'],
    };
  }
  if (extension === '.zip' || extension === '.make')
    return (await import('./make-export.ts')).readMakeArchive(bytes, extension);
  if (extension === '.docx') return readWord(bytes);
  if (extension === '.xlsx') {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes as unknown as Parameters<typeof book.xlsx.load>[0]);
    const evidence: Evidence[] = [];
    book.eachSheet((sheet) =>
      sheet.eachRow((row) =>
        row.eachCell((cell) => {
          evidence.push({ locator: sheet.name + '!' + cell.address, text: cell.text });
        }),
      ),
    );
    return extracted(evidence);
  }
  if (extension === '.pdf') {
    const reader = new PDFParse({ data: new Uint8Array(bytes) });
    try {
      return extracted(
        (await reader.getText()).pages
          .map((page) => ({ locator: 'page:' + page.num, text: page.text }))
          .filter((row) => row.text.trim()),
      );
    } finally {
      await reader.destroy();
    }
  }
  if (extension === '.csv') {
    const rows = parse(bytes, { bom: true, relax_column_count: true }) as string[][];
    return extracted(
      rows.flatMap((row, r) => row.map((text, c) => ({ locator: 'R' + (r + 1) + 'C' + (c + 1), text }))),
    );
  }
  if (['.txt', '.md', '.markdown', '.vtt', '.srt'].includes(extension)) {
    let cue = '';
    return extracted(
      bytes
        .toString('utf8')
        .split(/\r?\n/)
        .flatMap((text, i) => {
          if (text.includes(' --> ')) cue = text.trim();
          return text.trim() ? [{ locator: 'line:' + (i + 1) + (cue ? ' @ ' + cue : ''), text }] : [];
        }),
    );
  }
  return {
    status: 'reference-only',
    evidence: [],
    warnings: ['Original preserved. This format has no text reader.'],
  };
}
