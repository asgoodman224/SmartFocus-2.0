import { File, Paths } from 'expo-file-system';

import { api, ApiError } from '@/services';
import type { CheckIn, CheckInAnswers, CheckInCreate } from '@/types/models';
import { randomId } from '@/utils/randomId';

/**
 * Check-ins are never lost to a bad connection. Each one gets a random
 * `clientId` and the time it was made. If it can't be sent, it waits in a
 * file on the phone and is sent with every sync until it gets through. The
 * API saves a clientId only once, so sending one twice is harmless.
 */

const QUEUE_FILE = 'smartfocus-pending-check-ins.json';
/** The API keeps check-ins up to 30 days old; older ones can never be saved. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

type PendingCheckIn = CheckInCreate & { clientId: string; createdAt: string };

const queueFile = () => new File(Paths.document, QUEUE_FILE);

async function readQueue(): Promise<PendingCheckIn[]> {
  try {
    const file = queueFile();
    return file.exists ? (JSON.parse(await file.text()) as PendingCheckIn[]) : [];
  } catch {
    return [];
  }
}

async function writeQueue(items: PendingCheckIn[]): Promise<void> {
  const file = queueFile();
  if (items.length === 0) {
    if (file.exists) file.delete();
    return;
  }
  if (!file.exists) file.create();
  await file.write(JSON.stringify(items));
}

/** True when the request never reached the API (offline, server down), so a retry may work. */
const isNetworkError = (error: unknown) => error instanceof ApiError && error.status === 0;

/** The check-in as the app shows it while it waits to upload. */
const asCheckIn = (pending: PendingCheckIn): CheckIn => ({ id: pending.clientId, ...pending });

/**
 * Saves a check-in. Returns it with `queued: true` when there was no
 * connection and it was kept on the phone to send later.
 */
export async function submitCheckIn(answers: CheckInAnswers): Promise<{ checkIn: CheckIn; queued: boolean }> {
  const pending: PendingCheckIn = { ...answers, clientId: randomId(), createdAt: new Date().toISOString() };
  try {
    return { checkIn: await api.createCheckIn(pending), queued: false };
  } catch (error) {
    if (!isNetworkError(error)) throw error;
    await writeQueue([...(await readQueue()), pending]);
    return { checkIn: asCheckIn(pending), queued: true };
  }
}

/** Check-ins still waiting to upload, oldest first. */
export async function pendingCheckIns(): Promise<CheckIn[]> {
  return (await readQueue()).map(asCheckIn);
}

/**
 * Sends waiting check-ins, oldest first. Stops at the first connection
 * problem and keeps the rest for next time. Returns how many were sent.
 */
export async function uploadPendingCheckIns(): Promise<number> {
  const queue = await readQueue();
  let sent = 0;
  while (queue.length > 0) {
    const next = queue[0];
    if (Date.now() - new Date(next.createdAt).getTime() > MAX_AGE_MS) {
      queue.shift(); // too old for the API to accept
      continue;
    }
    try {
      await api.createCheckIn(next);
      sent++;
    } catch (error) {
      // Keep it for a retry when the network or server is down, or the sign-in expired.
      if (isNetworkError(error) || (error instanceof ApiError && error.status === 401)) break;
      // Any other answer (e.g. invalid) won't change on a retry.
    }
    queue.shift();
    await writeQueue(queue);
  }
  await writeQueue(queue);
  return sent;
}

/** Forgets waiting check-ins, so they can't upload to another account after sign-out. */
export async function clearPendingCheckIns(): Promise<void> {
  await writeQueue([]);
}
