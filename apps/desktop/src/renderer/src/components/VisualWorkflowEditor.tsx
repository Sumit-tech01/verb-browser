import React, { useEffect, useState } from 'react';
import { useBrowserStore } from '../store/useBrowserStore';
import { sendApiCommand } from '../utils/ipc';

interface ToolStep {
  id: string;
  type: string;
  params: Record<string, any>;
}

interface Workflow {
  id: string;
  name: string;
  steps: ToolStep[];
  connections: string[]; // step IDs that are connected
  description?: string;
}

interface Connection {
  from: string;
  to: string;
  label?: string;
}

export function VisualWorkflowEditor({ initialWorkflowId }: { initialWorkflowId?: string }) {
  const { automationSnapshot, setAutomationSnapshot } = useBrowserStore();
  const [workflow, setWorkflow] = useState<Workflow>({
    id: initialWorkflowId || crypto.randomUUID(),
    name: 'New Workflow',
    steps: [],
    connections: [],
  });
  const [draggingStep, setDraggingStep] = useState<{ stepId: string | null; offsetX: number; offsetY: number } | null>(null);
  const [selectedStep, setSelectedStep] = useState<string | null>(null);
  const [connections, setConnections] = useState<Connection[]>(workflow.connections);
  const [name, setName] = useState(workflow.name);

  // Load workflow from main process
  useEffect(() => {
    if (initialWorkflowId) {
      window.verbBrowser.workflowEditorLoad({ workflowId: initialWorkflowId }).then((data: any) => {
        setWorkflow(data.workflow);
        setName(data.workflow.name);
        setConnections(data.workflow.connections || []);
      });
    }
  }, [initialWorkflowId]);

  // Save workflow back to main process
  useEffect(() => {
    if (name !== workflow.name || JSON.stringify(workflow.steps) !== JSON.stringify(workflow.steps_old)) {
      const unsubscribe = window.verbBrowser.onWorkflowEvent((event: any) => {
        if (event.type === 'workflow-saved') {
          // Handle workflow save confirmation
        }
      });
      
      window.verbBrowser.workflowEditorSave({ workflow }).then((result: any) => {
        if (result.saved) {
          setName(workflow.name);
        }
      });
      
      return () => unsubscribe();
    }
  }, [name, workflow.steps]);

  // Add a new step
  const addStep = (step: Omit<ToolStep, 'id'>) => {
    const newStep: ToolStep = { ...step, id: crypto.randomUUID() };
    setWorkflow(prev => ({
      ...prev,
      steps: [...prev.steps, newStep],
    }));
  };

  // Delete a step
  const deleteStep = (stepId: string) => {
    setWorkflow(prev => ({
      ...prev,
      steps: prev.steps.filter(s => s.id !== stepId),
    }));
    // Remove any connections to this step
    setConnections(prev => prev.filter(c => c.from !== stepId && c.to !== stepId));
    setSelectedStep(prev => prev === stepId ? null : prev);
  };

  // Create a connection
  const createConnection = (from: string, to: string, label?: string) => {
    setConnections(prev => [...prev, { from, to, label }]);
  };

  // Remove a connection
  const removeConnection = (from: string, to: string) => {
    setConnections(prev => prev.filter(c => !(c.from === from && c.to === to)));
  };

  // Run the workflow
  const runWorkflow = async () => {
    window.verbBrowser.workflowRun({ workflowId: workflow.id }).then((result: any) => {
      if (result.executionId) {
        // Switch to execution monitor mode
      }
    });
  };

  // Pause workflow
  const pauseWorkflow = async () => {
    window.verbBrowser.workflowPause({ workflowId: workflow.id }).then((result: any) => {
      if (result.paused) {
        // UI update
      }
    });
  };

  // Stop workflow
  const stopWorkflow = async () => {
    window.verbBrowser.workflowStop({ workflowId: workflow.id }).then((result: any) => {
      if (result.stopped) {
        // UI update
      }
    });
  };

  // Export workflow
  const exportWorkflow = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(workflow, null, 2));
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute('href', dataStr);
    downloadAnchorNode.setAttribute('download', `${workflow.name.replace(/[^a-z0-9]/gi, '_')}_workflow.json`);
    document.body.appendChild(downloadAnchorNode); // required for Firefox
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
  };

  // Import workflow
  const importWorkflow = (event: Event) => {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files[0]) {
      const reader = new FileReader();
      reader.onload = (e: any) => {
        try {
          const imported = JSON.parse(e.target.result);
          setWorkflow(imported);
          setName(imported.name || 'Imported Workflow');
        } catch (err) {
          alert('Invalid workflow JSON format');
        }
      };
      reader.readAsText(input.files[0]);
    }
  };

  return (
    <div className="p-4">
      <h2 className="text-xl font-medium mb-4">Visual Workflow Editor</h2>
      
      <div className="grid grid-cols-1 gap-4">
        {/* Left panel: Toolbox and Steps */}

        <div className="bg-white rounded-lg p-4 shadow-sm h-screen border">
          <h3 className="text-sm font-medium text-muted-foreground mb-3">Workflow: {name}</h3>
          
          <div className="mb-4">
            <button 
              onClick={() => addStep({ type: 'navigate', params: { url: 'about:blank' } })}
              className="w-full py-2 px-3 rounded border bg-[var(--verb-primary)] text-sm text-white hover:bg-[var(--verb-primary-hover)] mb-2"
            >
              Navigate
            </button>
            <button 
              onClick={() => addStep({ type: 'click', params: { selector: '' } })}
              className="w-full py-2 px-3 rounded border bg-[var(--verb-primary)] text-sm text-white hover:bg-[var(--verb-primary-hover)] mb-2"
            >
              Click
            </button>
            <button 
              onClick={() => addStep({ type: 'type', params: { selector: '', text: '' } })}
              className="w-full py-2 px-3 rounded border bg-[var(--verb-primary)] text-sm text-white hover:bg-[var(--verb-primary-hover)] mb-2"
            >
              Type
            </button>
            <button 
              onClick={() => addStep({ type: 'wait', params: { seconds: 1 } })}
              className="w-full py-2 px-3 rounded border bg-[var(--verb-primary)] text-sm text-white hover:bg-[var(--verb-primary-hover)] mb-2"
            >
              Wait
            </button>
            <button 
              onClick={() => addStep({ type: 'conditional', params: { selector: '', condition: '' } })}
              className="w-full py-2 px-3 rounded border bg-[var(--verb-primary)] text-sm text-white hover:bg-[var(--verb-primary-hover)] mb-2"
            >
              Conditional
            </button>
          </div>

          <div>
            <h4 className="text-xs font-medium text-muted-foreground mb-2">Steps ({workflow.steps.length})</h4>
            {workflow.steps.length === 0 ? (
              <p className="text-muted-foreground text-sm">No steps added</p>
            ) : (
              <ul className="space-y-1 pt-1">
                {workflow.steps.map((step: ToolStep) => (
                  <li key={step.id} className="flex items-center px-2 py-1 rounded text-xs hover:bg-[var(--verb-surface-elevated)]">
                    <span className="w-2 h-2 rounded-full bg-[#3182ce] mr-2 anim-ping"></span>
                    <span>{step.type}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Right panel: Canvas and Connections */}
        <div className="bg-white rounded-lg p-4 shadow-sm flex-1 min-h-[400px]">
          <div className="h-full overflow-auto" style={{ border: '1px solid #e2e8f0', borderRadius: '4px' }}>
            <div ref="canvas" className="relative w-full h-[300px]" style={{ padding: '20px', background: '#f8f9fa' }}>
              {workflow.steps.length === 0 ? (
                <p className="text-center text-muted-foreground pt-10">Add steps from the left panel to build your workflow</p>
              ) : (
                <div className="space-y-4">
                  {workflow.steps.map((step: ToolStep) => (
                    <div 
                      key={step.id}
                      onMouseDown={(e) => {
                        setDraggingStep({ stepId: step.id, offsetX: e.clientX, offsetY: e.clientY });
                        setSelectedStep(step.id);
                      }}
                      onMouseUp={() => setDraggingStep(null)}
                      className={`flex items-center px-3 py-2 rounded text-sm ${
                        selectedStep === step.id 
                          ? 'bg-[var(--verb-primary)] text-white' 
                          : 'text-muted-foreground'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-[#3182ce] mr-2 anim-ping"></span>
                      <strong>{step.type}</strong>
                      {step.params.selector && <span className="ml-2 text-xs text-[var(--verb-text-muted)]">• {step.params.selector}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
            
            {/* Connections */}
            {connections.length > 0 && (
              <div className="absolute top-0 left-0 right-0 bottom-0 pointer-events-none">
                {connections.map((conn: Connection, idx: number) => (
                  <div
                    key={idx}
                    className={`absolute start-0 end-0 flex items-center justify-center w-2 h-2 rounded-full bg-[#e2e3e5] animate-pulse ${
                      conn.label ? `bg-[var(--verb-primary)]` : ''
                    }`}
                  >
                    {conn.label && <span className="text-[var(--verb-primary-text)] text-xs">{conn.label}</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom toolbar */}
      <div className="mt-4 flex gap-3">
        <button 
          onClick={runWorkflow}
          className="flex-1 py-2 rounded border bg-[var(--verb-primary)] text-sm text-white hover:bg-[var(--verb-primary-hover)]"
        >
          Run
        </button>
        <button 
          onClick={pauseWorkflow}
          className="py-2 rounded border bg-[var(--verb-secondary)] text-sm text-white hover:bg-[var(--verb-secondary-hover)]"
        >
          Pause
        </button>
        <button 
          onClick={stopWorkflow}
          className="py-2 rounded border bg-red-500 text-sm text-white hover:bg-red-600"
        >
          Stop
        </button>
        <button 
          onClick={exportWorkflow}
          className="py-2 rounded border bg-gray-200 text-sm text-gray-700 hover:bg-gray-300"
        >
          Export
        </button>
        <input
          type="file"
          onChange={importWorkflow}
          className="hidden"
        />
        <button 
          onClick={() => document.querySelector('input[type="file"]')?.click()}
          className="py-2 rounded border bg-gray-200 text-sm text-gray-700 hover:bg-gray-300 cursor-pointer"
        >
          Import
        </button>
      </div>
    </div>
  );
}