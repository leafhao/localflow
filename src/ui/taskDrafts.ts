const key = 'localflow-task-drafts';
export function taskDrafts(): Record<string, any> {
  const drafts = JSON.parse(localStorage.getItem(key) || '{}');
  const legacy = JSON.parse(localStorage.getItem('localflow-draft') || 'null');
  if (legacy) {
    drafts[legacy.task?.id || 'new'] ??= legacy;
    localStorage.setItem(key, JSON.stringify(drafts));
    localStorage.removeItem('localflow-draft');
  }
  return drafts;
}
export function putTaskDraft(draft: any) {
  const drafts = taskDrafts(); drafts[draft.task?.id || 'new'] = draft;
  localStorage.setItem(key, JSON.stringify(drafts));
}
export function removeTaskDraft(id: string) {
  const drafts = taskDrafts(); delete drafts[id];
  localStorage.setItem(key, JSON.stringify(drafts));
  return Object.values(drafts)[0] || null;
}
