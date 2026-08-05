import { app } from 'electron';
import { PopupWindow } from './popup-window';
import { SetupWindow } from './setup-window';

const isDev = !app.isPackaged;

app.whenReady().then(() => {
  const popup = new PopupWindow(!isDev);
  const setup = new SetupWindow();
  setup.open('first-run');
  void popup;
});

app.on('window-all-closed', () => {
  // Приложение резидентное: закрытие окон не завершает его.
});
