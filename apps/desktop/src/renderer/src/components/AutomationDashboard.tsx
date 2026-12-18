import React, { useEffect, useState } from 'react';
import { useBrowserStore } from '../store/useBrowserStore';
import { sendApiCommand } from '../utils/ipc';

interface Task {
  id: string;
  name: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  progress?: number;
}

interface Workflow {
  id: string;
  name: string;
  steps: number;
  lastRun?: number;
  status?: 'pending' | 'running' | 'completed' | 'failed';
}

interface Schedule {
  id: string;
  name: string;
  frequency: 'once' | 'daily' | 'weekly' | 'custom';
  nextRun?: number;
  isPaused?: boolean;
}

export function AutomationDashboard() {
  const { automationSnapshot, setAutomationSnapshot } = useBrowserStore();
  const [dashboardData, setDashboardData] = useState<{
    activeTasks: Task[];
    savedWorkflows: Workflow[];
    scheduledTasks: Schedule[];
    recentExecutions: { id: string; status: string; timestamp: number }[];
    failedTasks: Task[];
    pendingApprovals: { id: string; type: string; status: string }[];
  }>({
    activeTasks: [],
    savedWorkflows: [],
    scheduledTasks: [],
    recentExecutions: [],
    failedTasks: [],
    pendingApprovals: [],
  });

  useEffect(() => {
    // Subscribe to automation dashboard updates
    const unsub = window.verbBrowser.onAutomationDashboard((data: any) => {
      setDashboardData(data);
    });
    return () => unsub();
  }, []);

  // Load initial data
  useEffect(() => {
    window.verbBrowser.getAutomationDashboard().then((data: any) => {
      setDashboardData(data);
    });
  }, []);

  return (
    <div className="p-4">
      <h2 className="text-xl font-medium mb-4">Automation Dashboard</h2>
      
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Active Tasks */}
        <div className="bg-white rounded-lg p-3 shadow-sm border">
          <h3 className="text-sm font-medium text-muted-foreground mb-2">Active Tasks</h3>
          {dashboardData.activeTasks.length === 0 ? (
            <p className="text-muted-foreground text-sm">No active tasks</p>
          ) : (
            <ul className="space-y-1">
              {dashboardData.activeTasks.map((task: Task) => (
                <li key={task.id} className="flex items-center px-2 py-1 rounded hover:bg-[var(--verb-surface-elevated)]">
                  <span className="w-2 h-2 rounded-full bg-{task.status === 'running' ? '#e53e3e' : '#48bb78'} mr-2 anim-ping"></span>
                  <span className="text-sm text-muted-foreground">{task.name}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Saved Workflows */}
        <div className="bg-white rounded-lg p-3 shadow-sm border">
          <h3 className="text-sm font-medium text-muted-foreground mb-2">Saved Workflows</h3>
          {dashboardData.savedWorkflows.length === 0 ? (
            <p className="text-muted-foreground text-sm">No saved workflows</p>
          ) : (
            <ul className="space-y-1">
              {dashboardData.savedWorkflows.map((w: Workflow) => (
                <li key={w.id} className="flex items-center px-2 py-1 rounded hover:bg-[var(--verb-surface-elevated)]">
                  <span className="w-2 h-2 rounded-full bg-[#f6ad55] mr-2"></span>
                  <span className="text-sm text-muted-foreground truncate">{w.name}</span>
                  <span className="text-xs ml-auto text-[var(--verb-text-muted)]">{w.steps} steps</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Scheduled Tasks */}
        <div className="bg-white rounded-lg p-3 shadow-sm border">
          <h3 className="text-sm font-medium text-muted-foreground mb-2">Scheduled Tasks</h3>
          {dashboardData.scheduledTasks.length === 0 ? (
            <p className="text-muted-foreground text-sm">No scheduled tasks</p>
          ) : (
            <ul className="space-y-1">
              {dashboardData.scheduledTasks.map((s: Schedule) => {
                const nextRun = s.nextRun ? new Date(s.nextRun).toLocaleString() : 'Pending';
                return (
                  <li key={s.id} className="flex items-center px-2 py-1 rounded hover:bg-[var(--verb-surface-elevated)]">
                    <span className="w-2 h-2 rounded-full bg-[#805ad5] mr-2"></span>
                    <span className="text-sm text-muted-foreground">
                      {s.name} ({s.frequency})
                      {s.isPaused ? ' (paused)' : ''}
                      {s.nextRun ? ` · Next: ${nextRun}` : ''}
                    </span>
                  </li>;
              })}
            </ul>
          )}
        </div>

        {/* Recent Executions */}
        <div className="bg-white rounded-lg p-3 shadow-sm border">
          <h3 className="text-sm font-medium text-muted-foreground mb-2">Recent Executions</h3>
          {dashboardData.recentExecutions.length === 0 ? (
            <p className="text-muted-foreground text-sm">No recent executions</p>
          ) : (
            <ul className="space-y-1">
              {dashboardData.recentExecutions.map((exec: { id: string; status: string; timestamp: number }) => {
                const statusText = exec.status === 'completed' ? 'Success' : exec.status === 'failed' ? 'Failed' : 'Pending';
                const date = new Date(exec.timestamp).toLocaleString();
                return (
                  <li key={exec.id} className="flex items-center px-2 py-1 rounded hover:bg-[var(--verb-surface-elevated)]">
                    <span className="w-2 h-2 rounded-full bg-[#{statusText === 'Success' ? '#48bb78' : statusText === 'Failed' ? '#e53e3e' : '#f6ad55'}] mr-2"></span>
                    <span className="text-sm text-muted-foreground">{statusText} · ${date}</span>
                  </li>;
              })}
            </ul>
          )}
        </div>

        {/* Failed Tasks */}
        <div className="bg-white rounded-lg p-3 shadow-sm border">
          <h3 className="text-sm font-medium text-muted-foreground mb-2">Failed Tasks</h3>
          {dashboardData.failedTasks.length === 0 ? (
            <p className="text-muted-foreground text-sm">No failed tasks</p>
          ) : (
            <ul className="space-y-1">
              {dashboardData.failedTasks.map((task: Task) => (
                <li key={task.id} className="flex items-center px-2 py-1 rounded hover:bg-[var(--verb-surface-elevated)]">
                  <span className="w-2 h-2 rounded-full bg-[#e53e3e] mr-2"></span>
                  <span className="text-sm text-muted-foreground">{task.name}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Pending Approvals */}
        <div className="bg-white rounded-lg p-3 shadow-sm border">
          <h3 className="text-sm font-medium text-muted-foreground mb-2">Pending Approvals</h3>
          {dashboardData.pendingApprovals.length === 0 ? (
            <p className="text-muted-foreground text-sm">No pending approvals</p>
          ) : (
            <ul className="space-y-1">
              {dashboardData.pendingApprovals.map((ap: { id: string; type: string; status: string }) => (
                <li key={ap.id} className="flex items-center px-2 py-1 rounded hover:bg-[var(--verb-surface-elevated)]">
                  <span className="w-2 h-2 rounded-full bg-[#ed5565] mr-2"></span>
                  <span className="text-sm text-muted-foreground">
                    {ap.type} · {ap.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
