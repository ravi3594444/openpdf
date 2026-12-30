import type {
  WasmExportWorkerRequest,
  WasmExportWorkerResponse,
} from './wasmExportWorker';

type PendingJob = {
  resolve: (resp: WasmExportWorkerResponse) => void;
  reject: (err: Error) => void;
};

let exportWorker: Worker | null = null;
let workerUnavailable = false;
const pendingJobs = new Map<string, PendingJob>();

function makeJobId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getOrCreateExportWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined' || workerUnavailable) {
    return null;
  }
  if (exportWorker) return exportWorker;

  try {
    const worker = new Worker(new URL('./wasmExportWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<WasmExportWorkerResponse>) => {
      const msg = event.data;
      if (!msg || typeof msg.jobId !== 'string') return;
      const pending = pendingJobs.get(msg.jobId);
      if (!pending) return;
      pendingJobs.delete(msg.jobId);
      pending.resolve(msg);
    };

    worker.onerror = (err) => {
      const message = err.message || 'WASM export worker encountered an error.';
      for (const [id, job] of pendingJobs.entries()) {
        pendingJobs.delete(id);
        job.reject(new Error(message));
      }
      exportWorker?.terminate();
      exportWorker = null;
      workerUnavailable = true;
    };

    exportWorker = worker;
    return worker;
  } catch {
    workerUnavailable = true;
    return null;
  }
}

export async function runWasmExportWorkerJob<T extends WasmExportWorkerResponse>(
  buildPayload: (jobId: string) => WasmExportWorkerRequest,
  transfer: Transferable[]
): Promise<T | null> {
  const worker = getOrCreateExportWorker();
  if (!worker) return null;

  const jobId = makeJobId('wasm');
  const payload = buildPayload(jobId);

  try {
    const resp = await new Promise<WasmExportWorkerResponse>((resolve, reject) => {
      pendingJobs.set(jobId, { resolve, reject });
      worker.postMessage(payload, transfer);
    });
    if (!resp.ok) return null;
    return resp as T;
  } catch {
    return null;
  }
}

/**
 * Terminates the dedicated WASM Export Worker and clears its Emscripten/WASM heap
 * immediately (invoked during Zero-Trace Wipe).
 */
export function releaseWasmExportWorker(): void {
  if (!exportWorker) return;
  for (const [id, job] of pendingJobs.entries()) {
    pendingJobs.delete(id);
    job.reject(new Error('WASM export worker terminated by Zero-Trace Wipe.'));
  }
  exportWorker.terminate();
  exportWorker = null;
}
