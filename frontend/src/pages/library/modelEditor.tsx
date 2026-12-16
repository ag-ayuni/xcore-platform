/**
 * One way to change the structure of a process — activity names, types, roles (swimlanes), adding and removing
 * activities — whether the change starts from the activity list, the roles list or the model itself.
 *
 * The change is made on the BPMN model of the working To-Be draft and saved; the server then refreshes the L4
 * activities and the roles from the model. So the list and the diagram can never disagree.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { api } from '@/api/client';
import { useVersions } from '@/api/hooks';
import type { ProcessNode, ProcessVersion } from '@/api/types';

import { applyOps, editXml, type ModelOp, type OpsResult } from './modelOps';

export interface LaneRename {
  from: string;
  to: string;
}

export interface ModelEditor {
  /** The To-Be being worked on: the open draft (or the one in review), else the approved one. */
  working?: ProcessVersion;
  approved?: ProcessVersion;
  state: 'draft' | 'review' | 'approved' | 'none';
  /** The user may edit and the working version is a draft. */
  canChange: boolean;
  /** The user may edit but must start a draft first. */
  needsDraft: boolean;
  busy: boolean;
  apply: (ops: ModelOp[], renames?: LaneRename[]) => Promise<OpsResult>;
  startDraft: () => Promise<ProcessVersion>;
}

const INVALIDATE = [['version'], ['versions'], ['activities'], ['lanes'], ['tasks'], ['node'], ['index'], ['tree']];

export function useWorkingVersions(code: string) {
  const versions = useVersions(code);
  const list = versions.data ?? [];
  const tobe = list.filter((v) => v.kind === 'To-Be');
  const open = tobe.find((v) => v.status === 'Draft') ?? tobe.find((v) => v.status === 'In review');
  const approved = tobe.find((v) => v.status === 'Approved');
  return { loading: versions.isLoading, working: open ?? approved, approved, list };
}

/**
 * @param live  when the Model tab is open on the draft, the change is made on its live modeler (so unsaved
 *              drawing is kept and the user sees it happen); otherwise on a hidden one.
 */
export function useModelEditor(
  node: ProcessNode,
  canEdit: boolean,
  live?: {
    versionId: number;
    modeler: () => unknown;
    save: (xml: string, renames?: LaneRename[], base?: string) => Promise<unknown>;
  },
): ModelEditor {
  const qc = useQueryClient();
  const { working, approved } = useWorkingVersions(node.code);
  const [busy, setBusy] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const state: ModelEditor['state'] = !working
    ? 'none'
    : working.status === 'Draft'
      ? 'draft'
      : working.status === 'In review'
        ? 'review'
        : 'approved';

  const refresh = useCallback(() => Promise.all(INVALIDATE.map((k) => qc.invalidateQueries({ queryKey: k }))), [qc]);

  const apply = useCallback(
    (ops: ModelOp[], renames?: LaneRename[]) => {
      const run = async (): Promise<OpsResult> => {
        if (!working || working.status !== 'Draft') {
          throw new Error('Start a new draft of the model before changing activities or roles.');
        }
        setBusy(true);
        try {
          const modeler = live && live.versionId === working.id ? live.modeler() : null;
          if (modeler) {
            const m = modeler as {
              saveXML: (o: object) => Promise<{ xml: string }>;
              xcoreBase?: () => string;
              xcoreMarkSaved?: () => void;
            };
            const res = applyOps(modeler, ops);
            const { xml } = await m.saveXML({ format: true });
            await live!.save(xml, renames, m.xcoreBase?.());
            m.xcoreMarkSaved?.(); // the open diagram reloads with the server's copy (details and tasks included)
            return res;
          }
          const fresh = await api.get<ProcessVersion>(`/processes/versions/${working.id}/`);
          const res = await editXml(fresh.bpmn_xml ?? '', ops);
          await api.put(`/processes/versions/${working.id}/model/`, {
            bpmn_xml: res.xml,
            base_xml: fresh.bpmn_xml ?? '',
            lane_renames: renames ?? [],
          });
          return res;
        } finally {
          await refresh();
          setBusy(false);
        }
      };
      // one change at a time, in the order the user made them
      const next = queue.current.then(run, run);
      queue.current = next.catch(() => undefined);
      return next;
    },
    [working, live, refresh],
  );

  const startDraft = useCallback(async () => {
    if (!approved) throw new Error('There is no approved model to start from.');
    const d = await api.post<ProcessVersion>(`/processes/versions/${approved.id}/new-draft/`, {});
    await refresh();
    return d;
  }, [approved, refresh]);

  return useMemo(
    () => ({
      working,
      approved,
      state,
      canChange: canEdit && state === 'draft',
      needsDraft: canEdit && state === 'approved',
      busy,
      apply,
      startDraft,
    }),
    [working, approved, state, canEdit, busy, apply, startDraft],
  );
}

const Ctx = createContext<ModelEditor | null>(null);
export const ModelEditorProvider = ({ value, children }: { value: ModelEditor; children: ReactNode }) => (
  <Ctx.Provider value={value}>{children}</Ctx.Provider>
);
/** The editor of the surrounding tab, if any (the activity and task forms use it). */
export const useModelEditorContext = () => useContext(Ctx);
