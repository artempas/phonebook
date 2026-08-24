import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { CURRENT_SCHEMA_VERSION, ManualContactStore } from './manual-contact-store';
import type { Contact } from '../shared/contact';

const SAMPLE: Contact[] = [
  {
    id: 'manual-1',
    fullName: 'Петров Пётр',
    position: 'Слесарь',
    division: 'Управление делами (АБВН)',
    department: 'Отдел снабжения',
    phones: [{ label: 'Внутренний', number: '12-34' }],
  },
];

describe('ManualContactStore', () => {
  let dir: string;
  let filePath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'phonebook-manual-'));
    filePath = join(dir, 'manual-contacts.json');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('returns an empty list when the file does not exist', () => {
    expect(new ManualContactStore(filePath).load()).toEqual([]);
  });

  it('round-trips contacts through save and load', () => {
    const store = new ManualContactStore(filePath);
    store.save(SAMPLE);
    expect(store.load()).toEqual(SAMPLE);
    expect(JSON.parse(readFileSync(filePath, 'utf-8')).schemaVersion).toBe(
      CURRENT_SCHEMA_VERSION
    );
  });

  it('leaves no temporary file behind after a save', () => {
    new ManualContactStore(filePath).save(SAMPLE);
    expect(existsSync(`${filePath}.tmp`)).toBe(false);
  });

  it('quarantines an unparseable file instead of overwriting it on the next save', () => {
    writeFileSync(filePath, '{not json', 'utf-8');
    const store = new ManualContactStore(filePath);

    expect(store.load()).toEqual([]);
    // Эти контакты не выводятся ни из какого файла-источника: единственный шанс
    // их спасти — копия рядом.
    expect(readFileSync(`${filePath}.bak`, 'utf-8')).toBe('{not json');
  });

  it('quarantines a file written by a future schema version', () => {
    writeFileSync(filePath, JSON.stringify({ schemaVersion: 99, contacts: SAMPLE }), 'utf-8');
    expect(new ManualContactStore(filePath).load()).toEqual([]);
    expect(existsSync(`${filePath}.bak`)).toBe(true);
  });

  it('drops individual malformed entries but keeps the rest', () => {
    writeFileSync(
      filePath,
      JSON.stringify({
        schemaVersion: CURRENT_SCHEMA_VERSION,
        contacts: [{ id: 'broken' }, ...SAMPLE, null],
      }),
      'utf-8'
    );
    expect(new ManualContactStore(filePath).load()).toEqual(SAMPLE);
  });
});
