import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { ContactRepository, CURRENT_SCHEMA_VERSION } from './contact-repository';
import type { Contact } from '../shared/contact';

const SAMPLE_CONTACTS: Contact[] = [
  {
    id: '1',
    fullName: 'Иванов Иван',
    position: 'Бухгалтер',
    division: 'Административная дирекция',
    department: 'Бухгалтерия',
    phones: [{ label: 'Внутренний', number: '12-34' }],
  },
];

describe('ContactRepository', () => {
  let dir: string;
  let cacheFilePath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'phonebook-repo-'));
    cacheFilePath = join(dir, 'contacts.json');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reports empty status when the cache file does not exist', () => {
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({ status: 'empty' });
  });

  it('round-trips contacts through save and load', () => {
    const repo = new ContactRepository(cacheFilePath);
    repo.save(SAMPLE_CONTACTS, 'C:\\source.xlsx');
    expect(repo.load()).toEqual({
      status: 'ok',
      contacts: SAMPLE_CONTACTS,
      changes: { overrides: [], deletedIds: [] },
    });
  });

  it('round-trips local edits and deletions through save and load', () => {
    const repo = new ContactRepository(cacheFilePath);
    const edited: Contact = { ...SAMPLE_CONTACTS[0], position: 'Главный бухгалтер' };
    repo.save(SAMPLE_CONTACTS, 'C:\\source.xlsx', {
      overrides: [edited],
      deletedIds: ['gone'],
    });

    expect(repo.load()).toEqual({
      status: 'ok',
      contacts: SAMPLE_CONTACTS,
      changes: { overrides: [edited], deletedIds: ['gone'] },
    });
  });

  it('reads a version 1 cache as an import without local changes', () => {
    writeFileSync(
      cacheFilePath,
      JSON.stringify({
        schemaVersion: 1,
        importedAt: '',
        sourcePath: 'C:\\source.xlsx',
        contacts: SAMPLE_CONTACTS,
      }),
      'utf-8'
    );
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({
      status: 'ok',
      contacts: SAMPLE_CONTACTS,
      changes: { overrides: [], deletedIds: [] },
    });
    expect(existsSync(`${cacheFilePath}.bak`)).toBe(false);
  });

  it('writes schemaVersion and sourcePath to the cache file', () => {
    const repo = new ContactRepository(cacheFilePath);
    repo.save(SAMPLE_CONTACTS, 'C:\\source.xlsx');
    const raw = JSON.parse(readFileSync(cacheFilePath, 'utf-8'));
    expect(raw.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(raw.sourcePath).toBe('C:\\source.xlsx');
    expect(typeof raw.importedAt).toBe('string');
  });

  it('quarantines an unparseable cache file to .bak and reports corrupt', () => {
    writeFileSync(cacheFilePath, '{not json', 'utf-8');
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({ status: 'corrupt' });
    expect(existsSync(`${cacheFilePath}.bak`)).toBe(true);
    expect(existsSync(cacheFilePath)).toBe(false);
  });

  it('quarantines a cache file with a foreign schemaVersion', () => {
    writeFileSync(
      cacheFilePath,
      JSON.stringify({ schemaVersion: 999, importedAt: '', sourcePath: '', contacts: [] }),
      'utf-8'
    );
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({ status: 'corrupt' });
    expect(existsSync(`${cacheFilePath}.bak`)).toBe(true);
  });

  it('overwrites a stale .bak file when quarantining again', () => {
    writeFileSync(`${cacheFilePath}.bak`, 'old backup', 'utf-8');
    writeFileSync(cacheFilePath, '{not json', 'utf-8');
    const repo = new ContactRepository(cacheFilePath);
    repo.load();
    expect(readFileSync(`${cacheFilePath}.bak`, 'utf-8')).toBe('{not json');
  });

  it('creates the parent directory on save if missing', () => {
    const nestedPath = join(dir, 'nested', 'contacts.json');
    const repo = new ContactRepository(nestedPath);
    repo.save(SAMPLE_CONTACTS, 'C:\\source.xlsx');
    expect(existsSync(nestedPath)).toBe(true);
  });

  it('returns corrupt when quarantine fails (e.g., .bak is locked)', () => {
    // Create a directory at .bak path so renameSync cannot overwrite it
    writeFileSync(cacheFilePath, '{not json', 'utf-8');
    mkdirSync(`${cacheFilePath}.bak`);
    const repo = new ContactRepository(cacheFilePath);
    // Should not throw, even though quarantine fails internally
    expect(repo.load()).toEqual({ status: 'corrupt' });
    // Not losing data is the entire point of the catch: the corrupt file must
    // remain in place rather than disappearing into a failed rename.
    expect(existsSync(cacheFilePath)).toBe(true);
  });

  it('does not leave .tmp file after successful save', () => {
    const repo = new ContactRepository(cacheFilePath);
    repo.save(SAMPLE_CONTACTS, 'C:\\source.xlsx');
    expect(existsSync(`${cacheFilePath}.tmp`)).toBe(false);
  });

  it('quarantines a cache whose contacts entry is missing a field', () => {
    writeFileSync(
      cacheFilePath,
      JSON.stringify({
        schemaVersion: CURRENT_SCHEMA_VERSION,
        importedAt: '',
        sourcePath: '',
        contacts: [{ id: 'x' }],
      }),
      'utf-8'
    );
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({ status: 'corrupt' });
    expect(existsSync(`${cacheFilePath}.bak`)).toBe(true);
    expect(existsSync(cacheFilePath)).toBe(false);
  });

  it('quarantines a cache whose contacts array contains a non-object entry', () => {
    writeFileSync(
      cacheFilePath,
      JSON.stringify({
        schemaVersion: CURRENT_SCHEMA_VERSION,
        importedAt: '',
        sourcePath: '',
        contacts: ['garbage', null],
      }),
      'utf-8'
    );
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({ status: 'corrupt' });
    expect(existsSync(`${cacheFilePath}.bak`)).toBe(true);
  });

  it('quarantines a cache whose phone entry is malformed', () => {
    writeFileSync(
      cacheFilePath,
      JSON.stringify({
        schemaVersion: CURRENT_SCHEMA_VERSION,
        importedAt: '',
        sourcePath: '',
        contacts: [{ ...SAMPLE_CONTACTS[0], phones: [{ label: 'Внутренний' }] }],
      }),
      'utf-8'
    );
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({ status: 'corrupt' });
    expect(existsSync(`${cacheFilePath}.bak`)).toBe(true);
  });

  it('reports corrupt without quarantining when the cache file cannot be read', () => {
    // На Windows надёжнее всего воспроизвести ошибку чтения существующего пути,
    // сделав по этому пути директорию: readFileSync упадёт с EISDIR, а не ENOENT,
    // и файл на диске при этом не тронут.
    rmSync(cacheFilePath, { force: true });
    mkdirSync(cacheFilePath);
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({ status: 'corrupt' });
    expect(existsSync(`${cacheFilePath}.bak`)).toBe(false);
    expect(existsSync(cacheFilePath)).toBe(true);
  });

  it('saves over an existing cache file and reflects the new contents on load', () => {
    const repo = new ContactRepository(cacheFilePath);
    repo.save(SAMPLE_CONTACTS, 'C:\\source.xlsx');

    const secondContacts: Contact[] = [
      {
        id: '2',
        fullName: 'Петров Пётр',
        position: 'Инженер',
        division: 'Дирекция по разработке',
        department: 'Отдел бэкенда',
        phones: [],
      },
    ];
    repo.save(secondContacts, 'C:\\second.xlsx');

    expect(repo.load()).toEqual({
      status: 'ok',
      contacts: secondContacts,
      changes: { overrides: [], deletedIds: [] },
    });
    expect(existsSync(`${cacheFilePath}.tmp`)).toBe(false);
  });

  it('quarantines a cache whose local edits are malformed', () => {
    writeFileSync(
      cacheFilePath,
      JSON.stringify({
        schemaVersion: CURRENT_SCHEMA_VERSION,
        importedAt: '',
        sourcePath: '',
        contacts: SAMPLE_CONTACTS,
        overrides: [{ id: 'broken' }],
        deletedIds: [],
      }),
      'utf-8'
    );
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({ status: 'corrupt' });
    expect(existsSync(`${cacheFilePath}.bak`)).toBe(true);
  });

  it('quarantines a cache whose deleted ids are not strings', () => {
    writeFileSync(
      cacheFilePath,
      JSON.stringify({
        schemaVersion: CURRENT_SCHEMA_VERSION,
        importedAt: '',
        sourcePath: '',
        contacts: SAMPLE_CONTACTS,
        overrides: [],
        deletedIds: [42],
      }),
      'utf-8'
    );
    const repo = new ContactRepository(cacheFilePath);
    expect(repo.load()).toEqual({ status: 'corrupt' });
    expect(existsSync(`${cacheFilePath}.bak`)).toBe(true);
  });
});
