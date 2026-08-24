/**
 * Живёт в shared, а не только в search.service.ts: main (проверка дублей при
 * импорте) сравнивает ФИО той же нормализацией, что и поиск в renderer'е, а
 * main не может импортировать из renderer'а — у них разные проекты TypeScript
 * (см. tsconfig.main.json/tsconfig.app.json).
 */
export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}
