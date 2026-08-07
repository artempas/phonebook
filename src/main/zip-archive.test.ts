import { describe, it, expect } from 'vitest';
import { deflateRawSync } from 'zlib';
import { ZipArchive, ZipError } from './zip-archive';
import { buildZip } from './testing/xlsx-fixture';

describe('ZipArchive', () => {
  it('reads a deflated entry', () => {
    const archive = new ZipArchive(buildZip([{ name: 'a.xml', data: '<a>привет</a>' }]));
    expect(archive.readText('a.xml')).toBe('<a>привет</a>');
  });

  it('reads a stored entry', () => {
    const archive = new ZipArchive(buildZip([{ name: 'a.xml', data: 'plain', stored: true }]));
    expect(archive.readText('a.xml')).toBe('plain');
  });

  it('returns null for a missing entry', () => {
    const archive = new ZipArchive(buildZip([{ name: 'a.xml', data: 'x' }]));
    expect(archive.readText('missing.xml')).toBeNull();
    expect(archive.read('missing.xml')).toBeNull();
  });

  it('lists entries in the order they appear in the directory', () => {
    const archive = new ZipArchive(
      buildZip([
        { name: 'first.xml', data: '1' },
        { name: 'nested/second.xml', data: '2' },
      ])
    );
    expect(archive.names).toEqual(['first.xml', 'nested/second.xml']);
  });

  it('skips directory entries so lookups by exact name still work', () => {
    const archive = new ZipArchive(
      buildZip([
        { name: 'nested/', data: '' },
        { name: 'nested/inner.xml', data: 'inner' },
      ])
    );
    expect(archive.names).toEqual(['nested/inner.xml']);
    expect(archive.readText('nested/inner.xml')).toBe('inner');
  });

  it('strips the byte order mark Excel writes into its parts', () => {
    const archive = new ZipArchive(
      buildZip([{ name: 'a.xml', data: Buffer.from('﻿<a/>', 'utf-8') }])
    );
    expect(archive.readText('a.xml')).toBe('<a/>');
  });

  it('rejects a file that is not a ZIP archive', () => {
    expect(() => new ZipArchive(Buffer.from('это точно не архив'))).toThrow(ZipError);
  });

  it('rejects a file too short to hold a directory', () => {
    expect(() => new ZipArchive(Buffer.alloc(4))).toThrow(ZipError);
  });

  it('reports an unsupported compression method instead of returning garbage', () => {
    const archive = buildZip([{ name: 'a.xml', data: 'x' }]);
    // Метод сжатия лежит и в локальном заголовке, и в центральном каталоге;
    // читается он из каталога, поэтому правится там.
    const directoryOffset = archive.readUInt32LE(archive.length - 6);
    archive.writeUInt16LE(14, directoryOffset + 10);
    expect(() => new ZipArchive(archive).read('a.xml')).toThrow(/Неподдерживаемый метод сжатия/);
  });

  it('reports a corrupt directory instead of silently reading fewer entries', () => {
    const archive = buildZip([{ name: 'a.xml', data: 'x' }]);
    const directoryOffset = archive.readUInt32LE(archive.length - 6);
    archive.writeUInt32LE(0, directoryOffset);
    expect(() => new ZipArchive(archive)).toThrow(/Повреждён центральный каталог/);
  });

  it('reports damaged payload instead of throwing a raw zlib error', () => {
    const archive = buildZip([{ name: 'a.xml', data: 'x'.repeat(200) }]);
    const compressed = deflateRawSync(Buffer.from('x'.repeat(200)));
    // Портим последний байт сжатых данных: заголовки остаются согласованными.
    const payloadEnd = 30 + 'a.xml'.length + compressed.length;
    archive[payloadEnd - 1] ^= 0xff;
    expect(() => new ZipArchive(archive).read('a.xml')).toThrow(/Не удалось распаковать/);
  });
});
