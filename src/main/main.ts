import { app, BrowserWindow } from 'electron';
import { join } from 'path';

const RENDERER_INDEX = join(__dirname, '..', 'renderer', 'browser', 'index.html');

app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 520, height: 420, show: true });
  win.loadFile(RENDERER_INDEX);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
