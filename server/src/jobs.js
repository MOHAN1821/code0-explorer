// In-memory background jobs (indexing, GitHub import) with progress the UI polls.
import crypto from 'node:crypto';

const jobs = new Map();

export function createJob(userId, type, label) {
  const job = {
    id: crypto.randomUUID(),
    userId,
    type,
    label,
    status: 'running',
    stage: 'queued',
    progress: 0,
    message: 'Queued',
    repoId: null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
  jobs.set(job.id, job);
  return job;
}

export function updateJob(id, patch) {
  const j = jobs.get(id);
  if (j) Object.assign(j, patch);
  return j;
}

export function finishJob(id, patch = {}) {
  return updateJob(id, { status: 'done', progress: 100, finishedAt: new Date().toISOString(), ...patch });
}

export function failJob(id, error) {
  return updateJob(id, { status: 'error', error: error.message || String(error), message: error.message || String(error), finishedAt: new Date().toISOString() });
}

export function getJob(id) {
  return jobs.get(id) || null;
}

export function listJobs(userId, { active } = {}) {
  return [...jobs.values()].filter((j) => j.userId === userId && (!active || j.status === 'running')).sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)).slice(0, 20);
}

// clean up finished jobs after 30 minutes
setInterval(() => {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, j] of jobs) if (j.finishedAt && new Date(j.finishedAt).getTime() < cutoff) jobs.delete(id);
}, 60 * 1000).unref();
