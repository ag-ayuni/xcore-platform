/** Files the person takes out of the application: downloads and copies, each with its result. */
import { api } from '@/api/client';

import { notify } from './feedback';

/** Classifications that can be printed on a generated document. */
export const CLASSES = ['Internal', 'Confidential', 'Restricted', 'Public'];

/** Hand a file to the browser. */
export function saveFile(name: string, content: Blob): void {
  const url = URL.createObjectURL(content);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const notifySaved = (files: string | string[]) => {
  const list = [files].flat();
  notify.success({
    key: 'download',
    title: list.length > 1 ? `${list.length} files downloaded` : 'File downloaded',
    text: `${list.join(', ')} — look in the downloads of your browser.`,
  });
};

const underWay = new Set<string>();

/** Download a file the server writes: says that it is being prepared, how much has arrived, and how it ended. */
export async function downloadFile(path: string, what: string, query?: Record<string, string | number>): Promise<void> {
  const one = path + JSON.stringify(query ?? {});
  if (underWay.has(one)) return; // a second click while the first is still at work
  underWay.add(one);
  const work = notify.work({ key: 'download', title: `Preparing ${what}…`, text: 'The download starts by itself.' });
  try {
    const { blob, filename } = await api.getFile(path, query, (percent) =>
      work.update({ title: `Downloading ${what}…`, percent }),
    );
    saveFile(filename, blob);
    notifySaved(filename);
  } catch (e) {
    work.close();
    notify.error(`${what.charAt(0).toUpperCase()}${what.slice(1)} could not be downloaded`, e);
  } finally {
    underWay.delete(one);
  }
}

function copyFromField(text: string): void {
  const field = document.createElement('textarea');
  field.value = text;
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  const ok = document.execCommand('copy');
  field.remove();
  if (!ok) throw new Error('copy refused');
}

/** Copy text to the clipboard; resolves false (and says why) when the browser does not allow it. */
export async function copyText(text: string, what: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
    else copyFromField(text); // plain http on the company network: browsers offer no clipboard API there
    notify.success({ key: 'copy', title: `${what} copied`, text: 'You can paste it now.' });
    return true;
  } catch {
    notify.error(
      'Nothing was copied',
      new Error('Your browser does not allow copying here. Select the text and press Ctrl + C.'),
    );
    return false;
  }
}
