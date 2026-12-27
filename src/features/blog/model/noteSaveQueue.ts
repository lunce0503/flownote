import type { BlockDataProps } from '../../../entities/blog/model/types';
import { noteDrafts, type NoteDraft } from '../../../entities/blog/model/noteDrafts.ts';
import { isDeviceOnly } from '../../../shared/lib/deviceMode.ts';

const retryDelays = [500, 1000, 2000];

type Queue = { pause: () => void; readonly settled: Promise<void> };
const active = new Map<string, Queue>();
const keyFor = (owner: string, id: string) => JSON.stringify([owner, id]);
export const waitForNoteSave = (owner: string, id: string) => active.get(keyFor(owner, id))?.settled ?? Promise.resolve();
export const pauseNoteSave = (owner: string, id: string) => active.get(keyFor(owner, id))?.pause();

// Persistence and acknowledgements are serialized outside the component lifecycle.
export function createNoteSaveQueue(owner: string, initial: BlockDataProps, save: (note: BlockDataProps) => Promise<BlockDataProps>,
  isOwner: () => boolean, notify: (status: string) => void, drafts = noteDrafts) {
  let revision = initial.revision ?? 0;
  type Snapshot = { draft: NoteDraft; persisted: Promise<void> };
  let pending: Snapshot | null = null;
  let failedSequence: string | null = null;
  let saving = false;
  let paused = false;
  let leaving = false;
  let conflict = false;
  let retries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let completion = Promise.resolve();
  const unregister = () => {
    const key = keyFor(owner, initial.id);
    if (active.get(key) === queue) active.delete(key);
  };
  const schedule = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), delay);
  };
  const canWrite = () => !paused && !conflict && !failedSequence && isOwner();
  const flush = () => {
    if (saving || !pending || !canWrite()) return completion;
    clearTimeout(timer);
    saving = true;
    // A single completion covers both the in-flight request and any newer
    // draft. A rapid reopen must not read the revision between these writes.
    completion = (async () => {
      try {
        while (pending && canWrite()) {
          const snapshot: Snapshot = pending;
          await snapshot.persisted;
          if (!canWrite()) return;
          if (snapshot !== pending) continue;
          notify('저장 중');
          let saved: BlockDataProps;
          try {
            saved = await save({ ...snapshot.draft.note, revision: revision + 1 });
          } catch (error) {
            if (!isOwner()) return;
            const status = (error as { response?: { status?: number } })?.response?.status;
            if (status === 409) {
              conflict = true;
              pending = drafts.capture(owner, pending.draft.note, revision);
              await pending.persisted;
              notify('충돌 — 서버본 확인 후 초안을 복구하세요');
              return;
            }
            if (!canWrite()) return;
            const transient = status == null || status === 408 || status === 429 || status >= 500;
            if (transient && pending !== snapshot) continue;
            if (transient && !leaving && retries < retryDelays.length) {
              schedule(retryDelays[retries++]);
              notify('저장 실패 — 자동 재시도 대기 중');
            } else {
              notify('저장 실패 — 기기 초안 또는 파일 내보내기를 확인하세요');
            }
            return;
          }
          if (!isOwner()) return;
          retries = 0;
          revision = saved.revision ?? revision + 1;
          await drafts.ack(owner, saved.id, snapshot.draft.sequence);
          if (pending === snapshot) pending = null;
          if (pending) await drafts.rebase(owner, initial.id, pending.draft.sequence, revision);
          notify(pending?.draft.sequence === failedSequence ? '기기 보관 실패 — 내보내기 필요' : pending ? '기기에 보관됨' : isDeviceOnly() ? '기기에 저장됨 · 동기화 꺼짐' : '서버에 저장됨');
        }
      } catch {
        notify('기기 보관 실패 — 파일 내보내기를 확인하세요');
      } finally {
        saving = false;
        if (paused || leaving) unregister();
      }
    })();
    return completion;
  };
  const queue = {
    capture(note: BlockDataProps) {
      clearTimeout(timer);
      retries = 0;
      const capture = drafts.capture(owner, note, revision);
      pending = capture;
      failedSequence = null;
      notify('변경됨');
      void capture.persisted.then(() => {
        if (pending?.draft.sequence !== capture.draft.sequence) return;
        if (saving || leaving) return;
        notify(paused || conflict ? '자동 저장 중지 — 입력은 기기에 보관됨' : '기기에 보관됨');
        if (!paused && !conflict) schedule(650);
      }).catch(() => {
        if (pending?.draft.sequence !== capture.draft.sequence) return;
        failedSequence = capture.draft.sequence; notify('기기 보관 실패 — 내보내기 필요');
      });
    },
    retry() {
      if (conflict) { notify('충돌 — 서버본 확인 후 초안을 복구하세요'); return; }
      if (leaving || paused) return;
      retries = 0;
      void flush();
    },
    resume() { active.set(keyFor(owner, initial.id), queue); leaving = false; paused = false; },
    pause() { paused = true; clearTimeout(timer); if (!saving) unregister(); },
    leave() {
      leaving = true;
      clearTimeout(timer);
      void flush();
      if (!saving) unregister();
    },
    get revision() { return revision; },
    get conflicted() { return conflict; },
    get hasPending() { return pending !== null; },
    get settled() { return completion; },
  };
  active.set(keyFor(owner, initial.id), queue);
  return queue;
}
