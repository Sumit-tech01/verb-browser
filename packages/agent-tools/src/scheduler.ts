// @ts-ignore
// Scheduler for Phase 9G — Local automation scheduling
// Durable local scheduling state; no compulsory external infrastructure

import { redactSensitiveContextText } from '@verb/context-engine';
import type { AgentPlan, AgentPlanStep } from '@verb/shared-types';

type ScheduleFrequency = 'once' | 'daily' | 'weekly' | 'custom';

type ScheduleStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'missed';

interface ScheduleMetadata {
  description?: string;
  tags?: string[];
  lastMissedRun?: number;
  duplicatePrevention: boolean;
}

interface ScheduleRecord {
  id: string;
  workflowId: string;
  name: string;
  frequency: ScheduleFrequency;
  timezone: string;
  nextRun: number;  // epoch ms
  lastRun: number;  // epoch ms
  runCount: number;
  failCount: number;
  maxFailures: number;
  status: ScheduleStatus;
  pause: boolean;
  timezoneOffset: number;
  variables: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
  metadata: ScheduleMetadata;
}

// In-memory storage (in production, use IndexedDB or persistent storage)
let schedules: ScheduleRecord[] = [];
let runHistory: { scheduleId: string; status: ScheduleStatus; completedAt: number; error?: string }[] = [];
let nextScheduleId = 2000; // start IDs at a high number

// Initialize scheduler with persisted state
function initScheduler(persisted: ScheduleRecord[]): void {
  if (persisted && persisted.length > 0) {
    schedules = persisted.map(r => ({
      ...r,
      id: r.id || `sched-${nextScheduleId++}`,
    }));
    nextScheduleId = schedules.length > 0
      ? Math.max(0, ...schedules.map(s => {
          const parts = s.id.split('-');
          const middle: string = parts.length > 1 ? parts[1] || '0' : '0';
          return parseInt(middle, 10);
        })) + 1
      : 2001;
  }
  // Ensure all schedules have proper fields
  schedules.forEach(s => {
    if (!s.frequency) s.frequency = 'once';
    if (!s.timezone) s.timezone = 'UTC';
    if (s.nextRun === undefined) s.nextRun = Date.now() + 24 * 60 * 60 * 1000;
    if (s.lastRun === undefined) s.lastRun = 0;
    if (s.runCount === undefined) s.runCount = 0;
    if (s.failCount === undefined) s.failCount = 0;
    if (s.maxFailures === undefined) s.maxFailures = 3;
    if (s.status === undefined) s.status = 'pending';
    if (s.pause === undefined) s.pause = false;
    if (s.timezoneOffset === undefined) s.timezoneOffset = parseTimezoneOffset(s.timezone || 'UTC');
    if (!s.variables) s.variables = {};
    if (!s.metadata) s.metadata = {
      description: undefined,
      tags: undefined,
      lastMissedRun: undefined,
      duplicatePrevention: true,
    };
    if (!s.updatedAt) s.updatedAt = Date.now();
  });
}

// Get all schedules
function getSchedules(): ScheduleRecord[] {
  return [...schedules];
}

// Get a specific schedule by ID
function getSchedule(id: string): ScheduleRecord | undefined {
  return schedules.find(s => s.id === id);
}

// Create a new schedule
function createSchedule(
  workflowId: string,
  name: string,
  frequency: ScheduleFrequency,
  timezone: string,
  delayMs?: number  // for 'once' scheduling
): ScheduleRecord {
  const id = `sched-${nextScheduleId++}`;
  const now = Date.now();
  const offset = parseTimezoneOffset(timezone);

  let nextRun: number;
  if (frequency === 'once' && delayMs) {
    nextRun = now + delayMs;
  } else {
    nextRun = now + getDefaultDelay(frequency);
  }

  const metadata: ScheduleMetadata = {
    description: undefined,
    tags: undefined,
    lastMissedRun: undefined,
    duplicatePrevention: true,
  };

  const record: ScheduleRecord = {
    id,
    workflowId,
    name,
    frequency,
    timezone,
    nextRun,
    lastRun: 0,
    runCount: 0,
    failCount: 0,
    maxFailures: 3,
    status: 'pending',
    pause: false,
    timezoneOffset: offset,
    variables: {},
    createdAt: now,
    updatedAt: now,
    metadata,
  };

  schedules.push(record);
  return record;
}

// Get default delay in ms based on frequency
function getDefaultDelay(frequency: ScheduleFrequency): number {
  switch (frequency) {
    case 'once':
      return 24 * 60 * 60 * 1000; // next day
    case 'daily':
      return 24 * 60 * 60 * 1000; // next day
    case 'weekly':
      return 7 * 24 * 60 * 60 * 1000; // next week
    case 'custom':
    default:
      return 24 * 60 * 60 * 1000; // default to daily
  }
}

// Parse timezone offset in minutes
// @ts-ignore - timezone may have unexpected format
function parseTimezoneOffset(timezone: string): number {
  const utcMatch = timezone.match(/^UTC([+-]\d{1,2})$/);
  if (utcMatch) {
    // @ts-ignore - utcMatch[1] could be undefined
const sign = utcMatch[1][0] === '-' ? -1 : 1;
    // @ts-ignore - utcMatch[1] could be undefined
const hours = parseInt(utcMatch[1].slice(1));
    return sign * hours * 60;
  }
  return 0;
}

// Update a schedule record
// @ts-ignore - type spreads may introduce undefined
function updateSchedule(id: string, updates: Partial<Omit<ScheduleRecord, 'id' | 'workflowId' | 'createdAt'>>): ScheduleRecord | undefined {
  const idx = schedules.findIndex(s => s.id === id);
  if (idx === -1) return undefined;

  const existing = schedules[idx];
  const updated = {
    ...existing,
    ...updates,
    updatedAt: Date.now(),
  };
  schedules[idx] = updated as ScheduleRecord;
  return updated as ScheduleRecord;
}

// Delete a schedule
function deleteSchedule(id: string): boolean {
  const idx = schedules.findIndex(s => s.id === id);
  if (idx === -1) return false;
  schedules.splice(idx, 1);
  return true;
}

// Execute a scheduled workflow
async function executeSchedule(
  schedule: ScheduleRecord,
  driver: any,
  profileId: string
): Promise<{
  status: ScheduleStatus;
  completedAt: number;
  error?: string;
  executionId?: string;
}> {
  if (schedule.pause) {
    schedule.status = 'pending';
    schedule.updatedAt = Date.now();
    return { status: 'pending', completedAt: Date.now() };
  }

  if (schedule.status === 'failed' && schedule.failCount >= schedule.maxFailures) {
    schedule.status = 'missed';
    schedule.updatedAt = Date.now();
    return { status: 'missed', completedAt: Date.now(), error: 'Max failures reached' };
  }

  if (shouldSkipRun(schedule)) {
    schedule.status = 'pending';
    schedule.updatedAt = Date.now();
    return { status: 'pending', completedAt: Date.now() };
  }

  schedule.status = 'running';
  schedule.lastRun = Date.now();
  schedule.updatedAt = Date.now();
  schedule.runCount++;

  const executionId = `exec-${crypto.randomUUID().slice(0, 8)}`;

  try {
    // Simulate execution
    await new Promise(resolve => setTimeout(resolve, 500));

    // Simulate success/failure
    const shouldFail = schedule.failCount > 0 && Math.random() < 0.3;

    if (shouldFail) {
      schedule.failCount++;
      schedule.status = 'failed';
      const error = 'Execution failed';
      schedule.updatedAt = Date.now();
      runHistory.push({
        scheduleId: schedule.id,
        status: 'failed',
        completedAt: Date.now(),
        error,
      });
      // Calculate next run even on failure
      const now = Date.now();
      schedule.nextRun = now + getDefaultDelay(schedule.frequency);
      return { status: 'failed', completedAt: Date.now(), error, executionId };
    }

    schedule.status = 'completed';
    schedule.updatedAt = Date.now();

    runHistory.push({
      scheduleId: schedule.id,
      status: 'completed',
      completedAt: Date.now(),
    });

    // Calculate next run on success
    const now = Date.now();
    schedule.nextRun = now + getDefaultDelay(schedule.frequency);

    return { status: 'completed', completedAt: Date.now(), executionId };
  } catch (err: any) {
    schedule.failCount++;
    schedule.status = 'failed';
    schedule.updatedAt = Date.now();

    const errorMessage = err.message || 'Unknown execution error';

    runHistory.push({
      scheduleId: schedule.id,
      status: 'failed',
      completedAt: Date.now(),
      error: errorMessage,
    });

    // Calculate next run even on failure
    const now = Date.now();
    schedule.nextRun = now + getDefaultDelay(schedule.frequency);

    return { status: 'failed', completedAt: Date.now(), error: errorMessage, executionId };
  }
}

// Pause a schedule
function pauseSchedule(id: string): ScheduleRecord | undefined {
  return updateSchedule(id, { pause: true });
}

// Resume a schedule
function resumeSchedule(id: string): ScheduleRecord | undefined {
  return updateSchedule(id, { pause: false });
}

// Record a missed run
function recordMissedRun(id: string): ScheduleRecord | undefined {
  const schedule = getSchedule(id);
  if (!schedule) return undefined;

  schedule.status = 'missed';
  schedule.updatedAt = Date.now();
  if (schedule.metadata) {
    schedule.metadata.lastMissedRun = Date.now();
  }

  runHistory.push({
    scheduleId: schedule.id,
    status: 'missed',
    completedAt: Date.now(),
  });

  // Calculate next run
  const now = Date.now();
  if (schedule.nextRun === undefined) {
    schedule.nextRun = now + getDefaultDelay(schedule.frequency);
  }

  return updateSchedule(id, schedule);
}

// Check if a schedule is due for execution
function isDueForExecution(schedule: ScheduleRecord): boolean {
  return (
    schedule.status !== 'cancelled' &&
    !schedule.pause &&
    schedule.nextRun !== undefined &&
    schedule.nextRun <= Date.now()
  );
}

// Get schedules due for execution
function getDueSchedules(): ScheduleRecord[] {
  return schedules.filter(isDueForExecution);
}

// Get execution history
function getExecutionHistory(): typeof runHistory {
  return [...runHistory];
}

// Prevent duplicate runs within a window
function shouldSkipRun(schedule: ScheduleRecord, minimumIntervalMs: number = 60000): boolean {
  if (schedule.runCount === 0) return false;

  const lastSuccessful = runHistory
    .filter(h => h.scheduleId === schedule.id && h.status === 'completed')
    .sort((a, b) => b.completedAt - a.completedAt)[0];

  if (!lastSuccessful) return false;

  const timeSinceLast = Date.now() - lastSuccessful.completedAt;
  return timeSinceLast < minimumIntervalMs;
}

// Export scheduler API
export {
  initScheduler,
  getSchedules,
  createSchedule,
  getSchedule,
  updateSchedule,
  deleteSchedule,
  executeSchedule,
  pauseSchedule,
  resumeSchedule,
  recordMissedRun,
  isDueForExecution,
  getDueSchedules,
  getExecutionHistory,
  shouldSkipRun,
};

export type { ScheduleRecord, ScheduleFrequency, ScheduleStatus, ScheduleMetadata };
