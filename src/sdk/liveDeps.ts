import { PluginCommAPI, PluginFileAPI, PluginNoteAPI } from 'sn-plugin-lib';
import type { ExportDeps, LassoElement } from '../export/exportEngine';
import type { PageSize, TemplateInfo } from '../types';
import { extractText, unwrap, unwrapOk } from './response';

const SETTLE_MS = 400;
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

export function createLiveDeps(notePath: string): ExportDeps {
  return {
    saveNote: async () => {
      unwrap('saveCurrentNote', await PluginNoteAPI.saveCurrentNote());
      await sleep(SETTLE_MS);
    },

    getCurrentPage: async () => unwrap<number>('getCurrentPageNum', await PluginCommAPI.getCurrentPageNum()),

    getPageCount: async () =>
      unwrap<number>('getNoteTotalPageNum', await PluginFileAPI.getNoteTotalPageNum(notePath)),

    getTemplate: async (page): Promise<TemplateInfo | null> => {
      const t = unwrap<{ name?: string; md5?: string | number } | null>(
        'getNotePageTemplate',
        await PluginFileAPI.getNotePageTemplate(notePath, page),
      );
      return t ? { name: t.name ?? '', md5: t.md5 ?? 0 } : null;
    },

    getPageSize: async (page): Promise<PageSize> => {
      const s = unwrap<PageSize>('getPageSize', await PluginFileAPI.getPageSize(notePath, page));
      return { width: s.width, height: s.height };
    },

    jumpToPage: async page => {
      unwrapOk('jumpToPage', await PluginCommAPI.jumpToPage(page));
      await sleep(SETTLE_MS);
    },

    lasso: async rect => {
      let res: unknown;
      try {
        res = await PluginCommAPI.lassoElements(rect);
        return unwrap<boolean | null | undefined>('lassoElements', res) !== false;
      } catch {
        await sleep(SETTLE_MS);
        return unwrap<boolean | null | undefined>('lassoElements', await PluginCommAPI.lassoElements(rect)) !== false;
      }
    },

    getLassoElements: async (): Promise<LassoElement[]> => {
      const els = unwrap<LassoElement[] | null>('getLassoElements', await PluginCommAPI.getLassoElements());
      return els ?? [];
    },

    recognize: async (elements, size) =>
      extractText(
        unwrap<unknown>('recognizeElements', await PluginCommAPI.recognizeElements(elements as unknown as object[], size)),
      ),

    recycle: async el => {
      const e = el as unknown as { recycle?: () => Promise<void> };
      if (typeof e.recycle === 'function') {
        await e.recycle();
      } else {
        await PluginCommAPI.recycleElement(el.uuid);
      }
    },

    clearLasso: async () => {
      unwrapOk('setLassoBoxState', await PluginCommAPI.setLassoBoxState(2));
    },

    cancelRecognize: async () => {
      await PluginCommAPI.cancelRecognize();
    },
  };
}