import { existsSync } from 'fs';
import { extname } from 'path';
import type { Contact, Phone } from '../shared/contact';

export class ImportError extends Error {}

const DIVISIONS: { name: string; departments: string[] }[] = [
  { name: 'Административная дирекция', departments: ['Бухгалтерия', 'Кадры'] },
  {
    name: 'Дирекция по разработке',
    departments: ['Отдел бэкенда', 'Отдел фронтенда', 'QA'],
  },
  { name: 'Дирекция по продажам', departments: ['Отдел продаж', 'Отдел работы с клиентами'] },
];

const FIRST_NAMES = [
  'Иван', 'Пётр', 'Сергей', 'Анна', 'Мария', 'Ольга', 'Дмитрий', 'Елена', 'Николай', 'Татьяна',
];
const LAST_NAMES = [
  'Иванов', 'Петров', 'Сидоров', 'Кузнецова', 'Смирнова', 'Королёв', 'Фёдоров', 'Соколова', 'Волков', 'Морозова',
];
const POSITIONS = ['Менеджер', 'Руководитель отдела', 'Специалист', 'Инженер', 'Бухгалтер', 'Аналитик'];

function buildPhones(index: number): Phone[] {
  const phoneCount = index % 4;
  const phones: Phone[] = [];
  if (phoneCount >= 1) {
    phones.push({ label: 'Внутренний', number: `${10 + index}-${20 + index}` });
  }
  if (phoneCount >= 2) {
    phones.push({ label: 'Мобильный', number: `+7 900 ${100 + index}-${10 + index}-${20 + index}` });
  }
  if (phoneCount >= 3) {
    phones.push({ label: 'Факс', number: `+7 495 ${200 + index}-${30 + index}` });
  }
  return phones;
}

function buildFixtureContacts(): Contact[] {
  const contacts: Contact[] = [];
  let index = 0;
  for (const division of DIVISIONS) {
    for (const department of division.departments) {
      for (let i = 0; i < 5; i++) {
        index++;
        // Разные делители: одинаковый index % 10 у обоих массивов дал бы
        // всего 10 уникальных ФИО на 35 контактов, и поиск по имени возвращал
        // бы пачки полных тёзок вместо разброса.
        const lastName = LAST_NAMES[index % LAST_NAMES.length];
        const firstName =
          FIRST_NAMES[Math.floor(index / LAST_NAMES.length) % FIRST_NAMES.length];
        contacts.push({
          id: `demo-${index}`,
          fullName: `${lastName} ${firstName}`,
          position: POSITIONS[index % POSITIONS.length],
          division: division.name,
          department,
          phones: buildPhones(index),
        });
      }
    }
  }
  contacts.push({
    id: 'demo-edge-1',
    fullName: 'Безымянный Тестов',
    position: '',
    division: '',
    department: '',
    phones: [],
  });
  return contacts;
}

export async function importContacts(path: string): Promise<Contact[]> {
  if (!existsSync(path)) {
    throw new ImportError(`Файл не найден: ${path}`);
  }
  if (extname(path).toLowerCase() !== '.xlsx') {
    throw new ImportError(`Ожидается файл .xlsx: ${path}`);
  }
  return buildFixtureContacts();
}
