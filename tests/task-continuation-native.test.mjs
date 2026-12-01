// The continuation suite again, without native Tasks: sqlite FlowStore plus the native RunControl
// (spawn ledger, agent.wait and lifecycle facts; the model performs cancellation).
process.env.CONTINUATION_FLOW_STORE = 'sqlite';
process.env.CONTINUATION_RUN_CONTROL = 'native';
await import('./task-continuation.test.mjs');
