import * as RNFS from '@dr.pogodin/react-native-fs';
import { FileUtils, PluginManager } from 'sn-plugin-lib';
import { joinPath, type FileIO } from './fileIO';

export const rnfsIO: FileIO = {
  exists: path => RNFS.exists(path),

  mkdirp: async path => {
    await RNFS.mkdir(path);
  },

  readText: path => RNFS.readFile(path, 'utf8'),

  writeText: (path, text) => RNFS.writeFile(path, text, 'utf8'),

  listNames: async dir => {
    if (!(await RNFS.exists(dir))) {
      return [];
    }
    const items = await RNFS.readDir(dir);
    return items.filter(i => i.isFile()).map(i => i.name);
  },
};

/** Best-effort removal of old temp files inside the plugin's own private directory. */
export async function deleteMatching(dir: string, prefix: string): Promise<void> {
  try {
    const names = await rnfsIO.listNames(dir);
    await Promise.all(
      names
        .filter(n => n.startsWith(prefix))
        .map(n => RNFS.unlink(joinPath(dir, n)).catch(() => undefined)),
    );
  } catch {
    // Non-fatal cleanup.
  }
}

export async function getExportDir(): Promise<string> {
  const p = await FileUtils.getExportPath();
  if (!p) {
    throw new Error('The device did not report an EXPORT folder path.');
  }
  return p.replace(/\/+$/, '');
}

export function backupDirFromExport(exportDir: string): string {
  const root = exportDir.replace(/\/[^/]+\/?$/, '');
  return `${root}/MyStyle/FormCapture`;
}

export async function getPrivateDir(): Promise<string | null> {
  const p = await PluginManager.getPluginDirPath();
  return p ? p.replace(/\/+$/, '') : null;
}