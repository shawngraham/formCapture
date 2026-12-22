/**
 * The only file operations the plugin needs. The SDK has no text-file write call, so the real
 * implementation (rnfsIO.ts) uses a React Native file module. Everything else depends on this
 * interface, which is what lets the store and exporter be tested without a device.
 */
export interface FileIO {
  exists(path: string): Promise<boolean>;
  /** Create a directory and any missing parents. Succeeds if it already exists. */
  mkdirp(path: string): Promise<void>;
  readText(path: string): Promise<string>;
  /** Write UTF-8 text, replacing any existing file. */
  writeText(path: string, text: string): Promise<void>;
  /** File names (not paths) directly inside a directory; [] if the directory does not exist. */
  listNames(dir: string): Promise<string[]>;
}

export const joinPath = (dir: string, name: string): string => `${dir.replace(/\/+$/, '')}/${name}`;
