const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const BACKEND_SCRIPT = path.join(ROOT, 'backend', 'schedule.py');
const FRONTEND_DIST = path.join(ROOT, 'frontend', 'dist', 'index.html');
const FRONTEND_INDEX = path.join(ROOT, 'frontend', 'index.html');

function resolvePython() {
  if (process.env.MLCIS_PYTHON) return process.env.MLCIS_PYTHON;
  const venvWin = path.join(ROOT, '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(venvWin)) return venvWin;
  const venvBackend = path.join(ROOT, 'backend', '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(venvBackend)) return venvBackend;
  return 'python';
}

function callBackend(request) {
  return new Promise((resolve) => {
    const py = resolvePython();
    const child = spawn(py, [BACKEND_SCRIPT], {
      cwd: path.join(ROOT, 'backend'),
      windowsHide: true
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      resolve({ ok: false, error: `Python launch failed (${py}): ${err.message}` });
    });
    child.on('close', (code) => {
      const trimmed = stdout.trim();
      if (!trimmed) {
        resolve({
          ok: false,
          error: stderr.trim() || `Backend exited with code ${code} and no output`
        });
        return;
      }
      try {
        const parsed = JSON.parse(trimmed.split(/\r?\n/).pop());
        resolve(parsed);
      } catch (err) {
        resolve({
          ok: false,
          error: `Invalid backend JSON: ${err.message}`
        });
      }
    });

    try {
      child.stdin.write(JSON.stringify(request));
      child.stdin.end();
    } catch (err) {
      resolve({ ok: false, error: `Failed to write request: ${err.message}` });
    }
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'MLCIS Schedule Desktop (Phase 1A)',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(fs.existsSync(FRONTEND_DIST) ? FRONTEND_DIST : FRONTEND_INDEX);
}

ipcMain.handle('schedule:call', async (_event, request) => {
  if (!request || typeof request !== 'object') {
    return { ok: false, error: 'Invalid request object' };
  }
  return callBackend(request);
});

ipcMain.handle('app:defaults', async () => {
  const userDb = path.join(app.getPath('userData'), 'mlcis-schedule.sqlite');
  return {
    db: userDb,
    backendScript: BACKEND_SCRIPT,
    python: resolvePython()
  };
});

ipcMain.handle('dialog:pickDb', async (_event, mode) => {
  if (mode === 'save') {
    const res = await dialog.showSaveDialog({
      title: 'Choose Schedule SQLite Database',
      defaultPath: path.join(app.getPath('userData'), 'mlcis-schedule.sqlite'),
      filters: [{ name: 'SQLite Database', extensions: ['sqlite', 'db'] }]
    });
    return res.canceled ? null : res.filePath;
  }
  const res = await dialog.showOpenDialog({
    title: 'Open Schedule SQLite Database',
    properties: ['openFile'],
    filters: [{ name: 'SQLite Database', extensions: ['sqlite', 'db'] }]
  });
  return res.canceled ? null : res.filePaths[0] || null;
});

ipcMain.handle('dialog:pickTemplate', async () => {
  const res = await dialog.showOpenDialog({
    title: 'Select Read-Only Master Excel Template',
    properties: ['openFile'],
    filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }]
  });
  return res.canceled ? null : res.filePaths[0] || null;
});

ipcMain.handle('dialog:pickExport', async () => {
  const res = await dialog.showSaveDialog({
    title: 'Export New Schedule Excel File',
    defaultPath: `MLCIS-Schedule-Export-${new Date().toISOString().slice(0, 10)}.xlsx`,
    filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }]
  });
  return res.canceled ? null : res.filePath;
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
