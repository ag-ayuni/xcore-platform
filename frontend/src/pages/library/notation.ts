/**
 * BPMN 2.0 notation supported by the model builder — the same catalogue as the server (generator.py).
 */
export interface KindDef {
  id: string;
  label: string;
  hint: string;
  group: 'activity' | 'event' | 'end';
}

export const STEP_KINDS: KindDef[] = [
  // activities
  { id: 'user', label: 'User task', hint: 'A person does it in a system', group: 'activity' },
  { id: 'system', label: 'System task', hint: 'The system does it by itself (service task)', group: 'activity' },
  { id: 'manual', label: 'Manual task', hint: 'Done by hand, outside any system', group: 'activity' },
  { id: 'script', label: 'Script task', hint: 'A script runs it automatically', group: 'activity' },
  { id: 'rule', label: 'Business rule task', hint: 'A rule / decision table decides', group: 'activity' },
  { id: 'send', label: 'Send task', hint: 'Sends a message to another party', group: 'activity' },
  { id: 'receive', label: 'Receive task', hint: 'Waits for a message from another party', group: 'activity' },
  { id: 'call', label: 'Call activity', hint: 'Runs another, reusable process', group: 'activity' },
  { id: 'subprocess', label: 'Sub-process (collapsed)', hint: 'A group of steps shown as one box', group: 'activity' },
  { id: 'task', label: 'Task', hint: 'Type not decided yet', group: 'activity' },
  // intermediate events
  { id: 'timer', label: 'Timer event (wait)', hint: 'Wait until a time or for a period', group: 'event' },
  { id: 'message-catch', label: 'Message event (received)', hint: 'Wait for a message', group: 'event' },
  { id: 'message-throw', label: 'Message event (sent)', hint: 'Send a message and continue', group: 'event' },
  { id: 'signal-catch', label: 'Signal event (received)', hint: 'Wait for a broadcast signal', group: 'event' },
  { id: 'signal-throw', label: 'Signal event (sent)', hint: 'Broadcast a signal', group: 'event' },
  { id: 'conditional', label: 'Conditional event', hint: 'Wait until a condition becomes true', group: 'event' },
  { id: 'escalation-throw', label: 'Escalation event', hint: 'Raise an escalation to a higher level', group: 'event' },
  { id: 'compensation-throw', label: 'Compensation event', hint: 'Undo completed work', group: 'event' },
  { id: 'milestone', label: 'Intermediate event (milestone)', hint: 'Mark a state reached', group: 'event' },
  // end events
  { id: 'end', label: 'End event', hint: 'This path ends here', group: 'end' },
  { id: 'end-message', label: 'Message end event', hint: 'Ends by sending a message', group: 'end' },
  { id: 'end-error', label: 'Error end event', hint: 'Ends with an error', group: 'end' },
  { id: 'end-escalation', label: 'Escalation end event', hint: 'Ends by escalating', group: 'end' },
  { id: 'end-signal', label: 'Signal end event', hint: 'Ends by broadcasting a signal', group: 'end' },
  { id: 'end-terminate', label: 'Terminate end event', hint: 'Stops the whole process at once', group: 'end' },
  { id: 'end-compensation', label: 'Compensation end event', hint: 'Ends by undoing completed work', group: 'end' },
];
export const kindOf = (id: string) => STEP_KINDS.find((k) => k.id === id);
export const isActivityKind = (id: string) => (kindOf(id)?.group ?? 'activity') === 'activity';

export const START_EVENTS = [
  { id: 'none', label: 'None — started by a person' },
  { id: 'message', label: 'Message — a request / document arrives' },
  { id: 'timer', label: 'Timer — on a date or every period' },
  { id: 'signal', label: 'Signal — a broadcast is received' },
  { id: 'conditional', label: 'Conditional — a condition becomes true' },
];
export const END_EVENTS = [
  { id: 'none', label: 'None — the work is done' },
  { id: 'message', label: 'Message — a result is sent' },
  { id: 'error', label: 'Error' },
  { id: 'escalation', label: 'Escalation' },
  { id: 'signal', label: 'Signal — a broadcast is sent' },
  { id: 'terminate', label: 'Terminate — stops all paths' },
  { id: 'compensation', label: 'Compensation' },
];
export const GATEWAY_KINDS = [
  { id: 'exclusive', label: 'Exclusive (XOR) — one path', short: 'XOR' },
  { id: 'inclusive', label: 'Inclusive (OR) — one or more paths', short: 'OR' },
  { id: 'parallel', label: 'Parallel (AND) — all paths at once', short: 'AND' },
  { id: 'event', label: 'Event-based — the first event wins', short: 'Event' },
  { id: 'complex', label: 'Complex — a rule decides', short: 'Complex' },
];
export const BOUNDARY_KINDS = [
  { id: 'timer', label: 'Timer' },
  { id: 'error', label: 'Error' },
  { id: 'escalation', label: 'Escalation' },
  { id: 'message', label: 'Message' },
  { id: 'signal', label: 'Signal' },
  { id: 'conditional', label: 'Conditional' },
  { id: 'compensate', label: 'Compensation' },
];
export const MARKER_KINDS = [
  { id: 'none', label: 'No marker' },
  { id: 'loop', label: 'Loop — repeats until done' },
  { id: 'parallel', label: 'Multi-instance (parallel) — for each item at once' },
  { id: 'sequential', label: 'Multi-instance (sequential) — for each item in turn' },
];
