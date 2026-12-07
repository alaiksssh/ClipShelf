const { contextBridge, ipcRenderer, webUtils } = require('electron');

const methods = [
  'state', 'rescan', 'update', 'rename', 'analysis', 'proxy', 'reveal', 'revealFolder', 'importClips', 'copyPath', 'trash',
  'addFolder', 'removeFolder', 'orderFolders', 'orderFiles', 'lockFolderOrder', 'setExportDir', 'welcomeInfo', 'addObsFolder', 'welcomeDone', 'newsSeen', 'downloadUpdate', 'installUpdate', 'export', 'exportQueue', 'revealExportDir', 'discord', 'cancelExport', 'revealExport',
  'overwrite', 'revert',
  'addCategory', 'renameCategory', 'removeCategory', 'setCategoryLook', 'orderCategories', 'setTagColor', 'addTag', 'renameTag', 'removeTag',
  'moments', 'watching', 'setDetection', 'chooseLogo', 'automaticLogo', 'setTheme', 'setAccent', 'setLanguage', 'showShortcuts', 'fullScreen',
  'storage', 'compress', 'checkClips', 'repairClips', 'setExportPresets', 'exportData', 'importData', 'setShortcuts', 'addMusic', 'joinReplays', 'installedGames', 'pickProgram', 'addGame', 'removeGame', 'sortPreview', 'setSorting',
];

// Resolves to { value } or { error }: rejected IPC promises would carry a technical prefix.
const api = Object.fromEntries(methods.map((name) => [name, (...args) => ipcRenderer.invoke(name, ...args)]));

contextBridge.exposeInMainWorld('bridge', {
  ...api,
  drag: (ids) => ipcRenderer.send('drag', ids),
  // The paths of files dropped from the Explorer: only the preload may read them.
  pathsOf: (files) => files.map((file) => webUtils.getPathForFile(file)).filter(Boolean),
  onChanged: (fn) => { ipcRenderer.on('changed', (_, data) => fn(data)); },
  onProgress: (fn) => { ipcRenderer.on('progress', (_, value, phase) => fn(value, phase)); },
  onJobLog: (fn) => { ipcRenderer.on('jobLog', (_, text, live) => fn(text, live)); },
  // { label } when a job starts, null when it ends.
  onJob: (fn) => { ipcRenderer.on('job', (_, job) => fn(job)); },
  // The share (0 to 1) of an update being downloaded.
  onUpdateProgress: (fn) => { ipcRenderer.on('updateProgress', (_, share) => fn(share)); },
});
