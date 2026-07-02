const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false,
      preload: path.join(__dirname, 'preload.cjs') // preloadスクリプトを指定
    },
    autoHideMenuBar: true,
    title: "Smart File Operator"
  });

  if (process.env.NODE_ENV === 'development') {
    win.loadURL('http://localhost:5173');
    win.webContents.openDevTools();
  } else {
    win.loadFile(path.join(__dirname, 'dist/index.html'));
  }
}

// フォルダ内のファイルを再帰的にスキャンする共通ヘルパー関数
function scanDir(dir, baseDir) {
  let files = [];
  const list = fs.readdirSync(dir);
  list.forEach(file => {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    
    if (stat && stat.isDirectory()) {
      if (file !== 'node_modules' && file !== '.git' && file !== 'dist-electron' && file !== 'dist') {
        files = files.concat(scanDir(filePath, baseDir));
      }
    } else {
      files.push({
        name: file,
        relativePath: path.relative(baseDir, filePath).replace(/\\/g, '/'),
        size: stat.size
      });
    }
  });
  return files;
}

// ── Native Folder Selection Dialog Handler ───────────────────
ipcMain.handle('select-folder', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory']
  });
  if (result.canceled) return null;
  const folderPath = result.filePaths[0];

  try {
    const files = scanDir(folderPath, folderPath);
    return { folderPath, files };
  } catch (err) {
    console.error(err);
    throw err;
  }
});

// ── Silent Folder Scan Handler ───────────────────────────────
ipcMain.handle('scan-folder', async (event, folderPath) => {
  try {
    const files = scanDir(folderPath, folderPath);
    return { folderPath, files };
  } catch (err) {
    console.error(err);
    throw err;
  }
});

// ── Physical File Relocation Handler (Organize) ───────────────
ipcMain.handle('organize-files', async (event, folderPath, mapping) => {
  try {
    mapping.forEach(item => {
      const srcPath = path.join(folderPath, item.filename);
      const destDir = path.join(folderPath, item.folder);
      const destPath = path.join(destDir, path.basename(item.filename));

      if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
      }

      if (fs.existsSync(srcPath)) {
        fs.renameSync(srcPath, destPath);
      }
    });
    return { success: true };
  } catch (err) {
    console.error(err);
    return { success: false, error: err.message };
  }
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
