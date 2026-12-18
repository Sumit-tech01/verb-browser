import type { AgentPlanStep, AgentPlan } from '@verb/shared-types';

// Workflow builder step types (extends AgentPlanStep for 9F)
export interface WorkflowStep extends AgentPlanStep {
  // 9F: Visual builder specific fields
  nodeId: string;  // DOM element ID for canvas rendering
  position: { x: number; y: number };  // Canvas position
  size: { width: number; height: number };
  collapsed: boolean;  // For conditional/loop collapse
  expanded: boolean;
}

// Workflow builder connection types
export interface WorkflowConnection {
  from: number;  // Source step index
  to: number;    // Target step index
  type: 'sequential' | 'conditional' | 'loop-back';
  label?: string;  // Optional label for the connection
}

// Workflow builder types
export interface WorkflowProject {
  id: string;
  name: string;
  description: string;
  steps: WorkflowStep[];
  connections: WorkflowConnection[];
  version: number;
  createdAt: number;
  lastModified: number;
  metadata: {
    author?: string;
    tags?: string[];
    workflowKind?: string;
  };
}

export interface WorkflowTemplate {
  id: string;
  name: string;
  description: string;
  category: 'automation' | 'data-entry' | 'research' | 'form-fill' | 'custom';
  steps: WorkflowStep[];
  tags: string[];
  useCount: number;
}

// Validation result for workflow builder
export interface WorkflowValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  suggestions: string[];
}

// Node configuration property types
export interface NodePropertyConfig {
  name: string;
  type: 'text' | 'number' | 'select' | 'textarea' | 'boolean';
  label: string;
  description?: string;
  defaultValue?: unknown;
  options?: { label: string; value: unknown }[];
  required: boolean;
}

// Validation criteria for step execution
export interface StepValidationCriteria {
  stepIndex: number;
  predicateId: string;
  expected: string;
  passed: boolean;
  checkedAt: number;
}
