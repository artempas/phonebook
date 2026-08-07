import type { SetupMode } from '../../shared/ipc';

export interface CanSubmitSetupInput {
  mode: SetupMode;
  hotkey: string;
  sourcePath: string;
  // true только после успешного pickSourceFile() В ЭТОМ сеансе экрана.
  sourcePickedThisSession: boolean;
}

/**
 * На экране первого запуска settings.json может уже содержать sourcePath от
 * прежней, ныне повреждённой книги (main отправляет туда 'first-run' именно
 * при corrupt-cache, не трогая settings.json). Раз sourcePath пришёл не из
 * действия пользователя в ЭТОМ сеансе, полагаться на его непустоту нельзя —
 * иначе «Готово» разблокируется мгновенно и уводит в рабочее состояние с
 * пустой книгой. В режиме settings прежнее поведение (непустой sourcePath)
 * сохраняется: там переимпорт уже виден и объясняет пустой список.
 */
export function canSubmitSetup(input: CanSubmitSetupInput): boolean {
  if (input.hotkey.length === 0) {
    return false;
  }
  if (input.mode === 'first-run') {
    return input.sourcePickedThisSession;
  }
  return input.sourcePath.length > 0;
}
