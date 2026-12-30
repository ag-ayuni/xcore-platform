import { api } from '@/api/client';

/** The model with every activity replaced by its L5 tasks. A view worked out by the server; nothing is saved. */
export const taskView = (xml: string) =>
  api.post<{ bpmn_xml: string; kept: string[] }>('/processes/versions/task-view/', { bpmn_xml: xml });
