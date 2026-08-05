import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { importContacts, ImportError } from './excel-importer';

describe('importContacts (stub)', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'phonebook-import-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('rejects with ImportError when the file does not exist', async () => {
    await expect(importContacts(join(dir, 'missing.xlsx'))).rejects.toBeInstanceOf(ImportError);
  });

  it('rejects with ImportError when the extension is not .xlsx', async () => {
    const csvPath = join(dir, 'contacts.csv');
    writeFileSync(csvPath, '', 'utf-8');
    await expect(importContacts(csvPath)).rejects.toBeInstanceOf(ImportError);
  });

  it('resolves with several dozen fixture contacts for a valid .xlsx path', async () => {
    const xlsxPath = join(dir, 'contacts.xlsx');
    writeFileSync(xlsxPath, '', 'utf-8');
    const contacts = await importContacts(xlsxPath);
    expect(contacts.length).toBeGreaterThanOrEqual(20);
    expect(contacts.every((c) => c.fullName.length > 0)).toBe(true);
  });

  it('produces contacts with varied division, department, and phone counts', async () => {
    const xlsxPath = join(dir, 'contacts.xlsx');
    writeFileSync(xlsxPath, '', 'utf-8');
    const contacts = await importContacts(xlsxPath);
    const divisions = new Set(contacts.map((c) => c.division));
    const departments = new Set(contacts.map((c) => c.department));
    const phoneCounts = new Set(contacts.map((c) => c.phones.length));
    expect(divisions.size).toBeGreaterThan(1);
    expect(departments.size).toBeGreaterThan(1);
    expect(phoneCounts.has(0)).toBe(true);
    expect(phoneCounts.has(2)).toBe(true);
  });

  it('includes a contact with empty optional fields', async () => {
    const xlsxPath = join(dir, 'contacts.xlsx');
    writeFileSync(xlsxPath, '', 'utf-8');
    const contacts = await importContacts(xlsxPath);
    expect(contacts.some((c) => c.position === '' && c.division === '')).toBe(true);
  });

  it('generates fixture contacts with varied full names', async () => {
    const xlsxPath = join(dir, 'contacts.xlsx');
    writeFileSync(xlsxPath, '', 'utf-8');
    const contacts = await importContacts(xlsxPath);
    const fullNames = new Set(contacts.map((c) => c.fullName));
    // With properly decoupled name indices, should have significantly more than 10 distinct names.
    // 36 total contacts with varied first and last names should produce at least 30 distinct pairs.
    expect(fullNames.size).toBeGreaterThanOrEqual(30);
  });

  it('produces stable ids across repeated imports of the same fixture', async () => {
    const xlsxPath = join(dir, 'contacts.xlsx');
    writeFileSync(xlsxPath, '', 'utf-8');
    const first = await importContacts(xlsxPath);
    const second = await importContacts(xlsxPath);
    expect(first.map((c) => c.id)).toEqual(second.map((c) => c.id));
  });
});
